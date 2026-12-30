"""Lifetime Planner FastAPI application."""
from __future__ import annotations

from contextlib import asynccontextmanager

from fastapi import FastAPI, HTTPException
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import FileResponse
from fastapi.staticfiles import StaticFiles

from .auth import check_password_settings, install_auth
from .config import settings
from .migrations import current_version, run_migrations
from .routers import backup, core, dashboard, integrations, resources


@asynccontextmanager
async def lifespan(_app: FastAPI):
    check_password_settings()
    settings.ensure_dirs()
    run_migrations()
    yield


app = FastAPI(
    title=settings.app_name,
    version=settings.app_version,
    description=(
        "Local-first personal life management API. Local deployments use SQLite. "
        "Multi-account cloud mode remains disabled until account ownership is enforced "
        "across every data route and media operation."
    ),
    lifespan=lifespan,
)

app.add_middleware(
    CORSMiddleware,
    allow_origins=settings.cors_origins,
    allow_credentials=False,
    allow_methods=["GET", "POST", "PUT", "PATCH", "DELETE"],
    allow_headers=["Content-Type", "Authorization"],
)

install_auth(app)


@app.get("/api/health", tags=["System"])
def health():
    return {
        "status": "ok",
        "app": settings.app_name,
        "version": settings.app_version,
        "schema_version": current_version(),
        "cloud_accounts_enabled": False,
    }


app.include_router(core.router, prefix="/api")
app.include_router(dashboard.router, prefix="/api")
app.include_router(backup.router, prefix="/api")
app.include_router(integrations.router, prefix="/api")
for resource_router in resources.routers:
    app.include_router(resource_router, prefix="/api")


@app.api_route("/api/{rest:path}", methods=["GET", "POST", "PUT", "PATCH", "DELETE"], include_in_schema=False)
def api_not_found(rest: str):
    raise HTTPException(status_code=404, detail=f"API endpoint /api/{rest} does not exist.")


# ------------------------------------------------------------------ serve built frontend (single-server mode)
_dist = settings.frontend_dist
if (_dist / "index.html").is_file():
    assets_dir = _dist / "assets"
    if assets_dir.is_dir():
        app.mount("/assets", StaticFiles(directory=assets_dir), name="assets")

    @app.get("/{full_path:path}", include_in_schema=False)
    def spa_fallback(full_path: str):
        candidate = (_dist / full_path).resolve()
        if _dist in candidate.parents and candidate.is_file():
            return FileResponse(candidate)
        return FileResponse(_dist / "index.html")
