import { useEffect, useMemo, useRef, useState } from 'react';
import Map, {
  NavigationControl,
  useControl,
  type MapRef,
} from 'react-map-gl/maplibre';
import { MapboxOverlay } from '@deck.gl/mapbox';
import type { Layer, PickingInfo } from '@deck.gl/core';

import { appConfig } from '../config';
import { nowMs } from '../domain/clock';
import { filterTrackIndices } from '../domain/filter';
import { MAX_EXTRAPOLATION_MS } from '../domain/motion';
import {
  createCameraLabelLayer,
  createCameraZoneLayer,
} from '../layers/createCameraZoneLayer';
import { createEmissionLayer } from '../layers/createEmissionLayer';
import { createTrackPathLayer } from '../layers/createTrackPathLayer';
import { createTrackPointLayer } from '../layers/createTrackPointLayer';
import { emissionBuffer } from '../net/emissionBuffer';
import { trackBuffer } from '../net/feed';
import { useEmissionStore } from '../store/emissionStore';
import { useTrackingStore } from '../store/trackingStore';
import { useViewStore } from '../store/viewStore';
import type { CameraZone, Vec2 } from '../types/tracking';

type Bounds = [[number, number], [number, number]];

/** Idle redraw cadence; only the stale-track fade changes without new data. */
const FADE_TICK_MS = 250;

/**
 * Trail geometry is far more expensive than point geometry: at 1000 tracks a
 * 40-point path means 40 000 vertices, and rebuilding that attribute every
 * animation frame costs ~10 FPS. 20 Hz is below the visible threshold for the
 * trail tip while keeping the marker itself at the full frame rate.
 */
const TRAIL_UPDATE_MS = 50;

function boundsOf(points: readonly Vec2[]): Bounds | null {
  if (points.length === 0) {
    return null;
  }
  let minLon = Infinity;
  let minLat = Infinity;
  let maxLon = -Infinity;
  let maxLat = -Infinity;
  for (const [lon, lat] of points) {
    minLon = Math.min(minLon, lon);
    minLat = Math.min(minLat, lat);
    maxLon = Math.max(maxLon, lon);
    maxLat = Math.max(maxLat, lat);
  }
  return [
    [minLon, minLat],
    [maxLon, maxLat],
  ];
}

function zonesBounds(zones: readonly CameraZone[]): Bounds | null {
  const points: Vec2[] = [];
  for (const zone of zones) {
    points.push(...zone.polygon);
  }
  return boundsOf(points);
}

/** Bounds over the current track positions, without materializing objects. */
function trackBounds(): Bounds | null {
  if (trackBuffer.size === 0) {
    return null;
  }
  let minLon = Infinity;
  let minLat = Infinity;
  let maxLon = -Infinity;
  let maxLat = -Infinity;
  for (let slot = 0; slot < trackBuffer.size; slot += 1) {
    const lon = trackBuffer.lonAt(slot);
    const lat = trackBuffer.latAt(slot);
    minLon = Math.min(minLon, lon);
    minLat = Math.min(minLat, lat);
    maxLon = Math.max(maxLon, lon);
    maxLat = Math.max(maxLat, lat);
  }
  return [
    [minLon, minLat],
    [maxLon, maxLat],
  ];
}

interface MapViewProps {
  selectedId: number | null;
  onSelect: (id: number | null) => void;
}

/**
 * Must be rendered inside <Map>: useControl resolves the map instance from
 * react-map-gl context, which only exists for children of the map.
 */
