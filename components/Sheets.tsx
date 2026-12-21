'use client';
import { useCallback, useEffect, useRef, useState, type PointerEvent as RPointerEvent, type ReactNode } from 'react';
import { api, type SentLog, type AdminData, type Friend, type Friends, type AdminPlayer, type Entry, type GroupBoard, type GroupInfo, type Profile } from '@/lib/client/api';
import { IconAdmin, IconBoard, IconFriends, IconLog, IconProfile, IconSignIn, IconSignOut } from './Icons';
import { clearLog, flushLog, logText } from '@/lib/client/debuglog';
import { deleteOwnAccount, signIn, signOut, type User } from '@/lib/client/firebase';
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

  // The grabber drags the sheet down; far enough (or fast enough) closes it.
  const sheetEl = useRef<HTMLElement>(null);
  const drag = useRef<{ y: number; t: number; dy: number } | null>(null);
  const down = (e: RPointerEvent) => {
    e.currentTarget.setPointerCapture(e.pointerId);
    drag.current = { y: e.clientY, t: e.timeStamp, dy: 0 };
    if (sheetEl.current) sheetEl.current.style.transition = 'none';
  };
  const move = (e: RPointerEvent) => {
    const d = drag.current;
    if (!d || !sheetEl.current) return;
    d.dy = Math.max(0, e.clientY - d.y);
    sheetEl.current.style.transform = `translateY(${d.dy}px)`;
  };
  const up = (e: RPointerEvent) => {
    const d = drag.current;
    const el = sheetEl.current;
    drag.current = null;
    if (!d || !el) return;
    const fast = d.dy > 30 && d.dy / Math.max(1, e.timeStamp - d.t) > 0.5; // px per ms
    el.style.transition = 'transform 0.2s ease';
    if (d.dy > 110 || fast) {
      el.style.transform = 'translateY(100%)';
      setTimeout(() => onClose?.(), 190);
    } else {
      el.style.transform = '';
    }
  };

  return (
    <div className={`sheet-backdrop${side ? ' side' : ''}${closing ? ' closing' : ''}`} onClick={close}>
      <section ref={sheetEl} className={`sheet${side ? ' side' : ''}`} role="dialog" aria-label={label} onClick={(e) => e.stopPropagation()}>
        {!side && (
          <div className="grab" onPointerDown={down} onPointerMove={move} onPointerUp={up} onPointerCancel={up}>
            <div className="grabber" />
          </div>
        )}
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
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');

  async function remove() {
    if (!confirm(`Konto „${profile.name}“ wirklich löschen?\n\nProfil, Name, alle ${profile.runs} Läufe, Bestzeit, Freundschaften und deine Gruppen werden unwiderruflich gelöscht.`)) return;
    setBusy(true);
    setError('');
    try {
      const r = await api.deleteAccount();
      if (!r.account) await deleteOwnAccount(); // the server may not be allowed to; best effort here
      await signOut();
      onClose();
    } catch (e) {
      setError((e as { status?: number }).status === 403 ? 'Gesperrte Konten kann nur der Admin löschen.' : 'Löschen hat nicht geklappt.');
    } finally {
      setBusy(false);
    }
  }

  return (
    <Sheet onClose={onClose} label="Profil">
      <div className="account-head">
        <span className="account-icon">
          {profile.emoji ? <span className="account-emoji">{profile.emoji}</span> : <IconProfile size={34} />}
        </span>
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
        {error && <p className="error">{error}</p>}
        <button className="link small danger" disabled={busy} onClick={remove}>
          {busy ? 'Lösche …' : 'Konto löschen'}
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
  'not-friend': 'Nur Freunde können hinzugefügt werden.',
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
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [confirm, setConfirm] = useState(false);
  const [friends, setFriends] = useState<Friends | null>(null);

  const load = () => api.group(id).then(setBoard, () => setFailed(true));
  useEffect(() => {
    void load();
    api.friends().then(setFriends, () => {});
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [id]);

  async function act(action: 'add' | 'remove' | 'delete', name?: string) {
    setBusy(true);
    setError('');
    try {
      await api.groupAction(action, { id, name });
      if (action === 'delete' || (action === 'remove' && board?.entries.find((e) => e.me)?.name === name)) return onGone();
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
  const inGroup = new Set(board.entries.map((e) => e.name.toLocaleLowerCase('de')));
  const candidates = friends ? friends.friends.filter((f) => !inGroup.has(f.name.toLocaleLowerCase('de'))) : null;
  const noFriends = friends?.friends.length === 0;

  return (
    <div className="stack">
      <Board entries={board.entries} onRemove={board.owner && editing ? (n) => void act('remove', n) : undefined} />
      {board.entries.length === 1 && board.owner && <p className="muted">Noch allein hier. Füge Leute über ihren Namen hinzu.</p>}

      {board.owner && (
        <>
          <div className="stack">
            <p className="fine">Hinzufügen kannst du nur Freunde.</p>
            {candidates === null ? null : candidates.length > 0 ? (
              <div className="chips">
                {candidates.map((f) => (
                  <button key={f.name} disabled={busy} onClick={() => void act('add', f.name)}>
                    {f.emoji} {f.name} +
                  </button>
                ))}
              </div>
            ) : (
              <p className="muted">
                {noFriends
                  ? 'Du hast noch keine Freunde. Frage sie im Menü unter „Freunde“ an.'
                  : 'Alle deine Freunde sind schon dabei.'}
              </p>
            )}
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

export type MenuTarget = 'signin' | 'account' | 'leaderboard' | 'friends' | 'diag' | 'admin';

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
        {user && (
          <button onClick={() => onPick('friends')}>
            <span className="mi"><IconFriends /></span>
            <span>Freunde</span>
          </button>
        )}
        {profile?.admin && (
          <button onClick={() => onPick('admin')}>
            <span className="mi"><IconAdmin /></span>
            <span>Verwaltung</span>
          </button>
        )}
        <button className="quiet" onClick={() => onPick('diag')}>
          <span className="mi"><IconLog /></span>
          <span>Problem melden</span>
        </button>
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

/* ---------- diagnostic log ---------- */

/** Copies text to the clipboard; falls back to selecting it in `box`. Returns whether it was copied. */
async function copyText(text: string, box?: HTMLTextAreaElement | null): Promise<boolean> {
  try {
    await navigator.clipboard.writeText(text);
    return true;
  } catch {
    box?.focus();
    box?.select();
    return !!document.execCommand?.('copy');
  }
}

/** Fits a long log into what the server accepts: the device header plus the newest lines. */
function fitLog(text: string, max = 140_000): string {
  if (text.length <= max) return text;
  return text.slice(0, 1_000) + '\n[… ältere Einträge gekürzt …]\n' + text.slice(text.length - (max - 1_000));
}

/** The on-device log for run problems: send it to the admin, copy it or share it. */
export function DiagSheet({ signedIn, onClose }: { signedIn: boolean; onClose: () => void }) {
  const [text, setText] = useState('');
  const [msg, setMsg] = useState('');
  const box = useRef<HTMLTextAreaElement>(null);
  const canShare = typeof navigator !== 'undefined' && 'share' in navigator;

  useEffect(() => {
    flushLog();
    setText(logText());
  }, []);

  const [sending, setSending] = useState(false);

  async function copy() {
    setMsg((await copyText(text, box.current)) ? 'Kopiert.' : 'Text ist markiert, bitte selbst kopieren.');
  }
  async function send() {
    setSending(true);
    setMsg('');
    try {
      flushLog();
      await api.sendLog(fitLog(logText()));
      setMsg('Gesendet. Danke!');
    } catch {
      setMsg('Senden hat nicht geklappt. Du kannst den Text auch kopieren und selbst schicken.');
    } finally {
      setSending(false);
    }
  }
  async function share() {
    try {
      await navigator.share({ title: 'Red Dot Problembericht', text });
    } catch {
      /* cancelled */
    }
  }

  return (
    <Sheet onClose={onClose} label="Problem melden">
      <h2>Problem melden</h2>
      <p className="muted">
        Der Bericht hält technische Ereignisse aus Red Dot fest, nämlich die letzten 10 Läufe (Berührungen auf dem Punkt, Verbindung, ob die App im Vordergrund war) und Geräteinfos, die jede Webseite sieht (Browser, Bildschirmgröße). Nichts aus anderen Tabs oder Apps, auch nicht, wohin du gewechselt bist. Er enthält keine Namen und wird nur gesendet, wenn du auf „An Admin senden“ tippst. Dann sieht der Admin, von wem er kommt.
        Tritt ein Problem auf, etwa ein abgebrochener Lauf, öffne direkt danach diese Seite und sende den Bericht an den Admin.
      </p>
      <textarea ref={box} className="logbox" readOnly value={text} spellCheck={false} />
      {signedIn ? (
        <button className="btn primary" disabled={sending} onClick={() => void send()}>
          {sending ? 'Sendet …' : 'An Admin senden'}
        </button>
      ) : (
        <p className="fine">Zum Senden an den Admin musst du angemeldet sein. Kopieren geht auch so.</p>
      )}
      <div className="add-row">
        <button className="btn" onClick={() => void copy()}>
          Kopieren
        </button>
        {canShare && (
          <button className="btn" onClick={() => void share()}>
            Teilen
          </button>
        )}
        <button
          className="btn"
          onClick={() => {
            clearLog();
            setText(logText());
            setMsg('Gelöscht.');
          }}
        >
          Löschen
        </button>
      </div>
      {msg && <p className="fine">{msg}</p>}
    </Sheet>
  );
}

/* ---------- friends ---------- */

const FRIEND_ERRORS: Record<string, string> = {
  'no-player': 'Diesen Namen gibt es nicht.',
  self: 'Das bist du selbst.',
  'already-friends': 'Ihr seid schon befreundet.',
  'already-requested': 'Die Anfrage ist schon unterwegs.',
  'too-many': 'Du hast schon die maximale Zahl an Freunden.',
  'need-name': 'Lege zuerst deinen Namen fest.',
  'not-found': 'Diese Anfrage gibt es nicht mehr.',
  'bad-request': 'Der Name passt nicht (2 bis 16 Zeichen).',
};

function FriendRow({
  emoji, name, children,
}: { emoji: string; name: string; children: ReactNode }) {
  return (
    <li className="frow">
      <span className="who">
        <span className="e">{emoji}</span>
        <span className="n">{name}</span>
      </span>
      <span className="fact">{children}</span>
    </li>
  );
}

/** Friends: ask by name, confirm requests, remove. Only friends can be added to groups. */
export function FriendsSheet({ onClose }: { onClose: () => void }) {
  const [data, setData] = useState<Friends | null>(null);
  const [failed, setFailed] = useState(false);
  const [name, setName] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [info, setInfo] = useState('');
  const [suggestions, setSuggestions] = useState<Friend[]>([]);
  const latest = useRef('');

  // suggestions while typing: players whose name starts with the input
  useEffect(() => {
    const q = name.trim();
    latest.current = q;
    if ([...q].length < 2) {
      setSuggestions([]);
      return;
    }
    const t = setTimeout(() => {
      api.friendSuggest(q).then(
        (r) => latest.current === q && setSuggestions(r.suggestions),
        () => {},
      );
    }, 200);
    return () => clearTimeout(t);
  }, [name]);

  const load = () => api.friends().then(setData, () => setFailed(true));
  useEffect(() => {
    void load();
  }, []);

  async function act(action: 'request' | 'accept' | 'decline' | 'cancel' | 'remove', who: string) {
    setBusy(true);
    setError('');
    setInfo('');
    try {
      const r = await api.friendAction(action, who);
      if (action === 'request') {
        setName('');
        setInfo(r.status === 'accepted' ? `Du und ${who} seid jetzt befreundet.` : `Anfrage an ${who} gesendet.`);
      }
      await load();
    } catch (e) {
      setError(FRIEND_ERRORS[(e as Error).message] ?? 'Hat nicht geklappt.');
    } finally {
      setBusy(false);
    }
  }

  const known = new Set([...(data?.friends ?? []), ...(data?.incoming ?? []), ...(data?.outgoing ?? [])].map((f) => f.name.toLocaleLowerCase('de')));
  const ask = () => cleanName(name) && void act('request', name);

  return (
    <Sheet onClose={onClose} label="Freunde">
      <h2>Freunde</h2>
      <p className="muted">Eine Anfrage muss von der anderen Person bestätigt werden. Nur Freunde kannst du in Gruppen holen.</p>
      <div className="add-row">
        <input
          className="name-input"
          placeholder="Name der Person"
          maxLength={NAME_MAX}
          value={name}
          onChange={(e) => setName(e.target.value)}
          onKeyDown={(e) => e.key === 'Enter' && ask()}
        />
        <button className="btn" disabled={busy || !cleanName(name)} onClick={ask}>
          Anfragen
        </button>
      </div>
      {suggestions.length > 0 && !suggestions.some((f) => f.name.toLocaleLowerCase('de') === name.trim().toLocaleLowerCase('de')) && (
        <div className="chips" aria-label="Vorschläge">
          {suggestions.filter((f) => !known.has(f.name.toLocaleLowerCase('de'))).map((f) => (
            <button key={f.name} disabled={busy} onClick={() => setName(f.name)}>
              {f.emoji} {f.name}
            </button>
          ))}
        </div>
      )}
      {error && <p className="error">{error}</p>}
      {info && <p className="fine">{info}</p>}
      {failed && <p className="muted">Konnte nicht geladen werden.</p>}
      {!data && !failed && <p className="muted">Lädt …</p>}

      {data && data.incoming.length > 0 && (
        <section className="fsect">
          <h3>Anfragen an dich</h3>
          <ul className="flist">
            {data.incoming.map((f) => (
              <FriendRow key={f.name} {...f}>
                <button className="btn small primary" disabled={busy} onClick={() => void act('accept', f.name)}>
                  Annehmen
                </button>
                <button className="link small" disabled={busy} onClick={() => void act('decline', f.name)}>
                  Ablehnen
                </button>
              </FriendRow>
            ))}
          </ul>
        </section>
      )}

      {data && (
        <section className="fsect">
          <h3>Freunde</h3>
          {data.friends.length === 0 ? (
            <p className="muted">Noch keine Freunde.</p>
          ) : (
            <ul className="flist">
              {data.friends.map((f) => (
                <FriendRow key={f.name} {...f}>
                  <button className="link small" disabled={busy} onClick={() => void act('remove', f.name)}>
                    Entfernen
                  </button>
                </FriendRow>
              ))}
            </ul>
          )}
        </section>
      )}

      {data && data.outgoing.length > 0 && (
        <section className="fsect">
          <h3>Gesendet</h3>
          <ul className="flist">
            {data.outgoing.map((f) => (
              <FriendRow key={f.name} {...f}>
                <span className="fine">wartet</span>
                <button className="link small" disabled={busy} onClick={() => void act('cancel', f.name)}>
                  Zurückziehen
                </button>
              </FriendRow>
            ))}
          </ul>
        </section>
      )}
    </Sheet>
  );
}

/* ---------- admin ---------- */

const ACTION_LABEL = {
  ban: 'Sperren',
  unban: 'Entsperren',
  'reset-name': 'Name zurücksetzen',
  'reset-best': 'Bestzeit löschen',
  delete: 'Komplett löschen',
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
    if (action === 'delete') {
      if (!confirm(`${who} komplett löschen?\n\nProfil, Name, alle ${p.runs} Läufe, Freundschaften, eigene Gruppen und Problemmeldung werden unwiderruflich gelöscht.${p.banned ? '\n\nAchtung: Die Sperre geht dabei verloren.' : ''}`)) return;
    } else if (action !== 'unban' && !confirm(`${ACTION_LABEL[action]}: ${who}?`)) return;
    setBusy(true);
    setError('');
    try {
      const r = await api.adminAction(p.uid, action);
      if (action === 'delete') {
        setOpen(null);
        if (r.account === false) setError('Daten gelöscht. Das Anmeldekonto bei Google besteht noch (fehlende Berechtigung).');
      }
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
                  {p.runs} Läufe{p.offlineRuns ? ` (${p.offlineRuns} offline)` : ''} · {p.uid}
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
                  <button disabled={busy} className="danger" onClick={() => act(p, 'delete')}>
                    {ACTION_LABEL.delete}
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

/** Diagnostic logs sent by players, newest first; each can be copied or deleted. */
function LogsPanel() {
  const [logs, setLogs] = useState<SentLog[] | null>(null);
  const [open, setOpen] = useState<string | null>(null);
  const [msg, setMsg] = useState('');
  const box = useRef<HTMLTextAreaElement>(null);

  const load = () => api.adminLogs().then((r) => setLogs(r.logs), () => setLogs([]));
  useEffect(() => {
    void load();
  }, []);

  if (!logs || logs.length === 0) return null;
  const when = (t: number) =>
    new Date(t).toLocaleString('de-DE', { day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit' });

  return (
    <section className="fsect">
      <h3>Problemmeldungen ({logs.length})</h3>
      <ul className="flist">
        {logs.map((l) => (
          <li key={l.uid} className="logitem">
            <button className="logrow" onClick={() => { setOpen(open === l.uid ? null : l.uid); setMsg(''); }}>
              <span className="who">
                <span className="e">{l.emoji ?? '•'}</span>
                <span className="n">{l.name ?? 'ohne Namen'}</span>
              </span>
              <span className="fine">
                {when(l.at)} · {Math.max(1, Math.round(l.text.length / 1000))} KB
              </span>
            </button>
            {open === l.uid && (
              <div className="stack">
                <textarea ref={box} className="logbox" readOnly value={l.text} spellCheck={false} />
                <div className="add-row">
                  <button
                    className="btn primary"
                    onClick={async () => setMsg((await copyText(l.text, box.current)) ? 'Kopiert.' : 'Text ist markiert, bitte selbst kopieren.')}
                  >
                    Kopieren
                  </button>
                  <button
                    className="btn"
                    onClick={async () => {
                      await api.adminDeleteLog(l.uid).catch(() => {});
                      setOpen(null);
                      void load();
                    }}
                  >
                    Löschen
                  </button>
                </div>
                {msg && <p className="fine">{msg}</p>}
              </div>
            )}
          </li>
        ))}
      </ul>
    </section>
  );
}

export function AdminSheet({ onClose }: { onClose: () => void }) {
  return (
    <Sheet onClose={onClose} label="Verwaltung">
      <h2>Verwaltung</h2>
      <LogsPanel />
      <PlayersPanel />
    </Sheet>
  );
}
