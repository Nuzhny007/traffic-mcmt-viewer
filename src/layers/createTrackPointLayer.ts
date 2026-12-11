import { ScatterplotLayer } from '@deck.gl/layers';
import type { Color, Position } from '@deck.gl/core';

import { classColor } from '../domain/classes';
import { deadReckonInto, fadeAlpha } from '../domain/motion';
import type { TrackBuffer } from '../net/trackBuffer';

export function createTrackPointLayer(
  buffer: TrackBuffer,
  /** Slots of the tracks that pass the filter, in buffer order. */
  slots: Uint32Array,
  selectedId: number | null,
  /** Monotonic render time, or null to draw the raw last position. */
  atMs: number | null,
  /** Quantised time for the fade colour; slower than `atMs` on purpose. */
  fadeAtMs: number | null,
  ttlMs: number,
) {
  return new ScatterplotLayer<number>({
    id: 'track-points',
    data: slots,
    // Dead reckoning moves the marker between the 10 Hz updates; the trail head
    // uses the same function, so path and marker never disagree. The accessor
    // writes into deck.gl's preallocated target — no array per track per frame.
    getPosition: (slot, { target }) =>
      deadReckonInto(
        buffer.lonAt(slot),
        buffer.latAt(slot),
        buffer.vxAt(slot),
        buffer.vyAt(slot),
        buffer.lastSeenAt(slot),
        atMs,
        target,
      ) as unknown as Position,
    getRadius: (slot) => (buffer.idAt(slot) === selectedId ? 10 : 5.5),
    radiusUnits: 'pixels',
    radiusMinPixels: 3,
    getFillColor: (slot, { target }) => {
      const [r, g, b, a] = classColor(buffer.classAt(slot));
      const alpha =
        fadeAtMs === null
          ? a
          : a * fadeAlpha(fadeAtMs - buffer.lastSeenAt(slot), ttlMs);
      target[0] = r;
      target[1] = g;
      target[2] = b;
      target[3] = Math.round(alpha);
      return target as unknown as Color;
    },
    stroked: true,
    getLineColor: (slot) =>
      buffer.idAt(slot) === selectedId ? [255, 255, 255, 255] : [8, 12, 20, 230],
    getLineWidth: (slot) => (buffer.idAt(slot) === selectedId ? 2 : 1),
    lineWidthUnits: 'pixels',
    pickable: true,
    updateTriggers: {
      getPosition: [atMs],
      // The fade changes over seconds, so a 4 Hz bucket is enough and saves an
      // attribute upload per frame.
      getFillColor: [fadeAtMs, ttlMs],
      getRadius: [selectedId],
      getLineColor: [selectedId],
      getLineWidth: [selectedId],
    },
  });
}
