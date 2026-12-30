# Supabase staging setup for Lifetime Planner

This document describes the external staging resources needed by the cloud-sync branch. It does **not** mean cloud mode is ready for production.

## 1. Create a Supabase project

1. Create a project in the Supabase dashboard.
2. Save the project URL and public anon/publishable key for the Vercel frontend.
3. Save the server-side service-role key separately for the FastAPI host only.
4. Use the project URL as `SUPABASE_URL`; the expected JWT issuer is `https://<project-ref>.supabase.co/auth/v1`.

Never put the service-role key in a `VITE_*` variable, frontend source, GitHub commit, or Vercel frontend environment.

## 2. Configure email/password authentication

1. In **Authentication → Providers**, enable Email.
2. Keep Google as an optional product integration only; do not enable Google as the Lifetime Planner account-login method.
3. Set the Supabase Site URL to the Vercel app origin.
4. Add the Vercel production and preview origins to the allowed redirect URLs.
5. Decide whether email confirmation is required and configure the email provider before testing sign-up.
6. Set a suitable password policy and rate limits.

The current frontend sends the confirmation redirect to the configured Supabase Site URL; the callback and password-reset UX still need a live-project verification pass.

## 3. Create private media storage

1. Open **Storage → New bucket**.
2. Name it `planner-media` (or set a different `SUPABASE_STORAGE_BUCKET` value on the API).
3. Set **Public bucket** to **OFF**.
4. Configure file-size limits consistent with the API: images up to `LP_MAX_UPLOAD_MB` (default 25 MB), videos up to `LP_MAX_VIDEO_MB` (default 80 MB).
5. Restrict allowed MIME types to JPEG, PNG, WebP, GIF, MP4 and WebM.
6. Do not create public read policies or expose object URLs in the frontend.

Cloud media requests go through FastAPI. FastAPI first verifies the Supabase access token and owner-scoped media row, then accesses Storage with the server-only service-role key. Objects are stored under `<auth-user-uuid>/<random-filename>`. The service-role key bypasses Storage RLS, so its protection depends on keeping it server-side and on the API's owner checks. OAuth refresh/access tokens for Google Calendar and YouTube are encrypted with `LP_INTEGRATION_ENCRYPTION_KEY` before they are stored in account settings. Keep this key stable across restarts/deployments; rotating it requires an explicit token re-encryption procedure.

## 4. Configure the FastAPI host

Set these as encrypted/server-only environment variables on the API host:

- `SUPABASE_URL` (HTTPS)
- `LP_PUBLIC_URL` (HTTPS public origin of the FastAPI service; used for cloud media URLs)
- `SUPABASE_SERVICE_ROLE_KEY`
- `SUPABASE_STORAGE_BUCKET=planner-media`
- `LP_INTEGRATION_ENCRYPTION_KEY` (Fernet key generated with `python -c "from cryptography.fernet import Fernet; print(Fernet.generate_key().decode())"`; keep it stable and server-only)
- `SUPABASE_JWT_ISSUER`
- `LP_DATABASE_URL` (managed PostgreSQL URL with `sslmode=require` or stricter)
- `LP_PUBLIC_URL` (public HTTPS origin of the FastAPI service; must match `VITE_API_BASE_URL` without a trailing slash)
- `LP_CORS_ORIGINS` (exact HTTPS Vercel origins)
- `LP_REQUIRE_PASSWORD=0` and remove/unset `LP_PASSWORD` when switching the Render service from its legacy single-user mode to Supabase bearer authentication
- `LP_CLOUD_AUTH_ENABLED=false` during staging setup; set true only after the Supabase project, PostgreSQL URL, private bucket and frontend origins are configured
- `LP_CLOUD_RELEASE_APPROVED=false` until all live staging checks pass; set true only for an explicitly approved release

## 5. Configure Vercel

Set only these frontend variables in Vercel:

- `VITE_API_BASE_URL` (FastAPI API origin; use the same origin as `LP_PUBLIC_URL`)
- `VITE_SUPABASE_URL`
- `VITE_SUPABASE_ANON_KEY`
- `VITE_REQUIRE_CLOUD_AUTH=true`

Do not add `SUPABASE_SERVICE_ROLE_KEY` to Vercel's frontend build environment.

## 6. Staging verification still required

Before setting `LP_CLOUD_AUTH_ENABLED=true` and `LP_CLOUD_RELEASE_APPROVED=true`, verify with a real staging project:

- Email sign-up, confirmation redirect, sign-in, refresh, sign-out and expired-session handling.
- Two separate accounts cannot read, download, delete, import or list each other's media/backups.
- A direct Storage URL cannot read a private object without authorization.
- Upload, download, delete, and ZIP backup import/export work with actual Supabase Storage.
- A failed database transaction does not leave unmanaged object storage behind; run orphan reconciliation.
- PostgreSQL migrations and all tenant-scoped CRUD, uniqueness and foreign-key behavior pass against the managed database.

Until these checks and the remaining integration/route audits pass, keep cloud authentication disabled and do not deploy this branch as a public multi-user planner.


The API also enforces a separate release approval gate. Setting `LP_CLOUD_AUTH_ENABLED=true` alone is not enough: the service refuses to start unless `LP_CLOUD_RELEASE_APPROVED=true` is explicitly set. Keep both false until all staging checks have passed.


## Existing Render blueprint
The repository's `render.yaml` keeps the legacy single-workspace deployment password-protected by default (`LP_REQUIRE_PASSWORD=1`). The Docker image itself no longer hardcodes an authentication mode. When converting that Render service to cloud accounts, remove the legacy `LP_PASSWORD`, set `LP_REQUIRE_PASSWORD=0`, configure the cloud secrets above, and only then set `LP_CLOUD_AUTH_ENABLED=true` plus `LP_CLOUD_RELEASE_APPROVED=true` after the staging sign-off.
