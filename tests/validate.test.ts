import { describe, expect, it } from 'vitest';
import { capByHeld, checkBeat } from '../lib/server/validate';
import { BEAT_MS, HELD_SLACK_MS, MAX_GAP_MS, MAX_RUN_MS } from '../lib/shared/protocol';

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

describe('capByHeld', () => {
  it('does not credit the wait after the finger lifted', () => {
    expect(capByHeld(799, 94)).toBe(94 + HELD_SLACK_MS);
  });
  it('leaves normal runs alone', () => {
    expect(capByHeld(3234, 4033)).toBe(3234);
    expect(capByHeld(60_400, 60_000)).toBe(60_400);
  });
  it('ignores a missing or invalid report', () => {
    expect(capByHeld(5000, undefined)).toBe(5000);
    expect(capByHeld(5000, 'x')).toBe(5000);
    expect(capByHeld(5000, -3)).toBe(5000);
    expect(capByHeld(5000, NaN)).toBe(5000);
  });
});
