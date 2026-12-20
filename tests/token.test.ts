import { describe, expect, it } from 'vitest';
import { signToken, verifyToken, type RunToken } from '../lib/server/token';
import { cleanName } from '../lib/shared/protocol';

const key = Buffer.from('k'.repeat(48));
const t: RunToken = { v: 1, sid: 's', uid: null, t0: 1, last: 1, n: 0, prev: [0, 0], pos: [0, 0], ch: 'h', st: { seg: 0, tight: 0, frozen: 0, gliding: 0 } };

describe('run token', () => {
  it('round-trips', () => expect(verifyToken(signToken(t, key), key)).toEqual(t));

  it('rejects any change to the payload', () => {
    const [body, mac] = signToken(t, key).split('.');
    const forged = Buffer.from(JSON.stringify({ ...t, t0: 0 })).toString('base64url');
    expect(verifyToken(`${forged}.${mac}`, key)).toBeNull();
    expect(verifyToken(`${body}.${mac.slice(0, -2)}AA`, key)).toBeNull();
  });

  it('rejects a token signed with another key', () => {
    expect(verifyToken(signToken(t, Buffer.from('x'.repeat(48))), key)).toBeNull();
  });
});

describe('cleanName', () => {
  it('accepts normal names', () => {
    expect(cleanName('  Jörg   M. ')).toBe('Jörg M.');
    expect(cleanName('dot_master-3')).toBe('dot_master-3');
  });
  it('rejects bad names', () => {
    expect(cleanName('a')).toBeNull();
    expect(cleanName('x'.repeat(17))).toBeNull();
    expect(cleanName('<script>')).toBeNull();
    expect(cleanName('-dash')).toBeNull();
    expect(cleanName(42)).toBeNull();
  });
});
