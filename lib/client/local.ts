'use client';
/** Runs played without an account. Kept on the device until the player signs in. */
export type LocalRun = { sid: string; secret: string; ms: number; at: number };

const KEY = 'reddot.runs.v1';
const BEST = 'reddot.best.v1';

export function loadRuns(): LocalRun[] {
  try {
    const v = JSON.parse(localStorage.getItem(KEY) ?? '[]');
    return Array.isArray(v) ? v : [];
  } catch {
    return [];
  }
}

export function addRun(r: LocalRun) {
  // keep the 100 longest runs, they are the ones worth claiming
  const runs = [...loadRuns(), r].sort((a, b) => b.ms - a.ms).slice(0, 100);
  localStorage.setItem(KEY, JSON.stringify(runs));
}

export function removeRuns(sids: string[]) {
  const set = new Set(sids);
  localStorage.setItem(KEY, JSON.stringify(loadRuns().filter((r) => !set.has(r.sid))));
}

export function localBest(): number {
  return Number(localStorage.getItem(BEST) ?? 0) || 0;
}
export function setLocalBest(ms: number) {
  if (ms > localBest()) localStorage.setItem(BEST, String(Math.round(ms)));
}
