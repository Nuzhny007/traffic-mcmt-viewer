import type { TrackUpdate, TrackView, Vec2 } from '../types/tracking';

/** Per-camera projection of a global track, as materialized for the UI. */
export interface LiveTrackView {
  cameraId: number;
  position: Vec2;
  velocity: Vec2;
  /** Speed in km/h. Uses `speed_kmh` when provided, otherwise |velocity|. */
  speedKmh: number;
  trail: Vec2[];
  /** Monotonic time (ms, `nowMs()`) when this camera last reported the object. */
  lastSeen: number;
}

/** Materialized view of one track; used by the details card and tests. */
export interface LiveTrack {
  id: number;
  cameraId: number;
  className: string;
  position: Vec2;
  velocity: Vec2;
  /** Speed in km/h. Uses `speed_kmh` when provided, otherwise |velocity|. */
  speedKmh: number;
  trail: Vec2[];
  /** Per-camera projections; one entry per camera that reported the track. */
  views: LiveTrackView[];
  /**
   * Monotonic time (ms, `nowMs()`) when the last update was applied. Used for
   * TTL, dead reckoning and the stale-track fade, so it must never be wall time.
   */
  lastSeen: number;
}

/** Maximum points kept per trail; older points are dropped from the front. */
export const MAX_TRAIL_POINTS = 40;

/** Floats per trail row in the flat SoA storage (lon/lat pairs). */
const TRAIL_STRIDE = MAX_TRAIL_POINTS * 2;
/** Squared distance in degrees (~0.1 m) below which a point is not appended. */
const TRAIL_EPSILON_SQ = 1e-12;
const INITIAL_CAPACITY = 64;

type NumericArray =
  | Float32Array
  | Float64Array
  | Uint8Array
  | Uint32Array
  | Int32Array;

function grow<N extends NumericArray>(old: N, length: number): N {
  const next = new (old.constructor as new (size: number) => N)(length);
  next.set(old);
  return next;
}

/** One camera's column of per-slot projections. */
interface ViewColumn {
  readonly cameraId: number;
  readonly lon: Float64Array;
  readonly lat: Float64Array;
  readonly vx: Float32Array;
  readonly vy: Float32Array;
  readonly speed: Float32Array;
  readonly lastSeen: Float64Array;
  /** 1 when this camera currently sees the slot; 0 otherwise. */
  readonly present: Uint8Array;
  readonly trail: Float64Array;
  readonly trailLen: Uint8Array;
}

function trailBase(slot: number): number {
  return slot * TRAIL_STRIDE;
}

/**
 * Appends `[lon, lat]` to the trail row, dropping the oldest point when full.
 * The head is not duplicated: a point closer than ~0.1 m is ignored.
 */
function appendTrail(
  trail: Float64Array,
  lengths: Uint8Array,
  slot: number,
  lon: number,
  lat: number,
): void {
  const base = trailBase(slot);
  let length = lengths[slot];
  if (length > 0) {
    const last = base + (length - 1) * 2;
    const dx = trail[last] - lon;
    const dy = trail[last + 1] - lat;
    if (dx * dx + dy * dy < TRAIL_EPSILON_SQ) {
      return;
    }
  }
  if (length >= MAX_TRAIL_POINTS) {
    trail.copyWithin(base, base + 2, base + TRAIL_STRIDE);
    length = MAX_TRAIL_POINTS - 1;
  }
  trail[base + length * 2] = lon;
  trail[base + length * 2 + 1] = lat;
  lengths[slot] = length + 1;
}

/** Replaces a trail row with the last `MAX_TRAIL_POINTS` server points. */
function replaceTrail(
  trail: Float64Array,
  lengths: Uint8Array,
  slot: number,
  points: readonly Vec2[],
): void {
  const count = Math.min(points.length, MAX_TRAIL_POINTS);
  const base = trailBase(slot);
  const offset = points.length - count;
  for (let i = 0; i < count; i += 1) {
    const point = points[offset + i]!;
    trail[base + i * 2] = point[0];
    trail[base + i * 2 + 1] = point[1];
  }
  lengths[slot] = count;
}

/**
 * Mutable, React-free store for high-frequency track data.
 *
 * Storage is structure-of-arrays: scalar fields live in typed arrays indexed by
 * a dense slot, trails are packed rows in one flat Float64Array, and per-camera
 * views are columns keyed by camera id. Nothing is allocated per WebSocket
 * message or per rendered frame: `apply` writes into preallocated columns and
 * the deck.gl layers read the columns through the `*At` accessors.
 *
 * `version` lets the overlay skip rebuilding layers when nothing changed, so
 * messages never trigger React renders.
 */
