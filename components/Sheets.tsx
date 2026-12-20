'use client';
import { useEffect, useState, type ReactNode } from 'react';
import { api, type AdminData, type AdminPlayer, type Entry, type Profile } from '@/lib/client/api';
import { IconAdmin, IconBoard, IconProfile, IconSignIn, IconSignOut } from './Icons';
import { signIn, signOut, type User } from '@/lib/client/firebase';
import { AVATARS, NAME_MAX, cleanName, formatMs } from '@/lib/shared/protocol';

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
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  async function go() {
    setBusy(true);
    setError('');
    try {
      await signIn();
      onClose();
    } catch (e) {
      const code = (e as { code?: string }).code ?? '';
      setError(AUTH_ERRORS[code] ?? 'Anmeldung fehlgeschlagen.');
    } finally {
      setBusy(false);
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
        <button className="btn google" disabled={busy} onClick={go}>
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
        <span className="account-icon"><IconProfile size={34} /></span>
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
            <span className="mi"><IconProfile /></span>
            <span>{profile?.name ?? 'Profil'}</span>
          </button>
        ) : (
          <button onClick={() => onPick('signin')}>
            <span className="mi"><IconSignIn /></span>
            <span>Anmelden</span>
          </button>
        )}
        <button onClick={() => onPick('leaderboard')}>
          <span className="mi"><IconBoard /></span>
          <span>Bestenliste</span>
        </button>
        {profile?.admin && (
          <button onClick={() => onPick('admin')}>
            <span className="mi"><IconAdmin /></span>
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
            <span className="mi"><IconSignOut /></span>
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
  return (
    <Sheet onClose={onClose} label="Verwaltung">
      <h2>Verwaltung</h2>
      <PlayersPanel />
    </Sheet>
  );
}
