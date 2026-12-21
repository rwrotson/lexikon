import base64
import binascii
from datetime import datetime
from typing import Annotated
from uuid import UUID

from fastapi import APIRouter, HTTPException, Query, Response
from pydantic import BaseModel, Field, field_validator

from app.api.dependencies.auth import CurrentUser
from app.api.dependencies.lexikon import Dictionary, UnitOfWork
from app.api.errors import problem_responses
from app.api.v1.schemas import DictionaryEntry, LanguageCode, Timestamp
from app.services.words import (
    UNSET,
    Word,
    WordChanges,
    WordCursor,
    WordDraft,
    WordFilter,
    WordStatus,
    add_word,
    delete_word,
    get_word,
    refresh_word_entry,
    search_words,
    update_word,
    word_status,
)

NEXT_CURSOR_HEADER = "X-Next-Cursor"

NOTES_LENGTH = 5000
Tags = Annotated[list[Annotated[str, Field(min_length=1, max_length=50)]], Field(max_length=20)]
OwnExamples = Annotated[
    list[Annotated[str, Field(min_length=1, max_length=2000)]], Field(max_length=20)
]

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
    notes: str | None = Field(default=None, max_length=NOTES_LENGTH)
    tags: Tags = []
    own_examples: OwnExamples = []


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
    entry_edited: bool
    notes: str | None
    tags: list[str]
    own_examples: list[str]
    created_at: Timestamp
    updated_at: Timestamp
    status: WordStatus
    due_at: Timestamp


class UpdateWord(BaseModel):
    """Validate a partial edit; omitted fields keep their value, null clears optional ones."""

    text: str | None = Field(default=None, min_length=1, max_length=200)
    translation: str | None = Field(default=None, min_length=1, max_length=500)
    context: str | None = Field(default=None, max_length=2000)
    source_url: str | None = Field(default=None, max_length=2048)
    entry: DictionaryEntry | None = None
    entry_edited: bool | None = None
    notes: str | None = Field(default=None, max_length=NOTES_LENGTH)
    tags: Tags | None = None
    own_examples: OwnExamples | None = None

    @field_validator("text", "translation", "entry_edited", "tags", "own_examples")
    @classmethod
    def required(cls, value: str | None) -> str:
        """Reject null for fields that have no empty value to clear them with."""
        if value is None:
            raise ValueError("must not be null")
        return value

    def to_changes(self) -> WordChanges:
        """Map the fields the client sent to a service update."""
        sent = self.model_fields_set
        return WordChanges(
            text=self.text if "text" in sent and self.text is not None else UNSET,
            translation=(
                self.translation
                if "translation" in sent and self.translation is not None
                else UNSET
            ),
            context=self.context if "context" in sent else UNSET,
            source_url=self.source_url if "source_url" in sent else UNSET,
            entry=(self.entry.to_entry() if self.entry else None) if "entry" in sent else UNSET,
            entry_edited=self.entry_edited if self.entry_edited is not None else UNSET,
            notes=self.notes if "notes" in sent else UNSET,
            tags=tuple(self.tags) if self.tags is not None else UNSET,
            own_examples=tuple(self.own_examples) if self.own_examples is not None else UNSET,
        )


def encode_cursor(cursor: WordCursor) -> str:
    """Encode a keyset position as an opaque URL-safe string."""
    raw = f"{cursor.created_at.isoformat()}|{cursor.id}"
    return base64.urlsafe_b64encode(raw.encode()).decode().rstrip("=")


def decode_cursor(value: str) -> WordCursor:
    """Decode `encode_cursor` output, rejecting anything else with 422."""
    try:
        raw = base64.urlsafe_b64decode(value + "=" * (-len(value) % 4)).decode()
        created_at, word_id = raw.split("|")
        return WordCursor(datetime.fromisoformat(created_at), UUID(word_id))
    except (binascii.Error, UnicodeDecodeError, ValueError) as exc:
        raise HTTPException(status_code=422, detail="Invalid cursor") from exc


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
        entry_edited=word.entry_edited,
        notes=word.notes,
        tags=list(word.tags),
        own_examples=list(word.own_examples),
        created_at=word.created_at,
        updated_at=word.updated_at,
        status=word_status(word.schedule),
        due_at=word.schedule.due_at,
    )


@router.post("", status_code=201, responses=problem_responses(409))
async def create(payload: CreateWord, user: CurrentUser, unit_of_work: UnitOfWork) -> WordResponse:
    """Save a word; 409 when it is already in the dictionary for that language."""
    draft = WordDraft(
        **payload.model_dump(exclude={"entry", "tags", "own_examples"}),
        entry=payload.entry.to_entry() if payload.entry else None,
        tags=tuple(payload.tags),
        own_examples=tuple(payload.own_examples),
    )
    return to_response(await add_word(user, draft, unit_of_work))


class WordQuery(BaseModel):
    """Filter and paginate the word list; omitted filters match every word."""

    limit: int = Field(default=20, ge=1, le=200)
    q: str | None = Field(default=None, max_length=200, description="Text or translation")
    language: LanguageCode | None = None
    status: WordStatus | None = None
    cursor: str | None = Field(
        default=None, max_length=200, description="`X-Next-Cursor` of the previous page"
    )


@router.get("")
async def list_words(
    query: Annotated[WordQuery, Query()],
    user: CurrentUser,
    unit_of_work: UnitOfWork,
    response: Response,
) -> list[WordResponse]:
    """Return words newest first; `X-Next-Cursor` holds the `cursor` of the next page, if any."""
    after = decode_cursor(query.cursor) if query.cursor is not None else None
    word_filter = WordFilter(query=query.q, language=query.language, status=query.status)
    page = await search_words(user, word_filter, query.limit, unit_of_work, after)
    if page.next_cursor is not None:
        response.headers[NEXT_CURSOR_HEADER] = encode_cursor(page.next_cursor)
    return [to_response(word) for word in page.words]


@router.get("/{word_id}", responses=problem_responses(404))
async def read(word_id: UUID, user: CurrentUser, unit_of_work: UnitOfWork) -> WordResponse:
    """Return one of the user's words; 404 for another user's word."""
    return to_response(await get_word(user, word_id, unit_of_work))


@router.patch("/{word_id}", responses=problem_responses(404, 409))
async def edit(
    word_id: UUID, payload: UpdateWord, user: CurrentUser, unit_of_work: UnitOfWork
) -> WordResponse:
    """Change the fields sent; 409 when the new text duplicates another word."""
    word = await update_word(user, word_id, payload.to_changes(), unit_of_work)
    return to_response(word)


@router.delete("/{word_id}", status_code=204, responses=problem_responses(404))
async def remove(word_id: UUID, user: CurrentUser, unit_of_work: UnitOfWork) -> None:
    """Delete a word and its review history."""
    await delete_word(user, word_id, unit_of_work)


@router.post("/{word_id}/dictionary/refresh", responses=problem_responses(403, 404, 409, 502, 503))
async def refresh_dictionary(
    word_id: UUID, user: CurrentUser, dictionary: Dictionary, unit_of_work: UnitOfWork
) -> WordResponse:
    """Refresh the dictionary entry of one of the user's saved words."""
    return to_response(await refresh_word_entry(user, word_id, dictionary, unit_of_work))
