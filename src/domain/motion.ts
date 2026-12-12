import type { Vec2 } from '../types/tracking';

/** The part of a live track the motion model needs. */
export interface MotionTrack {
  position: Vec2;
  /** `[vx, vy]` in m/s, east/north. */
  velocity: Vec2;
  /** Monotonic time (ms) of the last received update. */
  lastSeen: number;
}

/**
 * Upper bound on extrapolation. Frames arrive at 10 Hz, so a short window hides
 * the step between updates; extrapolating further would show a car driving
 * through an intersection it never reached.
 */
export const MAX_EXTRAPOLATION_MS = 150;

/** Player delay assumed before the frame period is known (one 10 Hz tick). */
export const DEFAULT_INTERPOLATION_DELAY_MS = 100;
/** Never interpolate over a shorter window: below that a marker barely moves. */
export const MIN_INTERPOLATION_DELAY_MS = 60;
/**
 * Longest delay used for interpolation. A backend that sends sparse updates
 * would otherwise put the whole scene seconds behind the video.
 */
export const MAX_INTERPOLATION_DELAY_MS = 250;

/** Below this speed the direction is noise, so the position is not moved. */
const MIN_SPEED_MPS = 0.1;

const METERS_PER_DEG_LAT = 110_540;
const METERS_PER_DEG_LON_EQUATOR = 111_320;

/**
 * Dead reckoning from the last known position along the last known velocity.
 *
 * `atMs === null` disables the motion model and returns the raw position, which
 * is what the `VITE_MAP_ANIMATE=false` switch does.
 */
export function deadReckon(track: MotionTrack, atMs: number | null): Vec2 {
  const [vx, vy] = track.velocity;
  const target: Vec2 = [track.position[0], track.position[1]];
  deadReckonInto(
    track.position[0],
    track.position[1],
    vx,
    vy,
    track.lastSeen,
    atMs,
    target,
  );
  return target;
}

/**
 * Allocation-free variant used by the deck.gl accessors and the video overlay:
 * writes `[lon, lat]` into `target` and returns it.
 */
export function deadReckonInto(
  lon: number,
  lat: number,
  vx: number,
  vy: number,
  lastSeen: number,
  atMs: number | null,
  target: number[],
): number[] {
  target[0] = lon;
  target[1] = lat;
  if (atMs === null) {
    return target;
  }

  const dt = Math.min(Math.max(atMs - lastSeen, 0), MAX_EXTRAPOLATION_MS) / 1000;
  if (dt <= 0) {
    return target;
  }

  if (!Number.isFinite(vx) || !Number.isFinite(vy) || Math.hypot(vx, vy) < MIN_SPEED_MPS) {
    return target;
  }

  const metersPerDegLon = METERS_PER_DEG_LON_EQUATOR * Math.cos((lat * Math.PI) / 180);
  if (!(metersPerDegLon > 1)) {
    // Near the poles the longitude scale degenerates; keep the last fix.
    return target;
  }

  target[0] = lon + (vx * dt) / metersPerDegLon;
  target[1] = lat + (vy * dt) / METERS_PER_DEG_LAT;
  return target;
}

/**
 * Position between the two most recent stream samples.
 *
 * The stream clock intentionally runs one frame behind the newest update, so
 * `atMs` normally falls inside `[previousAt, at]`: the marker is then a linear
 * interpolation between two real observations instead of a guess along a noisy
 * velocity vector. Past the newest sample the position is extrapolated for at
 * most {@link MAX_EXTRAPOLATION_MS}, which covers a late or missing frame.
 *
 * `atMs === null` (animation disabled) and a missing previous sample both fall
 * back to the raw current position.
 */
export function interpolateInto(
  previousLon: number,
  previousLat: number,
  previousAt: number,
  lon: number,
  lat: number,
  at: number,
  vx: number,
  vy: number,
  atMs: number | null,
  target: number[],
): number[] {
  target[0] = lon;
  target[1] = lat;
  if (atMs === null) {
    return target;
  }

  if (previousAt > 0 && at > previousAt && atMs < at) {
    const fraction = (atMs - previousAt) / (at - previousAt);
    if (fraction <= 0) {
      target[0] = previousLon;
      target[1] = previousLat;
    } else {
      target[0] = previousLon + (lon - previousLon) * fraction;
      target[1] = previousLat + (lat - previousLat) * fraction;
    }
    return target;
  }

  if (atMs <= at) {
    // Between samples but without a usable previous one (first update, clock
    // reset): hold the newest fix instead of guessing where the old one was.
    return target;
  }

  return deadReckonInto(lon, lat, vx, vy, at, atMs, target);
}

/** True when `head` is far enough from `tail` to be worth appending. */
function isDistinct(tail: Vec2 | undefined, head: Vec2): boolean {
  if (!tail) {
    return true;
  }
  const dx = tail[0] - head[0];
  const dy = tail[1] - head[1];
  // ~1 cm: below that the extra vertex only costs an attribute slot.
  return dx * dx + dy * dy > 1e-12;
}

/**
 * Trail plus the extrapolated head, so the path ends exactly at the animated
 * marker instead of lagging one frame behind it.
 */
export function trailWithHead(trail: Vec2[], head: Vec2): Vec2[] {
  if (!isDistinct(trail[trail.length - 1], head)) {
    return trail;
  }
  return [...trail, head];
}

/**
 * Opacity multiplier for a track that has not been updated for `ageMs`.
 *
 * The gateway removes a track after `feed.track_ttl_s` (1 s in the Aire demo
 * config, 3 s by default), the client TTL is 8 s; fading over the local TTL
 * keeps a dropped track visible long enough to notice instead of blinking out.
 * The demo video overlay shortens the TTL to match the feed, see `VideoPanel`.
 */
export function fadeAlpha(ageMs: number, ttlMs: number): number {
  if (!(ttlMs > 0) || ageMs <= 0) {
    return 1;
  }
  const fadeStart = Math.min(2_000, ttlMs * 0.25);
  if (ageMs <= fadeStart) {
    return 1;
  }
  const span = Math.max(1, ttlMs - fadeStart);
  return Math.max(0, Math.min(1, 1 - (ageMs - fadeStart) / span));
}
