'use client';
import { useCallback, useEffect, useRef, useState } from 'react';
import { api, type Profile } from '@/lib/client/api';
import { onUser, type User } from '@/lib/client/firebase';
import { addRun, loadRuns, localBest, removeRuns, setLocalBest } from '@/lib/client/local';
import { startVideoWake, stopVideoWake } from '@/lib/client/nosleep';
import { flushPending, queueRun, refillPermits, returnPermit, takePermit, type Permit } from '@/lib/client/offline';
import { Effects, dotStyle, milestoneAt } from '@/lib/client/effects';
import {
  BEAT_MS, DOT_R, MAX_RUN_MS, ON_DOT_TOLERANCE, formatMs, type Vec,
} from '@/lib/shared/protocol';
import { dlog, dlogRunStart, dlogRunStop, flushLog } from '@/lib/client/debuglog';
import { AccountSheet, AdminSheet, DiagSheet, ListsSheet, LeaderboardSheet, MenuSheet, OnboardingSheet, SignInSheet } from './Sheets';

type Phase = 'idle' | 'holding' | 'result';
type Result = { ms: number; previousBest: number; note: string | null; saved: boolean };
type Sheet = 'menu' | 'diag' | 'signin' | 'account' | 'leaderboard' | 'onboarding' | 'admin' | 'lists' | null;

/** What a held run needs between frames. Kept out of React state for speed. */
type Run = {
  pointerId: number;
  startedAt: number; // performance.now()
  finger: { x: number; y: number };
  token: string | null;
  claimSecret: string | null;
  beatTimer: number | null;
  offSince: number | null;
  start: Promise<void>;
  startedWall: number; // Date.now() at the start, for offline runs
  offline: Permit | null; // set when the run is played without the server
  startFailed: 'network' | 'offline' | null;
  ending: boolean;
  shown: Set<number>;
  pausedAt: number | null; // performance.now() of a touch the system cancelled; the run waits for a new press
  pauseTimer: number | null;
  resumes: number;
};

const PAUSE_MS = 3000; // after a touch the system cancelled, the player has this long to press the dot again

const NOTES: Record<string, string> = {
  lost: 'Punkt verloren',
  hidden: 'App verlassen',
  network: 'Verbindung verloren',
  rejected: 'Lauf nicht bestätigt',
  offline: 'Offline gespielt. Wird bestätigt, sobald du online bist.',
  'offline-unavailable': 'Offline: Öffne die App einmal mit Internet, dann geht es auch ohne.',
};

/** The server did not answer within this long: the run goes on offline if the app has a permit. */
const OFFLINE_MIN_MS = 1000;
const START_TIMEOUT_MS = 6000;