export class TrackBuffer {
  private capacity = INITIAL_CAPACITY;
  private count = 0;

  private readonly indexById = new Map<number, number>();
  private readonly classNames: string[] = [];
  private readonly classCodes = new Map<string, number>();

  private ids = new Float64Array(INITIAL_CAPACITY);
  private lon = new Float64Array(INITIAL_CAPACITY);
  private lat = new Float64Array(INITIAL_CAPACITY);
  private vx = new Float32Array(INITIAL_CAPACITY);
  private vy = new Float32Array(INITIAL_CAPACITY);
  private speed = new Float32Array(INITIAL_CAPACITY);
  private classCode = new Uint8Array(INITIAL_CAPACITY);
  private cameraId = new Int32Array(INITIAL_CAPACITY);
  private lastSeen = new Float64Array(INITIAL_CAPACITY);
  private trail = new Float64Array(INITIAL_CAPACITY * TRAIL_STRIDE);
  private trailLen = new Uint8Array(INITIAL_CAPACITY);

  private readonly columns: ViewColumn[] = [];
  private readonly columnByCamera = new Map<number, number>();

  private revision = 0;
  private latest = 0;

  get size(): number {
    return this.count;
  }

  /** Monotonic time of the most recent applied update; 0 when empty. */
  get latestUpdateAt(): number {
    return this.latest;
  }

  /** Increments on every data change; cheap change detector for the renderer. */
  get version(): number {
    return this.revision;
  }

  // ---------------------------------------------------------------------------
  // Slot readers (slot is in [0, size); no allocation)
  // ---------------------------------------------------------------------------

  idAt(slot: number): number {
    return this.ids[slot]!;
  }

  lonAt(slot: number): number {
    return this.lon[slot]!;
  }

  latAt(slot: number): number {
    return this.lat[slot]!;
  }

  vxAt(slot: number): number {
    return this.vx[slot]!;
  }

  vyAt(slot: number): number {
    return this.vy[slot]!;
  }

  speedAt(slot: number): number {
    return this.speed[slot]!;
  }

  /** Interned class name; the returned string is shared, not a per-call copy. */
  classAt(slot: number): string {
    return this.classNames[this.classCode[slot]!] ?? 'unknown';
  }

  cameraAt(slot: number): number {
    return this.cameraId[slot]!;
  }

  lastSeenAt(slot: number): number {
    return this.lastSeen[slot]!;
  }

  trailLengthAt(slot: number): number {
    return this.trailLen[slot]!;
  }

  trailLonAt(slot: number, point: number): number {
    return this.trail[trailBase(slot) + point * 2]!;
  }

  trailLatAt(slot: number, point: number): number {
    return this.trail[trailBase(slot) + point * 2 + 1]!;
  }

  /**
   * Copies the trail of `slot` into `out` starting at `offset`, writing
   * `[x, y]` pairs with `stride` floats between points. Returns point count.
   */
  writeTrail(slot: number, out: Float64Array, offset: number, stride = 2): number {
    const length = this.trailLen[slot]!;
    const base = trailBase(slot);
    for (let i = 0; i < length; i += 1) {
      const target = offset + i * stride;
      out[target] = this.trail[base + i * 2]!;
      out[target + 1] = this.trail[base + i * 2 + 1]!;
    }
    return length;
  }

  // ---------------------------------------------------------------------------
  // Camera view readers (column index is stable while the camera exists)
  // ---------------------------------------------------------------------------

  /** Column index for `cameraId`, or -1 when that camera has no views yet. */
  viewColumn(cameraId: number): number {
    return this.columnByCamera.get(cameraId) ?? -1;
  }

  viewCameraId(column: number): number {
    return this.columns[column]!.cameraId;
  }

  hasView(slot: number, column: number): boolean {
    return this.columns[column]!.present[slot] === 1;
  }

  viewLonAt(slot: number, column: number): number {
    return this.columns[column]!.lon[slot]!;
  }

  viewLatAt(slot: number, column: number): number {
    return this.columns[column]!.lat[slot]!;
  }

  viewVxAt(slot: number, column: number): number {
    return this.columns[column]!.vx[slot]!;
  }

  viewVyAt(slot: number, column: number): number {
    return this.columns[column]!.vy[slot]!;
  }

  viewSpeedAt(slot: number, column: number): number {
    return this.columns[column]!.speed[slot]!;
  }

