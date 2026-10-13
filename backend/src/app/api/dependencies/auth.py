from typing import Annotated
from urllib.parse import urlsplit
from uuid import UUID

from fastapi import Depends, HTTPException, Request
from fastapi.security import APIKeyCookie, HTTPAuthorizationCredentials, HTTPBearer

from app.api.dependencies.lexikon import Signer, UnitOfWork
from app.services.accounts import User, authenticate, authenticate_session, verify_api_token

SESSION_COOKIE = "lexikon_session"
SAFE_METHODS = frozenset({"GET", "HEAD", "OPTIONS"})

bearer = HTTPBearer(auto_error=False, description="API token issued by `lexikon-admin`")
session_cookie = APIKeyCookie(
    name=SESSION_COOKIE,
    auto_error=False,
    description="Web session set by `POST /api/v1/auth/login`",
)
CHALLENGE = {"WWW-Authenticate": "Bearer"}

SessionSecret = Annotated[str | None, Depends(session_cookie)]


def require_same_origin(request: Request) -> None:
    """Reject cookie-authenticated writes that another site's page sent (CSRF)."""
    if request.method in SAFE_METHODS:
        return
    origin = request.headers.get("origin")
    if origin is None or urlsplit(origin).netloc != request.headers.get("host"):
        raise HTTPException(status_code=403, detail="Cross-origin request rejected")


async def get_current_user(
    request: Request,
    credentials: Annotated[HTTPAuthorizationCredentials | None, Depends(bearer)],
    session: SessionSecret,
    unit_of_work: UnitOfWork,
) -> User:
    """Authenticate the bearer token or the session cookie, or reject the request with 401."""
    if credentials is not None:
        user = await authenticate(credentials.credentials, unit_of_work)
        if user is None:
            raise HTTPException(status_code=401, detail="Invalid API token", headers=CHALLENGE)
        return user
    if session is not None:
        require_same_origin(request)
        user = await authenticate_session(session, unit_of_work)
        if user is None:
            raise HTTPException(status_code=401, detail="Session expired", headers=CHALLENGE)
        return user
    raise HTTPException(status_code=401, detail="Missing bearer token", headers=CHALLENGE)


CurrentUser = Annotated[User, Depends(get_current_user)]


def get_api_client(
    credentials: Annotated[HTTPAuthorizationCredentials | None, Depends(bearer)], signer: Signer
) -> UUID:
    """Accept a correctly signed bearer token without the database and return its identifier."""
    if credentials is None:
        raise HTTPException(status_code=401, detail="Missing bearer token", headers=CHALLENGE)
    if signer is None:
        raise HTTPException(status_code=503, detail="APP_TOKEN_SECRET is not configured")
    token_id = verify_api_token(credentials.credentials, signer)
    if token_id is None:
        detail = "Invalid API token; issue a new one with lexikon-admin create-token"
        raise HTTPException(status_code=401, detail=detail, headers=CHALLENGE)
    return token_id


# Token holder for routes that must work while the database is unavailable; the token may have
# been deleted since it was issued, so these routes must not expose user data.
ApiClient = Annotated[UUID, Depends(get_api_client)]
