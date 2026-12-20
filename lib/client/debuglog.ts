'use client';
/**
 * A small on-device diagnostic log for run problems on single devices.
 * Kept in localStorage (ring buffer), never sent anywhere: the player copies
 * or shares it from the menu. Technical events only, no names or ids.
 */
const KEY = 'reddot-log';
const MAX = 500;

type Entry = [t: number, event: string, data?: string];

let buf: Entry[] | null = null;
let timer: number | undefined;

function load(): Entry[] {
  if (buf) return buf;
  try {
    const raw = localStorage.getItem(KEY);
    buf = raw ? (JSON.parse(raw) as Entry[]) : [];
  } catch {
    buf = [];
  }
  return buf;
}

function persist() {
  timer = undefined;
  try {
    localStorage.setItem(KEY, JSON.stringify(load()));
  } catch {
    /* storage full or blocked: the log lives on in memory */
  }
}

export function dlog(event: string, data?: Record<string, unknown> | string) {
  const b = load();
  const d = data === undefined ? undefined : typeof data === 'string' ? data : JSON.stringify(data);
  b.push([Date.now(), event, d]);
  if (b.length > MAX) b.splice(0, b.length - MAX);
  if (timer === undefined) timer = window.setTimeout(persist, 300);
}

export function flushLog() {
  if (timer !== undefined) clearTimeout(timer);
  persist();
}

export function clearLog() {
  buf = [];
  persist();
}

/** The whole log as text, with a header describing the device. */
export function logText(): string {
  const nav = navigator as Navigator & { userAgentData?: { brands?: { brand: string; version: string }[]; mobile?: boolean; platform?: string } };
  const head = [
    `Red Dot Problembericht, erstellt ${new Date().toISOString()}`,
    `UA: ${navigator.userAgent}`,
    `Brands: ${nav.userAgentData?.brands?.map((b) => `${b.brand} ${b.version}`).join(', ') ?? '-'}`,
    `Bildschirm: ${screen.width}x${screen.height}, Fenster: ${window.innerWidth}x${window.innerHeight}, dpr ${window.devicePixelRatio}`,
    `Touchpunkte max: ${navigator.maxTouchPoints}, PointerEvents: ${'PointerEvent' in window}, WakeLock: ${'wakeLock' in navigator}`,
    `Standalone (installiert): ${window.matchMedia('(display-mode: standalone)').matches}, Online: ${navigator.onLine}`,
    '',
  ];
  const t0 = load()[0]?.[0] ?? 0;
  const lines = load().map(([t, e, d]) => {
    const clock = new Date(t).toISOString().slice(11, 23);
    return `${clock} +${((t - t0) / 1000).toFixed(2)}s ${e}${d ? ' ' + d : ''}`;
  });
  return head.concat(lines.length ? lines : ['(noch keine Einträge)']).join('\n');
}
