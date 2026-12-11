import type { TrackBuffer } from '../net/trackBuffer';
import { ALL_CLASSES, type TrackClass } from './classes';

/** Active track filter, derived from `viewStore`. */
export interface TrackFilter {
  /** Visible classes; never empty (the last one cannot be switched off). */
  classes: readonly TrackClass[];
  /** Visible camera ids; empty means "every camera". */
  cameras: readonly number[];
  /** Hide tracks slower than this; 0 disables the limit. */
  minSpeedKmh: number;
  /** Raw search box contents: `#1042` / `1042` selects by id. */
  query: string;
}

/** The scalar fields the filter needs; a materialized `LiveTrack` fits too. */
export interface FilterableTrack {
  id: number;
  className: string;
  cameraId: number;
  speedKmh: number;
}

/** Parses `#1042` / `1042`; returns null for anything that is not an id. */
export function parseTrackQuery(query: string): number | null {
  const trimmed = query.trim().replace(/^#/, '');
  if (trimmed === '' || !/^\d+$/.test(trimmed)) {
    return null;
  }
  const id = Number(trimmed);
  return Number.isSafeInteger(id) && id > 0 ? id : null;
}

export function matchesFilter(track: FilterableTrack, filter: TrackFilter): boolean {
  if (!filter.classes.includes(track.className as TrackClass)) {
    return false;
  }
  if (filter.cameras.length > 0 && !filter.cameras.includes(track.cameraId)) {
    return false;
  }
  if (filter.minSpeedKmh > 0 && track.speedKmh < filter.minSpeedKmh) {
    return false;
  }
  const id = parseTrackQuery(filter.query);
  if (id !== null && track.id !== id) {
    return false;
  }
  return true;
}

/**
 * Returns the slots of the tracks that pass the filter.
 *
 * Reads the SoA columns directly and allocates only the index array, which is
 * rebuilt when the buffer or the filter changes — never per animation frame.
 */
export function filterTrackIndices(
  buffer: TrackBuffer,
  filter: TrackFilter,
): Uint32Array {
  const total = buffer.size;
  const out = new Uint32Array(total);
  const queryId = parseTrackQuery(filter.query);

  // The default filter keeps everything; skip the predicate entirely.
  if (
    filter.classes.length === ALL_CLASSES.length &&
    filter.cameras.length === 0 &&
    filter.minSpeedKmh <= 0 &&
    queryId === null
  ) {
    for (let slot = 0; slot < total; slot += 1) {
      out[slot] = slot;
    }
    return out;
  }

  let count = 0;
  for (let slot = 0; slot < total; slot += 1) {
    if (!filter.classes.includes(buffer.classAt(slot) as TrackClass)) {
      continue;
    }
    if (
      filter.cameras.length > 0 &&
      !filter.cameras.includes(buffer.cameraAt(slot))
    ) {
      continue;
    }
    if (filter.minSpeedKmh > 0 && buffer.speedAt(slot) < filter.minSpeedKmh) {
      continue;
    }
    if (queryId !== null && buffer.idAt(slot) !== queryId) {
      continue;
    }
    out[count] = slot;
    count += 1;
  }

  return count === total ? out : out.subarray(0, count);
}
