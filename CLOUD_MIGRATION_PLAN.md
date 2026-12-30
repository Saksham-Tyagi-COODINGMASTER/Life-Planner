# Lifetime Planner — Cloud Sync Migration

## Product decisions

- Multi-device cloud sync is the target experience.
- Use email/password accounts; do not add Google Login or Google OAuth.
- Deploy the React + TypeScript + Vite frontend to Vercel.
- Keep FastAPI as the application API, hosted separately.
- Move planner records from SQLite to PostgreSQL for the hosted deployment.
- Move uploaded media to private object storage.
- Preserve the existing ZIP backup/import workflow and local-first mode.

## Non-negotiable migration safeguards

1. Do not modify the existing `main` branch during this migration.
2. Do not delete or overwrite the existing SQLite database, media, or safety backups.
3. Keep existing local mode usable; cloud mode must be an explicit, supported deployment mode.
4. Every user-owned record and media object must be scoped to the authenticated account.
5. Never trust a user ID supplied by the browser; derive ownership from a verified server-side session/token.
6. Preserve backup validation, merge/replace semantics, and pre-replace safety snapshots.
7. Do not expose service-role keys, database credentials, or storage secrets to the frontend.
8. Do not enable public media access for private planner uploads.

## Proposed architecture

- **Frontend:** Vercel-hosted Vite SPA.
- **Identity:** Supabase Auth email/password only. No Google provider.
- **API:** FastAPI service hosted independently; validates Supabase access tokens server-side.
- **Database:** Supabase PostgreSQL (or compatible managed PostgreSQL).
- **Media:** Private Supabase Storage bucket; API issues authenticated access or short-lived signed URLs.
- **Local mode:** Existing SQLite/browser-local fallback remains available for local usage and offline portability.

## Current implementation status (2026-12-30)

- [x] Dedicated `cloud-sync-foundation` branch created; `main` remains untouched.
- [x] Added environment-driven PostgreSQL URL support while keeping SQLite as the default for local mode.
- [x] Added the psycopg driver and server-side Supabase JWKS token-verification dependency.
- [x] Made the existing Focus Studio schema migration dialect-aware.
- [x] Added bearer-token CORS support and initial fail-closed cloud-auth tests.
- [x] Added Vercel SPA fallback and configurable external API origin; cloud API mode cannot silently fall back to browser-local storage.
- [x] Added a fail-closed startup gate: cloud mode remains disabled until live provider and managed-database verification plus full release checks are complete.
- [x] Run the complete backend regression suite against PostgreSQL 16 in CI, in addition to SQLite; managed Supabase PostgreSQL staging verification remains pending.
- [x] Completed a tenancy surface audit in `docs/CLOUD_TENANCY_AUDIT.md`: inventoried all 32 ORM models, generic CRUD, core/media, dashboard, backup and integration boundaries; documented tenant-aware constraints and the safe migration sequence.\n- [x] Added nullable, indexed `owner_id` columns to 30 user-owned ORM models via migration 4; preserve existing local rows as ownerless and keep the shared exercise catalogue global.
- [x] Add separate owner-keyed cloud profile/settings tables via migration 5 while preserving the legacy local profile/settings schema.
- [x] Replace global daily-note/reflection/coding-profile/budget uniqueness with owner-scoped composite constraints plus partial local-only unique indexes via migration 7; preserve existing local uniqueness.
- [x] Add private custom exercises and account-scoped name uniqueness while retaining the shared seeded catalogue (migrations 8–9).
- [x] Scope generic CRUD list/get/create/update/delete to verified account ownership and validate tenant-owned foreign-key parents.
- [x] Add cross-account CRUD regression coverage; propagate tenant ownership to recurring tasks and featured-photo updates.
- [x] Scope core profile/settings/media/workspace paths and dashboard aggregates; add two-account regression coverage.
- [x] Scope cloud backup/import/export and safety snapshots to the authenticated account; add two-account export/replace and safety-download tests.
- [x] Scope Codeforces/LeetCode public sync profiles, problem and contest records to the authenticated account.
- [x] Scope Google Calendar/YouTube OAuth state, encrypted credentials, sync tokens, event/channel queries and disconnect operations to each account; add account-isolation tests.
- [ ] Verify real Google/YouTube OAuth consent, callback, refresh and analytics flows in staging.
- [x] Add private Supabase Storage upload/download/delete path for cloud media; preserve local filesystem mode. Live bucket provisioning and remote integration tests remain pending.
- [x] Wire frontend email/password sign-up/sign-in, refresh, protected routes and bearer-token API calls; live Supabase auth testing remains pending.
- [x] Add strict cloud-mode startup validation for PostgreSQL TLS, HTTPS Supabase/API origins, private Storage credentials, Fernet key, HTTPS frontend CORS origin, no legacy Basic auth and explicit `LP_CLOUD_RELEASE_APPROVED=true` sign-off.
- [ ] Live Supabase Auth/Storage and Google/YouTube provider verification, Vercel deployment and full two-account end-to-end tests.

