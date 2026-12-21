import base64
import binascii
from collections.abc import Callable
from datetime import datetime
from typing import Annotated
from uuid import UUID

from fastapi import APIRouter, HTTPException, Query, Response
from pydantic import BaseModel, Field, field_validator

from app.api.dependencies.auth import CurrentUser
from app.api.dependencies.lexikon import Dictionary, UnitOfWork
from app.api.errors import problem_responses
from app.api.v1.schemas import DictionaryEntry, LanguageCode, Timestamp
from app.services.reviews import next_intervals
from app.services.words import (
    MAX_TAGS,
    UNSET,
    Word,
    WordChanges,
    WordCursor,
    WordDraft,
    WordFilter,
    WordSort,
    WordStatus,
    add_word,
    delete_word,
    delete_words,
    get_word,
    match_words,
    refresh_word_entry,
    search_words,
    tag_words,
    update_word,
    word_status,
)

NEXT_CURSOR_HEADER = "X-Next-Cursor"

NOTES_LENGTH = 5000
# Fits a cursor holding a 200-character text of four-byte characters.
CURSOR_LENGTH = 1200
Tag = Annotated[str, Field(min_length=1, max_length=50)]
Tags = Annotated[list[Tag], Field(max_length=MAX_TAGS)]
WordIds = Annotated[list[UUID], Field(min_length=1, max_length=100)]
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


class NextIntervals(BaseModel):
    """Days until the next review for each possible answer."""

    again: int = Field(description="Grades 0 to 2")
    hard: int = Field(description="Grade 3")
    good: int = Field(description="Grade 4")
    easy: int = Field(description="Grade 5")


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
    interval_days: int = Field(description="Current review interval; 0 before the first review")
    next_intervals: NextIntervals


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


KEY_PARSERS: dict[WordSort, Callable[[str], datetime | str | float]] = {
    "text": str,
    "due": datetime.fromisoformat,
    "difficulty": float,
}


def encode_cursor(cursor: WordCursor) -> str:
    """Encode a keyset position as an opaque URL-safe string."""
    key = cursor.key.isoformat() if isinstance(cursor.key, datetime) else str(cursor.key)
    # The default sort keeps the original format, so cursors issued earlier stay valid.
    raw = f"{key}|{cursor.id}" if cursor.sort == "created" else f"{cursor.sort}|{cursor.id}|{key}"
    return base64.urlsafe_b64encode(raw.encode()).decode().rstrip("=")


def decode_cursor(value: str) -> WordCursor:
    """Decode `encode_cursor` output, rejecting anything else with 422."""
    try:
        raw = base64.urlsafe_b64decode(value + "=" * (-len(value) % 4)).decode()
        first, _, rest = raw.partition("|")
        if first not in KEY_PARSERS:
            return WordCursor(datetime.fromisoformat(first), UUID(rest))
        word_id, _, key = rest.partition("|")
        return WordCursor(KEY_PARSERS[first](key), UUID(word_id), first)
    except (binascii.Error, UnicodeDecodeError, ValueError) as exc:
        raise HTTPException(status_code=422, detail="Invalid cursor") from exc


def to_response(word: Word) -> WordResponse:
    """Map a service word to its HTTP response."""
    intervals = next_intervals(word.schedule)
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
        interval_days=word.schedule.interval_days,
        next_intervals=NextIntervals(
            again=intervals.again, hard=intervals.hard, good=intervals.good, easy=intervals.easy
        ),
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
    tag: str | None = Field(default=None, max_length=50, description="One tag, ignoring case")
    difficult: bool = Field(
        default=False, description="Only words forgotten at least twice in their last six reviews"
    )
    id: list[UUID] = Field(default=[], max_length=50, description="Only these words; repeatable")
    sort: WordSort = Field(
        default="created",
        description=(
            "`created`: newest first; `text`: alphabetical; `due`: soonest review first; "
            "`difficulty`: lowest ease first"
        ),
    )
    cursor: str | None = Field(
        default=None, max_length=CURSOR_LENGTH, description="`X-Next-Cursor` of the previous page"
    )


@router.get("")
async def list_words(
    query: Annotated[WordQuery, Query()],
    user: CurrentUser,
    unit_of_work: UnitOfWork,
    response: Response,
) -> list[WordResponse]:
    """Return words in the `sort` order; `X-Next-Cursor` holds the next page's `cursor`, if any.

    A cursor works only with the sort it was issued for.
    """
    after = decode_cursor(query.cursor) if query.cursor is not None else None
    word_filter = WordFilter(
        query=query.q,
        language=query.language,
        status=query.status,
        tag=query.tag,
        difficult=query.difficult,
        ids=tuple(query.id),
        sort=query.sort,
    )
    page = await search_words(user, word_filter, query.limit, unit_of_work, after)
    if page.next_cursor is not None:
        response.headers[NEXT_CURSOR_HEADER] = encode_cursor(page.next_cursor)
    return [to_response(word) for word in page.words]


class BulkTags(BaseModel):
    """Choose words and the tags to add to them."""

    ids: WordIds
    tags: Tags = Field(min_length=1)


class BulkDelete(BaseModel):
    """Choose words to delete."""

    ids: WordIds


class MatchWords(BaseModel):
    """Ask which texts are already saved in a language."""

    language: LanguageCode
    texts: list[Annotated[str, Field(min_length=1, max_length=200)]] = Field(max_length=100)


class WordMatch(BaseModel):
    """Link a requested text to the word saved with it."""

    text: str = Field(description="The text as requested")
    id: UUID


@router.post("/bulk/tags", status_code=204, responses=problem_responses(404))
async def add_tags(payload: BulkTags, user: CurrentUser, unit_of_work: UnitOfWork) -> None:
    """Add tags to every word or, when one is missing or would exceed the tag limit, to none."""
    await tag_words(user, payload.ids, tuple(payload.tags), unit_of_work)


@router.post("/bulk/delete", status_code=204, responses=problem_responses(404))
async def remove_many(payload: BulkDelete, user: CurrentUser, unit_of_work: UnitOfWork) -> None:
    """Delete every word with its review history or, when one is missing, none."""
    await delete_words(user, payload.ids, unit_of_work)


@router.post("/match")
async def match_texts(
    payload: MatchWords, user: CurrentUser, unit_of_work: UnitOfWork
) -> list[WordMatch]:
    """Return the texts already in the dictionary for the language, ignoring case."""
    matches = await match_words(user, payload.language, payload.texts, unit_of_work)
    return [WordMatch(text=text, id=word_id) for text, word_id in matches.items()]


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
