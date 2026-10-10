from typing import Annotated
from uuid import UUID

from fastapi import APIRouter, Query
from pydantic import BaseModel, Field

from app.api.dependencies.auth import CurrentUser
from app.api.dependencies.lexikon import UnitOfWork
from app.api.errors import problem_responses
from app.api.v1.schemas import DictionaryEntry, LanguageCode, Timestamp
from app.services.words import Word, WordDraft, add_word, recent_words

router = APIRouter(prefix="/words", tags=["words"], responses=problem_responses(401))


class CreateWord(BaseModel):
    """Validate a word captured by a client."""

    text: str = Field(min_length=1, max_length=200)
    language: LanguageCode
    translation: str = Field(min_length=1, max_length=500)
    context: str | None = Field(default=None, max_length=2000)
    source_app: str | None = Field(default=None, max_length=200)
    source_url: str | None = Field(default=None, max_length=2048)
    entry: DictionaryEntry | None = None


class WordResponse(BaseModel):
    """Represent a saved word in HTTP responses."""

    id: UUID
    text: str
    language: str
    translation: str
    context: str | None
    source_app: str | None
    source_url: str | None
    entry: DictionaryEntry | None
    created_at: Timestamp


def to_response(word: Word) -> WordResponse:
    """Map a service word to its HTTP response."""
    return WordResponse(
        id=word.id,
        text=word.text,
        language=word.language,
        translation=word.translation,
        context=word.context,
        source_app=word.source_app,
        source_url=word.source_url,
        entry=DictionaryEntry.from_entry(word.entry) if word.entry else None,
        created_at=word.created_at,
    )


@router.post("", status_code=201, responses=problem_responses(409))
async def create(payload: CreateWord, user: CurrentUser, unit_of_work: UnitOfWork) -> WordResponse:
    """Save a word; 409 when it is already in the dictionary for that language."""
    draft = WordDraft(
        **payload.model_dump(exclude={"entry"}),
        entry=payload.entry.to_entry() if payload.entry else None,
    )
    return to_response(await add_word(user, draft, unit_of_work))


@router.get("")
async def list_recent(
    user: CurrentUser,
    unit_of_work: UnitOfWork,
    limit: Annotated[int, Query(ge=1, le=200)] = 20,
) -> list[WordResponse]:
    """Return the newest saved words first."""
    return [to_response(word) for word in await recent_words(user, limit, unit_of_work)]
