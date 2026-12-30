# Cloud tenancy audit

Status: tenant ownership is implemented across generic CRUD, core/media, dashboard, backup and integration routes. Migrations 7–9 provide owner-scoped uniqueness and private custom exercises while preserving the shared catalogue and local-mode uniqueness. The full backend suite now passes against SQLite and PostgreSQL 16 in CI. Cloud mode is gated by strict startup configuration validation plus explicit `LP_CLOUD_RELEASE_APPROVED=true` sign-off; live Supabase Auth/Storage, managed PostgreSQL and provider OAuth staging verification remain outstanding.

## Non-negotiable isolation rule

Every user-owned row must be scoped by the immutable Supabase Auth `sub` claim on the server. A client-supplied owner ID is never authoritative. A request without a verified identity must not reach cloud data routes. Child records must be checked through their parent ownership as well as their own owner scope where practical. A guessed integer ID from another account must return the same not-found response as an unknown ID.

## ORM inventory (32 tables)

| Table / model | Ownership treatment | Important relationship or constraint |
|---|---|---|
| media / Media | Per-account | File metadata and object key; private object storage required |
| profile / Profile + CloudProfile | Local singleton + cloud owner-keyed singleton | Local `Profile(id=1)` remains unchanged; cloud accounts use `CloudProfile(owner_id)` |
| app_settings / AppSetting + CloudAppSetting | Local key-only + cloud owner-keyed | Local `AppSetting` remains unchanged; cloud settings use owner + key |
| tasks / Task | Per-account | Self-parent and optional project relationship |
| daily_notes / DailyNote | Per-account | Migration 7: (owner_id, date) plus local-only unique date index |
| goals / Goal | Per-account | Parent of milestones |
| milestones / Milestone | Per-account | Must validate goal owner |
| reflections / Reflection | Per-account | Migration 7: (owner_id, kind, period) plus local-only unique index |
| achievements / Achievement | Per-account | — |
| courses / Course | Per-account | Parent of assignments, attendance, study sessions |
| assignments / Assignment | Per-account | Must validate course owner |
| attendance / AttendanceRecord | Per-account | Must validate course owner |
| study_sessions / StudySession | Per-account | Must validate optional course owner |
| coding_profiles / CodingProfile | Per-account | Migration 7: (owner_id, platform) plus local-only unique platform index |
| coding_problems / CodingProblem | Per-account | External IDs are not globally unique across users |
| coding_contests / CodingContest | Per-account | External IDs are not globally unique across users |
| projects / Project | Per-account | Parent of project milestones and task links |
| project_milestones / ProjectMilestone | Per-account | Must validate project owner |
| competitions / Competition | Per-account | — |
| transactions / Transaction | Per-account | — |
| budgets / Budget | Per-account | Migration 7: (owner_id, category, month) plus local-only unique index |
| savings_goals / SavingsGoal | Per-account | — |
| exercises / Exercise | Shared seeded catalogue + private account-owned custom rows | Migrations 8–9; shared rows remain ownerless/read-only, custom rows use owner-scoped name uniqueness |
| workouts / Workout | Per-account | Parent of workout sets |
| workout_sets / WorkoutSet | Per-account | Must validate workout owner |
| body_metrics / BodyMetric | Per-account | — |
| fitness_goals / FitnessGoal | Per-account | — |
| focus_sessions / FocusSession | Per-account | Optional task relationship must be owner-validated |
| memories / Memory | Per-account | — |
| photos / Photo | Per-account | Must validate linked media ownership |
| calendar_events / CalendarEvent | Per-account | External calendar IDs/tokens require account scoping |
| youtube_channels / YouTubeChannel | Per-account | OAuth tokens encrypted per owner; channel and video sync owner-scoped |
| youtube_videos / YouTubeVideo | Per-account | Must validate channel ownership |

## API surface that must be migrated together

