'use client';
import { useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { api, type AdminData, type AdminPlayer, type AdminRun, type Entry, type Profile, type TraceSegment } from '@/lib/client/api';
import { signIn, signOut, type ProviderId, type User } from '@/lib/client/firebase';
import { AVATARS, DOT_R, NAME_MAX, cleanName, formatMs } from '@/lib/shared/protocol';

function Sheet({ children, onClose, label }: { children: ReactNode; onClose?: () => void; label: string }) {
  useEffect(() => {
    const esc = (e: KeyboardEvent) => e.key === 'Escape' && onClose?.();
    window.addEventListener('keydown', esc);
    return () => window.removeEventListener('keydown', esc);
  }, [onClose]);
  return (
    <div className="sheet-backdrop" onClick={onClose}>
      <section className="sheet" role="dialog" aria-label={label} onClick={(e) => e.stopPropagation()}>
        <div className="grabber" />
        {children}
      </section>
    </div>
  );
}

/* ---------- sign in ---------- */

const AUTH_ERRORS: Record<string, string> = {
  'auth/popup-closed-by-user': '',
  'auth/cancelled-popup-request': '',
  'auth/popup-blocked': 'Das Anmeldefenster wurde blockiert. Bitte Pop-ups erlauben.',
  'auth/operation-not-allowed': 'Diese Anmeldung ist noch nicht freigeschaltet.',
  'auth/account-exists-with-different-credential': 'Diese E-Mail nutzt bereits eine andere Anmeldung.',
};

export function SignInSheet({ onClose }: { onClose: () => void }) {
  const [busy, setBusy] = useState<ProviderId | null>(null);
  const [error, setError] = useState('');
  async function go(p: ProviderId) {
    setBusy(p);
    setError('');
    try {
      await signIn(p);
      onClose();
    } catch (e) {
      const code = (e as { code?: string }).code ?? '';
      setError(AUTH_ERRORS[code] ?? 'Anmeldung fehlgeschlagen.');
    } finally {
      setBusy(null);
    }
  }
  return (
    <Sheet onClose={onClose} label="Anmelden">
      <h2>Anmelden</h2>
      <p className="muted">
        Deine Zeiten werden gespeichert und erscheinen in der Bestenliste. Was du bisher ohne Konto gespielt hast,
        wird übernommen.
      </p>
      <div className="stack">
        <button className="btn apple" disabled={!!busy} onClick={() => go('apple')}>
          <svg viewBox="0 0 17 20" width="15" height="18" aria-hidden>
            <path
              fill="currentColor"
              d="M14.1 10.6c0-2.6 2.1-3.8 2.2-3.9-1.2-1.8-3.1-2-3.8-2-1.6-.2-3.1.9-3.9.9-.8 0-2-.9-3.4-.9-1.7 0-3.3 1-4.2 2.6-1.8 3.1-.5 7.7 1.3 10.2.8 1.2 1.8 2.6 3.1 2.6 1.3-.1 1.7-.8 3.3-.8 1.5 0 1.9.8 3.3.8 1.4 0 2.2-1.2 3.1-2.5 1-1.4 1.3-2.8 1.4-2.8-.1 0-2.7-1-2.7-4.2ZM11.6 3c.7-.9 1.2-2 1-3.2-1 0-2.3.7-3 1.6-.7.8-1.2 2-1.1 3.1 1.2.1 2.3-.6 3.1-1.5Z"
            />
          </svg>
          Mit Apple anmelden
        </button>
        <button className="btn google" disabled={!!busy} onClick={() => go('google')}>
          <svg viewBox="0 0 18 18" width="17" height="17" aria-hidden>
            <path fill="#4285F4" d="M17.6 9.2c0-.6-.1-1.2-.2-1.8H9v3.4h4.8a4.1 4.1 0 0 1-1.8 2.7v2.2h2.9c1.7-1.6 2.7-3.9 2.7-6.5Z" />
            <path fill="#34A853" d="M9 18c2.4 0 4.5-.8 6-2.2l-2.9-2.2c-.8.5-1.8.9-3.1.9-2.4 0-4.4-1.6-5.1-3.7H.9v2.3A9 9 0 0 0 9 18Z" />
            <path fill="#FBBC05" d="M3.9 10.8a5.4 5.4 0 0 1 0-3.5V5H.9a9 9 0 0 0 0 8.1l3-2.3Z" />
            <path fill="#EA4335" d="M9 3.6c1.3 0 2.5.5 3.5 1.4l2.6-2.6A9 9 0 0 0 .9 5l3 2.3C4.6 5.2 6.6 3.6 9 3.6Z" />
          </svg>
          Mit Google anmelden
        </button>
      </div>
      {error && <p className="error">{error}</p>}
      <p className="fine">Ohne Anmeldung kannst du weiterspielen, deine Zeiten bleiben dann nur auf diesem Gerät.</p>
    </Sheet>
  );
}

/* ---------- onboarding: name and emoji ---------- */

const NAME_ERRORS: Record<string, string> = {
  'name-taken': 'Dieser Name ist schon vergeben.',
  'bad-name': 'Nur Buchstaben, Ziffern, Leerzeichen, Punkt, Strich und Unterstrich.',
};

function suggestName(user: User): string {
  const first = (user.displayName ?? '').split(' ')[0] ?? '';
  return cleanName(first) ?? '';
}

export function OnboardingSheet({
  user, initial, onDone, onCancel,
}: {
  user: User;
  initial: Profile | null;
  onDone: () => void;
  onCancel?: () => void;
}) {
  const [name, setName] = useState(initial?.name ?? suggestName(user));
  const [emoji, setEmoji] = useState<string>(initial?.emoji ?? '');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const valid = !!cleanName(name) && !!emoji;
  const isNew = !initial?.name;

  async function save() {
    const clean = cleanName(name);
    if (!clean || !emoji) return;
    setBusy(true);
    setError('');
    try {
      await api.saveProfile(clean, emoji);
      onDone();
    } catch (e) {
      setError(NAME_ERRORS[(e as Error).message] ?? 'Speichern fehlgeschlagen.');
    } finally {
      setBusy(false);
    }
  }

  return (
    <Sheet onClose={onCancel} label="Profil">
      <h2>{isNew ? 'Willkommen' : 'Profil bearbeiten'}</h2>
      <p className="muted">{isNew ? 'Wähle deinen Namen und deinen Avatar für die Bestenliste.' : ' '}</p>
      <div className="preview">
        <span className="preview-emoji">{emoji || '?'}</span>
        <input
          className="name-input"
          value={name}
          maxLength={NAME_MAX}
          placeholder="Dein Name"
          autoComplete="nickname"
          enterKeyHint="done"
          onChange={(e) => setName(e.target.value)}
          onKeyDown={(e) => e.key === 'Enter' && valid && save()}
        />
      </div>
      <div className="emoji-grid" role="radiogroup" aria-label="Avatar">
        {AVATARS.map((a) => (
          <button
            key={a}
            role="radio"
            aria-checked={emoji === a}
            className={`emoji ${emoji === a ? 'on' : ''}`}
            onClick={() => setEmoji(a)}
          >
            {a}
          </button>
        ))}
      </div>
      {error && <p className="error">{error}</p>}
      <button className="btn primary" disabled={!valid || busy} onClick={save}>
        {busy ? 'Speichere …' : 'Fertig'}
      </button>
      {isNew && (
        <button className="link small" onClick={() => signOut()}>
          Abmelden
        </button>
      )}
    </Sheet>
  );
}

/* ---------- account ---------- */

export function AccountSheet({ profile, onEdit, onClose }: { profile: Profile; onEdit: () => void; onClose: () => void }) {
  return (
    <Sheet onClose={onClose} label="Profil">
      <div className="account-head">
        <span className="big-emoji">{profile.emoji}</span>
        <h2>{profile.name}</h2>
        {profile.admin && <span className="badge">Admin</span>}
      </div>
      <dl className="stats">
        <div>
          <dt>Bestzeit</dt>
          <dd>{formatMs(profile.bestMs)}</dd>
        </div>
        <div>
          <dt>Platz</dt>
          <dd>{profile.rank ?? '–'}</dd>
        </div>
        <div>
          <dt>Läufe</dt>
          <dd>{profile.runs}</dd>
        </div>
        <div>
          <dt>Gesamt</dt>
          <dd>{formatMs(profile.totalMs, false)}</dd>
        </div>
      </dl>
      <div className="stack">
        <button className="btn" onClick={onEdit}>
          Profil bearbeiten
        </button>
        <button
          className="link small"
          onClick={async () => {
            await signOut();
            onClose();
          }}
        >
          Abmelden
        </button>
      </div>
    </Sheet>
  );
}

/* ---------- leaderboard ---------- */

export function LeaderboardSheet({ me, onClose }: { me: Profile | null; onClose: () => void }) {
  const [entries, setEntries] = useState<Entry[] | null>(null);
  const [failed, setFailed] = useState(false);

  useEffect(() => {
    api.leaderboard().then(
      (r) => setEntries(r.entries),
      () => setFailed(true),
    );
  }, []);

  return (
    <Sheet onClose={onClose} label="Bestenliste">
      <h2>Bestenliste</h2>
      {failed && <p className="muted">Konnte nicht geladen werden.</p>}
      {!entries && !failed && <p className="muted">Lädt …</p>}
      {entries?.length === 0 && <p className="muted">Noch niemand. Sei die erste Person.</p>}
      {entries && entries.length > 0 && (
        <ol className="board">
          {entries.map((e, i) => (
            <li key={e.name} className={me?.name === e.name ? 'me' : ''}>
              <span className="rank">{i + 1}</span>
              <span className="who">
                <span className="e">{e.emoji}</span>
                <span className="n">{e.name}</span>
              </span>
              <span className="ms">{formatMs(e.ms)}</span>
            </li>
          ))}
        </ol>
      )}
    </Sheet>
  );
}

/* ---------- menu ---------- */

export type MenuTarget = 'signin' | 'account' | 'leaderboard' | 'admin';

export function MenuSheet({
  user, profile, onPick, onClose,
}: {
  user: User | null;
  profile: Profile | null;
  onPick: (t: MenuTarget) => void;
  onClose: () => void;
}) {
  return (
    <Sheet onClose={onClose} label="Menü">
      <nav className="menu">
        {user ? (
          <button onClick={() => onPick('account')}>
            <span className="mi">{profile?.emoji ?? '·'}</span>
            <span>{profile?.name ?? 'Profil'}</span>
          </button>
        ) : (
          <button onClick={() => onPick('signin')}>
            <span className="mi">→</span>
            <span>Anmelden</span>
          </button>
        )}
        <button onClick={() => onPick('leaderboard')}>
          <span className="mi">≡</span>
          <span>Bestenliste</span>
        </button>
        {profile?.admin && (
          <button onClick={() => onPick('admin')}>
            <span className="mi">⚙</span>
            <span>Verwaltung</span>
          </button>
        )}
        {user && (
          <button
            className="quiet"
            onClick={async () => {
              await signOut();
              onClose();
            }}
          >
            <span className="mi">←</span>
            <span>Abmelden</span>
          </button>
        )}
      </nav>
    </Sheet>
  );
}

/* ---------- admin ---------- */

const ACTION_LABEL = {
  ban: 'Sperren',
  unban: 'Entsperren',
  'reset-name': 'Name zurücksetzen',
  'reset-best': 'Bestzeit löschen',
} as const;

function PlayersPanel() {
  const [data, setData] = useState<AdminData | null>(null);
  const [error, setError] = useState('');
  const [query, setQuery] = useState('');
  const [open, setOpen] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const load = () =>
    api.adminPlayers().then(
      (d) => setData(d),
      () => setError('Konnte nicht geladen werden.'),
    );
  useEffect(() => {
    void load();
  }, []);

  async function act(p: AdminPlayer, action: keyof typeof ACTION_LABEL) {
    const who = p.name ?? p.uid.slice(0, 8);
    if (action !== 'unban' && !confirm(`${ACTION_LABEL[action]}: ${who}?`)) return;
    setBusy(true);
    try {
      await api.adminAction(p.uid, action);
      await load();
    } catch {
      setError('Aktion fehlgeschlagen.');
    } finally {
      setBusy(false);
    }
  }

  const q = query.trim().toLowerCase();
  const list = data?.players.filter((p) => !q || (p.name ?? '').toLowerCase().includes(q) || p.uid.startsWith(query.trim()));

  return (
    <>
      {data && (
        <dl className="stats">
          <div>
            <dt>Spieler</dt>
            <dd>{data.totals.players}</dd>
          </div>
          <div>
            <dt>Läufe</dt>
            <dd>{data.totals.runs}</dd>
          </div>
        </dl>
      )}
      <input className="name-input" placeholder="Suchen" value={query} onChange={(e) => setQuery(e.target.value)} />
      {error && <p className="error">{error}</p>}
      {!data && !error && <p className="muted">Lädt …</p>}
      <ol className="board admin">
        {list?.map((p) => (
          <li key={p.uid} className={p.banned ? 'banned' : ''} onClick={() => setOpen(open === p.uid ? null : p.uid)}>
            <div className="row">
              <span className="who">
                <span className="e">{p.emoji ?? '·'}</span>
                <span className="n">{p.name ?? <i className="muted">ohne Namen</i>}</span>
              </span>
              <span className="ms">{formatMs(p.bestMs)}</span>
            </div>
            {open === p.uid && (
              <div className="actions" onClick={(e) => e.stopPropagation()}>
                <span className="fine">
                  {p.runs} Läufe · {p.uid}
                  {p.banned ? ' · gesperrt' : ''}
                </span>
                <div className="chips">
                  <button disabled={busy} onClick={() => act(p, p.banned ? 'unban' : 'ban')}>
                    {p.banned ? ACTION_LABEL.unban : ACTION_LABEL.ban}
                  </button>
                  <button disabled={busy} onClick={() => act(p, 'reset-name')}>
                    {ACTION_LABEL['reset-name']}
                  </button>
                  <button disabled={busy} onClick={() => act(p, 'reset-best')}>
                    {ACTION_LABEL['reset-best']}
                  </button>
                </div>
              </div>
            )}
          </li>
        ))}
      </ol>
    </>
  );
}

export function AdminSheet({ onClose }: { onClose: () => void }) {
  const [tab, setTab] = useState<'runs' | 'players'>('runs');
  return (
    <Sheet onClose={onClose} label="Verwaltung">
      <h2>Verwaltung</h2>
      <div className="tabs">
        <button className={tab === 'runs' ? 'on' : ''} onClick={() => setTab('runs')}>Läufe</button>
        <button className={tab === 'players' ? 'on' : ''} onClick={() => setTab('players')}>Spieler</button>
      </div>
      {tab === 'runs' ? <RunsPanel /> : <PlayersPanel />}
    </Sheet>
  );
}

const FLAG_LABEL: Record<string, string> = {
  'robotic-tracking': 'Roboterhaft genau',
  'frozen-finger': 'Finger eingefroren',
};
const CUT_LABEL: Record<string, string> = {
  timeout: 'Zeitüberschreitung',
  'finger-off-dot': 'Finger neben Punkt',
  'finger-did-not-follow': 'Finger folgte nicht',
  'too-few-samples': 'Zu wenige Messpunkte',
  'dot-off-path': 'Punkt falsch',
};

function RunsPanel() {
  const [filter, setFilter] = useState<'suspect' | 'top' | 'recent'>('suspect');
  const [runs, setRuns] = useState<AdminRun[] | null>(null);
  const [error, setError] = useState('');
  const [open, setOpen] = useState<AdminRun | null>(null);

  const load = (f = filter) => {
    setRuns(null);
    api.adminRuns(f).then(
      (r) => setRuns(r.runs),
      () => setError('Konnte nicht geladen werden.'),
    );
  };
  useEffect(() => load(filter), [filter]); // eslint-disable-line react-hooks/exhaustive-deps

  if (open) {
    return (
      <RunReview
        run={open}
        onBack={() => setOpen(null)}
        onDone={() => {
          setOpen(null);
          load();
        }}
      />
    );
  }

  return (
    <>
      <div className="chips">
        {(['suspect', 'top', 'recent'] as const).map((f) => (
          <button key={f} className={filter === f ? 'on' : ''} onClick={() => setFilter(f)}>
            {f === 'suspect' ? 'Verdächtig' : f === 'top' ? 'Längste' : 'Neueste'}
          </button>
        ))}
      </div>
      {error && <p className="error">{error}</p>}
      {!runs && !error && <p className="muted">Lädt …</p>}
      {runs?.length === 0 && <p className="muted">Keine Läufe.</p>}
      <ol className="board admin">
        {runs?.map((r) => (
          <li key={r.sid} className={r.verdict === 'cheat' ? 'banned' : ''} onClick={() => setOpen(r)}>
            <div className="row">
              <span className="who">
                <span className="e">{r.emoji ?? '·'}</span>
                <span className="n">{r.name ?? (r.uid ? 'ohne Namen' : 'anonym')}</span>
              </span>
              <span className="ms">{formatMs(r.ms)}</span>
            </div>
            {(r.flags.length > 0 || r.verdict) && (
              <div className="flags">
                {r.flags.map((f) => <span key={f} className="flag">{FLAG_LABEL[f] ?? f}</span>)}
                {r.verdict && <span className={`flag ${r.verdict}`}>{r.verdict === 'cheat' ? 'Betrug' : 'Geprüft'}</span>}
              </div>
            )}
          </li>
        ))}
      </ol>
    </>
  );
}

/** Replays a stored run: the dot's path in red, the finger in white. */
function RunReview({ run, onBack, onDone }: { run: AdminRun; onBack: () => void; onDone: () => void }) {
  const [segments, setSegments] = useState<TraceSegment[] | null>(null);
  const [error, setError] = useState('');
  const [pos, setPos] = useState(0);
  const [playing, setPlaying] = useState(false);
  const [busy, setBusy] = useState(false);
  const canvas = useRef<HTMLCanvasElement>(null);

  useEffect(() => {
    api.adminTrace(run.sid).then(
      (r) => setSegments(r.segments),
      () => setError('Spur konnte nicht geladen werden.'),
    );
  }, [run.sid]);

  // all samples in order: [fx, fy, dx, dy]
  const samples = useMemo(() => {
    const out: number[][] = [];
    for (const seg of segments ?? []) for (let i = 0; i + 3 < seg.s.length; i += 4) out.push(seg.s.slice(i, i + 4));
    return out;
  }, [segments]);

  useEffect(() => {
    if (!playing) return;
    const id = setInterval(() => setPos((p) => (p + 1 >= samples.length ? (setPlaying(false), p) : p + 1)), 50);
    return () => clearInterval(id);
  }, [playing, samples.length]);

  useEffect(() => {
    const c = canvas.current;
    if (!c || samples.length === 0) return;
    const dpr = window.devicePixelRatio || 1;
    const size = c.clientWidth;
    c.width = c.height = size * dpr;
    const ctx = c.getContext('2d')!;
    ctx.scale(dpr, dpr);
    const scale = size / 1.0; // shows -0.5..0.5 U
    const X = (v: number) => size / 2 + v * scale;
    ctx.clearRect(0, 0, size, size);
    ctx.strokeStyle = 'rgba(255,255,255,0.06)';
    ctx.strokeRect(0.5, 0.5, size - 1, size - 1);
    const path = (ix: number, iy: number, colour: string, upTo: number) => {
      ctx.strokeStyle = colour;
      ctx.lineWidth = 1;
      ctx.beginPath();
      samples.slice(0, upTo + 1).forEach((s, i) => (i ? ctx.lineTo(X(s[ix]), X(s[iy])) : ctx.moveTo(X(s[ix]), X(s[iy]))));
      ctx.stroke();
    };
    path(2, 3, 'rgba(255,59,48,0.55)', samples.length - 1);
    path(0, 1, 'rgba(255,255,255,0.35)', pos);
    const cur = samples[Math.min(pos, samples.length - 1)];
    ctx.fillStyle = 'rgba(255,59,48,0.35)';
    ctx.beginPath();
    ctx.arc(X(cur[2]), X(cur[3]), DOT_R * scale, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = '#fff';
    ctx.beginPath();
    ctx.arc(X(cur[0]), X(cur[1]), 3, 0, Math.PI * 2);
    ctx.fill();
  }, [samples, pos]);

  async function rule(verdict: 'cheat' | 'ok') {
    if (verdict === 'cheat' && !confirm('Lauf als Betrug werten? Er zählt dann nicht mehr für die Bestzeit.')) return;
    setBusy(true);
    try {
      await api.adminVerdict(run.sid, verdict);
      onDone();
    } catch {
      setError('Aktion fehlgeschlagen.');
      setBusy(false);
    }
  }

  const st = run.stats;
  return (
    <>
      <button className="link small back" onClick={onBack}>← Zurück</button>
      <div className="review-head">
        <span className="e">{run.emoji ?? '·'}</span>
        <span className="n">{run.name ?? (run.uid ? 'ohne Namen' : 'anonym')}</span>
        <span className="ms">{formatMs(run.ms)}</span>
      </div>
      <p className="fine">
        {run.at ? new Date(run.at).toLocaleString('de-DE') : ''} · {run.beats} Heartbeats
        {run.cut ? ` · gekürzt: ${CUT_LABEL[run.cut] ?? run.cut}` : ''}
        {st && st.seg > 0 ? ` · präzise ${Math.round((st.tight / st.seg) * 100)} %` : ''}
        {st && st.gliding > 0 ? ` · eingefroren ${Math.round((st.frozen / st.gliding) * 100)} %` : ''}
      </p>
      {error && <p className="error">{error}</p>}
      {!segments && !error && <p className="muted">Lädt Spur …</p>}
      {segments && samples.length === 0 && <p className="muted">Keine Spur gespeichert.</p>}
      {samples.length > 0 && (
        <>
          <canvas ref={canvas} className="trace" />
          <div className="scrub">
            <button className="play" onClick={() => setPlaying((p) => !p)} aria-label="Abspielen">
              {playing ? '❚❚' : '▶'}
            </button>
            <input
              type="range"
              min={0}
              max={samples.length - 1}
              value={pos}
              onChange={(e) => {
                setPlaying(false);
                setPos(Number(e.target.value));
              }}
            />
          </div>
          <p className="fine">Rot: Bahn des Punkts. Weiß: Finger. Bei einem Menschen zittert die weiße Linie leicht um die rote.</p>
        </>
      )}
      <div className="stack two">
        <button className="btn" disabled={busy} onClick={() => rule('ok')}>Unbedenklich</button>
        <button className="btn primary" disabled={busy} onClick={() => rule('cheat')}>Betrug</button>
      </div>
    </>
  );
}