export default function Game() {
  const stageRef = useRef<HTMLDivElement>(null);
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const haloRef = useRef<HTMLDivElement>(null);
  const dotRef = useRef<HTMLDivElement>(null);
  const timerRef = useRef<HTMLDivElement>(null);
  const toastRef = useRef<HTMLDivElement>(null);
  const effectsRef = useRef<Effects | null>(null);
  const runRef = useRef<Run | null>(null);
  const frozenRef = useRef(0); // seconds shown after a run ends
  const geo = useRef({ cx: 0, cy: 0, u: 0 });
  const cooldownUntil = useRef(0);
  // Screen Wake Lock: a still finger does not count as activity, so without
  // it the display could switch off mid-run and end the run
  const wakeLock = useRef<WakeLockSentinel | null>(null);
  const wantWake = useRef(false);

  const [phase, setPhase] = useState<Phase>('idle');
  const [paused, setPaused] = useState(false);
  const [result, setResult] = useState<Result | null>(null);
  const [user, setUser] = useState<User | null>(null);
  const [authReady, setAuthReady] = useState(false);
  const [profile, setProfile] = useState<Profile | null>(null);
  const [best, setBest] = useState(0);
  const [sheet, setSheet] = useState<Sheet>(null);
  const [openInvites, setOpenInvites] = useState(0);
  // the frame loop and event handlers outlive renders: read live values from refs
  const userRef = useRef<User | null>(null);
  const bestRef = useRef(0);
  const sheetRef = useRef<Sheet>(null);
  userRef.current = user;
  bestRef.current = best;
  sheetRef.current = sheet;

  /* ---------- account ---------- */

  const refreshProfile = useCallback(async () => {
    try {
      const p = await api.profile();
      setProfile(p);
      setBest((b) => Math.max(b, p.bestMs));
      if (!p.name || !p.emoji) setSheet('onboarding');
      return p;
    } catch {
      return null;
    }
  }, []);

  useEffect(() => {
    setBest(localBest());
    return onUser(async (u) => {
      setUser(u);
      setAuthReady(true);
      if (!u) {
        setProfile(null);
        setBest(localBest());
        return;
      }
      // Runs played without an account move to the account now.
      const local = loadRuns();
      if (local.length) {
        try {
          const { claimed } = await api.claim(local.map(({ sid, secret }) => ({ sid, secret })));
          removeRuns(claimed);
        } catch {
          /* retried on the next sign-in */
        }
      }
      await refreshProfile();
    });
  }, [refreshProfile]);

  // open list invitations: checked when the player changes screens and when the app comes back to the front
  const named = !!user && !!profile?.name;
  useEffect(() => {
    if (!named) return setOpenInvites(0);
    const check = () => api.groups().then((r) => setOpenInvites(r.invites.length), () => {});
    void check();
    const onVisible = () => document.visibilityState === 'visible' && void check();
    document.addEventListener('visibilitychange', onVisible);
    return () => document.removeEventListener('visibilitychange', onVisible);
  }, [named, sheet]);

  /* ---------- offline play ---------- */

  /** Uploads offline runs that are waiting; they count like any other run once the server has them. */
  async function syncOffline() {
    const done = await flushPending();
    if (!done.length) return;
    dlog('offline uploaded', { n: done.length });
    if (userRef.current) void refreshProfile();
    else for (const r of done) addRun({ sid: r.id, secret: r.secret, ms: r.ms, at: Date.now() });
    setBest((b) => Math.max(b, ...done.map((d) => d.ms)));
    if (!runRef.current) showToast(done.length === 1 ? 'Offline-Lauf bestätigt' : `${done.length} Offline-Läufe bestätigt`);
  }

  // The app keeps a few start permits for offline play and uploads offline runs whenever there is a connection.
  useEffect(() => {
    if (!authReady) return;
    const sync = () => {
      void refillPermits();
      void syncOffline();
    };
    sync();
    const visible = () => document.visibilityState === 'visible' && sync();
    window.addEventListener('online', sync);
    document.addEventListener('visibilitychange', visible);
    const every = window.setInterval(sync, 30 * 60_000);
    return () => {
      window.removeEventListener('online', sync);
      document.removeEventListener('visibilitychange', visible);
      clearInterval(every);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [authReady, user?.uid]);

  // The service worker lets the app open without a connection.
  useEffect(() => {
    if (!('serviceWorker' in navigator) || process.env.NODE_ENV !== 'production') return;
    navigator.serviceWorker
      .register('/sw.js', { scope: '/', updateViaCache: 'none' })
      .then(() => navigator.serviceWorker.ready)
      .then((reg) => {
        // what this page already loaded is not in the worker's cache yet
        const urls = performance
          .getEntriesByType('resource')
          .map((r) => r.name)
          .filter((u) => u.startsWith(location.origin) && /\/(_next\/static|icons)\//.test(u));
        reg.active?.postMessage({ type: 'precache', urls });
      })
      .catch(() => {});
  }, []);

  /* ---------- geometry & frame loop ---------- */

  useEffect(() => {
    const measure = () => {
      const w = window.innerWidth;
      const h = window.innerHeight;
      geo.current = { cx: w / 2, cy: h / 2, u: Math.min(w, h) };
      stageRef.current?.style.setProperty('--u', `${geo.current.u}px`);
      effectsRef.current?.resize();
    };
    effectsRef.current = new Effects(canvasRef.current!);
    measure();
    window.addEventListener('resize', measure);

    let raf = 0;
    const loop = (now: number) => {
      raf = requestAnimationFrame(loop);
      const run = runRef.current;
      const { cx, cy, u } = geo.current;

      const dot: Vec = [0, 0]; // the dot rests in the centre
      let s = frozenRef.current;
      if (run?.ending) {
        s = frozenRef.current; // released: the display stops while the server confirms the time
      } else if (run) {
        const ms = now - run.startedAt;
        s = ms / 1000;
        if (timerRef.current) timerRef.current.textContent = formatMs(ms);
        tick(run, now, dot, s);
      }

      const dx = cx + dot[0] * u;
      const dy = cy + dot[1] * u;
      const el = dotRef.current;
      if (el) {
        el.style.transform = `translate(${dot[0] * u}px, ${dot[1] * u}px)`;
        const st = dotStyle(run ? s : 0, now);
        el.style.setProperty('--ring', String(st.ring));
        el.style.setProperty('--glow', String(st.glow));
        el.style.setProperty('--pulse', `${st.pulse}s`);
        el.style.setProperty('--shimmer', String(st.shimmer));
        el.style.setProperty('--hue', `${st.hue.toFixed(1)}deg`);
        el.style.setProperty('--gold', String(st.gold));
        el.classList.toggle('beat', st.beat);
        const halo = haloRef.current;
        if (halo) {
          halo.style.setProperty('--halo', String(st.halo));
          halo.style.setProperty('--hx', `${dx}px`);
          halo.style.setProperty('--hy', `${dy}px`);
          halo.style.setProperty('--hue', `${st.hue.toFixed(1)}deg`);
        }
      }
      effectsRef.current?.frame(now, s, { x: dx, y: dy, r: DOT_R * u }, !!run && !run.ending);
    };
    raf = requestAnimationFrame(loop);
    return () => {
      cancelAnimationFrame(raf);
      window.removeEventListener('resize', measure);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  /** Per-frame bookkeeping while holding: off-dot check, milestones. */
  function tick(run: Run, now: number, dot: Vec, s: number) {
    if (run.ending) return;
    const { cx, cy, u } = geo.current;
    const f: Vec = [(run.finger.x - cx) / u, (run.finger.y - cy) / u];
    const off = Math.hypot(f[0] - dot[0], f[1] - dot[1]) > DOT_R * ON_DOT_TOLERANCE;

    if (off) {
      if (run.offSince === null) dlog('off-dot', { dist: +Math.hypot(f[0] - dot[0], f[1] - dot[1]).toFixed(3), x: Math.round(run.finger.x), y: Math.round(run.finger.y), win: `${window.innerWidth}x${window.innerHeight}` });
      run.offSince ??= now;
      if (now - run.offSince > 250) void finish('lost');
    } else {
      run.offSince = null;
    }

    const whole = Math.floor(s);
    if (!run.shown.has(whole)) {
      run.shown.add(whole);
      if (whole <= 30 || whole % 10 === 0) dlog('sec', { s: whole, x: Math.round(run.finger.x), y: Math.round(run.finger.y), dist: +Math.hypot(f[0] - dot[0], f[1] - dot[1]).toFixed(3), win: `${window.innerWidth}x${window.innerHeight}` });
      const m = milestoneAt(whole);
      if (m) {
        if (m.buzz) navigator.vibrate?.(m.buzz);
        showToast(m.label);
      }
    }
  }

  function showToast(text: string) {
    const el = toastRef.current;
    if (!el) return;
    el.textContent = text;
    el.classList.remove('show');
    void el.offsetWidth; // restart the animation
    el.classList.add('show');
  }

  /* ---------- the run ---------- */

  function begin(e: React.PointerEvent) {
    const now = performance.now();
    effectsRef.current?.reset();
    const run: Run = {
      pointerId: e.pointerId,
      startedAt: now,
      finger: { x: e.clientX, y: e.clientY },
      token: null,
      claimSecret: null,
      beatTimer: null,
      offSince: null,
      ending: false,
      shown: new Set([0]),
      start: Promise.resolve(),
      startedWall: Date.now(),
      offline: null,
      startFailed: null,
      pausedAt: null,
      pauseTimer: null,
      resumes: 0,
    };
    // Without a connection the run starts offline with a permit; with one, the server starts it.
    const goOffline = () => {
      const permit = takePermit();
      if (permit) run.offline = permit;
      dlog(permit ? 'offline run' : 'offline unavailable', { online: navigator.onLine });
      return !!permit;
    };
    if (navigator.onLine === false) {
      // no connection: never wait for a request that cannot answer
      run.start = Promise.resolve();
      if (!goOffline()) run.startFailed = 'offline';
    } else {
      const ctl = new AbortController();
      const timeout = window.setTimeout(() => ctl.abort(), START_TIMEOUT_MS);
      run.start = api.start(ctl.signal).then(
        (r) => {
          clearTimeout(timeout);
          dlog('api-start ok', { ms: Math.round(performance.now() - run.startedAt) });
          run.token = r.token;
          run.claimSecret = r.claimSecret;
          scheduleBeat(run);
        },
        (err) => {
          clearTimeout(timeout);
          const status = (err as { status?: number }).status;
          dlog('api-start FAILED', { error: (err as Error).name, status });
          // no answer at all (no connection or too slow): carry on offline if there is a permit
          if (status === undefined && goOffline()) return;
          run.startFailed = status === undefined ? 'offline' : 'network';
          void finish(run.startFailed === 'offline' ? 'offline-unavailable' : 'network');
        },
      );
    }
    dlog('run-begin', { win: `${window.innerWidth}x${window.innerHeight}`, cx: Math.round(geo.current.cx), cy: Math.round(geo.current.cy), u: Math.round(geo.current.u) });
    runRef.current = run;
    setResult(null);
    setPhase('holding');
    navigator.vibrate?.(8);
    void keepAwake();
    if (run.startFailed) void finish('offline-unavailable');
  }

  function scheduleBeat(run: Run) {
    run.beatTimer = window.setTimeout(async () => {
      if (run.ending || !run.token) return;
      try {
        const r = await api.beat(run.token);
        dlog('api-beat ok', { elapsed: r.elapsed });
        if (run.ending) return;
        run.token = r.token;
        scheduleBeat(run);
      } catch (err) {
        // the server answered but did not accept the heartbeat: that is not a network problem
        const status = (err as { status?: number }).status;
        dlog('api-beat FAILED', { error: (err as Error).name, status });
        void finish(status && status < 500 ? 'rejected' : 'network');
      }
    }, BEAT_MS);
  }

  /** Asks the browser to keep the screen on. Silently does nothing where unsupported. */
  async function keepAwake() {
    wantWake.current = true;
    if (wakeLock.current) return;
    try {
      if (!('wakeLock' in navigator)) throw new Error('unsupported');
      const lock = await navigator.wakeLock.request('screen');
      // the run may already be over by the time the lock arrives
      if (!wantWake.current) return void lock.release();
      wakeLock.current = lock;
      dlog('wakelock acquired');
      lock.addEventListener('release', () => {
        dlog('wakelock released');
        if (wakeLock.current === lock) wakeLock.current = null;
      });
    } catch (err) {
      dlog('wakelock denied', (err as Error).name);
      // refused (iOS does at times): keep the display on with a silent video instead
      if (!wantWake.current) return;
      try {
        await startVideoWake();
        if (!wantWake.current) stopVideoWake();
        else dlog('wakelock video playing');
      } catch (e) {
        dlog('wakelock video failed', (e as Error).name);
      }
    }
  }

  function letSleep() {
    wantWake.current = false;
    stopVideoWake();
    const lock = wakeLock.current;
    wakeLock.current = null;
    void lock?.release().catch(() => {});
  }

  async function finish(reason: 'released' | 'lost' | 'hidden' | 'network' | 'rejected' | 'offline-unavailable') {
    const run = runRef.current;
    if (!run || run.ending) return;
    run.ending = true;
    if (run.pauseTimer) clearTimeout(run.pauseTimer);
    setPaused(false);
    // a run waiting for a new press ends at the moment the system cancelled the touch
    const endAt = run.pausedAt ?? performance.now();
    const endedWall = Date.now() - (performance.now() - endAt);
    dlog('finish', { reason, ms: Math.round(endAt - run.startedAt), vis: document.visibilityState, focus: document.hasFocus() });
    flushLog();
    if (run.beatTimer) clearTimeout(run.beatTimer);
    letSleep();
    const localMs = endAt - run.startedAt;
    frozenRef.current = localMs / 1000;
    if (timerRef.current) timerRef.current.textContent = formatMs(localMs);
    cooldownUntil.current = performance.now() + 700;
    setPhase('result');
    const user = userRef.current;
    const best = bestRef.current;
    setResult({ ms: localMs, previousBest: best, note: null, saved: false });

    // (a failed start has already settled; waiting for it here would wait for itself)
    if (!run.startFailed) await run.start;
    let ms = 0;
    let note: string | null = reason === 'released' ? null : NOTES[reason] ?? null;
    let saved = false;
    let previousBest = best;
    if (run.offline) {
      // played without the server: timed on the device, signed, uploaded when online
      ms = Math.min(Math.round(localMs), MAX_RUN_MS);
      note = reason === 'released' ? NOTES.offline : note;
      if (ms < OFFLINE_MIN_MS) {
        // too short to be worth a permit: give it back, nothing is saved
        returnPermit(run.offline);
        dlog('offline run too short', { ms });
        ms = 0;
        note = 'Zu kurz – Offline-Läufe zählen ab 1 Sekunde.';
      } else try {
        await queueRun(run.offline, ms, run.startedWall, endedWall);
        void syncOffline();
      } catch (err) {
        dlog('offline queue FAILED', (err as Error).name);
        ms = 0;
        note = 'Offline-Lauf konnte nicht gesichert werden.';
      }
    } else if (!run.token) {
      // the start never reached the server and there was no permit
      note = NOTES[run.startFailed === 'offline' ? 'offline-unavailable' : 'network'];
    } else {
      try {
        const r = await api.end(run.token, Math.round(localMs));
        ms = r.ms;
        saved = true;
        dlog('api-end ok', { ms: r.ms, cut: r.cut });
        if (r.cut && !note) note = 'Letzte Sekunden nicht bestätigt';
        if (user) previousBest = Math.max(previousBest, r.previousBest);
        if (!user && run.claimSecret) addRun({ sid: r.sid, secret: run.claimSecret, ms, at: Date.now() });
      } catch (err) {
        dlog('api-end FAILED', { error: (err as Error).name, status: (err as { status?: number }).status });
        note = NOTES.network;
      }
    }
    if (timerRef.current) timerRef.current.textContent = formatMs(ms);
    frozenRef.current = ms / 1000;
    runRef.current = null;
    dlogRunStop();
    setLocalBest(ms);
    setBest((b) => Math.max(b, ms));
    setResult({ ms, previousBest, note, saved });
    if (user && saved) void refreshProfile();
  }

  /* ---------- input ---------- */

  function onPointerDown(e: React.PointerEvent) {
    const { cx, cy, u } = geo.current;
    const dist = Math.hypot(e.clientX - cx, e.clientY - cy) / u;
    const info = {
      type: e.pointerType, id: e.pointerId, primary: e.isPrimary, trusted: e.isTrusted,
      x: Math.round(e.clientX), y: Math.round(e.clientY), dist: +dist.toFixed(3),
      w: Math.round(e.width), h: Math.round(e.height), pressure: e.pressure,
    };
    const waiting = runRef.current;
    if (waiting && waiting.pausedAt !== null && !waiting.ending && e.isTrusted && e.isPrimary && dist <= DOT_R) {
      // the system cancelled the touch, the player puts the finger back: the same run goes on
      if (waiting.pauseTimer) clearTimeout(waiting.pauseTimer);
      dlog('resumed', { ...info, gap: Math.round(performance.now() - waiting.pausedAt) });
      waiting.pausedAt = null;
      waiting.pauseTimer = null;
      waiting.resumes++;
      waiting.pointerId = e.pointerId;
      waiting.finger = { x: e.clientX, y: e.clientY };
      waiting.offSince = null;
      e.preventDefault();
      stageRef.current?.setPointerCapture(e.pointerId);
      setPaused(false);
      return;
    }
    if (!e.isTrusted || !e.isPrimary || runRef.current || sheetRef.current) {
      dlog('down-ignored', { ...info, run: !!runRef.current, sheet: sheetRef.current });
      return;
    }
    if (performance.now() < cooldownUntil.current) return void dlog('down-ignored', { ...info, why: 'cooldown' });
    if (dist > DOT_R) return void dlog('down-ignored', { ...info, why: 'outside dot' });
    dlogRunStart();
    dlog('down', info);
    e.preventDefault();
    stageRef.current?.setPointerCapture(e.pointerId);
    begin(e);
  }

  function onPointerMove(e: React.PointerEvent) {
    const run = runRef.current;
    if (!run || e.pointerId !== run.pointerId) return;
    if (!e.isTrusted) return void finish('rejected');
    run.finger = { x: e.clientX, y: e.clientY };
  }

  function onPointerEnd(e: React.PointerEvent) {
    const run = runRef.current;
    if (!run || e.pointerId !== run.pointerId) return;
    if (run.pausedAt !== null) return; // already waiting (the lostpointercapture after a cancel)
    dlog('pointer-end', { type: e.type, id: e.pointerId, x: Math.round(e.clientX), y: Math.round(e.clientY), pressure: e.pressure, ms: Math.round(performance.now() - run.startedAt) });
    if (e.type === 'pointercancel' && !run.ending && document.visibilityState === 'visible') {
      // the system took the touch away (notification, pop-up): wait a moment for a new press
      run.pausedAt = performance.now();
      run.pauseTimer = window.setTimeout(() => void finish('released'), PAUSE_MS);
      setPaused(true);
      dlog('pointer-cancel: waiting for a new press', { resumes: run.resumes });
      return;
    }
    void finish('released');
  }

  useEffect(() => {
    const hide = () => {
      dlog('visibilitychange', document.visibilityState);
      if (document.visibilityState === 'hidden') void finish('hidden');
    };
    // A blur alone (a pop-up, a heads-up notification, the Samsung edge panel) does not end a run:
    // as long as the page is visible, the finger on the dot is what counts. Leaving the page
    // (visibilitychange) and a cancelled touch (pointercancel) still end it.
    const blur = () => dlog('window blur', { vis: document.visibilityState, focus: document.hasFocus() });
    const note = (name: string) => () => dlog(name, { win: `${window.innerWidth}x${window.innerHeight}` });
    const extra: [EventTarget, string, () => void][] = [
      [window, 'focus', note('window focus')],
      [window, 'pagehide', () => { dlog('pagehide'); flushLog(); }],
      [window, 'resize', note('resize')],
      [window, 'orientationchange', note('orientationchange')],
      [document, 'freeze', note('freeze')],
    ];
    for (const [t, n, f] of extra) t.addEventListener(n, f);
    document.addEventListener('visibilitychange', hide);
    window.addEventListener('blur', blur);
    const touch = (ev: TouchEvent) => {
      if (runRef.current) dlog(ev.type, { touches: ev.touches.length, changed: ev.changedTouches.length });
    };
    const stageEl = stageRef.current!;
    stageEl.addEventListener('touchcancel', touch);
    stageEl.addEventListener('touchend', touch);
    // iOS: stop long-press callouts and scrolling everywhere
    const stop = (ev: TouchEvent) => ev.preventDefault();
    const stage = stageRef.current!;
    stage.addEventListener('touchstart', stop, { passive: false });
    stage.addEventListener('touchmove', stop, { passive: false });
    return () => {
      document.removeEventListener('visibilitychange', hide);
      window.removeEventListener('blur', blur);
      for (const [t, n, f] of extra) t.removeEventListener(n, f);
      stageEl.removeEventListener('touchcancel', touch);
      stageEl.removeEventListener('touchend', touch);
      stage.removeEventListener('touchstart', stop);
      stage.removeEventListener('touchmove', stop);
    };
  });

  /* ---------- view ---------- */

  const holding = phase === 'holding';
  const isRecord = result && result.saved && result.ms > 0 && result.ms > result.previousBest && result.previousBest > 0;

  return (
    <main className={`app ${holding ? 'is-holding' : ''}`}>
      <div ref={haloRef} className="halo" aria-hidden />
      <canvas ref={canvasRef} className="fx" aria-hidden />

      <header className="chrome top">
        <div className="best">
          {best > 0 && (
            <>
              <span className="label">Bestzeit</span>
              <span className="value">{formatMs(best)}</span>
            </>
          )}
        </div>
        {authReady && (
          <div className="top-actions">
            {!user && (
              <button className="signin-pill" onClick={() => setSheet('signin')}>
                Anmelden
              </button>
            )}
            <button className="burger" onClick={() => setSheet('menu')} aria-label={openInvites ? 'Menü, offene Einladungen' : 'Menü'}>
              <span className="lines" />
              {openInvites > 0 && <span className="dot-badge" aria-hidden="true" />}
            </button>
          </div>
        )}
      </header>

      <div
        ref={stageRef}
        className="stage"
        onPointerDown={onPointerDown}
        onPointerMove={onPointerMove}
        onPointerUp={onPointerEnd}
        onPointerCancel={onPointerEnd}
        onLostPointerCapture={onPointerEnd}
        onContextMenu={(e) => e.preventDefault()}
      >
        <div ref={timerRef} className={`timer ${phase === 'idle' ? 'hidden' : ''}`}>
          0:00.0
        </div>
        <div ref={dotRef} className="dot" />
        {paused && <p className="pause-hint">Finger wieder auflegen</p>}
        <div ref={toastRef} className="toast" />
      </div>

      <footer className="chrome bottom">
        {phase === 'idle' && <p className="hint">Halte den Punkt</p>}
        {phase === 'result' && result && (
          <div className="result">
            {isRecord && <p className="record">Neuer Rekord</p>}
            {result.note && <p className="note">{result.note}</p>}
            {!user && result.saved && result.ms > 0 && (
              <button className="cta" onClick={() => setSheet('signin')}>
                Anmelden und Zeit speichern
              </button>
            )}
            {user && isRecord && profile?.rank && <p className="note">Platz {profile.rank} der Bestenliste</p>}
          </div>
        )}
      </footer>

      {sheet === 'menu' && (
        <MenuSheet user={user} profile={profile} invites={openInvites} onPick={(t) => setSheet(t)} onClose={() => setSheet(null)} />
      )}
      {sheet === 'diag' && <DiagSheet signedIn={!!user} onClose={() => setSheet(null)} />}
      {sheet === 'lists' && user && <ListsSheet onClose={() => setSheet(null)} />}
      {sheet === 'admin' && profile?.admin && <AdminSheet onClose={() => setSheet(null)} />}
      {sheet === 'signin' && <SignInSheet onClose={() => setSheet(null)} />}
      {sheet === 'onboarding' && user && (
        <OnboardingSheet
          user={user}
          initial={profile}
          onDone={() => {
            setSheet(null);
            void refreshProfile();
          }}
          onCancel={profile?.name ? () => setSheet('account') : undefined}
        />
      )}
      {sheet === 'account' && user && profile && (
        <AccountSheet profile={profile} onEdit={() => setSheet('onboarding')} onClose={() => setSheet(null)} />
      )}
      {sheet === 'leaderboard' && (
        <LeaderboardSheet me={profile} signedIn={!!user && !!profile?.name} onClose={() => setSheet(null)} />
      )}
    </main>
  );
}

