import {
  DOT_R, ON_DOT_TOLERANCE, SAMPLE_MS, MAX_SAMPLES,
  type Sample, type Vec, dist, distToSegment,
} from '../shared/protocol';
import type { RunStats } from './token';

export type SegmentResult =
  | { ok: true; n: number; frozen: number; gliding: number; offsetStd: number }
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

  // Signals for the later cheat review (they do not reject a run):
  // frozen:    the dot glided between two samples but the finger did not move at all
  // offsetStd: spread of the finger around the dot centre; a human never tracks perfectly
  let frozen = 0;
  let gliding = 0;
  let sx = 0, sy = 0, sxx = 0, syy = 0;
  for (let i = 0; i < samples.length; i++) {
    const [fx, fy, dx, dy] = samples[i];
    const dot: Vec = [dx, dy];
    if (distToSegment(dot, prev, pos) > ON_PATH) return { ok: false, reason: 'dot-off-path' };
    if (dist([fx, fy], dot) > DOT_R * ON_DOT_TOLERANCE) return { ok: false, reason: 'finger-off-dot' };
    const ox = fx - dx, oy = fy - dy;
    sx += ox; sy += oy; sxx += ox * ox; syy += oy * oy;
    if (i > 0) {
      const [pfx, pfy, pdx, pdy] = samples[i - 1];
      if (dist([dx, dy], [pdx, pdy]) > 0.002) {
        gliding++;
        if (fx === pfx && fy === pfy) frozen++;
      }
    }
  }
  const n = samples.length || 1;
  const offsetStd = Math.sqrt(Math.max(0, sxx / n - (sx / n) ** 2) + Math.max(0, syy / n - (sy / n) ** 2));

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

  return { ok: true, n: samples.length, frozen, gliding, offsetStd };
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

/** Finger spread below this (in U) counts as machine-like tracking. ~1 px on a phone is 0.003 U. */
const TIGHT_STD = 0.0025;

export function addSegmentStats(st: RunStats, seg: SegmentResult, moved: boolean): RunStats {
  if (!seg.ok) return st;
  return {
    seg: st.seg + (moved ? 1 : 0),
    tight: st.tight + (moved && seg.n >= 5 && seg.offsetStd < TIGHT_STD ? 1 : 0),
    frozen: st.frozen + seg.frozen,
    gliding: st.gliding + seg.gliding,
  };
}

/** Reasons a run looks suspicious, for an admin to review. Empty means nothing stood out. */
export function suspicion(st: RunStats): string[] {
  const flags: string[] = [];
  if (st.seg >= 5 && st.tight / st.seg > 0.5) flags.push('robotic-tracking');
  if (st.gliding >= 30 && st.frozen / st.gliding > 0.4) flags.push('frozen-finger');
  return flags;
}

