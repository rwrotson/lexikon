from dataclasses import asdict
from typing import Annotated, TypedDict
from uuid import UUID

from fastapi import APIRouter, Depends, Request, Response
from pydantic import BaseModel, ConfigDict, Field, StrictBool, with_config

from app.api.dependencies.auth import (
    SESSION_COOKIE,
    CurrentUser,
    SessionSecret,
    require_same_origin,
)
from app.api.dependencies.config import get_config
from app.api.dependencies.lexikon import Passwords, UnitOfWork
from app.api.errors import problem_responses
from app.api.v1.schemas import LanguageCode, Timestamp
from app.config import Settings
from app.services.accounts import (
    MAX_PASSWORD_LENGTH,
    SESSION_LIFETIME,
    Theme,
    User,
    log_in,
    log_out,
    save_preferences,
)

router = APIRouter(prefix="/auth", tags=["auth"])

Config = Annotated[Settings, Depends(get_config)]
# Only API routes need the cookie; the web interface's static files do not.
COOKIE_PATH = "/api"


class Credentials(BaseModel):
    """Validate a web interface login."""

    email: str = Field(min_length=1, max_length=320)
    password: str = Field(min_length=1, max_length=MAX_PASSWORD_LENGTH)


class PreferencesResponse(BaseModel):
    """Represent the saved interface preferences."""

    show_dictionary_sources: bool
    theme: Theme
    default_word_language: LanguageCode | None
    show_review_context_before_answer: bool


@with_config(ConfigDict(extra="forbid"))
class UpdatePreferences(TypedDict, total=False):
    """Validate a partial update to the user's interface preferences."""

    show_dictionary_sources: StrictBool
    theme: Theme
    default_word_language: LanguageCode | None
    show_review_context_before_answer: StrictBool


class UserResponse(BaseModel):
    """Represent the signed-in user."""

    id: UUID
    email: str
    native_language: str
    created_at: Timestamp
    preferences: PreferencesResponse


def to_response(user: User) -> UserResponse:
    """Map a service user to its HTTP response."""
    return UserResponse(
        id=user.id,
        email=user.email,
        native_language=user.native_language,
        created_at=user.created_at,
        preferences=PreferencesResponse.model_validate(asdict(user.preferences)),
    )


def set_session_cookie(response: Response, value: str, max_age: int, settings: Settings) -> None:
    """Write the session cookie with the attributes that keep it out of scripts and other sites."""
    response.set_cookie(
        SESSION_COOKIE,
        value,
        max_age=max_age,
        path=COOKIE_PATH,
        secure=settings.resolved_session_cookie_secure,
        httponly=True,
        samesite="lax",
    )


@router.post("/login", responses=problem_responses(401))
async def login(
    payload: Credentials,
    response: Response,
    passwords: Passwords,
    unit_of_work: UnitOfWork,
    settings: Config,
) -> UserResponse:
    """Check the password and set the session cookie; 401 for an unknown email or wrong password."""
    issued = await log_in(payload.email, payload.password, passwords, unit_of_work)
    max_age = int(SESSION_LIFETIME.total_seconds())
    set_session_cookie(response, issued.secret, max_age, settings)
    return to_response(issued.user)


@router.post("/logout", status_code=204, responses=problem_responses(403))
async def logout(
    request: Request,
    response: Response,
    session: SessionSecret,
    unit_of_work: UnitOfWork,
    settings: Config,
) -> None:
    """End the current session and clear its cookie."""
    if session is not None:
        require_same_origin(request)
        await log_out(session, unit_of_work)
    set_session_cookie(response, "", 0, settings)


@router.get("/me", responses=problem_responses(401, 403))
async def me(user: CurrentUser) -> UserResponse:
    """Return the user authenticated by the bearer token or the session cookie."""
    return to_response(user)


@router.patch("/me/preferences", responses=problem_responses(401, 403, 404))
async def update_preferences(
    payload: UpdatePreferences, user: CurrentUser, unit_of_work: UnitOfWork
) -> UserResponse:
    """Save the supplied interface preferences for the authenticated user."""
    return to_response(await save_preferences(user, payload, unit_of_work))