  viewLastSeenAt(slot: number, column: number): number {
    return this.columns[column]!.lastSeen[slot]!;
  }

  viewTrailLengthAt(slot: number, column: number): number {
    return this.columns[column]!.trailLen[slot]!;
  }

  /** Same contract as `writeTrail`, for one camera projection. */
  writeViewTrail(
    slot: number,
    column: number,
    out: Float64Array,
    offset: number,
    stride = 2,
  ): number {
    const columnState = this.columns[column]!;
    const length = columnState.trailLen[slot]!;
    const base = trailBase(slot);
    for (let i = 0; i < length; i += 1) {
      const target = offset + i * stride;
      out[target] = columnState.trail[base + i * 2]!;
      out[target + 1] = columnState.trail[base + i * 2 + 1]!;
    }
    return length;
  }

  /** Number of cameras that currently see this slot. */
  viewCountAt(slot: number): number {
    let count = 0;
    for (const column of this.columns) {
      if (column.present[slot] === 1) {
        count += 1;
      }
    }
    return count;
  }

  // ---------------------------------------------------------------------------
  // Materialization (low-frequency UI reads)
  // ---------------------------------------------------------------------------

  get(id: number): LiveTrack | undefined {
    const slot = this.indexById.get(id);
    return slot === undefined ? undefined : this.materialize(slot);
  }

  private materialize(slot: number): LiveTrack {
    const views: LiveTrackView[] = [];
    for (const column of this.columns) {
      if (column.present[slot] !== 1) {
        continue;
      }
      const trail: Vec2[] = [];
      const length = column.trailLen[slot]!;
      const base = trailBase(slot);
      for (let i = 0; i < length; i += 1) {
        trail.push([column.trail[base + i * 2]!, column.trail[base + i * 2 + 1]!]);
      }
      views.push({
        cameraId: column.cameraId,
        position: [column.lon[slot]!, column.lat[slot]!],
        velocity: [column.vx[slot]!, column.vy[slot]!],
        speedKmh: column.speed[slot]!,
        trail,
        lastSeen: column.lastSeen[slot]!,
      });
    }

    const trail: Vec2[] = [];
    const length = this.trailLen[slot]!;
    const base = trailBase(slot);
    for (let i = 0; i < length; i += 1) {
      trail.push([this.trail[base + i * 2]!, this.trail[base + i * 2 + 1]!]);
    }

    return {
      id: this.ids[slot]!,
      cameraId: this.cameraId[slot]!,
      className: this.classAt(slot),
      position: [this.lon[slot]!, this.lat[slot]!],
      velocity: [this.vx[slot]!, this.vy[slot]!],
      speedKmh: this.speed[slot]!,
      trail,
      views,
      lastSeen: this.lastSeen[slot]!,
    };
  }

  // ---------------------------------------------------------------------------
  // Writes
  // ---------------------------------------------------------------------------

  apply(
    updates: readonly TrackUpdate[],
    mode: 'delta' | 'snapshot',
    now: number,
  ): void {
    if (mode === 'snapshot') {
      this.resetSlots();
    }

    if (updates.length > 0) {
      this.latest = Math.max(this.latest, now);
    }

    for (const update of updates) {
      const existing = this.indexById.get(update.global_id);
      const slot =
        existing === undefined ? this.allocateSlot(update.global_id, now) : existing;
      this.applyUpdate(slot, existing !== undefined, update, now);
    }

    if (updates.length > 0 || mode === 'snapshot') {
      this.bump();
    }
  }

  private allocateSlot(id: number, now: number): number {
    if (this.count === this.capacity) {
      this.ensureCapacity(this.count + 1);
    }
    const slot = this.count;
    this.count += 1;

    this.ids[slot] = id;
    this.indexById.set(id, slot);
    this.lon[slot] = 0;
    this.lat[slot] = 0;
    this.vx[slot] = 0;
    this.vy[slot] = 0;
    this.speed[slot] = 0;
    this.classCode[slot] = 0;
    this.cameraId[slot] = 0;
    this.lastSeen[slot] = now;
    this.trailLen[slot] = 0;
    // Slots are reused after swap-removal; clear camera visibility from the
    // previous occupant so a delta that only mentions one camera cannot leak
    // another camera's stale projection into this track.
    for (const column of this.columns) {
      column.present[slot] = 0;
      column.trailLen[slot] = 0;
    }
    return slot;
  }