function DeckOverlay({ selectedId, onSelect }: MapViewProps) {
  // Overlaid (non-interleaved) mode is used deliberately: deck.gl 9.4's
  // interleaved MapboxLayerGroup calls map.transform.height, which is not
  // available in this MapLibre integration. Overlaid mode renders into its own
  // canvas, keeps picking working through MapboxOverlay and avoids the issue.
  const overlay = useControl<MapboxOverlay>(
    () => new MapboxOverlay({ interleaved: false, layers: [] }),
  );

  const zones = useTrackingStore((state) => state.zones);
  const zoneList = useMemo(() => Array.from(zones.values()), [zones]);
  // Slots of the currently visible tracks, shared with the picking handler.
  const visibleRef = useRef<Uint32Array>(new Uint32Array(0));

  // Imperative render loop: WebSocket messages only bump `trackBuffer.version`,
  // layers are rebuilt from the mutable buffer on the next animation frame.
  // No React render is involved per message.
  //
  // While the stream clock is live (a frame arrived in the last ~150 ms) the
  // layers are rebuilt every frame so markers move smoothly between the 10 Hz
  // updates. Otherwise the loop still ticks 4 times per second, which keeps the
  // stale-track fade and the TTL removal visible without burning a full 60 fps
  // when the feed is idle.
  useEffect(() => {
    let frame = 0;
    let lastVersion = -1;
    let lastViewVersion = -1;
    let lastSelected: number | null | undefined;
    let lastZones: typeof zoneList | null = null;
    let lastEmissionKey = '';
    let lastRenderAt = 0;
    // Filtered track slots, recomputed when either the data or the filter
    // changes — never inside the per-frame path.
    let visible: Uint32Array<ArrayBufferLike> = new Uint32Array(0);
    let visibleVersion = -1;
    let visibleViewVersion = -1;

    const render = () => {
      frame = requestAnimationFrame(render);

      const now = nowMs();
      const emissionState = useEmissionStore.getState();
      const view = useViewStore.getState();
      const emissionKey = `${emissionBuffer.version}:${emissionState.visible}:${emissionState.pollutant}:${view.emissionOpacity}`;

      const animating =
        appConfig.animate && now - trackBuffer.latestUpdateAt <= MAX_EXTRAPOLATION_MS + 40;
      const periodic = trackBuffer.size > 0 && now - lastRenderAt >= FADE_TICK_MS;
      const changed =
        trackBuffer.version !== lastVersion ||
        view.version !== lastViewVersion ||
        selectedId !== lastSelected ||
        zoneList !== lastZones ||
        emissionKey !== lastEmissionKey;

      if (!changed && !animating && !periodic) {
        return;
      }

      lastVersion = trackBuffer.version;
      lastViewVersion = view.version;
      lastSelected = selectedId;
      lastZones = zoneList;
      lastEmissionKey = emissionKey;
      lastRenderAt = now;

      if (visibleVersion !== trackBuffer.version || visibleViewVersion !== view.version) {
        visible = filterTrackIndices(trackBuffer, view);
        visibleRef.current = visible;
        visibleVersion = trackBuffer.version;
        visibleViewVersion = view.version;
        const store = useTrackingStore.getState();
        if (store.visibleCount !== visible.length) {
          store.setVisibleCount(visible.length);
        }
      }

      // Stream playback time: the data time to draw, one frame behind the
      // newest update so the layers interpolate instead of extrapolating.
      // Without timestamped frames the buffer returns null and we fall back to
      // local receipt time.
      const playback = appConfig.animate ? trackBuffer.playbackAt(now) : null;
      const atMs = appConfig.animate ? (playback ?? now) : null;
      // Trails are rebuilt at ~15 Hz; quantise the playback clock, not the local
      // one, so the path head lands on the same interpolated position.
      const trailAtMs =
        atMs === null ? null : Math.floor(atMs / TRAIL_UPDATE_MS) * TRAIL_UPDATE_MS;
      // The fade ages against local receipt time and can stay coarse.
      const fadeAtMs =
        atMs === null ? null : Math.floor(now / FADE_TICK_MS) * FADE_TICK_MS;
      const layers: Layer[] = [];
      const emissionLayer = createEmissionLayer(
        emissionBuffer.frame,
        emissionState.pollutant,
        emissionState.visible,
        view.emissionOpacity,
      );
      if (emissionLayer) {
        layers.push(emissionLayer);
      }
      if (view.showZones) {
        layers.push(createCameraZoneLayer(zoneList), createCameraLabelLayer(zoneList));
      }
      if (view.showTrails) {
        layers.push(
          createTrackPathLayer(
            trackBuffer,
            visible,
            trailAtMs,
            fadeAtMs,
            appConfig.trackTtlMs,
          ),
        );
      }
      layers.push(
        createTrackPointLayer(
          trackBuffer,
          visible,
          selectedId,
          atMs,
          fadeAtMs,
          appConfig.trackTtlMs,
        ),
      );

      overlay.setProps({ layers });
    };

    frame = requestAnimationFrame(render);
    return () => cancelAnimationFrame(frame);
  }, [overlay, selectedId, zoneList]);

  useEffect(() => {
    overlay.setProps({
      onClick: (info: PickingInfo) => {
        const slot = info.index >= 0 ? visibleRef.current[info.index] : undefined;
        onSelect(slot === undefined ? null : trackBuffer.idAt(slot));
      },
      getCursor: ({ isHovering, isDragging }) =>
        isDragging ? 'grabbing' : isHovering ? 'pointer' : 'grab',
    });
  }, [overlay, onSelect]);

  return null;
}