The latest fully verified CI run passes the complete backend regression suite against both SQLite and PostgreSQL 16, plus frontend typecheck and production build. Subsequent media URL/cache hardening and documentation changes are in the next CI run. Tenant-aware CRUD, profile/settings, dashboard, private media, account-scoped backup/import/export, per-account integration credentials and frontend email/password sessions are implemented with local-mode compatibility preserved. This is still not a production-ready multi-user release: no live Supabase Auth/Storage or managed PostgreSQL project has been exercised; Google/YouTube OAuth staging, object-orphan reconciliation and complete two-account end-to-end checks remain. Cloud auth is off by default; startup rejects incomplete or unsafe cloud configuration and also requires the separate `LP_CLOUD_RELEASE_APPROVED=true` gate after live staging verification.

## Migration phases

### Phase 0 — Baseline and safety
- Record the current schema, route inventory, frontend API usage, media behavior, and backup format.
- Create a dedicated migration branch.
- Add tests before changing persistence or authentication.
- Verify current local mode and backup/import behavior.

### Phase 1 — Deployment foundations
- Add environment-driven frontend API configuration.
- Add Vercel SPA rewrite configuration.
- Add production FastAPI configuration for CORS, health checks, and managed PostgreSQL.
- Add deployment documentation and environment-variable templates containing placeholders only.

### Phase 2 — Identity and tenant isolation
- Add email/password sign-up, sign-in, sign-out, and session refresh.
- Verify bearer tokens in FastAPI using Supabase JWKS / supported JWT verification.
- Introduce an immutable account owner key on all user-owned data.
- Scope every CRUD, aggregate, search, settings, profile, media, and backup query to the authenticated owner.
- Add cross-account isolation tests before enabling multi-user production traffic.

### Phase 3 — PostgreSQL and migrations
- Make database configuration portable across SQLite and PostgreSQL.
- Replace SQLite-only migration assumptions with dialect-aware migrations.
- Add owner-aware uniqueness and indexes without breaking existing relationships.
- Test fresh PostgreSQL setup and upgrades from the current schema.

### Phase 4 — Media and backup portability
- Move cloud media to private object storage.
- Preserve original filenames/metadata and integrity checks.
- Keep ZIP export self-contained, including media.
- Make import/export operate only on the signed-in user's workspace.
- Retain safety snapshots before destructive replace imports.

### Phase 5 — Frontend account experience and sync
- Add auth screens and protected application routes.
- Add loading, expired-session, offline, and sync-error states.
- Ensure the app never silently writes to browser-local storage while a cloud account is active.
- Keep local export/import available for browser/device migration; local ZIP export/replace must touch only ownerless workspace records, never cloud-owned rows.

### Phase 6 — Verification and release
- Run frontend typecheck/build and full backend tests.
- Add auth, ownership, backup, media, and migration regression tests.
- Verify Vercel and API deployment using staging credentials.
- Confirm cross-device sync with the same account and isolation with a second account.
- Document rollback and local recovery.

## Important implementation note

The current application is a single-workspace design with globally addressed records and SQLite-specific backup/migration logic. Cloud multi-user support is therefore a data-ownership migration, not just adding a login screen or changing the database URL. Do not deploy multi-user mode until ownership is enforced across every route and tested.


### Additional fail-closed protection
- [x] Cloud backup/import/export and safety snapshots are now account-scoped and require a verified account.
- [x] Google Calendar and YouTube OAuth/analytics/channel-sync routes are now account-scoped; cloud tokens are encrypted with a server-only Fernet key. Codeforces and LeetCode public sync are account-scoped. Live provider verification remains pending.
- [x] Replace global Google/YouTube integration settings with per-account encrypted OAuth credentials, short-lived callback state and owner-scoped sync operations.
- [ ] Verify live provider OAuth, PostgreSQL, object-orphan and end-to-end behavior before enabling cloud auth.


### Frontend email/password session foundation
The React client now includes Supabase email/password sign-up and sign-in through the Supabase Auth REST endpoints (no Google account login), email-confirmation redirect restoration, refresh-token handling, authenticated API bearer headers, protected planner/onboarding routes, a sign-out control, and a cloud-aware landing page. Setting `VITE_API_BASE_URL` automatically requires cloud sign-in; configure `VITE_SUPABASE_URL` and `VITE_SUPABASE_ANON_KEY` as Vercel environment variables. This is client wiring only: it has not been validated against a live Supabase project, and cloud auth must remain disabled until all remaining backend ownership and private-media requirements are complete.


### Private cloud media storage
Cloud-account media now uses a private Supabase Storage bucket via backend-only service-role credentials. Objects are namespaced by the verified Auth user UUID, metadata is owner-scoped, and file download is proxied through the API after ownership validation. Local-mode files remain on disk. Required backend environment: `SUPABASE_URL`, `SUPABASE_SERVICE_ROLE_KEY`, and `SUPABASE_STORAGE_BUCKET` (private bucket; default name `planner-media`). The frontend receives only the Supabase anon key, never the service-role key. The implementation is not live-verified until a Supabase project and private bucket are provisioned.


### PostgreSQL CI and cloud startup validation
- [x] Add PostgreSQL 16 as a CI service and run the complete backend regression suite against it.
- [x] Keep the existing SQLite regression lane and frontend production build in the same workflow.
- [x] Validate cloud startup prerequisites before accepting cloud-account mode; do not combine Supabase bearer auth with legacy HTTP Basic password mode.
- [ ] Verify the same migration and regression workflow against a real managed Supabase PostgreSQL staging project.
