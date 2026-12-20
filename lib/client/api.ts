'use client';
import { auth } from './firebase';
import type { Sample, Vec } from '../shared/protocol';

async function call<T>(path: string, init: RequestInit & { authed?: boolean } = {}): Promise<T> {
  const headers: Record<string, string> = { 'content-type': 'application/json' };
  const user = auth.currentUser;
  if (user) headers.authorization = `Bearer ${await user.getIdToken()}`;
  const res = await fetch(path, { ...init, headers: { ...headers, ...(init.headers as object) } });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw Object.assign(new Error(data.error ?? `http-${res.status}`), { status: res.status });
  return data as T;
}

export type Segment = { token: string; prev: Vec; pos: Vec };
export type Profile = {
  name: string | null; emoji: string | null; bestMs: number; runs: number; totalMs: number; rank: number | null; admin: boolean;
};
export type Entry = { name: string; emoji: string; ms: number };
export type AdminPlayer = { uid: string; name: string | null; emoji: string | null; bestMs: number; runs: number; banned: boolean };
export type AdminRun = {
  sid: string; uid: string | null; name: string | null; emoji: string | null; ms: number; beats: number;
  flags: string[]; verdict: 'cheat' | 'ok' | null; cut: string | null; at: number | null;
  stats: { seg: number; tight: number; frozen: number; gliding: number } | null;
};
export type TraceSegment = { seq: number; final: boolean; at: number; gap: number; prev: [number, number]; pos: [number, number]; s: number[] };
export type AdminData = { totals: { players: number; runs: number }; players: AdminPlayer[] };

export const api = {
  start: () => call<Segment & { claimSecret: string }>('/api/run/start', { method: 'POST', body: '{}' }),
  beat: (token: string, samples: Sample[]) =>
    call<Segment & { elapsed: number }>('/api/run/beat', { method: 'POST', body: JSON.stringify({ token, samples }) }),
  end: (token: string, samples: Sample[]) =>
    call<{ sid: string; ms: number; cut: string | null; previousBest: number }>('/api/run/end', {
      method: 'POST', body: JSON.stringify({ token, samples }), keepalive: true,
    }),
  claim: (runs: { sid: string; secret: string }[]) =>
    call<{ claimed: string[] }>('/api/claim', { method: 'POST', body: JSON.stringify({ runs }) }),
  profile: () => call<Profile>('/api/profile'),
  saveProfile: (name: string, emoji: string) =>
    call<{ name: string; emoji: string }>('/api/profile', { method: 'POST', body: JSON.stringify({ name, emoji }) }),
  adminPlayers: () => call<AdminData>('/api/admin/players'),
  adminAction: (uid: string, action: 'ban' | 'unban' | 'reset-name' | 'reset-best') =>
    call<{ ok: true }>('/api/admin/players', { method: 'POST', body: JSON.stringify({ uid, action }) }),
  adminRuns: (filter: 'suspect' | 'top' | 'recent') => call<{ runs: AdminRun[] }>(`/api/admin/runs?filter=${filter}`),
  adminTrace: (sid: string) => call<{ segments: TraceSegment[] }>(`/api/admin/runs/${sid}`),
  adminVerdict: (sid: string, verdict: 'cheat' | 'ok') =>
    call<{ ok: true }>('/api/admin/runs', { method: 'POST', body: JSON.stringify({ sid, verdict }) }),
  leaderboard: () => call<{ entries: Entry[] }>('/api/leaderboard'),
};
