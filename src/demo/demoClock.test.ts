import { afterEach, describe, expect, it } from 'vitest';

import { expectedVideoTime, setDemoClockActive } from './demoClock';

afterEach(() => {
  setDemoClockActive(false);
});

describe('expectedVideoTime', () => {
  it('returns null while the demo clock is inactive', () => {
    expect(expectedVideoTime(1_000)).toBeNull();
  });

  it('maps stream time to video seconds relative to the scene epoch', () => {
    setDemoClockActive(true, 30_000);

    expect(expectedVideoTime(30_000)).toBe(0);
    expect(expectedVideoTime(31_250)).toBeCloseTo(1.25, 9);
  });

  it('clamps playback before the scene epoch to the clip start', () => {
    setDemoClockActive(true, 30_000);

    // The playback clock runs one frame behind, so the first frame is briefly
    // before the epoch and must not produce a negative seek target.
    expect(expectedVideoTime(29_900)).toBe(0);
    expect(expectedVideoTime(29_000)).toBe(0);
  });

  it('returns null until the feed reports a timestamped frame', () => {
    setDemoClockActive(true, 0);

    expect(expectedVideoTime(null)).toBeNull();
  });
});
