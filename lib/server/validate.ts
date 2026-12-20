import {
  DOT_R, GLIDE_MS, LEGS, LEG_MS, MAX_GAP_MS, MAX_SAMPLES, ON_DOT_TOLERANCE, SAMPLE_MS,
  type Sample, type Vec, dist, distToSegment, legAt,
} from '../shared/protocol';

export type SegmentResult = { ok: true; n: number } | { ok: false; reason: string };

const ON_PATH = 0.02; // how far the reported dot may sit from its true path (U)
const ARRIVED = 0.04; // how close the dot must be to a leg's end once its glide is over (U)

/**
 * Checks the finger samples of one heartbeat. In that time the dot glides
 * along LEGS legs: from `from` to path[0], then to path[1], and so on. A
 * human finger has to sit on the dot and follow each leg. A weight or a
 * fixed stylus on the screen cannot, because the dot drifts further than
 * its own radius.
 *
 * `final` marks the last, partial heartbeat of a run: its legs may not be
 * complete, so only the on-dot and on-path checks apply.
 */
export function checkSegment(raw: unknown, from: Vec, path: Vec[], gapMs: number, final: boolean): SegmentResult {
  if (!Array.isArray(raw) || raw.length > MAX_SAMPLES) return { ok: false, reason: 'samples' };
  if (path.length !== LEGS) return { ok: false, reason: 'path' };
  const samples: Sample[] = [];
  for (const s of raw) {
    if (!Array.isArray(s) || s.length !== 5) return { ok: false, reason: 'samples' };
    if (!s.every((v) => typeof v === 'number' && Number.isFinite(v))) return { ok: false, reason: 'samples' };
    if (Math.abs(s[0]) > MAX_GAP_MS * 2 || s.slice(1).some((v: number) => Math.abs(v) > 3)) {
      return { ok: false, reason: 'samples' };
    }
    if (samples.length && s[0] < samples[samples.length - 1][0]) return { ok: false, reason: 'samples' };
    samples.push(s as Sample);
  }

  // enough samples for the time that passed (generous: a quarter of the nominal rate)
  if (samples.length < Math.floor(gapMs / (SAMPLE_MS * 4))) return { ok: false, reason: 'too-few-samples' };

  const legs: Sample[][] = Array.from({ length: LEGS }, () => []);
  for (const s of samples) {
    const [t, fx, fy, dx, dy] = s;
    const leg = legAt(t);
    const a = leg === 0 ? from : path[leg - 1];
    if (distToSegment([dx, dy], a, path[leg]) > ON_PATH) return { ok: false, reason: 'dot-off-path' };
    if (dist([fx, fy], [dx, dy]) > DOT_R * ON_DOT_TOLERANCE) return { ok: false, reason: 'finger-off-dot' };
    legs[leg].push(s);
  }
  if (final) return { ok: true, n: samples.length };

  // the finger has to follow every leg the dot glided along
  for (let leg = 0; leg < LEGS; leg++) {
    const a = leg === 0 ? from : path[leg - 1];
    const b = path[leg];
    const move = dist(a, b);
    const ls = legs[leg];
    if (move < 0.08 || ls.length < 3) continue;
    const first = ls[0];
    const last = ls[ls.length - 1];
    if (last[0] >= leg * LEG_MS + GLIDE_MS + 200 && dist([last[3], last[4]], b) > ARRIVED) {
      return { ok: false, reason: 'dot-did-not-arrive' };
    }
    const dir: Vec = [(b[0] - a[0]) / move, (b[1] - a[1]) / move];
    const dotProj = (last[3] - first[3]) * dir[0] + (last[4] - first[4]) * dir[1];
    const fingerProj = (last[1] - first[1]) * dir[0] + (last[2] - first[2]) * dir[1];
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

/** The next heartbeat's path: LEGS targets, each chosen for the run time it will be reached at. */
export function nextPath(from: Vec, elapsedMs: number, amplitude: (ms: number) => number, maxStep: number, rnd: () => number): Vec[] {
  const path: Vec[] = [];
  let p = from;
  for (let leg = 0; leg < LEGS; leg++) {
    p = nextTarget(p, amplitude(elapsedMs + leg * LEG_MS), maxStep, rnd);
    path.push(p);
  }
  return path;
}

const round = (p: Vec): Vec => [Math.round(p[0] * 1e4) / 1e4, Math.round(p[1] * 1e4) / 1e4];
