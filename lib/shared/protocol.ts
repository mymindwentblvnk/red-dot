/**
 * Shared rules of a run, imported by client and server.
 *
 * Coordinates are expressed in "U" units: 1 U = min(viewportWidth, viewportHeight).
 * (0, 0) is the centre of the screen, where the dot rests.
 */

/** Dot radius in U. */
export const DOT_R = 0.2;
/** A finger may sit this far from the dot centre (in dot radii) and still count as "on" the dot. */
export const ON_DOT_TOLERANCE = 1.2;
/**
 * While the dot is held the client sends a heartbeat this often. It proves
 * the run is still alive; the time itself is measured on the server. Each
 * heartbeat is a Vercel function call (one per minute of play) and never
 * touches Firestore.
 */
export const BEAT_MS = 60_000;
/** The server rejects a heartbeat that arrives later than this after the previous one. */
export const MAX_GAP_MS = BEAT_MS + 15_000;
/** Runs are capped at 24 hours. */
/** The server never credits more than the device measured plus this (start/end latency). */
export const HELD_SLACK_MS = 400;

export const MAX_RUN_MS = 24 * 60 * 60 * 1000;

/* ---------- Offline runs ---------- */

/** Start permits the app keeps for offline play, and how often it tops them up. */
export const OFFLINE_TOKENS = 50;
/** The app starts an offline run only with a permit younger than this; the server issues them with this expiry. */
export const OFFLINE_TOKEN_TTL_MS = 3 * 24 * 60 * 60 * 1000;
/** An offline run can be uploaded this long after its permit was issued. */
export const OFFLINE_UPLOAD_WINDOW_MS = 37 * 24 * 60 * 60 * 1000;
/** Device clocks differ from the server's; checks that compare them allow this much. */
export const CLOCK_SLACK_MS = 15 * 60 * 1000;

export type Vec = [number, number];

/* ---------- Profile ---------- */

export const AVATARS = [
  '🦊', '🐼', '🐙', '🦉', '🐸', '🦁', '🐯', '🐨',
  '🐧', '🦄', '🐝', '🦋', '🐢', '🦖', '🐳', '🦩',
  '🍄', '🌵', '🌙', '⭐', '🔥', '⚡', '🌊', '🍒',
  '🥑', '🍩', '🎈', '🎧', '🚀', '👾', '🤖', '👻',
  '💎', '🎯', '🧊', '🌸', '🪐', '🫧', '🦔', '🐌',
  '🐶', '🐱', '🐰', '🐮', '🐷', '🐵', '🐔', '🦆',
  '🦅', '🦇', '🐺', '🐴', '🐞', '🐠', '🦈', '🐬',
  '🦭', '🦦', '🛸', '🦜', '🏆', '🎲', '👑', '🌈',
  '🎸', '🌻', '🌴', '🍀', '🍁', '🍉', '🍓', '🍍',
  '🥝', '🍕', '🍔', '🌮', '🍦', '🍪', '🧁', '🎮',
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

/* ---------- Groups ---------- */

/** Private leaderboards: a player can own a few, each with a limited number of members. */
export const GROUP_MAX_MEMBERS = 50;
/** At most this many lists can be created per minute (stops scripted creation). */
export const LISTS_PER_MINUTE = 4;
export const GROUPS_PER_OWNER = 10;
export const GROUP_NAME_MAX = 24;

/** Returns the cleaned group name, or null if it is not acceptable. */
export function cleanGroupName(raw: unknown): string | null {
  if (typeof raw !== 'string') return null;
  const name = raw.normalize('NFC').replace(/\s+/g, ' ').trim();
  const len = [...name].length;
  if (len < 2 || len > GROUP_NAME_MAX) return null;
  if (!/^[\p{L}\p{N}][\p{L}\p{N} .,!&'()_-]*$/u.test(name)) return null;
  return name;
}
