import { BEAT_MS, MAX_GAP_MS, MAX_RUN_MS } from '../shared/protocol';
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
