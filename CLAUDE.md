# Red Dot

Mobile web game: hold the red dot as long as you can. Next.js 16 (App Router) on Vercel, Firebase Auth (Google only) and Firestore.

## Workflow
- Push straight to `main`. GitHub Actions (`.github/workflows/deploy.yml`) typechecks, tests, deploys Firestore rules/indexes and deploys to Vercel production. No manual step.
- Before pushing: `npm run typecheck && npm test`.
- Production: https://hold-the-red-dot.vercel.app

## Secrets: none in the repo, ever
- The repo is public. `lib/config.ts` holds only public identifiers (Firebase web config, GCP project/pool names).
- Vercel functions reach Firestore with Workload Identity Federation (Vercel OIDC -> `reddot-runtime` service account). No key files.
- GitHub Actions reach Firebase the same way (GitHub OIDC -> `reddot-deployer`).
- Vercel env: `RUN_SIGNING_SECRET` (sensitive, signs run tokens), `ADMIN_EMAIL` (the admin's verified Google e-mail), `NEXT_PUBLIC_FIREBASE_API_KEY` (public Firebase web key, kept out of the repo; restricted in GCP to Identity Toolkit + Secure Token and to the app's websites as referrers).
- GitHub: secret `VERCEL_TOKEN`; variables `VERCEL_ORG_ID`, `VERCEL_PROJECT_ID`, `GCP_WIF_PROVIDER`, `GCP_DEPLOYER_SA`.

## Human detection (see `lib/shared/protocol.ts`, `lib/server/validate.ts`)
The game only checks live that a human is holding the dot. Finger positions are not stored.
1. Server time only: a run is a chain of HMAC-signed tokens (`/api/run/start` -> `/beat` every 60 s -> `/end`). A heartbeat later than 75 s ends the run at the last valid beat. `/end` also gets `held` (ms the finger was down, measured on the device); the server credits at most `held + HELD_SLACK_MS`, so waiting for a slow start never adds time. Heartbeats never touch Firestore; each one is a Vercel function call, so `BEAT_MS` sets the cost of a run (1 call per minute of play).
2. The dot stays still in the centre and a still finger is fine: players are never forced to move. The client ends the run when the finger leaves the dot for more than 250 ms.
3. Only trusted pointer events (`isTrusted`), a single pointer, and the tab must stay visible (a plain window blur does not end a run; leaving the page ends it). If the system cancels the touch (`pointercancel`, e.g. a notification), the run waits `PAUSE_MS` (3 s) for a new press on the dot and then goes on, as often as it happens (a script cannot make the system cancel a touch, and every gap is at most 3 s); otherwise it ends at the moment of the cancel. A Screen Wake Lock keeps the display on during a run (a still finger is not activity for the OS); where it is unavailable the run still works.
4. Vercel BotID on every write endpoint (a new write route must also be listed in `instrumentation-client.ts`, or the browser sends no token and the route answers 403 `bot`).
5. Each run is stored once (`runs/{sid}` via `create()`), so replays fail.

## Offline play (see `lib/client/offline.ts`, `lib/server/offline-core.ts`, `public/sw.js`)
Runs also work without a connection, and they count on the leaderboard like online runs. They are marked in the database (`runs/{id}.offline = true`, `players/{uid}.offlineRuns`, shown to the admin).
1. While online the app collects up to 50 start permits (`/api/run/offline-tokens`, HMAC tokens bound to the device key, no database access) and tops them up on start, when the app comes to the front, when the connection returns and every 30 min; permits older than a day are replaced.
2. A run starts offline when `navigator.onLine` is false, or when `/api/run/start` does not answer within 6 s and a permit is left. It is timed on the device and signed with a non-extractable ECDSA P-256 key (WebCrypto, IndexedDB). No heartbeats.
3. The signed run waits in localStorage and is uploaded to `/api/run/offline` as soon as there is a connection. The server checks the permit (once only: the permit id is the run id), the key thumbprint and the signature, and that the run is not longer than the time since its permit was issued (and that device clock and run length agree).
4. This keeps casual tampering out (edited values, replays, invented times). It cannot stop someone who controls their own device (clock, a script using the key); the permit window bounds the damage. Online runs with heartbeats stay as strict as before.
5. The service worker (`public/sw.js`) opens the app offline: the page is network first, `/_next/static` and `/icons` cache first. New write routes need BotID entries in `instrumentation-client.ts` (done for both offline routes).

## Data (Firestore, no client access: rules deny all)
- `runs/{sid}`: uid | null, ms, beats, cut (why the last seconds did not count), claimHash (anonymous runs); offline runs also `offline: true`, `offlineIssuedAt`, `offlineStartedAt`, `offlineEndedAt` (device clock)
- `players/{uid}`: name, emoji, bestMs, runs, totalMs, banned, offlineRuns
- `names/{lowercase name}`: uid (unique names)
- `groups/{id}` (shown as "Listen"): name, owner, members (uids, max 50; up to 10 lists per owner), invited (uids with an open invitation; members + invited stay within 50). Private leaderboards via `/api/groups`; the owner invites by unique name (uids never reach the client), the invited player becomes a member only after `accept` (or the owner withdraws with `cancel`, the player `decline`s). Members can leave, the owner can remove, rename, delete. A list board reads its members' player docs (`getAll`).
- `limits/{uid}`: `creates` (timestamps of recent list creations); at most 4 lists per minute (`LISTS_PER_MINUTE`, error `too-fast`). Deleting a list does not give the slot back.
- `logs/{uid}`: the latest diagnostic log a signed-in player sent (`/api/logs`, text capped at 150k chars, replaced on each send); shown to the admin under Verwaltung.
- `meta/leaderboard`: the top 100 as one document, so the leaderboard costs one read. Updated in transactions when a named player sets a new best, claims runs or renames; rebuilt from `players` after admin actions or if missing (`lib/server/board.ts`).

Menu (side panel from the right): Profil/Anmelden, Bestenliste, Meine Listen, Verwaltung, Problem melden, Abmelden. Problem melden = on-device diagnostic log (`lib/client/debuglog.ts`, localStorage, last 10 runs with their own sections, the player can send it to the admin, copy or share it).

Admin (menu -> Verwaltung, only for `ADMIN_EMAIL`): hide/unhide players, reset a name, reset a best time, delete a player completely (`lib/server/delete-user.ts`: profile, unique name, runs, own lists, membership in and invitations to other lists, problem report; then the Google sign-in account via Identity Toolkit, which only works if the runtime service account may do that, otherwise the data is gone and the account stays). The admin cannot delete themselves here. Players delete their own account under Profil -> Konto löschen (`/api/profile/delete`, same data removal; banned players cannot, so a ban cannot be shaken off; if the server may not delete the Google account, the app tries `deleteUser` itself).

Screenshots in `docs/screenshots` are taken with Playwright against `next dev` (BotID is skipped there) with the game API mocked, so no data is written.

Anonymous runs are kept in localStorage as {sid, secret}; after sign-in `/api/claim` moves them to the account.
