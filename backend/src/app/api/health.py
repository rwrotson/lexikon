from typing import Annotated

from fastapi import APIRouter, Depends
from fastapi.responses import JSONResponse

from app.api.dependencies.config import get_config
from app.api.dependencies.storage import Storage
from app.config import Settings

router = APIRouter(tags=["health"])


@router.get("/live")
async def live(config: Annotated[Settings, Depends(get_config)]) -> dict[str, str]:
    """Report that the HTTP process is alive, with the build version and commit."""
    return {"status": "ok", "version": config.version, "git_sha": config.git_sha}


@router.get("/ready")
async def ready(storage: Storage) -> JSONResponse:
    """Return 503 while any configured backend is unavailable."""
    dependencies = await storage.readiness()
    available = all(status == "ok" for status in dependencies.values())
    return JSONResponse(
        status_code=200 if available else 503,
        content={"status": "ok" if available else "unavailable", "dependencies": dependencies},
    )
