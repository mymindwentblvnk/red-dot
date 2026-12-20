import { describe, expect, it } from 'vitest';
import { checkBeat } from '../lib/server/validate';
import { BEAT_MS, MAX_GAP_MS, MAX_RUN_MS } from '../lib/shared/protocol';

describe('checkBeat', () => {
  const t = { t0: 1_000_000, last: 1_000_000 };

  it('accepts a heartbeat on time', () => {
    expect(checkBeat(t, t.last + BEAT_MS, false)).toBeNull();
    expect(checkBeat(t, t.last + BEAT_MS + 3000, false)).toBeNull();
  });

  it('rejects a heartbeat that comes too late, and ends the run at the last one', () => {
    expect(checkBeat(t, t.last + MAX_GAP_MS + 1, false)).toBe('timeout');
    expect(checkBeat(t, t.last + MAX_GAP_MS + 1, true)).toBe('timeout');
  });

  it('rejects heartbeats sent faster than the client ever would', () => {
    expect(checkBeat(t, t.last + 1000, false)).toBe('too-early');
  });

  it('lets a run end at any time', () => {
    expect(checkBeat(t, t.last + 1000, true)).toBeNull();
  });

  it('caps runs at the maximum length', () => {
    expect(checkBeat({ t0: 0, last: MAX_RUN_MS - BEAT_MS }, MAX_RUN_MS + 1, false)).toBe('too-long');
  });
});
