from typing import Annotated

from fastapi import Depends, HTTPException
from fastapi.security import HTTPAuthorizationCredentials, HTTPBearer

from app.api.dependencies.lexikon import UnitOfWork
from app.services.accounts import User, authenticate

bearer = HTTPBearer(auto_error=False, description="API token issued by `lexikon-admin`")
CHALLENGE = {"WWW-Authenticate": "Bearer"}


async def get_current_user(
    credentials: Annotated[HTTPAuthorizationCredentials | None, Depends(bearer)],
    unit_of_work: UnitOfWork,
) -> User:
    """Authenticate the request's bearer token or reject it with 401."""
    if credentials is None:
        raise HTTPException(status_code=401, detail="Missing bearer token", headers=CHALLENGE)
    user = await authenticate(credentials.credentials, unit_of_work)
    if user is None:
        raise HTTPException(status_code=401, detail="Invalid API token", headers=CHALLENGE)
    return user


CurrentUser = Annotated[User, Depends(get_current_user)]
