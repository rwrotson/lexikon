from dataclasses import asdict
from typing import TypedDict
from uuid import UUID

from fastapi import APIRouter
from pydantic import BaseModel, ConfigDict, StrictBool, with_config

from app.api.dependencies.auth import CurrentUser
from app.api.dependencies.lexikon import UnitOfWork
from app.api.errors import problem_responses
from app.api.v1.schemas import LanguageCode, Timestamp
from app.services.accounts import Theme, User, save_preferences

router = APIRouter(prefix="/auth", tags=["auth"])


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


@router.get("/me", responses=problem_responses(401, 403))
async def me(user: CurrentUser) -> UserResponse:
    """Return the user authenticated by the bearer token."""
    return to_response(user)


@router.patch("/me/preferences", responses=problem_responses(401, 403, 404))
async def update_preferences(
    payload: UpdatePreferences, user: CurrentUser, unit_of_work: UnitOfWork
) -> UserResponse:
    """Save the supplied interface preferences for the authenticated user."""
    return to_response(await save_preferences(user, payload, unit_of_work))
