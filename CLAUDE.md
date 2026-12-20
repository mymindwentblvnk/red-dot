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
- Vercel env: `RUN_SIGNING_SECRET` (sensitive, signs run tokens), `ADMIN_EMAIL` (the admin's verified Google e-mail).
- GitHub: secret `VERCEL_TOKEN`; variables `VERCEL_ORG_ID`, `VERCEL_PROJECT_ID`, `GCP_WIF_PROVIDER`, `GCP_DEPLOYER_SA`.

## Human detection (see `lib/shared/protocol.ts`, `lib/server/validate.ts`)
The game only checks live that a human is holding the dot. Finger positions are not stored.
1. Server time only: a run is a chain of HMAC-signed tokens (`/api/run/start` -> `/beat` every 15 s -> `/end`). A heartbeat later than 20 s ends the run at the last valid beat. Heartbeats never touch Firestore; each one is a Vercel function call, so `BEAT_MS` sets the cost of a run (4 calls per minute of play).
2. Presence check: after 20 s the dot drifts to server-chosen random targets, further than its own radius. Each heartbeat's response carries the next 3 targets (one 5 s leg each: 3.5 s glide, 1.5 s rest), so the path is never known more than 15 s ahead. Finger samples `[t, fx, fy, dx, dy]` come back with the next heartbeat; per leg the finger must stay on the dot and follow it, so a weight or a fixed stylus fails at the first heartbeat after the drift starts.
3. Only trusted pointer events (`isTrusted`), a single pointer, and the tab must stay visible. A Screen Wake Lock keeps the display on during a run (a still finger is not activity for the OS); where it is unavailable the run still works.
4. Vercel BotID on every write endpoint.
5. Each run is stored once (`runs/{sid}` via `create()`), so replays fail.

## Data (Firestore, no client access: rules deny all)
- `runs/{sid}`: uid | null, ms, beats, cut (why the last seconds did not count), claimHash (anonymous runs)
- `players/{uid}`: name, emoji, bestMs, runs, totalMs, banned
- `names/{lowercase name}`: uid (unique names)
- `meta/leaderboard`: the top 100 as one document, so the leaderboard costs one read. Updated in transactions when a named player sets a new best, claims runs or renames; rebuilt from `players` after admin actions or if missing (`lib/server/board.ts`).

Admin (menu -> Verwaltung, only for `ADMIN_EMAIL`): hide/unhide players, reset a name, reset a best time.

Screenshots in `docs/screenshots` are taken with Playwright against `next dev` (BotID is skipped there) with the game API mocked, so no data is written.

Anonymous runs are kept in localStorage as {sid, secret}; after sign-in `/api/claim` moves them to the account.
