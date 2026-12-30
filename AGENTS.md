# BabyOS project instructions

## Architecture

- `src/` contains the React 19, TypeScript, and Vite frontend; `server/src/` contains the Hono backend, with routes, repositories, and shared integrations separated by directory.
- The backend uses Zod for request validation, Supabase's JavaScript client for PostgreSQL, and `@google/genai` for Gemini integration. Vite proxies `/api` to `localhost:3000`.
- Migrations in `supabase/migrations/` define the database schema and functions. Tables include families, family members, babies, family notes, baby events, and tasks.
- For interval events, `baby_events.event_date` remains the event/start date; nullable `end_date` stores an explicit end calendar date when available. Preserve nulls for legacy records unless their end dates are supported by evidence.
- Repositories scope development data using `BABYOS_DEV_FAMILY_ID` and `BABYOS_DEV_BABY_ID`. The backend also reads `SUPABASE_URL`, `SUPABASE_SECRET_KEY`, and `GEMINI_API_KEY`; `PORT` defaults to 3000. Keep credentials private.
- Follow source and migrations when checking current behavior; README feature and persistence notes may lag. Do not assume authentication or production authorization; inspect actual routes, grants, and policies.
- Vercel production entry: `api/index.ts` dispatches `/api/*` to `server/src/app.ts`. Currently, only `GET /api/health` is public; other API paths return 404. `vercel.json` serves `dist/` with SPA fallback.
- Local development entry: `server/src/index.ts` starts `@hono/node-server` with `server/src/devApp.ts`, preserving existing local routes. Node engine is pinned to `>=22.12.0 <23`.

## Commands

- `npm run dev` — frontend; `npm run dev:server` — backend.
- `npm test` — Vitest; `npm run lint` — ESLint; `npm run build` — tests, lint, root TypeScript build, and Vite production build.
- The server has a separate `server/tsconfig.json`; check it with `npx tsc --noEmit -p server/tsconfig.json` when backend type checking is needed.

## Durable project guidance

- Update this file when significant architectural decisions change. Keep task-specific procedures in the relevant `.agents/skills/` workflow.
- Preserve existing user changes. Do not apply migrations to a live database, commit, push, or deploy unless explicitly requested.

## Authentication & Authorization — Approved Decisions

- Supabase Auth with email/password initially; Google sign-in can come later.
- Roles are `owner`, `admin`, and `member`.
- Public signup is disabled. Initial accounts are administrator-created and approved.
- Hono must verify JWTs before allowing private API access.
- Derive family context from verified user membership. Never trust client-supplied family or baby IDs for authorization.
- Normal family operations must use request-scoped Supabase clients with the publishable/anon key and verified user JWT.
- Service-role access is restricted to narrowly scoped privileged backend operations.
- Email verification is required before accessing family data.
- Multiple family memberships are supported, with one active family at a time.
- Initial family provisioning is manual. No self-service onboarding RPC in the MVP.

## BabyOS Live MVP Workflow

- Production deployment: https://babyos-ten.vercel.app
- Follow the existing 14-day Live MVP plan. Do not restart the original 56-task audit.
- Complete one meaningful implementation task at a time.
- Avoid unnecessary repository scans, repeated verification and unrelated refactoring.
- Use fresh Antigravity sessions for separate meaningful tasks.
- Keep prompts concise and reference only relevant files.
- Do not spend agent quota on trivial changes that can be handled directly.
- Review the proposed implementation before editing.
- Preserve existing user changes and untracked files.
- Never commit, push or deploy without explicit approval.
- Report actual tests executed and their results. Never claim unverified success.
