from typing import Annotated

from fastapi import Depends, HTTPException
from fastapi.security import HTTPAuthorizationCredentials, HTTPBearer

from app.api.dependencies.lexikon import Identities, Signer, UnitOfWork
from app.services.accounts import (
    TokenSigner,
    User,
    authenticate,
    is_api_token,
    verify_api_token,
)
from app.services.identity import Identity, authorize, sign_in

bearer = HTTPBearer(
    auto_error=False,
    description="API token issued by `lexikon-admin`, or an access token from Keycloak",
)
CHALLENGE = {"WWW-Authenticate": "Bearer"}

BearerCredentials = Annotated[HTTPAuthorizationCredentials | None, Depends(bearer)]


async def get_identity(credentials: BearerCredentials, identities: Identities) -> Identity | None:
    """Verify an access token from Keycloak; None for API tokens and without a bearer token."""
    if identities is None or credentials is None or is_api_token(credentials.credentials):
        return None
    return await authorize(credentials.credentials, identities)


AccessIdentity = Annotated[Identity | None, Depends(get_identity)]


async def get_current_user(
    credentials: BearerCredentials, identity: AccessIdentity, unit_of_work: UnitOfWork
) -> User:
    """Authenticate the bearer token, or reject the request with 401."""
    if identity is not None:
        return await sign_in(identity, unit_of_work)
    if credentials is None:
        raise HTTPException(status_code=401, detail="Missing bearer token", headers=CHALLENGE)
    user = await authenticate(credentials.credentials, unit_of_work)
    if user is None:
        raise HTTPException(status_code=401, detail="Invalid API token", headers=CHALLENGE)
    return user


CurrentUser = Annotated[User, Depends(get_current_user)]


def _require_signed_token(token: str, signer: TokenSigner | None) -> None:
    if signer is None:
        raise HTTPException(status_code=503, detail="APP_TOKEN_SECRET is not configured")
    if verify_api_token(token, signer) is None:
        detail = "Invalid API token; issue a new one with lexikon-admin create-token"
        raise HTTPException(status_code=401, detail=detail, headers=CHALLENGE)


async def require_lookup_access(
    credentials: BearerCredentials, identity: AccessIdentity, signer: Signer
) -> None:
    """Verify a bearer token without the database, for provider lookups."""
    if identity is not None:
        return
    if credentials is None:
        raise HTTPException(status_code=401, detail="Missing bearer token", headers=CHALLENGE)
    # A deleted token may still verify, so this dependency is only for provider lookups.
    _require_signed_token(credentials.credentials, signer)