  private applyUpdate(
    slot: number,
    existed: boolean,
    update: TrackUpdate,
    now: number,
  ): void {
    const position = update.position;
    this.lon[slot] = position[0];
    this.lat[slot] = position[1];

    if (update.velocity) {
      this.vx[slot] = update.velocity[0];
      this.vy[slot] = update.velocity[1];
    } else if (!existed) {
      this.vx[slot] = 0;
      this.vy[slot] = 0;
    }

    if (update.speed_kmh !== undefined) {
      this.speed[slot] = update.speed_kmh;
    } else if (update.velocity) {
      this.speed[slot] = Math.hypot(update.velocity[0], update.velocity[1]) * 3.6;
    } else if (!existed) {
      this.speed[slot] = 0;
    }

    this.classCode[slot] = this.internClass(update.class);
    this.cameraId[slot] = update.camera_id;
    this.lastSeen[slot] = now;

    if (update.trail && update.trail.length > 0) {
      replaceTrail(this.trail, this.trailLen, slot, update.trail);
    } else if (existed) {
      appendTrail(this.trail, this.trailLen, slot, position[0], position[1]);
    } else {
      replaceTrail(this.trail, this.trailLen, slot, [position]);
    }

    if (update.views && update.views.length > 0) {
      for (const view of update.views) {
        this.applyView(slot, view, now);
      }
    } else {
      this.applyView(
        slot,
        {
          camera_id: update.camera_id,
          position: update.position,
          velocity: update.velocity,
          speed_kmh: update.speed_kmh,
          trail: update.trail,
        },
        now,
      );
    }
  }

  /** Merges one camera projection; absent cameras keep their previous state. */
  private applyView(slot: number, view: TrackView, now: number): void {
    const column = this.ensureColumn(view.camera_id);
    const existed = column.present[slot] === 1;
    const position = view.position;

    column.present[slot] = 1;
    column.lon[slot] = position[0];
    column.lat[slot] = position[1];

    if (view.velocity) {
      column.vx[slot] = view.velocity[0];
      column.vy[slot] = view.velocity[1];
    } else if (!existed) {
      column.vx[slot] = this.vx[slot]!;
      column.vy[slot] = this.vy[slot]!;
    }

    if (view.speed_kmh !== undefined) {
      column.speed[slot] = view.speed_kmh;
    } else if (view.velocity) {
      column.speed[slot] = Math.hypot(view.velocity[0], view.velocity[1]) * 3.6;
    } else if (!existed) {
      column.speed[slot] = this.speed[slot]!;
    }

    column.lastSeen[slot] = now;

    if (view.trail && view.trail.length > 0) {
      replaceTrail(column.trail, column.trailLen, slot, view.trail);
    } else if (existed) {
      appendTrail(column.trail, column.trailLen, slot, position[0], position[1]);
    } else {
      replaceTrail(column.trail, column.trailLen, slot, [position]);
    }
  }

  private internClass(className: string): number {
    const known = this.classCodes.get(className);
    if (known !== undefined) {
      return known;
    }
    // One byte per slot, so cap the intern table at 256 distinct names.
    if (this.classNames.length >= 256) {
      return 0;
    }
    const code = this.classNames.length;
    this.classNames.push(className);
    this.classCodes.set(className, code);
    return code;
  }

  private ensureColumn(cameraId: number): ViewColumn {
    const existing = this.columnByCamera.get(cameraId);
    if (existing !== undefined) {
      return this.columns[existing]!;
    }
    const column: ViewColumn = {
      cameraId,
      lon: new Float64Array(this.capacity),
      lat: new Float64Array(this.capacity),
      vx: new Float32Array(this.capacity),
      vy: new Float32Array(this.capacity),
      speed: new Float32Array(this.capacity),
      lastSeen: new Float64Array(this.capacity),
      present: new Uint8Array(this.capacity),
      trail: new Float64Array(this.capacity * TRAIL_STRIDE),
      trailLen: new Uint8Array(this.capacity),
    };
    this.columnByCamera.set(cameraId, this.columns.length);
    this.columns.push(column);
    return column;
  }

