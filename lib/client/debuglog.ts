'use client';
/**
 * A small on-device diagnostic log for run problems on single devices.
 * Kept in localStorage (ring buffer), never sent anywhere: the player copies
 * or shares it from the menu. Technical events only, no names or ids.
 */
const KEY = 'reddot-log2';
const RUNS_KEPT = 10; // the last ten runs, each with its own section
const PER_RUN = 120; // entries per run (a long run keeps its start and its newest events)
const GENERAL = 80; // events outside a run

type Entry = [t: number, event: string, data?: string];
type RunLog = { t: number; e: Entry[] };
type Store = { runs: RunLog[]; gen: Entry[] };

let store: Store | null = null;
let active = false; // a run is being logged
let timer: number | undefined;

function load(): Store {
  if (store) return store;
  try {
    const raw = JSON.parse(localStorage.getItem(KEY) ?? 'null') as Store | null;
    store = raw && Array.isArray(raw.runs) && Array.isArray(raw.gen) ? raw : { runs: [], gen: [] };
  } catch {
    store = { runs: [], gen: [] };
  }
  return store;
}

function persist() {
  timer = undefined;
  try {
    localStorage.setItem(KEY, JSON.stringify(load()));
  } catch {
    /* storage full or blocked: the log lives on in memory */
  }
}

/** Starts a new section for a run; keeps only the last RUNS_KEPT runs. */
export function dlogRunStart() {
  const st = load();
  st.runs.push({ t: Date.now(), e: [] });
  if (st.runs.length > RUNS_KEPT) st.runs.splice(0, st.runs.length - RUNS_KEPT);
  active = true;
}

/** Events after this go to the general list again. */
export function dlogRunStop() {
  active = false;
  flushLog();
}

/** Whatever is logged is cut to a short plain string without links, so no foreign text can slip in. */
const scrub = (v: string) => v.replace(/[a-z][a-z0-9+.-]*:\/\/\S+/gi, '[link]').slice(0, 200);

export function dlog(event: string, data?: Record<string, unknown> | string) {
  const st = load();
  const d =
    data === undefined
      ? undefined
      : typeof data === 'string'
        ? scrub(data)
        : scrub(JSON.stringify(data, (_k, v) => (typeof v === 'string' ? scrub(v) : v)));
  const entry: Entry = [Date.now(), event, d];
  const run = active ? st.runs[st.runs.length - 1] : undefined;
  if (run) {
    run.e.push(entry);
    // keep the first 30 (how it started) and the newest ones
    if (run.e.length > PER_RUN) run.e.splice(30, run.e.length - PER_RUN);
  } else {
    st.gen.push(entry);
    if (st.gen.length > GENERAL) st.gen.splice(0, st.gen.length - GENERAL);
  }
  if (timer === undefined) timer = window.setTimeout(persist, 300);
}

export function flushLog() {
  if (timer !== undefined) clearTimeout(timer);
  persist();
}

export function clearLog() {
  store = { runs: [], gen: [] };
  persist();
}

/** The whole log as text, with a header describing the device. */
export function logText(): string {
  // Only Red Dot's own events plus what every website sees anyway (browser, screen, touch). Nothing about other tabs or apps.
  const head = [
    `Red Dot Problembericht, erstellt ${new Date().toISOString()}`,
    `Version: ${process.env.NEXT_PUBLIC_BUILD ?? 'unbekannt'}`,
    `UA: ${navigator.userAgent}`,
    `Bildschirm: ${screen.width}x${screen.height}, Fenster: ${window.innerWidth}x${window.innerHeight}, dpr ${window.devicePixelRatio}`,
    `Touchpunkte max: ${navigator.maxTouchPoints}, WakeLock: ${'wakeLock' in navigator}, installiert (Standalone): ${window.matchMedia('(display-mode: standalone)').matches}`,
    '',
  ];
  const fmt = (list: Entry[], t0: number) =>
    list.map(([t, e, d]) => `${new Date(t).toISOString().slice(11, 23)} +${((t - t0) / 1000).toFixed(2)}s ${e}${d ? ' ' + d : ''}`);
  const st = load();
  const out = head.slice();
  st.runs.forEach((r, i) => {
    out.push(`=== Lauf ${i + 1} von ${st.runs.length}, ${new Date(r.t).toISOString().replace('T', ' ').slice(0, 19)} UTC ===`);
    out.push(...fmt(r.e, r.t), '');
  });
  if (st.gen.length) out.push('=== Sonstige Ereignisse (außerhalb eines Laufs) ===', ...fmt(st.gen, st.gen[0][0]));
  if (!st.runs.length && !st.gen.length) out.push('(noch keine Einträge)');
  return out.join('\n');
}
