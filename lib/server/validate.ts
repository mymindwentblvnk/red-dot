import { BEAT_MS, HELD_SLACK_MS, MAX_GAP_MS, MAX_RUN_MS } from '../shared/protocol';
import type { RunToken } from './token';

/**
 * Checks the timing of a heartbeat (or, with `final`, of the end of a run)
 * against the run's signed token. Returns why it does not count, or null.
 * All times are server times.
 */
export function checkBeat(t: Pick<RunToken, 't0' | 'last'>, now: number, final: boolean): string | null {
  const gap = now - t.last;
  if (gap > MAX_GAP_MS) return 'timeout';
  if (!final && gap < BEAT_MS / 2) return 'too-early';
  if (now - t.t0 > MAX_RUN_MS) return 'too-long';
  return null;
}

/**
 * The server clock keeps running while the end request waits (e.g. for a slow start). The device
 * reports how long the finger was really down; the server never credits more than that plus a small
 * slack. Without a usable report (older app versions) the server time stands.
 */
export function capByHeld(ms: number, held: unknown): number {
  if (typeof held !== 'number' || !Number.isFinite(held) || held < 0) return ms;
  return Math.min(ms, Math.round(held) + HELD_SLACK_MS);
}
