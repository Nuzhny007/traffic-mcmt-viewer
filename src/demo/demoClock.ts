/**
 * Bridge between the WS feed and the demo video players.
 *
 * The gateway paces the replay by protocol timestamps, so the video position
 * that matches the data on screen is `(playback time - epoch) / 1000`. The
 * playback time itself comes from `TrackBuffer.playbackAt()`, which runs one
 * stream frame behind the newest update so the map marker and the video overlay
 * can interpolate between two real observations. Every camera of a scene shares
 * the epoch, so synchronised clips stay in step with each other.
 */
let active = false;
let epochMs = 0;

export function setDemoClockActive(value: boolean, epoch = 0): void {
  active = value;
  epochMs = epoch;
}

/**
 * Video position (seconds) matching the data drawn right now, or `null` while
 * no timestamped update has been observed yet.
 *
 * Clamped to the clip start: playback runs one stream frame behind the newest
 * update, so at scene start it briefly sits before the epoch, and assigning a
 * negative `currentTime` would throw instead of seeking.
 */
export function expectedVideoTime(dataMs: number | null): number | null {
  if (!active || dataMs === null) {
    return null;
  }
  return Math.max(0, (dataMs - epochMs) / 1000);
}
