'use client';
import { useCallback, useEffect, useState, type ReactNode } from 'react';
import { api, type AdminData, type AdminPlayer, type Entry, type GroupBoard, type GroupInfo, type Profile } from '@/lib/client/api';
import { IconAdmin, IconBoard, IconProfile, IconSignIn, IconSignOut } from './Icons';
import { signIn, signOut, type User } from '@/lib/client/firebase';
import { AVATARS, GROUP_NAME_MAX, NAME_MAX, cleanGroupName, cleanName, formatMs } from '@/lib/shared/protocol';

function Sheet({
  children, onClose, label, side = false,
}: { children: ReactNode; onClose?: () => void; label: string; side?: boolean }) {
  const [closing, setClosing] = useState(false);
  const close = useCallback(() => {
    if (!onClose) return;
    if (!side) return onClose();
    setClosing(true);
    setTimeout(onClose, 220);
  }, [onClose, side]);
  useEffect(() => {
    const esc = (e: KeyboardEvent) => e.key === 'Escape' && close();
    window.addEventListener('keydown', esc);
    return () => window.removeEventListener('keydown', esc);
  }, [close]);
  return (
    <div className={`sheet-backdrop${side ? ' side' : ''}${closing ? ' closing' : ''}`} onClick={close}>
      <section className={`sheet${side ? ' side' : ''}`} role="dialog" aria-label={label} onClick={(e) => e.stopPropagation()}>
        {!side && <div className="grabber" />}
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

const GROUP_ERRORS: Record<string, string> = {
  'no-player': 'Diesen Namen gibt es nicht.',
  'already-member': 'Ist schon dabei.',
  full: 'Die Gruppe ist voll.',
  'too-many-groups': 'Du hast schon die maximale Zahl an Gruppen.',
  'need-name': 'Lege zuerst deinen Namen fest.',
  'bad-name': 'Der Name passt nicht (2 bis 24 Zeichen).',
  'not-found': 'Diese Gruppe gibt es nicht mehr.',
};
const groupError = (e: unknown) => GROUP_ERRORS[(e as Error).message] ?? 'Hat nicht geklappt.';

function Board({ entries, me, onRemove }: { entries: (Entry & { me?: boolean; owner?: boolean })[]; me?: string | null; onRemove?: (name: string) => void }) {
  return (
    <ol className="board">
      {entries.map((e, i) => (
        <li key={e.name} className={e.me || me === e.name ? 'me' : ''}>
          <span className="rank">{e.ms ? i + 1 : '–'}</span>
          <span className="who">
            <span className="e">{e.emoji}</span>
            <span className="n">{e.name}</span>
          </span>
          <span className="ms">{e.ms ? formatMs(e.ms) : '–'}</span>
          {onRemove && !e.owner && (
            <button className="remove" aria-label={`${e.name} entfernen`} onClick={() => onRemove(e.name)}>
              <svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" aria-hidden="true">
                <path d="M6.5 6.5l11 11M17.5 6.5l-11 11" />
              </svg>
            </button>
          )}
        </li>
      ))}
    </ol>
  );
}

/** The leaderboard: everyone, or one of my groups. */
export function LeaderboardSheet({ me, signedIn, onClose }: { me: Profile | null; signedIn: boolean; onClose: () => void }) {
  const [tab, setTab] = useState<string>('all'); // 'all', 'new' or a group id
  const [entries, setEntries] = useState<Entry[] | null>(null);
  const [failed, setFailed] = useState(false);
  const [groups, setGroups] = useState<GroupInfo[]>([]);

  const loadGroups = () => {
    if (signedIn) api.groups().then((r) => setGroups(r.groups), () => {});
  };
  useEffect(() => {
    api.leaderboard().then(
      (r) => setEntries(r.entries),
      () => setFailed(true),
    );
    loadGroups();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [signedIn]);

  return (
    <Sheet onClose={onClose} label="Bestenliste">
      <h2>Bestenliste</h2>
      {signedIn && (
        <div className="chips tabs" role="tablist">
          <button className={tab === 'all' ? 'on' : ''} onClick={() => setTab('all')}>
            Alle
          </button>
          {groups.map((g) => (
            <button key={g.id} className={tab === g.id ? 'on' : ''} onClick={() => setTab(g.id)}>
              {g.name}
            </button>
          ))}
          <button className={`add ${tab === 'new' ? 'on' : ''}`} onClick={() => setTab('new')}>
            + Gruppe
          </button>
        </div>
      )}

      {tab === 'all' && (
        <>
          {failed && <p className="muted">Konnte nicht geladen werden.</p>}
          {!entries && !failed && <p className="muted">Lädt …</p>}
          {entries?.length === 0 && <p className="muted">Noch niemand. Sei die erste Person.</p>}
          {entries && entries.length > 0 && <Board entries={entries} me={me?.name} />}
          {!signedIn && <p className="fine">Melde dich an, um eigene Bestenlisten mit Freunden oder Kollegen anzulegen.</p>}
        </>
      )}

      {tab === 'new' && (
        <NewGroup
          onCreated={(id) => {
            loadGroups();
            setTab(id);
          }}
        />
      )}

      {tab !== 'all' && tab !== 'new' && (
        <GroupView
          key={tab}
          id={tab}
          onGone={() => {
            loadGroups();
            setTab('all');
          }}
          onChanged={loadGroups}
        />
      )}
    </Sheet>
  );
}

function NewGroup({ onCreated }: { onCreated: (id: string) => void }) {
  const [name, setName] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  async function create() {
    setBusy(true);
    setError('');
    try {
      const r = await api.groupAction('create', { name });
      onCreated(r.id!);
    } catch (e) {
      setError(groupError(e));
    } finally {
      setBusy(false);
    }
  }
  return (
    <div className="stack">
      <p className="muted">Eine eigene Bestenliste, etwa für Freunde oder das Büro. Du fügst Leute über ihren Namen hinzu.</p>
      <input
        className="name-input"
        placeholder="Name der Gruppe"
        maxLength={GROUP_NAME_MAX}
        value={name}
        onChange={(e) => setName(e.target.value)}
        onKeyDown={(e) => e.key === 'Enter' && cleanGroupName(name) && void create()}
      />
      <button className="btn primary" disabled={busy || !cleanGroupName(name)} onClick={create}>
        Gruppe anlegen
      </button>
      {error && <p className="error">{error}</p>}
    </div>
  );
}

function GroupView({ id, onGone, onChanged }: { id: string; onGone: () => void; onChanged: () => void }) {
  const [board, setBoard] = useState<GroupBoard | null>(null);
  const [failed, setFailed] = useState(false);
  const [editing, setEditing] = useState(false);
  const [add, setAdd] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [confirm, setConfirm] = useState(false);

  const load = () => api.group(id).then(setBoard, () => setFailed(true));
  useEffect(() => {
    void load();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [id]);

  async function act(action: 'add' | 'remove' | 'delete', name?: string) {
    setBusy(true);
    setError('');
    try {
      await api.groupAction(action, { id, name });
      if (action === 'delete' || (action === 'remove' && board?.entries.find((e) => e.me)?.name === name)) return onGone();
      if (action === 'add') setAdd('');
      await load();
      onChanged();
    } catch (e) {
      setError(groupError(e));
    } finally {
      setBusy(false);
    }
  }

  if (failed) return <p className="muted">Konnte nicht geladen werden.</p>;
  if (!board) return <p className="muted">Lädt …</p>;
  const myName = board.entries.find((e) => e.me)?.name;

  return (
    <div className="stack">
      <Board entries={board.entries} onRemove={board.owner && editing ? (n) => void act('remove', n) : undefined} />
      {board.entries.length === 1 && board.owner && <p className="muted">Noch allein hier. Füge Leute über ihren Namen hinzu.</p>}

      {board.owner && (
        <>
          <div className="add-row">
            <input
              className="name-input"
              placeholder="Name hinzufügen"
              maxLength={NAME_MAX}
              value={add}
              onChange={(e) => setAdd(e.target.value)}
              onKeyDown={(e) => e.key === 'Enter' && cleanName(add) && void act('add', add)}
            />
            <button className="btn" disabled={busy || !cleanName(add)} onClick={() => void act('add', add)}>
              Hinzufügen
            </button>
          </div>
          {error && <p className="error">{error}</p>}
          <div className="group-foot">
            {board.entries.length > 1 && (
              <button className="link" onClick={() => setEditing(!editing)}>
                {editing ? 'Fertig' : 'Mitglieder entfernen'}
              </button>
            )}
            <button className="link danger" disabled={busy} onClick={() => (confirm ? void act('delete') : setConfirm(true))}>
              {confirm ? 'Wirklich löschen?' : 'Gruppe löschen'}
            </button>
          </div>
        </>
      )}

      {!board.owner && myName && (
        <>
          {error && <p className="error">{error}</p>}
          <div className="group-foot">
            <button className="link danger" disabled={busy} onClick={() => (confirm ? void act('remove', myName) : setConfirm(true))}>
              {confirm ? 'Wirklich verlassen?' : 'Gruppe verlassen'}
            </button>
          </div>
        </>
      )}
    </div>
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
    <Sheet onClose={onClose} label="Menü" side>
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
