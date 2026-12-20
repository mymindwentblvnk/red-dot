import { describe, expect, it } from 'vitest';
import { checkSegment, nextPath, nextTarget } from '../lib/server/validate';
import {
  BEAT_MS, DOT_R, LEGS, LEG_MS, MAX_GAP_MS, MAX_SAMPLES, MAX_STEP, SAMPLE_MS,
  dotAt, driftAmplitude, type Sample, type Vec,
} from '../lib/shared/protocol';

/**
 * Samples of one heartbeat exactly as the client takes them: every
 * SAMPLE_MS the dot is where dotAt() puts it, and the finger is wherever
 * `finger` says.
 */
function beat(
  from: Vec,
  path: Vec[],
  ms = BEAT_MS + 200,
  finger: (dot: Vec, t: number) => Vec = (d) => [d[0] + (Math.random() - 0.5) * 0.01, d[1] + (Math.random() - 0.5) * 0.01],
): Sample[] {
  const out: Sample[] = [];
  for (let t = 0; t < ms; t += SAMPLE_MS) {
    const d = dotAt(from, path, t);
    const f = finger(d, t);
    out.push([t, f[0], f[1], d[0], d[1]]);
  }
  return out;
}

const PATH: Vec[] = [[0.2, 0], [0.2, 0.2], [-0.05, 0.15]];

describe('checkSegment', () => {
  it('accepts a finger that follows the dot over all legs', () => {
    expect(checkSegment(beat([0, 0], PATH), [0, 0], PATH, BEAT_MS + 200, false)).toMatchObject({ ok: true });
  });

  it('accepts the samples of the longest allowed gap', () => {
    const s = beat([0, 0], PATH, MAX_GAP_MS);
    expect(s.length).toBeLessThanOrEqual(MAX_SAMPLES);
    expect(checkSegment(s, [0, 0], PATH, MAX_GAP_MS, false).ok).toBe(true);
  });

  it('accepts samples taken while waiting for the heartbeat (negative time, dot at the start)', () => {
    const waiting: Sample[] = [[-300, 0.001, 0, 0, 0], [-200, 0, 0.001, 0, 0]];
    expect(checkSegment([...waiting, ...beat([0, 0], PATH)], [0, 0], PATH, BEAT_MS + 500, false).ok).toBe(true);
  });

  it('rejects a finger that stays put while the dot moves away (weight on the screen)', () => {
    const s = beat([0, 0], PATH, BEAT_MS + 200, () => [0, 0]);
    expect(checkSegment(s, [0, 0], PATH, BEAT_MS + 200, false).ok).toBe(false);
  });

  it('rejects a finger that stops following in a later leg, even while it stays on the dot', () => {
    // follows leg 1, then stays at the end of leg 1 for legs 2 and 3
    const p: Vec[] = [[0.2, 0], [0.2, 0.12], [0.2, 0.22]];
    const s = beat([0, 0], p, BEAT_MS + 200, (d, t) => (t < LEG_MS ? d : [0.2, 0]));
    expect(checkSegment(s, [0, 0], p, BEAT_MS + 200, false)).toEqual({ ok: false, reason: 'finger-did-not-follow' });
  });

  it('rejects a dot that was not where the server put it', () => {
    const s = beat([0, 0], PATH);
    expect(checkSegment(s, [0, 0], [[-0.2, 0], PATH[1], PATH[2]], BEAT_MS + 200, false)).toEqual({
      ok: false,
      reason: 'dot-off-path',
    });
  });

  it('rejects a dot that never finished its glide', () => {
    // the client claims the dot stopped halfway along leg 1
    const s = beat([0, 0], PATH).map(([t, fx, fy, dx, dy]) =>
      t < LEG_MS ? ([t, Math.min(fx, 0.1), fy, Math.min(dx, 0.1), dy] as Sample) : ([t, fx, fy, dx, dy] as Sample),
    );
    expect(checkSegment(s, [0, 0], PATH, BEAT_MS + 200, false)).toEqual({ ok: false, reason: 'dot-did-not-arrive' });
  });

  it('rejects too few samples for the time that passed', () => {
    const s = beat([0, 0], PATH).filter((_, i) => i % 10 === 0);
    expect(checkSegment(s, [0, 0], PATH, BEAT_MS + 200, false)).toEqual({ ok: false, reason: 'too-few-samples' });
  });

  it('rejects malformed samples', () => {
    expect(checkSegment('nope', [0, 0], PATH, 0, true).ok).toBe(false);
    expect(checkSegment([[0, 0, 0, 0]], [0, 0], PATH, 0, true).ok).toBe(false);
    expect(checkSegment([[0, NaN, 0, 0, 0]], [0, 0], PATH, 0, true).ok).toBe(false);
    expect(checkSegment([[500, 0, 0, 0, 0], [100, 0, 0, 0, 0]], [0, 0], PATH, 0, true).ok).toBe(false); // time goes back
    expect(checkSegment(Array(MAX_SAMPLES + 1).fill([0, 0, 0, 0, 0]), [0, 0], PATH, 0, true).ok).toBe(false);
    expect(checkSegment([], [0, 0], [[0, 0]], 0, true).ok).toBe(false); // wrong path length
  });

  it('rejects a finger outside the dot', () => {
    const s = beat([0, 0], PATH, 1000, (d) => [d[0] + DOT_R * 1.5, d[1]]);
    expect(checkSegment(s, [0, 0], PATH, 1000, true)).toEqual({ ok: false, reason: 'finger-off-dot' });
  });

  it('accepts a short final heartbeat without the follow checks', () => {
    expect(checkSegment(beat([0, 0], PATH, 2000), [0, 0], PATH, 2000, true).ok).toBe(true);
  });
});

describe('dotAt', () => {
  it('glides each leg and rests at its end', () => {
    expect(dotAt([0, 0], PATH, -100)).toEqual([0, 0]);
    expect(dotAt([0, 0], PATH, LEG_MS - 1)).toEqual(PATH[0]);
    expect(dotAt([0, 0], PATH, 2 * LEG_MS - 1)).toEqual(PATH[1]);
    const end = dotAt([0, 0], PATH, BEAT_MS + 5000);
    expect(end[0]).toBeCloseTo(PATH[2][0]);
    expect(end[1]).toBeCloseTo(PATH[2][1]);
  });
});

describe('nextTarget / nextPath', () => {
  it('stays in the centre before the drift starts', () => {
    expect(nextPath([0, 0], 1000, driftAmplitude, MAX_STEP, Math.random)).toEqual([[0, 0], [0, 0], [0, 0]]);
  });

  it('builds LEGS targets that respect amplitude and step size', () => {
    let from: Vec = [0, 0];
    for (let i = 0; i < 200; i++) {
      const elapsed = 20_000 + i * BEAT_MS;
      const path = nextPath(from, elapsed, driftAmplitude, MAX_STEP, Math.random);
      expect(path).toHaveLength(LEGS);
      path.forEach((p, leg) => {
        const prev = leg === 0 ? from : path[leg - 1];
        expect(Math.hypot(p[0], p[1])).toBeLessThanOrEqual(driftAmplitude(elapsed + leg * LEG_MS) + 1e-3);
        expect(Math.hypot(p[0] - prev[0], p[1] - prev[1])).toBeLessThanOrEqual(MAX_STEP + 1e-3);
      });
      from = path[LEGS - 1];
    }
  });

  it('eventually drifts further than a fixed finger can cover', () => {
    expect(driftAmplitude(150_000)).toBeGreaterThan(DOT_R * 1.2);
    expect(nextTarget([0, 0], 0, MAX_STEP, Math.random)).toEqual([0, 0]);
  });
});
