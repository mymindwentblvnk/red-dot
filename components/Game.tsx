'use client';
import { useCallback, useEffect, useRef, useState } from 'react';
import { api, type Profile } from '@/lib/client/api';
import { onUser, type User } from '@/lib/client/firebase';
import { addRun, loadRuns, localBest, removeRuns, setLocalBest } from '@/lib/client/local';
import { Effects, dotStyle, milestoneAt } from '@/lib/client/effects';
import {
  BEAT_MS, DOT_R, ON_DOT_TOLERANCE, SAMPLE_MS, MAX_SAMPLES, formatMs, type Sample, type Vec, dotAt,
} from '@/lib/shared/protocol';
import { AccountSheet, AdminSheet, LeaderboardSheet, MenuSheet, OnboardingSheet, SignInSheet } from './Sheets';

type Phase = 'idle' | 'holding' | 'result';
type Result = { ms: number; previousBest: number; note: string | null; saved: boolean };
type Sheet = 'menu' | 'signin' | 'account' | 'leaderboard' | 'onboarding' | 'admin' | null;

/** What a held run needs between frames. Kept out of React state for speed. */
type Run = {
  pointerId: number;
  startedAt: number; // performance.now()
  finger: { x: number; y: number };
  samples: Sample[];
  lastSample: number;
  token: string | null;
  claimSecret: string | null;
  from: Vec; // the current heartbeat's path: start and one target per leg
  path: Vec[];
  segStart: number; // performance.now() when the path started
  beatTimer: number | null;
  offSince: number | null;
  start: Promise<void>;
  ending: boolean;
  shown: Set<number>;
};