### Generic CRUD
`backend/app/crud.py` builds list, get, create, patch and delete handlers for 29 resource models. It currently performs unscoped `db.query(model)` and `db.get(model, item_id)`, and accepts schema data directly into ORM objects. The tenancy-aware factory now injects the verified account ID server-side, filters list/get/update/delete by owner, and validates referenced tenant-owned parents before create/update. Owner IDs are not client-writable through the schemas. The shared exercise catalogue is read-only in tenant mode; account-owned custom exercises are independently writable and scoped by owner. Regression tests cover duplicate names across accounts, visibility, update/delete isolation and PostgreSQL execution. More exhaustive relationship-edge coverage remains useful.

### Core routes
Cloud `/profile` and `/settings` now use separate owner-keyed tables (`cloud_profiles`, `cloud_app_settings`) so the local singleton profile and key-only settings table remain unchanged. Cloud media list/upload/file/delete and workspace counts are owner-scoped; uploads stamp the verified owner server-side. Cloud uploads now use private Supabase Storage objects under `<auth-user-uuid>/<random-filename>`; the API checks the owner-scoped metadata row before downloading or deleting an object. The service-role key is backend-only. Local-mode uploads continue to use the existing filesystem. A private `planner-media` bucket and server-side `SUPABASE_SERVICE_ROLE_KEY` must be provisioned before cloud media uploads can work.

### Dashboard
The dashboard now receives the verified tenant dependency and applies owner filters to each resource query, including task, goal, academic, coding, finance, fitness, focus, project, calendar, photo, memory and competition datasets. Two-account tests verify dashboard profile/task isolation. More aggregate-specific assertions are still needed.

### Backup & Recovery
Cloud export, merge/replace import, and safety-backup list/download now use the verified account owner. Export includes only that account's records and private media; imports ignore archive-supplied owner IDs, stamp ownership server-side, remap integer IDs and foreign keys, and validate references against the importing account. Replace first writes a private per-account safety ZIP and records it in `cloud_safety_backups`. The browser-only import endpoint remains local-mode-only. Shared exercise catalogue rows are never overwritten. Local ZIP portability and local filesystem safety snapshots remain supported. Further merge/relationship and live Storage/PostgreSQL tests are still required.

### Integrations
Codeforces and LeetCode sync query and create profiles, problems and contests within the verified account. Google Calendar and YouTube OAuth state, refresh/access tokens, sync tokens, event/channel queries and disconnect operations are now scoped to the authenticated account. Cloud OAuth tokens are Fernet-encrypted using the server-only `LP_INTEGRATION_ENCRYPTION_KEY`; the key is never part of frontend config or ZIP backups. Provider callbacks resolve the initiating account through short-lived random state. These are optional product integrations, not account login. No Google OAuth login is to be introduced.

## Migration strategy

1. Add nullable indexed owner keys in a backward-compatible migration; follow with separate profile/settings and owner-scoped uniqueness migrations. Migration 7 rebuilds the affected SQLite tables atomically and adds equivalent PostgreSQL constraints/indexes. Do not retrofit non-null ownership into existing local SQLite databases.
2. Use the Supabase Auth UUID subject as the owner key (validated as UUID), indexed on all tenant tables. For local mode, preserve the existing ownerless SQLite schema/behavior through an explicit compatibility path or separate metadata strategy; do not silently mix cloud and local rows.
3. Replace global unique constraints with owner-scoped composite constraints and local-only partial unique indexes; this is implemented for daily notes, reflections, coding profiles and budgets.
4. Apply authentication and owner scoping to every route in one coordinated release. Keep the startup guard closed until route coverage tests pass.
5. Add two-account isolation tests for list, read-by-ID, update, delete, nested relationships, dashboard aggregates, media, integrations, export/import, and safety backups.
6. Only after the above, provision private object storage and implement frontend email/password session handling with bearer-token refresh.

## Explicitly not complete

