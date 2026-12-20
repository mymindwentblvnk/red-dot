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
1. Server time only: a run is a chain of HMAC-signed tokens (`/api/run/start` -> `/beat` every 60 s -> `/end`). A heartbeat later than 75 s ends the run at the last valid beat. Heartbeats never touch Firestore; each one is a Vercel function call, so `BEAT_MS` sets the cost of a run (1 call per minute of play).
2. The dot stays still in the centre and a still finger is fine: players are never forced to move. The client ends the run when the finger leaves the dot for more than 250 ms.
3. Only trusted pointer events (`isTrusted`), a single pointer, and the tab must stay visible. A Screen Wake Lock keeps the display on during a run (a still finger is not activity for the OS); where it is unavailable the run still works.
4. Vercel BotID on every write endpoint (a new write route must also be listed in `instrumentation-client.ts`, or the browser sends no token and the route answers 403 `bot`).
5. Each run is stored once (`runs/{sid}` via `create()`), so replays fail.

## Data (Firestore, no client access: rules deny all)
- `runs/{sid}`: uid | null, ms, beats, cut (why the last seconds did not count), claimHash (anonymous runs)
- `players/{uid}`: name, emoji, bestMs, runs, totalMs, banned
- `names/{lowercase name}`: uid (unique names)
- `groups/{id}`: name, owner, members (uids, max 50; up to 10 groups per owner). Private leaderboards via `/api/groups`; members are added by their unique name, so uids never reach the client. A group board reads its members' player docs (`getAll`).
- `friendships/{sorted uid pair}`: users (both uids), requester, status (pending | accepted). A request needs the other player's confirmation (`/api/friends`, addressed by unique name). Only friends can be added to a group (`/api/groups` add -> `not-friend`).
- `logs/{uid}`: the latest diagnostic log a signed-in player sent (`/api/logs`, text capped at 150k chars, replaced on each send); shown to the admin under Verwaltung.
- `meta/leaderboard`: the top 100 as one document, so the leaderboard costs one read. Updated in transactions when a named player sets a new best, claims runs or renames; rebuilt from `players` after admin actions or if missing (`lib/server/board.ts`).

Menu (side panel from the right): Profil/Anmelden, Bestenliste, Freunde, Verwaltung, Problem melden, Abmelden. Problem melden = on-device diagnostic log (`lib/client/debuglog.ts`, localStorage, last 10 runs with their own sections, the player can send it to the admin, copy or share it).

Admin (menu -> Verwaltung, only for `ADMIN_EMAIL`): hide/unhide players, reset a name, reset a best time.

Screenshots in `docs/screenshots` are taken with Playwright against `next dev` (BotID is skipped there) with the game API mocked, so no data is written.

Anonymous runs are kept in localStorage as {sid, secret}; after sign-in `/api/claim` moves them to the account.