const NOTES: Record<string, string> = {
  lost: 'Punkt verloren',
  hidden: 'App verlassen',
  network: 'Verbindung verloren',
  rejected: 'Lauf nicht bestätigt',
};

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
  const [result, setResult] = useState<Result | null>(null);
  const [user, setUser] = useState<User | null>(null);
  const [authReady, setAuthReady] = useState(false);
  const [profile, setProfile] = useState<Profile | null>(null);
  const [best, setBest] = useState(0);
  const [sheet, setSheet] = useState<Sheet>(null);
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

      let dot: Vec = [0, 0];
      let s = frozenRef.current;
      if (run) {
        dot = dotAt(run.from, run.path, now - run.segStart);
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

  /** Per-frame bookkeeping while holding: samples, off-dot check, milestones. */
  function tick(run: Run, now: number, dot: Vec, s: number) {
    if (run.ending) return;
    const { cx, cy, u } = geo.current;
    const f: Vec = [(run.finger.x - cx) / u, (run.finger.y - cy) / u];
    const off = Math.hypot(f[0] - dot[0], f[1] - dot[1]) > DOT_R * ON_DOT_TOLERANCE;

    if (off) {
      run.offSince ??= now;
      if (now - run.offSince > 250) void finish('lost');
    } else {
      run.offSince = null;
      if (now - run.lastSample >= SAMPLE_MS) {
        run.lastSample = now;
        run.samples.push([Math.round(now - run.segStart), r4(f[0]), r4(f[1]), r4(dot[0]), r4(dot[1])]);
        if (run.samples.length > MAX_SAMPLES) run.samples.shift();
      }
    }

    const whole = Math.floor(s);
    if (!run.shown.has(whole)) {
      run.shown.add(whole);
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
      samples: [],
      lastSample: 0,
      token: null,
      claimSecret: null,
      from: [0, 0],
      path: [],
      segStart: now,
      beatTimer: null,
      offSince: null,
      ending: false,
      shown: new Set([0]),
      start: Promise.resolve(),
    };
    run.start = api.start().then(
      (r) => {
        run.token = r.token;
        run.claimSecret = r.claimSecret;
        scheduleBeat(run);
      },
      () => void finish('network'),
    );
    runRef.current = run;
    setResult(null);
    setPhase('holding');
    navigator.vibrate?.(8);
    void keepAwake();
  }

  function scheduleBeat(run: Run) {
    run.beatTimer = window.setTimeout(async () => {
      if (run.ending || !run.token) return;
      const samples = run.samples.splice(0);
      try {
        const r = await api.beat(run.token, samples);
        if (run.ending) return;
        run.token = r.token;
        // samples taken while waiting belong to the new path, before its start
        const start = performance.now();
        for (const s of run.samples) s[0] -= start - run.segStart;
        run.from = r.from;
        run.path = r.path;
        run.segStart = start;
        scheduleBeat(run);
      } catch (err) {
        const status = (err as { status?: number }).status;
        void finish(status === 409 ? 'rejected' : 'network');
      }
    }, BEAT_MS);
  }

  /** Asks the browser to keep the screen on. Silently does nothing where unsupported. */
  async function keepAwake() {
    wantWake.current = true;
    if (wakeLock.current || !('wakeLock' in navigator)) return;
    try {
      const lock = await navigator.wakeLock.request('screen');
      // the run may already be over by the time the lock arrives
      if (!wantWake.current) return void lock.release();
      wakeLock.current = lock;
      lock.addEventListener('release', () => {
        if (wakeLock.current === lock) wakeLock.current = null;
      });
    } catch {
      /* denied, e.g. battery saver: the run continues without it */
    }
  }

  function letSleep() {
    wantWake.current = false;
    const lock = wakeLock.current;
    wakeLock.current = null;
    void lock?.release().catch(() => {});
  }

  async function finish(reason: 'released' | 'lost' | 'hidden' | 'network' | 'rejected') {
    const run = runRef.current;
    if (!run || run.ending) return;
    run.ending = true;
    if (run.beatTimer) clearTimeout(run.beatTimer);
    letSleep();
    const localMs = performance.now() - run.startedAt;
    frozenRef.current = localMs / 1000;
    cooldownUntil.current = performance.now() + 700;
    setPhase('result');
    const user = userRef.current;
    const best = bestRef.current;
    setResult({ ms: localMs, previousBest: best, note: null, saved: false });

    await run.start;
    let ms = 0;
    let note: string | null = reason === 'released' ? null : NOTES[reason] ?? null;
    let saved = false;
    let previousBest = best;
    if (run.token) {
      try {
        const r = await api.end(run.token, run.samples);
        ms = r.ms;
        saved = true;
        if (r.cut && !note) note = 'Letzte Sekunden nicht bestätigt';
        if (user) previousBest = Math.max(previousBest, r.previousBest);
        if (!user && run.claimSecret) addRun({ sid: r.sid, secret: run.claimSecret, ms, at: Date.now() });
      } catch {
        note = NOTES.network;
      }
    }
    if (timerRef.current) timerRef.current.textContent = formatMs(ms);
    frozenRef.current = ms / 1000;
    runRef.current = null;
    setLocalBest(ms);
    setBest((b) => Math.max(b, ms));
    setResult({ ms, previousBest, note, saved });
    if (user && saved) void refreshProfile();
  }

  /* ---------- input ---------- */

  function onPointerDown(e: React.PointerEvent) {
    if (!e.isTrusted || !e.isPrimary || runRef.current || sheetRef.current) return;
    if (performance.now() < cooldownUntil.current) return;
    const { cx, cy, u } = geo.current;
    if (Math.hypot(e.clientX - cx, e.clientY - cy) > DOT_R * u) return;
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
    void finish('released');
  }

  useEffect(() => {
    const hide = () => document.visibilityState === 'hidden' && void finish('hidden');
    const blur = () => void finish('hidden');
    document.addEventListener('visibilitychange', hide);
    window.addEventListener('blur', blur);
    // iOS: stop long-press callouts and scrolling everywhere
    const stop = (ev: TouchEvent) => ev.preventDefault();
    const stage = stageRef.current!;
    stage.addEventListener('touchstart', stop, { passive: false });
    stage.addEventListener('touchmove', stop, { passive: false });
    return () => {
      document.removeEventListener('visibilitychange', hide);
      window.removeEventListener('blur', blur);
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
            <button className="burger" onClick={() => setSheet('menu')} aria-label="Menü">
              {user && profile?.emoji ? <span className="burger-emoji">{profile.emoji}</span> : <span className="lines" />}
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
            {user && profile?.rank && <p className="note">Platz {profile.rank} der Bestenliste</p>}
          </div>
        )}
      </footer>

      {sheet === 'menu' && (
        <MenuSheet user={user} profile={profile} onPick={(t) => setSheet(t)} onClose={() => setSheet(null)} />
      )}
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
        <LeaderboardSheet me={profile} onClose={() => setSheet(null)} />
      )}
    </main>
  );
}

const r4 = (v: number) => Math.round(v * 1e4) / 1e4;
