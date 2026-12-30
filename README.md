# Lifetime Planner

A private, login-free personal command centre for your whole life. It brings daily tasks, monthly and yearly goals, academics, coding practice, projects, competitions, finances, fitness, a full immersive Focus Studio, world memories, photographs, achievements, a read-only Google Calendar import and a YouTube studio view into one calm, dark, carefully designed workspace.

The application is a real working product: a React + TypeScript frontend and a Python FastAPI + SQLAlchemy + SQLite backend. All data lives on your own computer. There is no account, no cloud dependency and no telemetry, and one click exports your entire planner — records, settings and original image files — into a single portable ZIP archive.

> **Version 1.1.0** · database schema v3 · backup format `lifetime-planner-backup` v1

---

## Table of contents

1. [Quick start (Windows)](#quick-start-windows)
2. [Quick start (macOS / Linux)](#quick-start-macos--linux)
3. [Manual setup and development](#manual-setup-and-development)
4. [What is inside](#what-is-inside)
5. [Data architecture and persistence strategy](#data-architecture-and-persistence-strategy)
6. [Backup and recovery system](#backup-and-recovery-system)
7. [Optional integrations](#optional-integrations)
8. [Security model](#security-model)
9. [Tests](#tests)
10. [Project structure](#project-structure)
11. [Environment variables](#environment-variables)
12. [Known limitations](#known-limitations)
13. [Troubleshooting](#troubleshooting)

---

## Quick start (Windows)

**Requirements:** Windows 10 or 11 and Python 3.11 or newer (from [python.org](https://www.python.org/downloads/), tick *Add python.exe to PATH*). Node.js 20+ is only needed if you want to rebuild the frontend; the release ZIP already contains the built frontend.

1. Extract the ZIP to a folder, for example `C:\LifetimePlanner`.
2. Open the `lifetime-planner` folder.
3. Double-click **`start.bat`**.

`start.bat` creates a private Python environment in `backend\.venv`, installs the backend requirements, and starts the server. It then opens **http://127.0.0.1:8000** in your default browser. The first launch can take a minute while packages install; later launches take a few seconds.

To stop the app, close the black console window (or press `Ctrl+C` in it).

**Manual Windows steps** (if you prefer a terminal):

```bat
cd lifetime-planner
py -3 -m venv backend\.venv
backend\.venv\Scripts\python.exe -m pip install -r backend\requirements.txt
backend\.venv\Scripts\python.exe -m uvicorn app.main:app --app-dir backend --host 127.0.0.1 --port 8000
```

Then open http://127.0.0.1:8000.

**Windows notes**

- Do not double-click `index.html`. The app must be opened through the local server URL above.
- If Windows Firewall asks for network access, you can deny it: the default binding is `127.0.0.1` (this computer only).
- Your data is stored in `backend\data\`. Copying that folder plus exporting a backup from inside the app gives you two independent copies.
- If `py` is not recognised, install Python from python.org and enable *Add python.exe to PATH*, or replace `py -3` with the full path to `python.exe`.

## Quick start (macOS / Linux)

**Requirements:** Python 3.11+ and Node.js 20+ (only if `frontend/dist` is missing or you change the frontend).

```bash
cd lifetime-planner
./start.sh
```

`start.sh` creates `backend/.venv`, installs requirements, builds the frontend if no build exists, and serves the whole app at http://127.0.0.1:8000.

Manual equivalent:

```bash
cd lifetime-planner
python3 -m venv backend/.venv
backend/.venv/bin/python -m pip install -r backend/requirements.txt
# Optional (only when you edit the frontend):
(cd frontend && npm ci && npm run build)
backend/.venv/bin/python -m uvicorn app.main:app --app-dir backend --host 127.0.0.1 --port 8000
```

## Manual setup and development

Single-server mode (recommended, also what the release ZIP uses): FastAPI serves the built frontend from `frontend/dist`, so one process and one port serve everything at http://127.0.0.1:8000. Any deep link such as `/app/memories` falls back to `index.html`, so browser refresh works on every page.

Two-process development mode with hot reload:

```bash
# Terminal 1 — backend on port 8000
cd backend
.venv/bin/python -m uvicorn app.main:app --reload --host 127.0.0.1 --port 8000

# Terminal 2 — Vite dev server on port 5173, proxies /api to 127.0.0.1:8000
cd frontend
npm run dev
```

Open http://127.0.0.1:5173. Useful commands:

| Location | Command | Purpose |
| --- | --- | --- |
| `frontend/` | `npm run dev` | Vite dev server with hot reload |
| `frontend/` | `npm run build` | Type-check (`tsc -b`) and build to `frontend/dist` |
| `frontend/` | `npm run typecheck` | TypeScript check only |
| `backend/` | `.venv/bin/python -m pytest -q` | Run the automated backend test suite |

Rebuild the frontend (`npm run build`) after any frontend change so single-server mode serves the new version.

### First launch experience

1. Opening `/` shows the public introduction page when no profile exists yet.
2. **Enter My Planner** leads to `/onboarding`, where you enter name, photograph, date of birth, country, timezone and a short biography.
3. After saving, a short animated transition plays and the dashboard opens at `/app`.
4. On later visits, `/` checks the local backend and automatically reopens `/app` for the existing workspace. The landing page stays reachable at `/welcome`.
5. Every profile field can be changed later in **Settings**.

---

## What is inside

All modules are part of one application with a shared sidebar, a consistent design language and a different accent colour per module.

| Module | Route | Highlights |
| --- | --- | --- |
| **Dashboard** | `/app` | Today's overview, upcoming deadlines, goal progress, academic progress, coding statistics, financial summary, fitness overview, recent projects, calendar overview, quick actions, latest photo and memories count. All numbers come from your recorded data. |
| **Daily Planner** | `/app/daily` | Tasks with priority, category, due date, reminders, recurring schedule, subtasks, completion timestamps, daily notes, productivity charts and streaks. Marking a recurring task complete creates its next occurrence. |
| **Monthly Planner** | `/app/monthly` | Monthly objectives with milestones and progress, month calendar, monthly reflection. |
| **Yearly Planner** | `/app/yearly` | Annual goals with long-term milestones, yearly achievements, yearly reflections and previous-year archives. |
| **Calendar** | `/app/calendar` | One agenda for task deadlines, assignment/exam dates, competition deadlines and imported Google Calendar events; manual events; add and edit; optional Google Calendar connection panel. |
| **Coding Progress** | `/app/coding` | LeetCode public profile sync is available in Coding Progress: the configured username refreshes public solved totals and recent accepted submissions when the page opens. It does not use passwords, cookies, or private account data.

Codeforces sync through the official public API (profile stats, rating history, recent submissions, derived topic progress); contest history; manual problem log (the documented fallback for LeetCode and any other platform); daily streaks; topic and difficulty charts. |
| **Academics** | `/app/academics` | Courses and semesters, assignments and exams with grades, attendance records, study sessions, and performance analytics (GPA-style averages, grade distribution, attendance rate, study time). |
| **Projects** | `/app/projects` | Descriptions, technologies, status, GitHub and documentation links, project milestones, linked tasks, progress tracking and archives. |
| **Competitions & Hackathons** | `/app/competitions` | Competition database with registration and submission deadlines, team members, problem statement, status pipeline, results, prizes and achievement history. |
| **Expenses** | `/app/expenses` | Income and expense transactions, categories, monthly budgets with progress, savings goals, transaction history and summary charts. Currency is a display preference (Settings). |
| **Workout & Sports** | `/app/fitness` | Workout logging with exercises, sets, reps and weights (seeded exercise library), running and sport activities, body metrics, fitness goals and progress charts. |
| **Focus Studio** | `/app/focus` | A premium immersive focus environment with six sections: **Focus** (workspace), **Environments**, **Audio**, **Presets**, **History & Analytics** and **Settings**. Pomodoro, custom, stopwatch (with laps) and break timers; background gallery, uploaded images and videos, solid colours, gradients, animated scenes; digital, analog, circular, flip and minimal clocks; four layouts with movable, resizable widgets; eight ambient sounds with independent levels; saved environments and complete presets; session history, goals, streaks, heatmap and CSV export. A running timer is kept as a browser draft (IndexedDB), so a refresh does not lose it. |
| **World Memories** | `/app/memories` | Interactive OpenStreetMap map (Leaflet), visited locations, travel memories with dates, descriptions and photographs, location-based organisation and a country list. |
| **Photo of the Month** | `/app/photos` | One featured photograph per month, personal captions, year-wise gallery and archive. Original image files are preserved and included in backups. |
| **YouTube Studio** | `/app/youtube` | Multi-channel tracking, public video sync, private OAuth analytics, channel comparisons and cross-channel top videos. |
| **Backup & Recovery** | `/app/backup` | Full ZIP export, validated import with preview, safe merge or replace (with automatic safety backup), and a download list of automatic safety backups. |
| **Settings** | `/app/settings` | Edit profile and photograph, choose display currency, view workspace details and data-storage explanation. |

Every form saves to the backend; every list is loaded from the backend; every chart is built from records you entered or from official APIs. Nothing is seeded with fake statistics and nothing is deleted automatically.

### Focus Studio in detail

Focus Studio is a complete sub-application inside Lifetime Planner. It has its own section navigation and works independently, while linking to Daily Planner tasks and Academics courses where they exist.

| Section | Route | What it does |
| --- | --- | --- |
| **Focus** | `/app/focus` | The immersive workspace. Choose Pomodoro, Custom, Stopwatch or Break; start, pause, resume, reset, skip, record laps and finish/save. Set a session label, linked task, subject, tags and notes. Quick panels give fast access to session details, built-in backgrounds, ambient audio and audio presets. Fullscreen focus mode (`F`) hides the rest of the planner. Keyboard shortcuts: `Space` start/pause, `S` stop & save, `R` reset, `L` lap, `F` focus mode, `M` mute audio, `1`–`4` timer type, `?` shortcut list. |
| **Environments** | `/app/focus/environments` | Live-preview editor for the visual environment: 15 built-in backgrounds (10 gradients/solids plus 5 animated scenes), solid colour and gradient builders, uploaded image backgrounds, uploaded MP4/WebM video backgrounds, blur, brightness and dark-overlay sliders, five clock styles, twelve typefaces with size control (eight bundled fonts that work offline, four system stacks), accent colour, four layouts (Minimal, Clock + timer, Productivity dashboard, Ambient workspace) and saved named environments (apply, rename, duplicate, delete). Changes save automatically. Dashboard and Ambient layouts have widgets you can drag and resize in the workspace with **Arrange**. |
| **Audio** | `/app/focus/audio` | Ambient audio control centre. Eight sounds synthesised locally with Web Audio (rain, thunder, fireplace, forest, ocean, café, white noise, brown noise), independent volume per sound, several sounds at once, master volume, mute all, stop all, six built-in mixes and custom audio presets (apply, save, rename, delete). Audio keeps playing while you move through the planner and a persistent mini-player stays in the corner. |
| **Presets** | `/app/focus/presets` | Five built-in presets (Deep Work, Quick Sprint, Study Session, Creative Flow, Command Centre) and your own saved setups. A preset stores timer lengths, visual environment, layout and audio mix. Apply, duplicate as your own, rename and delete. Built-in presets can be applied or duplicated, not edited. |
| **History & Analytics** | `/app/focus/history` | Kept separate from the workspace. Today, this week and this month totals, all-time focus time, completed/interrupted/abandoned counts, completion rate, average and longest session, current streak, daily and weekly goal progress, 30-day trend, 8-week bars, 20-week heatmap, subject-wise donut, task-wise breakdown, time-of-day pattern and top tags. The session history table has search, type/status/subject/date filters, sorting, editing of label/subject/tags/notes, deletion with confirmation and CSV export of the filtered list. |
| **Settings** | `/app/focus/settings` | Timer defaults (Pomodoro, short break, long break, custom, cycles, end sound), auto-start breaks and auto-start focus, browser notifications (asks for permission), daily and weekly goals, shortcut reference, links to the other sections and a confirmed reset of Focus Studio settings that keeps session history. |

**Timer reliability.** The timer engine lives above the routes in `FocusTimerContext`, so a running timer keeps counting while you visit other planner pages. A countdown stores an absolute end timestamp and a stopwatch stores its run start; the display is always derived from those timestamps and the current clock, never from counting interval callbacks. Background tabs and slow frames therefore do not drift. Only the timer draft is stored in IndexedDB (`focus-timer-v2`): after a refresh the running timer resumes at the correct time, and a countdown that finished while the app was closed is saved once as completed and advanced to the next phase. Browsers block automatic audio, so ambient sounds and alerts start only after a user gesture.

**What is recorded per session.** `focus_sessions` stores start and end time (UTC), planned and actual minutes, the timer mode (`pomodoro`, `custom`, `stopwatch`, `break`), the session type (`focus` or `break`), the status (`completed`, `interrupted` or `abandoned`), the linked task (cleared automatically if the task is deleted), subject, notes, tags and the chosen end sound. The legacy `completed` flag stays in sync with the status.

**Status rules.** A countdown that reaches zero is `completed` (as is a stopwatch finished with *Finish & save*). Stopping or resetting a session after 60 seconds or more is `interrupted`. Stopping or resetting before 60 seconds (but at least 5 seconds) is `abandoned`. Anything shorter than 5 seconds is not recorded. Breaks are saved with `session_type = "break"`, appear in history, and never count as focus time in analytics or on the dashboard.

**Data storage for Focus Studio.** All preferences (visual environment, timer defaults, goals, audio mix and presets, saved environments, custom presets, external music link) live in one versioned workspace setting, `focus_studio` (version 2), so they are exported and imported with backups. An older `focus` setting is migrated automatically on read. Uploaded image and video backgrounds are ordinary media rows and files, included in backups.

**Spotify and external music.** Spotify playback is not embedded and never simulated. Real Spotify playback would need the Spotify Web Playback SDK, a Spotify Premium account and the user's own developer credentials, which this local build does not include. The Audio page therefore offers an optional saved playlist/album link that opens in Spotify. The same care applies to the ambient library: the sounds are genuinely generated in the browser, and nothing claims to play when it cannot.

---

## Data architecture and persistence strategy

### One authoritative store

**The SQLite database on the computer running the backend is the single source of truth for all planner data.** The browser does not keep a second copy of your records, so there is never a conflict between a browser store and a database.

| Layer | Responsibility |
| --- | --- |
| **FastAPI backend** (`backend/app`) | Validates every request with Pydantic, applies domain rules, and reads/writes SQLite through SQLAlchemy. Serves the built frontend in single-server mode. |
| **SQLite** (`backend/data/lifetime_planner.db`) | Stores all planner tables plus schema migration history. |
| **Media folder** (`backend/data/media/`) | Stores uploaded images and video backgrounds under random names (`<uuid>.<ext>`). The database stores metadata (original name, MIME type, size, SHA-256). |
| **Safety backups** (`backend/data/safety_backups/`) | Automatic ZIP snapshots created before a replace-import. |
| **IndexedDB** (browser) | Only a non-authoritative convenience draft: the currently running Focus Studio timer. It is never a copy of planner records; the database remains authoritative. Losing this draft loses only a running timer, never saved data. |

The folder containing the database and media can be moved with `LP_DATA_DIR` (see [Environment variables](#environment-variables)).

### Data access layer

- `backend/app/database.py` — engine, session factory, `get_db` dependency, SQLite foreign keys enabled per connection.
- `backend/app/models.py` — 33 SQLAlchemy models (profile, settings, tasks, daily notes, goals, milestones, reflections, achievements, courses, assignments, attendance, study sessions, coding profiles, coding problems, coding contests, projects, project milestones, competitions, transactions, budgets, savings goals, exercises, workouts, workout sets, body metrics, fitness goals, focus sessions, memories, photos, calendar events, YouTube channels, YouTube videos, media).
- `backend/app/schemas.py` — Pydantic schemas for validation and serialization.
- `backend/app/crud.py` — generic REST router factory (list with filters/search/sort, get, create, patch partial update, delete) with hooks.
- `backend/app/routers/resources.py` — the resource routers and domain hooks: task completion timestamps, recurring task spawning, single featured photos, single featured photo per month, goal auto-completion at 100 %, completion sync, and related rules.
- `backend/app/routers/core.py` — profile, settings, media upload/serving, workspace info.
- `backend/app/routers/dashboard.py` — aggregated dashboard endpoint computed from live records.
- `backend/app/routers/backup.py` + `backend/app/services/backup.py` — backup export, parse, preview, apply.
- `frontend/src/lib/api.ts` — typed client for every endpoint. `frontend/src/lib/hooks.ts` — collection and async hooks. `frontend/src/state/WorkspaceContext.tsx` — workspace/profile/settings state.

Saving is automatic: each submit calls the API, the API commits to SQLite, and the UI updates from the server response. A page refresh reloads everything from the backend, so saved data never depends on browser memory.

### Validation and migrations

- Request bodies are validated by Pydantic; invalid payloads return `422` with details.
- Uploads are validated by **file content (magic bytes)** — images must be real JPEG, PNG, WebP or GIF (SVG and other types are rejected, `LP_MAX_UPLOAD_MB`, default 25 MB); video backgrounds must be real MP4 (`ftyp` box) or WebM (EBML header) clips (`LP_MAX_VIDEO_MB`, default 80 MB). Stored file names are random UUIDs.
- `backend/app/migrations.py` runs ordered migrations at startup and records them in the `schema_migrations` table: **v1** creates the full schema; **v2** seeds the exercise library (32 exercises) idempotently; **v3** adds the Focus Studio session columns (`session_type`, `status`, `task_id`, `subject`, `notes`, `tags`) to `focus_sessions` and backfills type and status for existing rows. Existing user data is never dropped by a migration.
- Foreign keys are enabled on every SQLite connection.

### API overview

All endpoints live under `/api`:

- `GET /api/health` — status, version, schema version.
- `GET /api/workspace` — profile existence, schema/backup version, row counts per table.
- `GET/POST/PATCH /api/profile`, `PATCH /api/profile` — profile lifecycle.
- `GET /api/settings`, `GET/PUT/DELETE /api/settings/{key}` — key/value workspace settings (for example `currency`, `focus_studio`).
- `POST /api/media` — validated image upload; `POST /api/media/video` — validated MP4/WebM video background upload; `GET /api/media/{id}/file` — original file; `GET /api/media/{id}` and `DELETE /api/media/{id}`.
- `GET /api/dashboard` — dashboard aggregates.
- `GET /api/backup/export`, `POST /api/backup/preview`, `POST /api/backup/import` (multipart: `file`, `mode=merge|replace`, `confirm_replace=true`), `GET /api/backup/safety-backups`, `GET /api/backup/safety-backups/{name}`.
- `POST /api/coding/sync/codeforces` — Codeforces sync.
- `GET /api/integrations/google/status`, `GET /api/integrations/google/authorize`, `GET /api/integrations/google/callback`, `POST /api/integrations/google/sync`, `POST /api/integrations/google/disconnect`.
- YouTube: `GET /api/integrations/youtube/status`, `GET /api/integrations/youtube/authorize`, `GET /api/integrations/youtube/callback`, `POST /api/integrations/youtube/disconnect`, `POST /api/youtube/channels/track`, `POST /api/youtube/channels/{id}/sync`, `POST /api/youtube/channels/sync-all`, `GET /api/youtube/channels/{id}/analytics`, `GET /api/youtube/analytics/overview`, `GET /api/youtube/analytics/compare`.
- Generic CRUD `/api/<resource>` and `/api/<resource>/{id}` (GET list/get, POST create, PATCH update, DELETE) for: `tasks`, `daily-notes`, `goals`, `milestones`, `reflections`, `achievements`, `courses`, `assignments`, `attendance`, `study-sessions`, `coding-profiles`, `coding-problems`, `coding-contests`, `projects`, `project-milestones`, `competitions`, `transactions`, `budgets`, `savings-goals`, `exercises`, `workouts`, `workout-sets`, `body-metrics`, `fitness-goals`, `focus-sessions`, `memories`, `photos`, `calendar-events`, `youtube-channels`, `youtube-videos`, `media`.
- Unknown API paths return a JSON `404` (they never fall through to the frontend).
- Interactive API documentation is available at `/docs` while the server runs.

Domain rules worth knowing:

- **Recurring tasks:** marking a recurring task complete creates the next occurrence (daily, weekly, weekdays, monthly, yearly) and keeps the original as history.
- **Completion tracking:** `completed_at` is set when a task is completed and cleared when reopened.
- **Goals:** progress is stored as a percentage; reaching 100 % marks the goal complete; milestones belong to monthly or yearly goals.
- **Photos:** only one photograph is featured per month; choosing a new featured photo updates the previous one rather than deleting history.
- **Budgets:** unique per category and month.
- **Focus sessions:** `status` is the source of truth and is kept in sync with the legacy `completed` flag; tags are trimmed, de-duplicated and limited; a missing linked task returns `409` and deleting a task clears the link. Dashboard focus statistics count only `session_type = "focus"`.

---

## Backup and recovery system

Backup is a first-class feature in **Backup & Recovery** (`/app/backup`).

### Archive format (versioned)

A backup is a ZIP file named `lifetime-planner-backup-<UTC timestamp>.zip`:

```
manifest.json        format id, format version (1), app version, exported_at,
                     table names, exact row counts, media file list with sizes and SHA-256,
                     and the SHA-256 of data.json
data.json            version, exported_at, tables { table_name: [rows...] }
media/<uuid>.<ext>   every uploaded image or video, original bytes
```

- **Format id:** `lifetime-planner-backup`; **format version:** `1` (recorded in the manifest and in `data.json`).
- Every table in the workspace is exported: profile, settings, all module records and all historical rows, plus `media` metadata.
- Uploaded files are included as real files, not references. The export fails with a clear error if a referenced media file is missing, so an incomplete archive is never produced silently.
- Every archive carries SHA-256 checksums: manifest checksum for `data.json` and a hash per media file.

### Export

`GET /api/backup/export` builds the archive in memory and returns it as a download. **Export full backup** in the UI saves it through the browser. The archive is self-contained and can be moved to another browser or computer with a USB stick, cloud drive or any file transfer.

### Import: validate → preview → choose mode → apply

1. **Select or drop a ZIP.** The file is uploaded for validation only; the workspace is not touched.
2. **Validation rejects** (with a clear message and zero changes):
   - non-ZIP or corrupt files, oversized files;
   - missing or unknown format id, unsupported or future format versions;
   - missing `manifest.json` or `data.json`, or a checksum mismatch for `data.json`;
   - row counts that do not match the manifest;
   - unknown tables, unknown columns or invalid row data;
   - missing, extra or checksum-mismatched media files;
   - archive entries with absolute paths, `..` traversal segments, backslashes, duplicate names, unexpected top-level entries, or an oversized uncompressed total;
   - referential integrity violations (a row pointing to a parent that is not in the archive).
3. **Preview** shows profile name, export date, app version, record counts per table, image count and size, and any warnings.
4. **Choose behaviour:**
   - **Safe merge** — keeps everything already in the workspace and adds records from the backup. The import never silently overwrites existing data: records with natural keys that already exist are *kept as they are* and counted as "kept" in the result. Natural keys: single profile, settings key, daily note date, budget category + month, reflection kind + period, coding profile platform, exercise name, coding external id. Media files are de-duplicated by SHA-256. Foreign keys are remapped through an ID map (including task parent links and memory photo references).
   - **Replace workspace** — replaces all current records with the backup content. It requires an explicit checkbox and a confirmation dialog, **and the backend refuses replace without `confirm_replace=true`**. Before deleting anything, the backend writes an automatic **safety backup** of the current workspace to `backend/data/safety_backups/safety-<timestamp>-<suffix>.zip`, which is listed in the UI with a download link.
5. **Apply** happens in a single database transaction with the archive fully parsed and verified beforehand. If any step fails, the transaction is rolled back, the previous media files are restored, and the workspace is left as it was. An interrupted upload or failed import never leaves a half-imported workspace.

### Cross-browser and cross-computer recovery

1. Browser/computer A: **Export full backup** and keep the ZIP.
2. Browser/computer B: open Lifetime Planner (fresh installation → landing page), or open the app and go to **Backup & Recovery**.
3. Choose the ZIP, check the preview, select **Replace workspace**, confirm, and import.
4. The profile, every record, every setting and every original image are restored. Continue where you stopped.

No Google account or third-party identity is involved at any point.

### What backups do not do

- Backups are **not encrypted**. Anyone who obtains the ZIP can read its contents, including photographs. Store archives somewhere you trust.
- Backups do not include the backend installation itself, only your data and media.
- The default uncompressed size limit is 1024 MB (`LP_MAX_BACKUP_MB`).

---

## Optional integrations

The planner works fully without any integration. Nothing is faked: when an integration is not configured, its endpoints return an honest error with a setup hint and the UI says so.

### Codeforces (works out of the box, no key)

Uses the official public Codeforces API (`user.info`, `user.rating`, `user.status`). Add a Codeforces handle in **Coding Progress** and press **Sync** to store the profile's rating, rank, max rating and full contest rating history, and to import accepted problems from the account's submissions (up to the latest 10,000 fetched). Problems already stored from an earlier sync are not duplicated; manual entries are never overwritten. Difficulty is a heuristic from the problem rating (`< 1200` Easy, `< 1900` Medium, otherwise Hard); topic is the first problem tag. The sync is not configured with private data and never uses unofficial endpoints.

### LeetCode (documented manual fallback)

LeetCode has no official public API for a user's solved-problem statistics. Lifetime Planner therefore does **not** scrape or call unofficial LeetCode endpoints. Instead, record LeetCode problems with the **manual problem log** in Coding Progress: title, platform `LeetCode`, URL, difficulty, topic, status, date solved and notes. A username or profile link can be stored on the coding profile for reference. Manual entries feed the same streaks, topic progress and charts as synced problems.

### Google Calendar (optional, read-only, separately authorised)

This is not login for the planner; it is an optional add-on you configure yourself.

1. In Google Cloud Console create a project, enable the **Google Calendar API**, configure an OAuth consent screen (External, testing mode is fine for personal use) and create an OAuth client of type *Web application*.
2. Add the authorised redirect URI: `http://127.0.0.1:8000/api/integrations/google/callback` (or `${LP_PUBLIC_URL}/api/integrations/google/callback` for another port).
3. Set `GOOGLE_CLIENT_ID` and `GOOGLE_CLIENT_SECRET` in `backend/.env` (or the project-root `.env`) and restart the backend.
4. In **Calendar**, open the Google Calendar panel and press **Connect**. Authorisation uses the `calendar.readonly` scope.
5. **Sync** imports calendar events as calendar entries with `source="google"` in your profile timezone. Events from Google are read-only in Lifetime Planner; edit them in Google Calendar. **Disconnect** removes the stored tokens and connection.

The planner keeps working normally if you never configure this, and no Google sign-in is ever requested for the planner itself.

### YouTube Studio (OAuth analytics, official API or manual)

- **Private analytics:** configure the shared Google OAuth client credentials and `YOUTUBE_REDIRECT_URI`, enable YouTube Data API v3 and YouTube Analytics API in Google Cloud, add the YouTube read-only and Analytics read-only scopes, then connect from YouTube Studio. The Google account must have owner access to each channel whose private Analytics reports are requested.
- **Track channels:** use the channel handle (for example `@name`) or a supported YouTube channel URL in the **Track a channel** field. The connected account verifies the channel and saves its canonical channel ID URL, preventing duplicate tracking by handle/URL.
- **Private dashboard:** view channel and combined period metrics, daily performance, subscriber changes, watch time and top-performing videos. Channel comparison uses the same selected date window. The Analytics API can return no rows for channels with no eligible activity or unavailable report data; those cases are shown per channel rather than treated as successful zero-valued reports.
- **Public video sync (optional):** set `YOUTUBE_API_KEY` to import public channel statistics and up to 50 latest uploads. This key is separate from OAuth and is not required for private Analytics reports.
- **Manual mode:** channel and video records can still be entered manually. Disconnecting YouTube OAuth removes the stored YouTube tokens but does not delete tracked channels or videos.

---


## Security model

Lifetime Planner 1.1 is designed as a **private local installation without login**:

- Bind the server to `127.0.0.1` (the default in the start scripts). **Never expose the backend or its unauthenticated API to the public internet or an untrusted network.**
- Anyone who can use this computer and browser profile can open the workspace. Use operating-system accounts, a screen lock and full-disk encryption to protect the computer itself.
- There is no login, password, session or user isolation, and the app does not claim multi-user or public-hosting security. Adding remote use would require an authentication and isolation architecture that this release does not include.
- CORS is restricted to the local Vite dev origins by default; the browser only talks to the same origin in single-server mode.
- Uploads are validated by magic bytes, limited in size, renamed to random UUIDs and never stored with user-provided paths. Only images (JPEG, PNG, WebP, GIF) and MP4/WebM video backgrounds are accepted (no SVG, no HTML, no archives as media).
- Backup import defends against path traversal, absolute paths, duplicate entries, zip bombs (size limits), checksum tampering, unknown data, row-count mismatches and dangling foreign keys; unsafe archives are rejected before anything changes. See [Backup and recovery](#backup-and-recovery-system).
- Media downloads are served from the media directory only, and safety-backup downloads accept only plain file names from the safety-backup directory.
- SQLite writes go through SQLAlchemy parameter binding.
- Backup archives are unencrypted; treat them as sensitive.
- The optional Google integration stores OAuth tokens in the local settings table and is read-only.

Do not port-forward the server, put it behind a public reverse proxy or run it on a shared network without adding authentication first.

---

## Tests

Automated backend tests use `pytest` with FastAPI's `TestClient` and an isolated temporary data directory per run.

```bash
cd backend
.venv/bin/python -m pytest -q
# 36 passed
```

Coverage (36 tests in `backend/tests/`):

- **`test_api.py`** — health, migrations and seeded exercises, profile lifecycle, tasks/subtasks/recurrence/weekday rules, goals and milestones, featured photo rules, media validation (fake image and SVG rejected, real PNG accepted), budget uniqueness, full CRUD across all resources, dashboard aggregates and streaks, unconfigured integration errors.
- **`test_backup.py`** — export structure and manifest, preview, merge (keeps existing, adds new), replace with automatic safety backup, cross-browser recovery into a fresh workspace, media de-duplication, rollback on failure, dangling foreign-key rejection, invalid archives, tampered checksum, row-count mismatch, path-traversal entries, oversized/unknown content, replace confirmation requirement.
- **`test_focus.py`** — Focus Studio schema columns and migration v3, status rules and tag cleaning, task link cleared on task delete with 409 for unknown tasks, dashboard excluding breaks, video upload validation (real MP4/WebM accepted, fake files and oversize rejected by type), video background backup roundtrip with replace-import.
- **`test_integrations.py`** — Codeforces sync success and failure with mocked HTTP responses; Google Calendar OAuth status, callback, sync and disconnect with mocked Google endpoints; YouTube API sync with mocked responses; unconfigured behaviour returns honest errors.

Frontend checks: `npm run build` runs the TypeScript compiler in build mode and a production Vite build.

Not automated: end-to-end browser interaction tests. The backend API, backup pipeline and production build are tested automatically; the UI has been built and type-checked, and should be tried by hand after changes.

---

## Project structure

```
lifetime-planner/
├─ README.md
├─ .env.example              # environment template — copy to backend/.env
├─ .gitignore
├─ start.sh                  # one-command start for macOS / Linux
├─ start.bat                 # one-command start for Windows
├─ backend/
│  ├─ requirements.txt       # pinned Python dependencies
│  ├─ pytest.ini
│  ├─ app/
│  │  ├─ main.py             # FastAPI app, routers, SPA hosting
│  │  ├─ config.py           # env-driven settings and paths
│  │  ├─ database.py         # engine, sessions, SQLite pragmas
│  │  ├─ models.py           # SQLAlchemy models
│  │  ├─ schemas.py          # Pydantic schemas
│  │  ├─ crud.py             # generic REST router factory
│  │  ├─ migrations.py       # ordered migrations + seed data
│  │  ├─ media_utils.py      # validated image + video storage
│  │  ├─ routers/            # core, resources, dashboard, backup, integrations
│  │  └─ services/           # backup, codeforces, google_calendar, youtube_api
│  ├─ tests/                 # pytest suite (conftest, test_api, test_backup, test_integrations, test_focus)
│  └─ data/                  # created at runtime: SQLite DB, media/, safety_backups/
└─ frontend/
   ├─ package.json / package-lock.json
   ├─ vite.config.ts / tsconfig*.json / index.html
   ├─ dist/                  # production build, served by FastAPI
   └─ src/
      ├─ main.tsx / App.tsx  # router: gateway, landing, onboarding, /app layout, 404
      ├─ index.css           # Tailwind v4 theme, palette and component styles
      ├─ components/         # UI kit, charts, app layout, goals panel, reflection editor
      │  └─ focus/           # EnvironmentLayer, ClockDisplay, FocusNav, MiniAudioPlayer
      ├─ lib/                # api client, types, formatting, hooks, IndexedDB draft helper, focus config model, Web Audio ambient engine
      ├─ state/              # WorkspaceContext, FocusAudioContext (ambient audio), FocusTimerContext (timer engine)
      └─ pages/              # Landing, Onboarding, Dashboard, every module and pages/focus/*
```

---

## Environment variables

Copy `.env.example` to `backend/.env` (loaded first) or to the project root as `.env`. All variables are optional.

| Variable | Default | Purpose |
| --- | --- | --- |
| `LP_DATA_DIR` | `backend/data` | Folder for the SQLite database, `media/` and `safety_backups/`. Set an absolute path to keep data elsewhere. |
| `LP_MAX_UPLOAD_MB` | `25` | Maximum size of one uploaded image. |
| `LP_MAX_VIDEO_MB` | `80` | Maximum size of one uploaded video background (MP4 or WebM). |
| `LP_MAX_BACKUP_MB` | `1024` | Maximum uncompressed size of an imported backup. |
| `LP_FRONTEND_DIST` | `frontend/dist` | Folder of the built frontend served by FastAPI. |
| `LP_CORS_ORIGINS` | `http://localhost:5173,http://127.0.0.1:5173` | Allowed browser origins in two-process development mode. |
| `LP_PUBLIC_URL` | `http://127.0.0.1:8000` | Public base URL used to build the Google OAuth redirect URI. |
| `GOOGLE_CLIENT_ID` | — | Google OAuth client id (optional Calendar add-on). |
| `GOOGLE_CLIENT_SECRET` | — | Google OAuth client secret (optional Calendar add-on). |
| `GOOGLE_REDIRECT_URI` | `${LP_PUBLIC_URL}/api/integrations/google/callback` | Override only if your OAuth client uses a different redirect. |
| `YOUTUBE_API_KEY` | — | YouTube Data API v3 key for optional public channel and latest-video sync. |
| `YOUTUBE_REDIRECT_URI` | `${LP_PUBLIC_URL}/api/integrations/youtube/callback` | Independent YouTube OAuth redirect URI; register the exact URI in Google Cloud. |

`LP_HOST` and `LP_PORT` are read into configuration but the start scripts pass host and port to uvicorn explicitly.

Never commit a real `.env`; it is git-ignored.

---

## Known limitations

- **Single private workspace, no login.** One installation serves one workspace on one computer. There is no multi-user support, sharing, permissions or remote access security. Do not host it publicly.
- **The UI is not covered by automated browser tests.** Backend behaviour, backup and recovery and the production build are tested automatically. Visual layout and interactions are not asserted by an automated test suite.
- **LeetCode is manual.** LeetCode offers no official public API for a user's solved statistics; Lifetime Planner does not scrape or use unofficial endpoints. Record problems manually in Coding Progress.
- **Codeforces difficulty is a heuristic.** Easy/Medium/Hard is derived from problem rating, not an official label. Topic grouping uses the first problem tag.
- **Google Calendar is optional, read-only and requires your own Google Cloud OAuth client.** Events imported from Google are not editable in the planner; disconnect removes the connection. Token refresh depends on Google's OAuth behaviour and your consent-screen settings (testing-mode refresh tokens expire after 7 days).
- **YouTube Analytics access.** Private reports are available only for channels the connected Google account owns and for report metrics/dimensions supported by the YouTube Analytics API. The API commonly has a short reporting delay; this app ends the default reporting window two days before the current date. Public Data API sync imports only the latest 50 uploads per channel. Impressions and click-through rate are not currently included in this dashboard.
- **Reminders fire only while the app is open.** Reminders use browser notifications and in-app toasts checked while a planner tab is open. There is no background service, email or push notification.
- **Map tiles need internet.** World Memories uses OpenStreetMap tiles through Leaflet; offline, the map background does not load although saved memories still list and edit.
- **Images and short video backgrounds only.** Image uploads accept JPEG, PNG, WebP and GIF (`LP_MAX_UPLOAD_MB`, default 25 MB) and background video accepts MP4 and WebM only (`LP_MAX_VIDEO_MB`, default 80 MB). There are no PDF or arbitrary file attachments, and no thumbnail generation — full files are served. Large videos play from the local disk and are not transcoded.
- **Ambient sounds are synthesised, not recordings.** The eight environments are generated live with Web Audio in the browser. They need no downloads and work offline, but they are procedural soundscapes, not sampled recordings, and they keep the CPU slightly busy while playing. Browsers block sound before a user gesture, so sounds and alerts never start on their own after a reload.
- **Spotify is not embedded.** Focus Studio never fakes Spotify playback. Playing inside the app would need the Spotify Web Playback SDK, a Premium account and the user's own Spotify developer credentials; this build stores an optional external link and opens it in Spotify instead.
- **Timer precision in closed tabs.** A running timer is stored with absolute timestamps and restores correctly after a refresh, but completion is noticed when the app is open again: if a tab was closed when a countdown should have ended, the session is saved on the next open with its true planned end time and the chime does not play retroactively.
- **Focus Studio analytics use local dates.** Sessions are stored in UTC and grouped by the browser's local calendar day and Monday-based week. Breaks are kept in history but excluded from focus totals, streaks and goals.
- **Focus settings are a single setting row.** Visual, timer, goals, audio, saved environments and presets live in the `focus_studio` workspace setting. The timer draft in IndexedDB is a convenience only; clearing browser storage during a running session does not delete saved sessions.
- **Layouts and large screens.** Movable and resizable dashboard/ambient widgets are available on desktop-width screens (1024 px and wider); on phones and tablets widgets stack in a simple vertical layout.
- **Unencrypted backups.** ZIP archives contain readable records and original photographs. Backup size is capped by `LP_MAX_BACKUP_MB`; SQLite is single-user and not designed for many simultaneous writers.
- **Replace-import is all-or-nothing by design.** Merge never overwrites existing records: to update a record that already exists, edit it in the app or replace the whole workspace and then merge the other data back in if needed.
- **Running a second backend against the same data folder is unsupported.**
- **Large frontend bundle.** The production JavaScript is one chunk larger than Vite's 500 kB warning threshold; it loads fine locally but is not code-split.
- **Recurring tasks create only the next occurrence** when completed; missed past occurrences are not backfilled automatically.
- **Currency is a display format.** Selecting a currency changes symbols and formatting; it does not convert historical amounts.
- **No automatic pruning or deletion** of historical records — deleting is always an explicit user action with confirmation.

---

## Troubleshooting

| Symptom | Fix |
| --- | --- |
| Browser shows "Cannot reach the local backend" | Start the backend with `start.bat` / `start.sh` and keep its window open. Check http://127.0.0.1:8000/api/health returns JSON. |
| Port 8000 is in use | Run uvicorn on another port, e.g. `--port 8010`, and open http://127.0.0.1:8010. For Google Calendar, update the redirect URI and `LP_PUBLIC_URL` to match. |
| `py` or `python` not recognised on Windows | Reinstall Python with *Add python.exe to PATH*, or use the full path to `python.exe`. |
| `start.bat` says Node.js is missing | The release ZIP already includes `frontend\dist`; this only happens if you deleted the build. Install Node.js 20+ and run `npm ci && npm run build` inside `frontend`, or extract the ZIP again. |
| An old version of the UI still appears after updating files | Rebuild the frontend (`cd frontend && npm run build`) and hard-refresh the browser (`Ctrl+F5`). |
| Import says the archive was rejected | Read the message shown under the file name. Nothing was changed. Use a ZIP exported by Lifetime Planner; do not edit archive contents. |
| Want to move to a new computer | On the old one export a backup. On the new one install Lifetime Planner, open Backup & Recovery, choose the ZIP, pick **Replace workspace**, confirm, import. |
| Ambient sounds do not start | Browsers require a click or tap before any audio: press play on a sound or apply a mix. Check the mini-player mute button and the system volume. |
| Video background upload is rejected | Only real MP4 (H.264/AAC in MP4) and WebM files are accepted, up to `LP_MAX_VIDEO_MB` (default 80 MB). Re-export the clip as MP4 or WebM and try again. |
| Browser notifications do not appear | Allow notifications for the local site in the browser, and enable the toggle in Focus Studio → Settings. In-app alerts always appear. |
| Something went wrong after a replace-import | Open **Backup & Recovery → Automatic safety backups**, download the newest safety ZIP and import it with **Replace workspace**. |
| Backend tests fail with database errors | Run tests from the `backend` folder; `tests/conftest.py` sets an isolated temporary `LP_DATA_DIR`, so your real data is not touched. |

Your data folder (`backend/data` by default) holds everything: `lifetime_planner.db`, `media/` and `safety_backups/`. Back it up by exporting from the app, or copy the whole folder while the server is stopped.

### World Memories map

World Memories now uses a MapLibre-powered, mapcn-compatible component layer with a dark CARTO basemap, globe projection, interactive memory markers, click-to-pin coordinates, zoom/compass controls, and fullscreen mode. The frontend adds `maplibre-gl` as a dependency. After extracting the project, run `npm install` in `frontend` (not `npm ci`, so npm can refresh the lockfile for the added map dependency), then `npm run build`.

## Deploying online (Render)

The repository includes `Dockerfile` and `render.yaml`. In Render choose **New > Blueprint**, pick this
repository and enter `LP_PASSWORD` (at least 12 characters) when asked. Sign in with the username `admin`
(change it with `LP_USERNAME`).

- The database and uploads are kept on the disk mounted at `/data`, which needs a paid plan.
- Keep the service on HTTPS only (Render does this). HTTP Basic sends the password with every request.
- To move your local planner, export a backup in **Backup & Recovery** and import it online.
