from dataclasses import dataclass
from datetime import UTC, datetime
from typing import Protocol
from uuid import UUID, uuid4

from app.services.accounts import User
from app.services.dictionary import DictionaryEntry
from app.services.errors import ConflictError, InvalidInputError
from app.services.unit_of_work import UnitOfWork

INITIAL_EASE = 2.5


@dataclass(frozen=True, slots=True)
class WordDraft:
    """Describe a word captured by a client before it is saved."""

    text: str
    language: str
    translation: str
    context: str | None = None
    source_app: str | None = None
    source_url: str | None = None
    entry: DictionaryEntry | None = None


@dataclass(frozen=True, slots=True)
class Schedule:
    """Hold SM-2 review state for a word."""

    due_at: datetime
    interval_days: int = 0
    ease: float = INITIAL_EASE
    repetitions: int = 0


@dataclass(frozen=True, slots=True)
class Word:
    """Represent a saved word in a user's dictionary."""

    id: UUID
    user_id: UUID
    text: str
    language: str
    translation: str
    native_language: str
    context: str | None
    source_app: str | None
    source_url: str | None
    created_at: datetime
    updated_at: datetime
    schedule: Schedule
    entry: DictionaryEntry | None = None


class WordAlreadyExistsError(ConflictError):
    """Identify a word already saved for the same language, ignoring case."""

    def __init__(self, text: str, language: str) -> None:
        self.text = text
        self.language = language
        super().__init__(f"“{text}” is already in your {language} dictionary")


class WordRepository(Protocol):
    """Store and list words within a unit of work."""

    async def add(self, word: Word) -> None:
        """Stage a word; raise `WordAlreadyExistsError` for a case-insensitive duplicate."""
        ...

    async def recent(self, user_id: UUID, limit: int) -> list[Word]:
        """Return a user's newest words first."""
        ...


class WordsUnitOfWork(UnitOfWork, Protocol):
    """Expose the word repository bound to one transaction."""

    @property
    def words(self) -> WordRepository:
        """Words in this transaction."""
        ...


def collapse_whitespace(value: str) -> str:
    """Join whitespace-separated parts with single spaces."""
    return " ".join(value.split())


def optional_text(value: str | None) -> str | None:
    """Trim a value and treat blank values as absent."""
    if value is None:
        return None
    return value.strip() or None


async def add_word(
    user: User, draft: WordDraft, unit_of_work: WordsUnitOfWork, now: datetime | None = None
) -> Word:
    """Save a word for review in the user's dictionary."""
    text = collapse_whitespace(draft.text)
    translation = draft.translation.strip()
    if not text or not translation:
        raise InvalidInputError("Word text and translation must not be blank")
    now = now or datetime.now(UTC)
    word = Word(
        id=uuid4(),
        user_id=user.id,
        text=text,
        language=draft.language,
        translation=translation,
        native_language=user.native_language,
        context=optional_text(draft.context),
        source_app=optional_text(draft.source_app),
        source_url=optional_text(draft.source_url),
        created_at=now,
        updated_at=now,
        schedule=Schedule(due_at=now),
        entry=draft.entry,
    )
    async with unit_of_work:
        await unit_of_work.words.add(word)
        await unit_of_work.commit()
    return word


async def recent_words(user: User, limit: int, unit_of_work: WordsUnitOfWork) -> list[Word]:
    """Return the user's most recently saved words."""
    async with unit_of_work:
        return await unit_of_work.words.recent(user.id, limit)
