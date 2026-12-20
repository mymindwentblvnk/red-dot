/**
 * Shared rules of a run. Client and server both import this file so the
 * client renders exactly what the server later verifies.
 *
 * Coordinates are expressed in "U" units: 1 U = min(viewportWidth, viewportHeight).
 * (0, 0) is the centre of the screen.
 */

/** Dot radius in U. */
export const DOT_R = 0.2;
/** A finger may sit this far from the dot centre (in dot radii) and still count as "on" the dot. */
export const ON_DOT_TOLERANCE = 1.2;
/**
 * Client sends a heartbeat this often while holding. Every heartbeat is a
 * function call, so this interval sets what a run costs on Vercel.
 */
export const BEAT_MS = 5000;
/** The server rejects a heartbeat that arrives later than this after the previous one. */
export const MAX_GAP_MS = 8000;
/** Client takes a finger sample this often. */
export const SAMPLE_MS = 100;
/** Max samples accepted per heartbeat (MAX_GAP_MS / SAMPLE_MS, with room). */
export const MAX_SAMPLES = 100;
/** Duration of the dot's glide from one target to the next; it rests for the rest of the beat. */
export const GLIDE_MS = 3500;
/** The dot starts to wander after this many seconds. */
export const DRIFT_START_S = 20;
/** Runs longer than this are rejected outright (sanity bound). */
export const MAX_RUN_MS = 24 * 60 * 60 * 1000;

export type Vec = [number, number];

/** A finger sample: [fingerX, fingerY, dotX, dotY], all in U. */
export type Sample = [number, number, number, number];

/** How far the dot may wander from the centre at a given run time (U). */
export function driftAmplitude(elapsedMs: number): number {
  const s = elapsedMs / 1000;
  if (s < DRIFT_START_S) return 0;
  // ramps from 0.08 U to 0.32 U over two minutes, then stays
  return Math.min(0.32, 0.08 + ((s - DRIFT_START_S) / 120) * 0.24);
}

/** Largest step between two consecutive targets (U). */
export const MAX_STEP = 0.26;

export function dist(a: Vec, b: Vec): number {
  return Math.hypot(a[0] - b[0], a[1] - b[1]);
}

/** Distance from point p to segment a–b. */
export function distToSegment(p: Vec, a: Vec, b: Vec): number {
  const dx = b[0] - a[0];
  const dy = b[1] - a[1];
  const len2 = dx * dx + dy * dy;
  if (len2 === 0) return dist(p, a);
  let t = ((p[0] - a[0]) * dx + (p[1] - a[1]) * dy) / len2;
  t = Math.max(0, Math.min(1, t));
  return dist(p, [a[0] + t * dx, a[1] + t * dy]);
}

/** Smooth glide used by the client to animate the dot from prev to next. */
export function easeInOut(t: number): number {
  const c = Math.max(0, Math.min(1, t));
  return c < 0.5 ? 2 * c * c : 1 - Math.pow(-2 * c + 2, 2) / 2;
}

/* ---------- Profile ---------- */

export const AVATARS = [
  '🦊', '🐼', '🐙', '🦉', '🐸', '🦁', '🐯', '🐨',
  '🐧', '🦄', '🐝', '🦋', '🐢', '🦖', '🐳', '🦩',
  '🍄', '🌵', '🌙', '⭐', '🔥', '⚡', '🌊', '🍒',
  '🥑', '🍩', '🎈', '🎧', '🚀', '👾', '🤖', '👻',
  '💎', '🎯', '🧊', '🌸', '🪐', '🫧', '🦔', '🐌',
] as const;

export const NAME_MIN = 2;
export const NAME_MAX = 16;

/** Returns the cleaned name, or null if it is not acceptable. */
export function cleanName(raw: unknown): string | null {
  if (typeof raw !== 'string') return null;
  const name = raw.normalize('NFC').replace(/\s+/g, ' ').trim();
  const len = [...name].length;
  if (len < NAME_MIN || len > NAME_MAX) return null;
  if (!/^[\p{L}\p{N}][\p{L}\p{N} ._-]*$/u.test(name)) return null;
  return name;
}

export function formatMs(ms: number, withTenths = true): string {
  const total = Math.max(0, Math.floor(ms / 100));
  const tenths = total % 10;
  const s = Math.floor(total / 10);
  const h = Math.floor(s / 3600);
  const m = Math.floor((s % 3600) / 60);
  const sec = s % 60;
  const ss = String(sec).padStart(2, '0');
  const base = h > 0 ? `${h}:${String(m).padStart(2, '0')}:${ss}` : `${m}:${ss}`;
  return withTenths ? `${base}.${tenths}` : base;
}