  private ensureCapacity(needed: number): void {
    let next = this.capacity;
    while (next < needed) {
      next *= 2;
    }
    this.ids = grow(this.ids, next);
    this.lon = grow(this.lon, next);
    this.lat = grow(this.lat, next);
    this.vx = grow(this.vx, next);
    this.vy = grow(this.vy, next);
    this.speed = grow(this.speed, next);
    this.classCode = grow(this.classCode, next);
    this.cameraId = grow(this.cameraId, next);
    this.lastSeen = grow(this.lastSeen, next);
    // Trail rows are slot-major, so the prefix keeps its offsets when the
    // capacity (and therefore the total length) changes.
    this.trail = grow(this.trail, next * TRAIL_STRIDE);
    this.trailLen = grow(this.trailLen, next);

    for (let i = 0; i < this.columns.length; i += 1) {
      const column = this.columns[i]!;
      const grown: ViewColumn = {
        cameraId: column.cameraId,
        lon: grow(column.lon, next),
        lat: grow(column.lat, next),
        vx: grow(column.vx, next),
        vy: grow(column.vy, next),
        speed: grow(column.speed, next),
        lastSeen: grow(column.lastSeen, next),
        present: grow(column.present, next),
        trail: grow(column.trail, next * TRAIL_STRIDE),
        trailLen: grow(column.trailLen, next),
      };
      this.columns[i] = grown;
    }

    this.capacity = next;
  }

  // ---------------------------------------------------------------------------
  // Removal / lifecycle
  // ---------------------------------------------------------------------------

  /**
   * Removes tracks reported by the backend (`tracks_remove`).
   * Returns the number of tracks that were actually present.
   */
  remove(ids: readonly number[]): number {
    let removed = 0;
    for (const id of ids) {
      const slot = this.indexById.get(id);
      if (slot !== undefined) {
        this.removeAt(slot);
        removed += 1;
      }
    }
    if (removed > 0) {
      this.bump();
    }
    return removed;
  }

  /** Re-keys a track after the backend reports a ReID merge. */
  mergeIds(oldId: number, newId: number): void {
    if (oldId === newId) {
      return;
    }
    const oldSlot = this.indexById.get(oldId);
    if (oldSlot === undefined) {
      return;
    }

    this.indexById.delete(oldId);
    const existing = this.indexById.get(newId);
    if (existing !== undefined) {
      // The target identity is already live; drop the duplicate source row.
      this.removeAt(oldSlot);
    } else {
      this.ids[oldSlot] = newId;
      this.indexById.set(newId, oldSlot);
    }
    this.bump();
  }

  /** Drops tracks that have not been updated for `ttlMs`. Returns removed count. */
  prune(ttlMs: number, now: number): number {
    let removed = 0;
    for (let slot = this.count - 1; slot >= 0; slot -= 1) {
      if (now - this.lastSeen[slot]! > ttlMs) {
        this.removeAt(slot);
        removed += 1;
      }
    }
    if (removed > 0) {
      this.bump();
    }
    return removed;
  }

  clear(): void {
    this.latest = 0;
    if (this.count === 0) {
      return;
    }
    this.resetSlots();
    this.bump();
  }

  private resetSlots(): void {
    this.count = 0;
    this.indexById.clear();
  }

  /** Swap-removes a slot, keeping slots dense so iteration stays trivial. */
  private removeAt(slot: number): void {
    const last = this.count - 1;
    this.indexById.delete(this.ids[slot]!);

    if (slot !== last) {
      const trailFrom = trailBase(last);
      const trailTo = trailBase(slot);
      this.trail.copyWithin(trailTo, trailFrom, trailFrom + TRAIL_STRIDE);

      this.ids[slot] = this.ids[last]!;
      this.lon[slot] = this.lon[last]!;
      this.lat[slot] = this.lat[last]!;
      this.vx[slot] = this.vx[last]!;
      this.vy[slot] = this.vy[last]!;
      this.speed[slot] = this.speed[last]!;
      this.classCode[slot] = this.classCode[last]!;
      this.cameraId[slot] = this.cameraId[last]!;
      this.lastSeen[slot] = this.lastSeen[last]!;
      this.trailLen[slot] = this.trailLen[last]!;
      this.indexById.set(this.ids[slot]!, slot);

      for (const column of this.columns) {
        column.lon[slot] = column.lon[last]!;
        column.lat[slot] = column.lat[last]!;
        column.vx[slot] = column.vx[last]!;
        column.vy[slot] = column.vy[last]!;
        column.speed[slot] = column.speed[last]!;
        column.lastSeen[slot] = column.lastSeen[last]!;
        column.present[slot] = column.present[last]!;
        column.trailLen[slot] = column.trailLen[last]!;
        column.trail.copyWithin(
          trailTo,
          trailFrom,
          trailFrom + TRAIL_STRIDE,
        );
      }
    }

    this.count = last;
  }

  private bump(): void {
    this.revision += 1;
  }
}
