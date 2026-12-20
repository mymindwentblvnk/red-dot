# Red Dot

Mobile web game: hold the red dot as long as you can. Next.js 16 (App Router) on Vercel, Firebase Auth (Google, Apple) and Firestore.

## Workflow
- Push straight to `main`. GitHub Actions (`.github/workflows/deploy.yml`) typechecks, tests, deploys Firestore rules/indexes and deploys to Vercel production. No manual step.
- Before pushing: `npm run typecheck && npm test`.
- Production: https://hold-the-red-dot.vercel.app

## Secrets: none in the repo, ever
- The repo is public. `lib/config.ts` holds only public identifiers (Firebase web config, GCP project/pool names).
- Vercel functions reach Firestore with Workload Identity Federation (Vercel OIDC -> `reddot-runtime` service account). No key files.
- GitHub Actions reach Firebase the same way (GitHub OIDC -> `reddot-deployer`).
- Vercel env: `RUN_SIGNING_SECRET` (sensitive, signs run tokens), `ADMIN_EMAIL` (the admin's verified Google/Apple e-mail).
- GitHub: secret `VERCEL_TOKEN`; variables `VERCEL_ORG_ID`, `VERCEL_PROJECT_ID`, `GCP_WIF_PROVIDER`, `GCP_DEPLOYER_SA`.

## Anti-cheat (see `lib/shared/protocol.ts`, `lib/server/validate.ts`)
1. Server time only: a run is a chain of HMAC-signed tokens (`/api/run/start` -> `/beat` every 2 s -> `/end`). A heartbeat later than 4.5 s ends the run at the last valid beat.
2. Presence check: after 20 s the dot drifts to server-chosen random targets, further than its own radius. Finger samples must stay on the dot and follow it, so a weight or a fixed stylus fails.
3. Only trusted pointer events (`isTrusted`), a single pointer, and the tab must stay visible.
4. Vercel BotID on every write endpoint.
5. Each run is stored once (`runs/{sid}` via `create()`), so replays fail.
6. Review: every segment's finger trace is stored in `runs/{sid}/trace/*`. Runs with machine-like tracking or a frozen finger get `suspect: true`. The admin reviews them in the app (menu -> Verwaltung -> Läufe) and can rule a run a cheat, which recomputes the player's best time.

## Data (Firestore, no client access: rules deny all)
- `runs/{sid}`: uid | null, ms, claimHash (anonymous runs), stats, flags, suspect, verdict
- `runs/{sid}/trace/{seq}`: samples flattened as [fingerX, fingerY, dotX, dotY]*, in U = min(viewport w, h)
- `players/{uid}`: name, emoji, bestMs, runs, totalMs, banned
- `names/{lowercase name}`: uid (unique names)

Anonymous runs are kept in localStorage as {sid, secret}; after sign-in `/api/claim` moves them to the account.
