# Cloud tenancy audit

Status: schema groundwork in progress. Nullable owner keys and indexes have been added to the 30 user-owned ORM models that can safely receive them. This is not route-level isolation; cloud account mode remains disabled.

## Non-negotiable isolation rule

Every user-owned row must be scoped by the immutable Supabase Auth `sub` claim on the server. A client-supplied owner ID is never authoritative. A request without a verified identity must not reach cloud data routes. Child records must be checked through their parent ownership as well as their own owner scope where practical. A guessed integer ID from another account must return the same not-found response as an unknown ID.

## ORM inventory (32 tables)

| Table / model | Ownership treatment | Important relationship or constraint |
|---|---|---|
| media / Media | Per-account | File metadata and object key; private object storage required |
| profile / Profile | Per-account singleton | Current local code assumes id=1; replace with owner-keyed singleton |
| app_settings / AppSetting | Per-account | Current key-only primary key must become (owner_id, key) |
| tasks / Task | Per-account | Self-parent and optional project relationship |
| daily_notes / DailyNote | Per-account | Current globally unique date must become (owner_id, date) |
| goals / Goal | Per-account | Parent of milestones |
| milestones / Milestone | Per-account | Must validate goal owner |
| reflections / Reflection | Per-account | Current unique (kind, period) must include owner |
| achievements / Achievement | Per-account | — |
| courses / Course | Per-account | Parent of assignments, attendance, study sessions |
| assignments / Assignment | Per-account | Must validate course owner |
| attendance / AttendanceRecord | Per-account | Must validate course owner |
| study_sessions / StudySession | Per-account | Must validate optional course owner |
| coding_profiles / CodingProfile | Per-account | Current globally unique platform must include owner |
| coding_problems / CodingProblem | Per-account | External IDs are not globally unique across users |
| coding_contests / CodingContest | Per-account | External IDs are not globally unique across users |
| projects / Project | Per-account | Parent of project milestones and task links |
| project_milestones / ProjectMilestone | Per-account | Must validate project owner |
| competitions / Competition | Per-account | — |
| transactions / Transaction | Per-account | — |
| budgets / Budget | Per-account | Current unique (category, month) must include owner |
| savings_goals / SavingsGoal | Per-account | — |
| exercises / Exercise | Shared catalogue + optional private custom rows | Current globally unique name; seed catalogue must not be copied per account |
| workouts / Workout | Per-account | Parent of workout sets |
| workout_sets / WorkoutSet | Per-account | Must validate workout owner |
| body_metrics / BodyMetric | Per-account | — |
| fitness_goals / FitnessGoal | Per-account | — |
| focus_sessions / FocusSession | Per-account | Optional task relationship must be owner-validated |
| memories / Memory | Per-account | — |
| photos / Photo | Per-account | Must validate linked media ownership |
| calendar_events / CalendarEvent | Per-account | External calendar IDs/tokens require account scoping |
| youtube_channels / YouTubeChannel | Per-account | OAuth tokens/credentials must never be shared |
| youtube_videos / YouTubeVideo | Per-account | Must validate channel ownership |

## API surface that must be migrated together

### Generic CRUD
`backend/app/crud.py` builds list, get, create, patch and delete handlers for 29 resource models. It currently performs unscoped `db.query(model)` and `db.get(model, item_id)`, and accepts schema data directly into ORM objects. The tenancy-aware factory now injects the verified account ID server-side, filters list/get/update/delete by owner, and validates referenced tenant-owned parents before create/update. Owner IDs are not client-writable through the schemas. The shared exercise catalogue is read-only and filtered to non-custom entries in tenant mode. Remaining work: owner-scoped uniqueness constraints, comprehensive relationship tests, and special handling for custom exercises.

### Core routes
`/profile`, `/settings`, `/media`, media file access/deletion, and `/workspace` currently use global profile/settings/media assumptions. These need owner-scoped queries and a per-account profile key. Media access must authorize the metadata row before reading the object.

### Dashboard
`/dashboard` aggregates across many resource tables. Every query and count must be scoped; a single missed aggregate can leak another account's activity.

### Backup & Recovery
Export, preview, import, browser import, safety-backup listing and safety-backup download all need account boundaries. Cloud exports must include only the authenticated account. Import must stamp ownership from the session, reject ownership fields in uploaded data, validate all relationships within the importing account, and preserve pre-replace safety snapshots. Local ZIP portability remains supported.

### Integrations
Google Calendar and YouTube are optional product integrations, not account login. Their credentials, sync state, channel records and external identifiers must be isolated per planner account. No Google OAuth login is to be introduced.

## Migration strategy

1. Add nullable indexed owner keys in a backward-compatible migration; follow with a separate migration for profile/settings and tenant-aware uniqueness constraints. Do not retrofit non-null ownership into existing local SQLite databases without a tested data-preserving migration.
2. Use the Supabase Auth UUID subject as the owner key (validated as UUID), indexed on all tenant tables. For local mode, preserve the existing ownerless SQLite schema/behavior through an explicit compatibility path or separate metadata strategy; do not silently mix cloud and local rows.
3. Replace global unique constraints with owner-scoped composite constraints where appropriate.
4. Apply authentication and owner scoping to every route in one coordinated release. Keep the startup guard closed until route coverage tests pass.
5. Add two-account isolation tests for list, read-by-ID, update, delete, nested relationships, dashboard aggregates, media, integrations, export/import, and safety backups.
6. Only after the above, provision private object storage and implement frontend email/password session handling with bearer-token refresh.

## Explicitly not complete

- Migration 4 adds nullable `owner_id` columns and indexes to 30 user-owned tables; existing local rows remain `NULL` and local behavior is unchanged. The shared `exercises` catalogue is deliberately excluded.
- `Profile` and `AppSetting` are not yet tenant-keyed because their singleton/key-only primary-key assumptions require a dedicated schema migration.
- Generic CRUD routes now use a verified tenant dependency when cloud auth is enabled; local mode continues to query ownerless (`NULL`) rows.
- Cross-account list/read/update/delete coverage has been added for generic task CRUD. This does not cover direct core, dashboard, backup, or integration routes.
- PostgreSQL compatibility has not been proven for all model types, migrations or queries.
- No cloud object storage is configured.
- No email/password UI or session refresh exists.
- Do not set `LP_CLOUD_AUTH_ENABLED=true` or deploy this branch as a multi-user service yet.
