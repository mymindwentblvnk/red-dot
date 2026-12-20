import {
  DOT_R, ON_DOT_TOLERANCE, SAMPLE_MS, MAX_SAMPLES,
  type Sample, type Vec, dist, distToSegment,
} from '../shared/protocol';

export type SegmentResult =
  | { ok: true; n: number }
  | { ok: false; reason: string };

const ON_PATH = 0.02; // how far the reported dot may sit from its true path (U)

/**
 * Checks the finger samples of one segment, the time between two heartbeats.
 * In that time the dot glides from `prev` to `pos`. A human finger has to
 * sit on the dot and follow it. A weight or a fixed stylus on the screen
 * cannot, because the dot drifts further than its own radius.
 */
export function checkSegment(
  raw: unknown,
  prev: Vec,
  pos: Vec,
  segMs: number,
  final: boolean,
): SegmentResult {
  if (!Array.isArray(raw) || raw.length > MAX_SAMPLES) return { ok: false, reason: 'samples' };
  const samples: Sample[] = [];
  for (const s of raw) {
    if (!Array.isArray(s) || s.length !== 4) return { ok: false, reason: 'samples' };
    if (!s.every((v) => typeof v === 'number' && Number.isFinite(v) && Math.abs(v) <= 3)) {
      return { ok: false, reason: 'samples' };
    }
    samples.push(s as Sample);
  }

  // enough samples for the time that passed (generous: a quarter of the nominal rate)
  const needed = Math.floor(segMs / (SAMPLE_MS * 4));
  if (samples.length < needed) return { ok: false, reason: 'too-few-samples' };

  for (const [fx, fy, dx, dy] of samples) {
    const dot: Vec = [dx, dy];
    if (distToSegment(dot, prev, pos) > ON_PATH) return { ok: false, reason: 'dot-off-path' };
    if (dist([fx, fy], dot) > DOT_R * ON_DOT_TOLERANCE) return { ok: false, reason: 'finger-off-dot' };
  }

  // the finger has to follow the dot's glide
  const move = dist(prev, pos);
  if (!final && move >= 0.08 && samples.length >= 3) {
    const first = samples[0];
    const last = samples[samples.length - 1];
    const dir: Vec = [(pos[0] - prev[0]) / move, (pos[1] - prev[1]) / move];
    const dotProj = (last[2] - first[2]) * dir[0] + (last[3] - first[3]) * dir[1];
    const fingerProj = (last[0] - first[0]) * dir[0] + (last[1] - first[1]) * dir[1];
    if (dist([last[2], last[3]], pos) > 0.04) return { ok: false, reason: 'dot-did-not-arrive' };
    if (dotProj >= 0.08 && fingerProj < dotProj * 0.5) return { ok: false, reason: 'finger-did-not-follow' };
  }

  return { ok: true, n: samples.length };
}

/** Picks the dot's next target: random, within the allowed amplitude and step. */
export function nextTarget(from: Vec, amplitude: number, maxStep: number, rnd: () => number): Vec {
  if (amplitude <= 0) return [0, 0];
  for (let i = 0; i < 20; i++) {
    const a = rnd() * Math.PI * 2;
    const r = amplitude * (0.55 + 0.45 * Math.sqrt(rnd()));
    const p: Vec = [Math.cos(a) * r, Math.sin(a) * r];
    if (dist(p, from) <= maxStep && dist(p, from) >= Math.min(0.06, maxStep)) return round(p);
  }
  // fall back to a step towards a random point
  const a = rnd() * Math.PI * 2;
  const p: Vec = [from[0] + Math.cos(a) * maxStep * 0.7, from[1] + Math.sin(a) * maxStep * 0.7];
  const r = Math.hypot(p[0], p[1]);
  return round(r > amplitude ? [(p[0] / r) * amplitude, (p[1] / r) * amplitude] : p);
}

const round = (p: Vec): Vec => [Math.round(p[0] * 1e4) / 1e4, Math.round(p[1] * 1e4) / 1e4];
