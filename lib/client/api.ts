'use client';
import { auth } from './firebase';

async function call<T>(path: string, init: RequestInit & { authed?: boolean } = {}): Promise<T> {
  const headers: Record<string, string> = { 'content-type': 'application/json' };
  const user = auth.currentUser;
  if (user) headers.authorization = `Bearer ${await user.getIdToken()}`;
  const res = await fetch(path, { ...init, headers: { ...headers, ...(init.headers as object) } });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw Object.assign(new Error(data.error ?? `http-${res.status}`), { status: res.status });
  return data as T;
}

export type Profile = {
  name: string | null; emoji: string | null; bestMs: number; runs: number; totalMs: number; rank: number | null; admin: boolean;
};
export type Entry = { name: string; emoji: string; ms: number };
export type GroupInfo = { id: string; name: string; members: number; owner: boolean };
export type GroupEntry = Entry & { owner: boolean; me: boolean };
export type GroupBoard = { id: string; name: string; owner: boolean; entries: GroupEntry[] };
type GroupAction = 'create' | 'add' | 'remove' | 'rename' | 'delete';
export type Friend = { name: string; emoji: string };
export type Friends = { friends: Friend[]; incoming: Friend[]; outgoing: Friend[] };
type FriendAction = 'request' | 'accept' | 'decline' | 'cancel' | 'remove';
export type AdminPlayer = { uid: string; name: string | null; emoji: string | null; bestMs: number; runs: number; offlineRuns: number; banned: boolean };
export type SentLog = { uid: string; name: string | null; emoji: string | null; at: number; text: string };
export type AdminData = { totals: { players: number; runs: number }; players: AdminPlayer[] };

export const api = {
  start: (signal?: AbortSignal) =>
    call<{ token: string; claimSecret: string }>('/api/run/start', { method: 'POST', body: '{}', signal }),
  offlineTokens: (pub: object, count: number) =>
    call<{ tokens: { token: string; id: string; iat: number }[] }>('/api/run/offline-tokens', {
      method: 'POST', body: JSON.stringify({ pub, count }),
    }),
  offlineRun: (b: { token: string; pub: object; ms: number; startedAt: number; endedAt: number; sig: string; claimSecret: string }) =>
    call<{ sid: string; ms: number; previousBest: number }>('/api/run/offline', { method: 'POST', body: JSON.stringify(b) }),
  beat: (token: string) =>
    call<{ token: string; elapsed: number }>('/api/run/beat', { method: 'POST', body: JSON.stringify({ token }) }),
  end: (token: string, held?: number) =>
    call<{ sid: string; ms: number; cut: string | null; previousBest: number }>('/api/run/end', {
      method: 'POST', body: JSON.stringify({ token, held }), keepalive: true,
    }),
  claim: (runs: { sid: string; secret: string }[]) =>
    call<{ claimed: string[] }>('/api/claim', { method: 'POST', body: JSON.stringify({ runs }) }),
  profile: () => call<Profile>('/api/profile'),
  saveProfile: (name: string, emoji: string) =>
    call<{ name: string; emoji: string }>('/api/profile', { method: 'POST', body: JSON.stringify({ name, emoji }) }),
  adminPlayers: () => call<AdminData>('/api/admin/players'),
  adminAction: (uid: string, action: 'ban' | 'unban' | 'reset-name' | 'reset-best' | 'delete') =>
    call<{ ok: true; account?: boolean }>('/api/admin/players', { method: 'POST', body: JSON.stringify({ uid, action }) }),
  deleteAccount: () => call<{ ok: true; account: boolean }>('/api/profile/delete', { method: 'POST', body: '{}' }),
  sendLog: (text: string) => call<{ ok: true }>('/api/logs', { method: 'POST', body: JSON.stringify({ text }) }),
  adminLogs: () => call<{ logs: SentLog[] }>('/api/admin/logs'),
  adminDeleteLog: (uid: string) =>
    call<{ ok: true }>('/api/admin/logs', { method: 'POST', body: JSON.stringify({ uid, action: 'delete' }) }),
  leaderboard: () => call<{ entries: Entry[] }>('/api/leaderboard'),
  friends: () => call<Friends>('/api/friends'),
  friendSuggest: (q: string) => call<{ suggestions: Friend[] }>(`/api/friends?q=${encodeURIComponent(q)}`),
  friendAction: (action: FriendAction, name: string) =>
    call<{ ok: true; status: 'pending' | 'accepted' | 'none' }>('/api/friends', { method: 'POST', body: JSON.stringify({ action, name }) }),
  groups: () => call<{ groups: GroupInfo[] }>('/api/groups'),
  group: (id: string) => call<GroupBoard>(`/api/groups?id=${encodeURIComponent(id)}`),
  groupAction: (action: GroupAction, body: { id?: string; name?: string }) =>
    call<{ ok?: true; id?: string; name?: string }>('/api/groups', { method: 'POST', body: JSON.stringify({ action, ...body }) }),
};
