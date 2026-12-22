from typing import Annotated
from urllib.parse import urlsplit

from fastapi import Depends, HTTPException, Request
from fastapi.security import APIKeyCookie, HTTPAuthorizationCredentials, HTTPBearer

from app.api.dependencies.lexikon import Identities, Signer, UnitOfWork, open_unit_of_work
from app.api.dependencies.storage import Storage
from app.services.accounts import (
    AccountsUnitOfWork,
    TokenSigner,
    User,
    authenticate,
    authenticate_session,
    is_api_token,
    verify_api_token,
)
from app.services.identity import Identity, authorize, sign_in

SESSION_COOKIE = "lexikon_session"
SAFE_METHODS = frozenset({"GET", "HEAD", "OPTIONS"})

bearer = HTTPBearer(
    auto_error=False,
    description="API token issued by `lexikon-admin`, or an access token from Keycloak",
)
session_cookie = APIKeyCookie(
    name=SESSION_COOKIE,
    auto_error=False,
    description="Web session set by `POST /api/v1/auth/login`",
)
CHALLENGE = {"WWW-Authenticate": "Bearer"}

SessionSecret = Annotated[str | None, Depends(session_cookie)]
BearerCredentials = Annotated[HTTPAuthorizationCredentials | None, Depends(bearer)]


def require_same_origin(request: Request) -> None:
    """Reject cookie-authenticated writes that another site's page sent (CSRF)."""
    if request.method in SAFE_METHODS:
        return
    origin = request.headers.get("origin")
    if origin is None or urlsplit(origin).netloc != request.headers.get("host"):
        raise HTTPException(status_code=403, detail="Cross-origin request rejected")


async def get_identity(credentials: BearerCredentials, identities: Identities) -> Identity | None:
    """Verify an access token from Keycloak; None for API tokens and without a bearer token."""
    if identities is None or credentials is None or is_api_token(credentials.credentials):
        return None
    return await authorize(credentials.credentials, identities)


AccessIdentity = Annotated[Identity | None, Depends(get_identity)]


async def get_current_user(
    request: Request,
    credentials: BearerCredentials,
    identity: AccessIdentity,
    session: SessionSecret,
    unit_of_work: UnitOfWork,
) -> User:
    """Authenticate the bearer token or the session cookie, or reject the request with 401."""
    if identity is not None:
        return await sign_in(identity, unit_of_work)
    if credentials is not None:
        user = await authenticate(credentials.credentials, unit_of_work)
        if user is None:
            raise HTTPException(status_code=401, detail="Invalid API token", headers=CHALLENGE)
        return user
    if session is not None:
        require_same_origin(request)
        return await _session_user(session, unit_of_work)
    raise HTTPException(status_code=401, detail="Missing bearer token", headers=CHALLENGE)


CurrentUser = Annotated[User, Depends(get_current_user)]


async def _session_user(session: str, unit_of_work: AccountsUnitOfWork) -> User:
    user = await authenticate_session(session, unit_of_work)
    if user is None:
        raise HTTPException(status_code=401, detail="Session expired", headers=CHALLENGE)
    return user


def _require_signed_token(token: str, signer: TokenSigner | None) -> None:
    if signer is None:
        raise HTTPException(status_code=503, detail="APP_TOKEN_SECRET is not configured")
    if verify_api_token(token, signer) is None:
        detail = "Invalid API token; issue a new one with lexikon-admin create-token"
        raise HTTPException(status_code=401, detail=detail, headers=CHALLENGE)


async def require_lookup_access(  # noqa: PLR0913 - every parameter is an injected dependency
    *,
    request: Request,
    credentials: BearerCredentials,
    identity: AccessIdentity,
    session: SessionSecret,
    signer: Signer,
    storage: Storage,
) -> None:
    """Verify a signed token or a same-origin browser session for provider lookups."""
    if identity is not None:
        return
    if credentials is not None:
        # A deleted token may still verify, so this dependency is only for provider lookups.
        _require_signed_token(credentials.credentials, signer)
        return
    if session is None:
        raise HTTPException(status_code=401, detail="Missing bearer token", headers=CHALLENGE)
    require_same_origin(request)
    async with open_unit_of_work(storage) as unit_of_work:
        await _session_user(session, unit_of_work)
