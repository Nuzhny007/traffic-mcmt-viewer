import { PathLayer } from '@deck.gl/layers';
import type { Color } from '@deck.gl/core';

import { classColor } from '../domain/classes';
import { deadReckonInto, fadeAlpha } from '../domain/motion';
import { MAX_TRAIL_POINTS, type TrackBuffer } from '../net/trackBuffer';

/** Trail plus the extrapolated head. */
const MAX_PATH_POINTS = MAX_TRAIL_POINTS + 1;
/** Same dedupe threshold as the buffer: ~1 cm in degrees. */
const HEAD_EPSILON_SQ = 1e-12;

/**
 * Flat XYZ positions for every visible path, reused between rebuilds. PathLayer
 * reads these through subarray views, so building a frame allocates nothing but
 * the small layer object.
 */
let positions = new Float64Array(0);
let starts = new Uint32Array(0);
let builtSlots: Uint32Array | null = null;
let builtAtMs: number | null | undefined = undefined;

function ensureScratch(pointCount: number, pathCount: number): void {
  const needed = pointCount * 3;
  if (positions.length < needed) {
    let size = Math.max(1024, positions.length * 2);
    while (size < needed) {
      size *= 2;
    }
    positions = new Float64Array(size);
  }
  if (starts.length < pathCount + 1) {
    starts = new Uint32Array(pathCount + 1);
  }
}

function rebuildPaths(
  buffer: TrackBuffer,
  slots: Uint32Array,
  atMs: number | null,
): void {
  const pathCount = slots.length;
  ensureScratch(pathCount * MAX_PATH_POINTS, pathCount);

  const head: [number, number] = [0, 0];
  let point = 0;
  starts[0] = 0;

  for (let index = 0; index < pathCount; index += 1) {
    const slot = slots[index]!;
    const length = buffer.trailLengthAt(slot);

    for (let i = 0; i < length; i += 1) {
      const target = point * 3;
      positions[target] = buffer.trailLonAt(slot, i);
      positions[target + 1] = buffer.trailLatAt(slot, i);
      positions[target + 2] = 0;
      point += 1;
    }

    deadReckonInto(
      buffer.lonAt(slot),
      buffer.latAt(slot),
      buffer.vxAt(slot),
      buffer.vyAt(slot),
      buffer.lastSeenAt(slot),
      atMs,
      head,
    );

    const last = (point - 1) * 3;
    const distinct =
      length === 0 ||
      (positions[last]! - head[0]) * (positions[last]! - head[0]) +
        (positions[last + 1]! - head[1]) * (positions[last + 1]! - head[1]) >=
        HEAD_EPSILON_SQ;
    if (distinct) {
      const target = point * 3;
      positions[target] = head[0];
      positions[target + 1] = head[1];
      positions[target + 2] = 0;
      point += 1;
    }

    starts[index + 1] = point;
  }
}

export function createTrackPathLayer(
  buffer: TrackBuffer,
  /** Slots of the tracks that pass the filter, in buffer order. */
  slots: Uint32Array,
  /** Monotonic render time, or null to draw the raw last position. */
  atMs: number | null,
  /** Quantised time for the fade colour; slower than `atMs` on purpose. */
  fadeAtMs: number | null,
  ttlMs: number,
) {
  // MapView calls this every animation frame, but PathLayer only re-tessellates
  // when `atMs` or the data changes. Rebuild the scratch on exactly those
  // transitions instead of 60 times per second.
  if (slots !== builtSlots || atMs !== builtAtMs) {
    rebuildPaths(buffer, slots, atMs);
    builtSlots = slots;
    builtAtMs = atMs;
  }

  return new PathLayer<number>({
    id: 'track-trails',
    data: slots,
    // Open paths let deck.gl skip normalization: our positions are already a
    // flat XYZ array, which avoids copying every trail into a nested array.
    _pathType: 'open',
    getPath: (_slot, { index }) => {
      const from = starts[index]! * 3;
      const to = starts[index + 1]! * 3;
      return positions.subarray(from, to);
    },
    getColor: (slot, { target }) => {
      const [r, g, b] = classColor(buffer.classAt(slot));
      const alpha =
        fadeAtMs === null
          ? 170
          : 170 * fadeAlpha(fadeAtMs - buffer.lastSeenAt(slot), ttlMs);
      target[0] = r;
      target[1] = g;
      target[2] = b;
      target[3] = Math.round(alpha);
      return target as unknown as Color;
    },
    getWidth: 2.5,
    widthUnits: 'pixels',
    widthMinPixels: 1.5,
    capRounded: true,
    jointRounded: true,
    pickable: false,
    updateTriggers: {
      getPath: [atMs],
      getColor: [fadeAtMs, ttlMs],
    },
  });
}
