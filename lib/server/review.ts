import 'server-only';
export { addSegmentStats, suspicion } from './validate';
import { after } from 'next/server';
import { FieldValue } from '@google-cloud/firestore';
import type { RunToken } from './token';
import { getDb } from './db';
import type { Vec } from '../shared/protocol';

/**
 * Stores the finger trace of one segment for later review. Runs after the
 * response is sent, so it never slows the game, and a failure here never
 * ends a run.
 */
export function storeTrace(
  t: RunToken, seq: number, at: number, gap: number, samples: unknown, prev: Vec, pos: Vec, final = false,
) {
  if (!Array.isArray(samples) || samples.length === 0) return;
  // flat array, three decimals: ~1/1000 of the screen is plenty for a replay
  const flat = (samples as number[][]).flat().map((v) => Math.round(v * 1000) / 1000);
  after(async () => {
    try {
      await getDb()
        .collection('runs').doc(t.sid)
        .collection('trace').doc(String(seq).padStart(5, '0') + (final ? '-end' : ''))
        .set({ seq, final, at: at - t.t0, gap, prev, pos, s: flat, createdAt: FieldValue.serverTimestamp() });
    } catch (e) {
      console.error('trace write failed', t.sid, seq, (e as Error).message);
    }
  });
}
