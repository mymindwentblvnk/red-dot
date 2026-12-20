import { describe, expect, it } from 'vitest';
import { checkSegment, nextTarget } from '../lib/server/validate';
import {
  BEAT_MS, DOT_R, MAX_GAP_MS, MAX_SAMPLES, MAX_STEP, SAMPLE_MS, driftAmplitude, type Sample, type Vec,
} from '../lib/shared/protocol';

/** Samples of a finger that follows the dot from prev to pos, with a little tremor. */
function follow(prev: Vec, pos: Vec, n = 20, jitter = 0.01): Sample[] {
  return Array.from({ length: n }, (_, i) => {
    const p = Math.min(1, i / (n * 0.75));
    const dx = prev[0] + (pos[0] - prev[0]) * p;
    const dy = prev[1] + (pos[1] - prev[1]) * p;
    return [dx + (Math.random() - 0.5) * jitter, dy + (Math.random() - 0.5) * jitter, dx, dy];
  });
}

describe('checkSegment', () => {
  it('accepts a finger that follows the dot', () => {
    expect(checkSegment(follow([0, 0], [0.2, 0.1]), [0, 0], [0.2, 0.1], 2100, false).ok).toBe(true);
  });

  it('accepts a full 5 s heartbeat at the nominal sample rate', () => {
    const n = Math.round(BEAT_MS / SAMPLE_MS);
    expect(checkSegment(follow([0, 0], [0.2, 0.1], n), [0, 0], [0.2, 0.1], BEAT_MS + 300, false).ok).toBe(true);
  });

  it('accepts the samples of the longest allowed gap', () => {
    const n = Math.floor(MAX_GAP_MS / SAMPLE_MS);
    expect(n).toBeLessThanOrEqual(MAX_SAMPLES);
    expect(checkSegment(follow([0, 0], [0.2, 0.1], n), [0, 0], [0.2, 0.1], MAX_GAP_MS, false).ok).toBe(true);
  });

  it('rejects a finger that stays put while the dot moves away (weight on the screen)', () => {
    const s = follow([0, 0], [0.25, 0]).map(([, , dx, dy]) => [0, 0, dx, dy] as Sample);
    const r = checkSegment(s, [0, 0], [0.25, 0], 2100, false);
    expect(r.ok).toBe(false);
  });

  it('rejects a finger that lags far behind but stays inside the dot', () => {
    const s = follow([0, 0], [0.2, 0]).map(([, , dx, dy]) => [0.0, dy, dx, dy] as Sample);
    expect(checkSegment(s, [0, 0], [0.2, 0], 2100, false)).toEqual({ ok: false, reason: 'finger-did-not-follow' });
  });

  it('rejects a dot that was not where the server put it', () => {
    const s = follow([0, 0], [0.2, 0.2]);
    expect(checkSegment(s, [0, 0], [-0.2, 0.2], 2100, false)).toEqual({ ok: false, reason: 'dot-off-path' });
  });

  it('rejects too few samples for the time that passed', () => {
    expect(checkSegment(follow([0, 0], [0, 0], 2), [0, 0], [0, 0], 2100, false)).toEqual({
      ok: false,
      reason: 'too-few-samples',
    });
  });

  it('rejects malformed samples', () => {
    expect(checkSegment('nope', [0, 0], [0, 0], 0, true).ok).toBe(false);
    expect(checkSegment([[0, 0, 0]], [0, 0], [0, 0], 0, true).ok).toBe(false);
    expect(checkSegment([[NaN, 0, 0, 0]], [0, 0], [0, 0], 0, true).ok).toBe(false);
    expect(checkSegment(Array(500).fill([0, 0, 0, 0]), [0, 0], [0, 0], 0, true).ok).toBe(false);
  });

  it('rejects a finger outside the dot', () => {
    const s: Sample[] = Array.from({ length: 10 }, () => [DOT_R * 1.5, 0, 0, 0]);
    expect(checkSegment(s, [0, 0], [0, 0], 1000, true)).toEqual({ ok: false, reason: 'finger-off-dot' });
  });
});

describe('nextTarget', () => {
  it('stays in the centre before the drift starts', () => {
    expect(nextTarget([0, 0], driftAmplitude(5_000), MAX_STEP, Math.random)).toEqual([0, 0]);
  });

  it('respects amplitude and step size', () => {
    let p: Vec = [0, 0];
    for (let i = 0; i < 500; i++) {
      const amp = driftAmplitude(20_000 + i * 2000);
      const n = nextTarget(p, amp, MAX_STEP, Math.random);
      expect(Math.hypot(n[0], n[1])).toBeLessThanOrEqual(amp + 1e-3);
      expect(Math.hypot(n[0] - p[0], n[1] - p[1])).toBeLessThanOrEqual(MAX_STEP + 1e-3);
      p = n;
    }
  });

  it('eventually drifts further than a fixed finger can cover', () => {
    expect(driftAmplitude(150_000)).toBeGreaterThan(DOT_R * 1.2);
  });
});