- Migration 4 adds nullable `owner_id` columns and indexes to 30 user-owned tables; migration 8 adds nullable ownership to `exercises` while seeded catalogue rows remain `NULL`. Existing local rows remain ownerless and local behavior is unchanged.
- Legacy `Profile` and `AppSetting` remain local-only. Cloud accounts use new `CloudProfile` and `CloudAppSetting` tables created by migration 5; this avoids rewriting the local singleton/key-only tables.
- Generic CRUD routes now use a verified tenant dependency when cloud auth is enabled; local mode continues to query ownerless (`NULL`) rows.
- Cross-account tests now cover generic task CRUD, core profile/settings/media/dashboard/workspace, private media storage behavior, cloud backup export/replace and per-account safety snapshot access. Test teardown clears cloud profile/settings/safety metadata. Google Calendar and YouTube routes now require the planner account session for status/authorize/sync/disconnect; callback state maps back to the initiating account. Codeforces and LeetCode sync use account-scoped profiles and result records. Live provider OAuth and multi-account sync still need staging verification.
- The full regression suite now passes against SQLite and PostgreSQL 16 in GitHub Actions, including migrations, backups and tenant isolation. A managed Supabase PostgreSQL staging project and production-scale upgrade rehearsal are still required.
- Private Supabase Storage code is present but has not been verified against a provisioned live bucket.
- Frontend email/password sign-in and refresh code is present but has not been verified against a live Supabase Auth project.
- Cloud auth startup now validates PostgreSQL, Supabase URL/JWT issuer, server-only Storage credentials, a valid Fernet encryption key, non-local HTTPS CORS origins, and absence of legacy Basic auth. Do not enable it on a public deployment until live Supabase Auth/Storage, managed PostgreSQL, provider OAuth and two-account end-to-end staging checks pass.


### Integration isolation and remaining verification
Google Calendar and YouTube OAuth/analytics/channel sync routes now use per-account encrypted credentials, short-lived owner-resolved callback state and owner-scoped event/channel queries. Codeforces and LeetCode public sync routes also use account-scoped profile, problem and contest records. Live provider OAuth, refresh, callback and analytics verification remains pending. Local mode remains unchanged.


### Frontend email/password session foundation
The React client now includes Supabase email/password sign-up and sign-in through the Supabase Auth REST endpoints (no Google account login), refresh-token handling, authenticated API bearer headers, protected planner/onboarding routes, a sign-out control, and a cloud-aware landing page. Setting `VITE_API_BASE_URL` automatically requires cloud sign-in; configure `VITE_SUPABASE_URL` and `VITE_SUPABASE_ANON_KEY` as Vercel environment variables. This is client wiring only: it has not been validated against a live Supabase project, and cloud auth must remain disabled until all remaining backend ownership and private-media requirements are complete.


### Private cloud media storage implementation
- [x] Cloud image/video uploads require configured Supabase URL, server-only service-role key and bucket; no fallback to local disk is allowed for cloud accounts.
- [x] Store cloud object keys beneath the verified account UUID; persist owner-scoped metadata and integrity hashes in PostgreSQL.
- [x] Serve media through an authenticated API proxy after owner-scoped metadata lookup; no public object URL is emitted.
- [x] Delete cloud objects only after confirming account ownership and checking profile/photo/memory references.
- [x] Keep local SQLite/filesystem upload and retrieval behavior unchanged.
- [ ] Provision and verify the private bucket in a live Supabase project; verify the actual Storage REST API, upload size limits, CORS, and PostgreSQL metadata behavior.
- [ ] Add cleanup/reconciliation for orphaned objects after interrupted DB writes and storage failures.


### PostgreSQL CI and cloud startup gate
- [x] Add a PostgreSQL 16 service-container CI lane that runs the complete backend regression suite alongside SQLite.
- [x] Replace the permanent cloud-auth startup block with strict configuration validation; cloud auth still remains off by default.
- [x] Keep the legacy Basic-password middleware separate and reject combining it with cloud-account mode.
- [ ] Run a staging rehearsal against an actual managed Supabase PostgreSQL project and verify email confirmation, refresh, private bucket access, OAuth callbacks and two-account cross-device sync.
