import { generateKeyPairSync, sign } from 'node:crypto';
import { describe, expect, it } from 'vitest';
import { checkOfflineRun, kidOf, parsePub, runPayload, verifySignature } from '../lib/server/offline-core';
import { signToken, verifyOfflineToken, verifyToken } from '../lib/server/token';

const key = Buffer.from('test-secret-test-secret-test-secret-123', 'utf8');
const dev = generateKeyPairSync('ec', { namedCurve: 'P-256' });
const pub = parsePub(dev.publicKey.export({ format: 'jwk' }))!;
const signRun = (id: string, ms: number, a: number, b: number) =>
  sign('sha256', Buffer.from(runPayload(id, ms, a, b)), { key: dev.privateKey, dsaEncoding: 'ieee-p1363' }).toString('base64url');

describe('offline tokens', () => {
  const tok = { v: 2 as const, id: 'a', iat: 1000, exp: 2000, kid: kidOf(pub) };
  it('round-trips and is kept apart from run tokens', () => {
    const raw = signToken(tok, key);
    expect(verifyOfflineToken(raw, key)).toEqual(tok);
    expect(verifyToken(raw, key)).toBeNull();
  });
  it('rejects a changed token', () => {
    const [body, mac] = signToken(tok, key).split('.');
    const forged = Buffer.from(JSON.stringify({ ...tok, iat: 1 })).toString('base64url');
    expect(verifyOfflineToken(`${forged}.${mac}`, key)).toBeNull();
    expect(verifyOfflineToken(`${body}.x`, key)).toBeNull();
  });
});

describe('offline run signature', () => {
  it('accepts the device signature and rejects any change', () => {
    const sig = signRun('id1', 60_000, 5, 60_005);
    expect(verifySignature(pub, runPayload('id1', 60_000, 5, 60_005), sig)).toBe(true);
    expect(verifySignature(pub, runPayload('id1', 70_000, 5, 60_005), sig)).toBe(false);
    expect(verifySignature(pub, runPayload('id2', 60_000, 5, 60_005), sig)).toBe(false);
    const other = generateKeyPairSync('ec', { namedCurve: 'P-256' });
    expect(verifySignature(parsePub(other.publicKey.export({ format: 'jwk' }))!, runPayload('id1', 60_000, 5, 60_005), sig)).toBe(false);
  });
  it('only takes a P-256 public key', () => {
    expect(parsePub({ kty: 'RSA' })).toBeNull();
    expect(parsePub({ kty: 'EC', crv: 'P-256', x: 'a/b', y: 'c' })).toBeNull();
    expect(kidOf(pub)).toHaveLength(43);
  });
});

describe('checkOfflineRun', () => {
  const H = 3_600_000;
  const t = { iat: 1_000_000, exp: 1_000_000 + 72 * H };
  const run = (ms: number, start: number) => ({ ms, startedAt: start, endedAt: start + ms });
  it('accepts a run that fits between issue and upload', () => {
    expect(checkOfflineRun(t, run(2 * H, t.iat + H), t.iat + 4 * H)).toBeNull();
  });
  it('rejects a run longer than the time since the permit was issued', () => {
    expect(checkOfflineRun(t, run(5 * H, t.iat + 1000), t.iat + 4 * H)).toBe('implausible');
  });
  it('rejects times that do not agree and invalid values', () => {
    expect(checkOfflineRun(t, { ms: H, startedAt: t.iat + 1000, endedAt: t.iat + 3 * H }, t.iat + 4 * H)).toBe('implausible');
    expect(checkOfflineRun(t, run(-5, t.iat + 1000), t.iat + H)).toBe('bad-run');
    expect(checkOfflineRun(t, run(1.5, t.iat + 1000), t.iat + H)).toBe('bad-run');
    expect(checkOfflineRun(t, run(1000, t.iat + 1000), t.iat + 40 * 24 * H)).toBe('expired');
    expect(checkOfflineRun(t, run(1000, t.iat - 2 * H), t.iat + H)).toBe('implausible');
  });
});

describe('browser (WebCrypto) signatures', () => {
  it('are accepted by the server check, as the app creates them', async () => {
    const pair = await crypto.subtle.generateKey({ name: 'ECDSA', namedCurve: 'P-256' }, false, ['sign', 'verify']);
    const jwk = await crypto.subtle.exportKey('jwk', pair.publicKey);
    const p = parsePub({ kty: jwk.kty, crv: jwk.crv, x: jwk.x, y: jwk.y })!;
    expect(p).not.toBeNull();
    const text = runPayload('0b5d0f6e-0000-4000-8000-000000000001', 123456, 1_700_000_000_000, 1_700_000_123_456);
    const raw = await crypto.subtle.sign({ name: 'ECDSA', hash: 'SHA-256' }, pair.privateKey, new TextEncoder().encode(text));
    const sig = btoa(String.fromCharCode(...new Uint8Array(raw))).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
    expect(verifySignature(p, text, sig)).toBe(true);
    expect(verifySignature(p, text.replace('123456', '123457'), sig)).toBe(false);
  });
});
