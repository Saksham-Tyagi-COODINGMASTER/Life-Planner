# Cloud Sync Migration Plan

## Target architecture

- Frontend: React + TypeScript + Vite, deployed to Vercel.
- API: FastAPI, deployed as a separate persistent service.
- Identity: Supabase Auth with email/password. Google sign-in is not part of this plan.
- Database: Supabase PostgreSQL.
- Media: private Supabase Storage bucket.
- Authorization: verify Supabase access tokens in FastAPI; derive the account identity from verified claims on the server; enforce ownership on every query and write. Never trust a client-supplied owner ID.

## Non-negotiable preservation rules

1. Keep `main` unchanged while cloud work is developed on `cloud-sync-foundation`.
2. Do not delete, rewrite, or silently migrate the user's local SQLite database.
3. Preserve all planner modules, Focus Studio timer behavior, integrations, and Backup & Recovery.
4. Keep local mode working until cloud mode passes its acceptance tests.
5. Cloud backups and imports must be scoped to the authenticated account. A replace import must never affect another account.
6. Keep service-role credentials and database secrets server-side only.

## Current implementation findings

- The current backend constructs a SQLite-only URL in `backend/app/config.py` and enables SQLite-specific connection arguments and PRAGMAs in `backend/app/database.py`.
- The SQLAlchemy models represent one global workspace: profile ID 1, global settings, and resource tables without an owner column.
- The generic CRUD router reads and writes records without an account scope.
- Media and safety backups are stored on the local filesystem.
- The frontend API client automatically chooses between the local FastAPI server and browser-local storage; cloud mode will need an explicit, authenticated API mode without silent data fallback.
- Existing password protection is optional HTTP Basic authentication for a single shared workspace. It is not per-account authentication and will not be reused as cloud identity.
- The current backup format is versioned and includes records and media; compatibility must be retained.

## Delivery phases

### Phase 0 — Baseline and safety
- Work only on this branch.
- Record baseline frontend/backend test results and repository commit.
- Keep the local installation path unchanged.

### Phase 1 — Cloud-ready persistence
- Add PostgreSQL URL support and dialect-aware engine setup.
- Replace SQLite-only migration SQL with portable migrations or dialect-specific implementations.
- Add a reversible, verified SQLite-to-PostgreSQL import path; never overwrite the source database.
- Add automated PostgreSQL integration tests.

### Phase 2 — Account identity and isolation
- Integrate Supabase email/password sessions in the frontend.
- Verify JWT signature, issuer, audience, expiry, and subject in FastAPI.
- Add account ownership to every workspace/resource record and enforce it in all CRUD, dashboard, profile, settings, media, integrations, and backup routes.
- Add database constraints/indexes and Row Level Security as defense in depth.
- Add cross-account isolation tests for every resource family.

### Phase 3 — Private media and backups
- Move cloud media to a private object-storage bucket with signed access.
- Preserve media metadata, checksums, and backup round-tripping.
- Make safety backups account-scoped and stored durably.
- Test merge/replace, rollback, duplicate media, and malicious archive handling under account isolation.

### Phase 4 — Frontend and integrations
- Add sign-up, sign-in, sign-out, session refresh, and protected routes.
- Make API requests attach the access token and handle expiry safely.
- Remove automatic browser-local fallback in cloud mode while retaining the supported local mode.
- Keep optional Google Calendar and YouTube integrations separate from login.

### Phase 5 — Deployment and acceptance
- Add Vercel SPA configuration and environment-variable documentation.
- Deploy API separately with HTTPS, health checks, and managed secrets.
- Validate CORS, cookies/token handling, uploads, backups, and all routes in production.
- Run backend tests, frontend typecheck/build, and browser-based smoke tests before merging.

## Acceptance criteria

- A user can sign up with email/password and sign in on a second device.
- Their data appears consistently across devices after refresh and re-login.
- No account can read, modify, delete, or download another account's records, media, or backups.
- All existing modules and Focus Studio continue to work.
- Existing local SQLite installations remain usable and their data is not changed by cloud deployment.
- Export/import remains complete, checksum-validated, and account-scoped.
- No secret key is included in the Vercel client bundle or committed to Git.