export function MapView({ selectedId, onSelect }: MapViewProps) {
  const mapRef = useRef<MapRef | null>(null);
  const [mapReady, setMapReady] = useState(false);
  const fittedRef = useRef(false);

  const zones = useTrackingStore((state) => state.zones);
  const zoneList = useMemo(() => Array.from(zones.values()), [zones]);
  const trackCount = useTrackingStore((state) => state.trackCount);

  // The gateway serves both Aire (France) and Auburn (USA) datasets from the
  // same fixed URL, so the initial view from .env cannot match both. Fit once
  // to the first camera zones, or to the first tracks when the config has no
  // polygon. User interaction after that is never overridden.
  useEffect(() => {
    if (!appConfig.mapAutofit || fittedRef.current || !mapReady) {
      return;
    }
    const map = mapRef.current;
    if (!map) {
      return;
    }

    const bounds = zonesBounds(zoneList) ?? trackBounds();
    if (!bounds) {
      return;
    }

    fittedRef.current = true;
    const [[minLon, minLat], [maxLon, maxLat]] = bounds;
    if (maxLon - minLon < 1e-6 && maxLat - minLat < 1e-6) {
      map.jumpTo({ center: [(minLon + maxLon) / 2, (minLat + maxLat) / 2], zoom: 17 });
      return;
    }
    // Zoom out around the bounds centre (VITE_MAP_FIT_EXPAND, default 2) so
    // the drifting emission plume stays visible instead of filling the view.
    const expand = Math.max(1, appConfig.mapFitExpand);
    const centerLon = (minLon + maxLon) / 2;
    const centerLat = (minLat + maxLat) / 2;
    const halfLon = ((maxLon - minLon) / 2) * expand;
    const halfLat = ((maxLat - minLat) / 2) * expand;
    map.fitBounds(
      [
        [centerLon - halfLon, centerLat - halfLat],
        [centerLon + halfLon, centerLat + halfLat],
      ],
      { padding: 80, maxZoom: 18, duration: 0 },
    );
  }, [mapReady, zoneList, trackCount]);

  return (
    <div className="map-canvas">
      <Map
        ref={mapRef}
        initialViewState={appConfig.initialView}
        mapStyle={appConfig.mapStyle}
        attributionControl={{ compact: true }}
        style={{ width: '100%', height: '100%' }}
        onLoad={() => setMapReady(true)}
      >
        <DeckOverlay selectedId={selectedId} onSelect={onSelect} />
        <NavigationControl position="bottom-right" visualizePitch />
      </Map>
    </div>
  );
}
