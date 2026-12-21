from collections.abc import Sequence
from dataclasses import dataclass, replace
from datetime import UTC, datetime
from enum import Enum, auto
from typing import Literal, Protocol
from uuid import UUID, uuid4

from app.services.accounts import User
from app.services.dictionary import DictionaryEntry, DictionaryProvider, look_up_word, merge_entry
from app.services.errors import ConflictError, InvalidInputError, NotFoundError
from app.services.unit_of_work import UnitOfWork

INITIAL_EASE = 2.5
# Anki's threshold: a word reviewed at intervals of three weeks or more counts as learned.
MATURE_INTERVAL_DAYS = 21
MAX_TAGS = 20

type WordStatus = Literal["new", "learning", "mature"]
# Newest first, alphabetical, soonest due first, lowest ease first; the id breaks ties.
type WordSort = Literal["created", "text", "due", "difficulty"]


class Unset(Enum):
    """Mark a field a partial update leaves unchanged, as opposed to clearing it."""

    UNSET = auto()


UNSET = Unset.UNSET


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
    notes: str | None = None
    tags: tuple[str, ...] = ()
    own_examples: tuple[str, ...] = ()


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
    # Set once the user edited the entry, so refreshing from the dictionary must keep it.
    entry_edited: bool = False
    notes: str | None = None
    tags: tuple[str, ...] = ()
    own_examples: tuple[str, ...] = ()


@dataclass(frozen=True, slots=True)
class WordChanges:
    """Describe a partial update; fields left `UNSET` keep their value."""

    text: str | Unset = UNSET
    translation: str | Unset = UNSET
    context: str | Unset | None = UNSET
    source_url: str | Unset | None = UNSET
    entry: DictionaryEntry | Unset | None = UNSET
    entry_edited: bool | Unset = UNSET
    notes: str | Unset | None = UNSET
    tags: tuple[str, ...] | Unset = UNSET
    own_examples: tuple[str, ...] | Unset = UNSET


@dataclass(frozen=True, slots=True)
class WordFilter:
    """Narrow and order a word list; empty fields do not filter."""

    query: str | None = None
    language: str | None = None
    status: WordStatus | None = None
    tag: str | None = None
    difficult: bool = False
    ids: tuple[UUID, ...] = ()
    sort: WordSort = "created"


@dataclass(frozen=True, slots=True)
class WordCursor:
    """Point after a word in one sort order by its `sort_key`, for keyset pagination."""

    key: datetime | str | float
    id: UUID
    sort: WordSort = "created"


@dataclass(frozen=True, slots=True)
class WordPage:
    """Return one page of words and the cursor of the next page, if any."""

    words: list[Word]
    next_cursor: WordCursor | None


class WordNotFoundError(NotFoundError):
    """Identify a word that does not exist in the user's dictionary."""

    def __init__(self, word_id: UUID) -> None:
        self.word_id = word_id
        super().__init__(f"Word {word_id} was not found")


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

    async def get(self, user_id: UUID, word_id: UUID, *, for_update: bool = False) -> Word | None:
        """Return one of the user's words."""
        ...

    async def get_many(self, user_id: UUID, word_ids: Sequence[UUID]) -> list[Word]:
        """Lock and return those of the words that belong to the user."""
        ...

    async def match(self, user_id: UUID, language: str, texts: Sequence[str]) -> dict[str, UUID]:
        """Map the texts saved in the language, ignoring case, to their word ids."""
        ...

    async def search(
        self, user_id: UUID, word_filter: WordFilter, limit: int, after: WordCursor | None
    ) -> list[Word]:
        """Return a user's matching words in the sort order, starting after its cursor."""
        ...

    async def update(self, word: Word) -> None:
        """Store an edited word and its schedule; raise `WordAlreadyExistsError` for a duplicate."""
        ...

    async def delete(self, user_id: UUID, word_id: UUID) -> bool:
        """Delete one of the user's words with its reviews; return whether it existed."""
        ...

    async def delete_many(self, user_id: UUID, word_ids: Sequence[UUID]) -> None:
        """Delete the user's words with these ids and their reviews."""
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
        notes=optional_text(draft.notes),
        tags=normalize_tags(draft.tags),
        own_examples=normalize_lines(draft.own_examples),
    )
    async with unit_of_work:
        await unit_of_work.words.add(word)
        await unit_of_work.commit()
    return word


def word_status(schedule: Schedule) -> WordStatus:
    """Classify a word by its review interval; every review sets an interval of a day or more."""
    if schedule.interval_days == 0:
        return "new"
    return "mature" if schedule.interval_days >= MATURE_INTERVAL_DAYS else "learning"


def sort_key(word: Word, sort: WordSort) -> datetime | str | float:
    """Return the value a word is ordered by."""
    match sort:
        case "created":
            return word.created_at
        case "text":
            return word.text
        case "due":
            return word.schedule.due_at
        case "difficulty":
            return word.schedule.ease


async def search_words(
    user: User,
    word_filter: WordFilter,
    limit: int,
    unit_of_work: WordsUnitOfWork,
    after: WordCursor | None = None,
) -> WordPage:
    """Return one page of the user's words in the sort order."""
    if after is not None and after.sort != word_filter.sort:
        raise InvalidInputError("The cursor belongs to another sort order")
    query = collapse_whitespace(word_filter.query or "") or None
    tag = collapse_whitespace(word_filter.tag or "") or None
    word_filter = replace(word_filter, query=query, tag=tag)
    async with unit_of_work:
        words = await unit_of_work.words.search(user.id, word_filter, limit + 1, after)
    if len(words) <= limit:
        return WordPage(words, None)
    last = words[limit - 1]
    cursor = WordCursor(sort_key(last, word_filter.sort), last.id, word_filter.sort)
    return WordPage(words[:limit], cursor)


async def get_word(user: User, word_id: UUID, unit_of_work: WordsUnitOfWork) -> Word:
    """Return one of the user's words."""
    async with unit_of_work:
        word = await unit_of_work.words.get(user.id, word_id)
    if word is None:
        raise WordNotFoundError(word_id)
    return word


def normalize_tags(tags: tuple[str, ...]) -> tuple[str, ...]:
    """Collapse whitespace in tags and drop blanks and case-insensitive duplicates."""
    unique: dict[str, str] = {}
    for tag in map(collapse_whitespace, tags):
        unique.setdefault(tag.casefold(), tag)
    return tuple(tag for tag in unique.values() if tag)


def normalize_lines(lines: tuple[str, ...]) -> tuple[str, ...]:
    """Trim texts and drop blank ones."""
    return tuple(stripped for line in lines if (stripped := line.strip()))


def apply_changes(word: Word, changes: WordChanges, now: datetime) -> Word:
    """Validate and normalize changed fields the same way `add_word` does."""
    text = word.text if isinstance(changes.text, Unset) else collapse_whitespace(changes.text)
    translation = (
        word.translation if isinstance(changes.translation, Unset) else changes.translation.strip()
    )
    if not text or not translation:
        raise InvalidInputError("Word text and translation must not be blank")
    context = word.context if isinstance(changes.context, Unset) else optional_text(changes.context)
    source_url = (
        word.source_url
        if isinstance(changes.source_url, Unset)
        else optional_text(changes.source_url)
    )
    entry = word.entry if isinstance(changes.entry, Unset) else changes.entry
    # Replacing the entry marks it as edited unless the client says otherwise.
    entry_edited = (
        word.entry_edited or not isinstance(changes.entry, Unset)
        if isinstance(changes.entry_edited, Unset)
        else changes.entry_edited
    )
    notes = word.notes if isinstance(changes.notes, Unset) else optional_text(changes.notes)
    tags = word.tags if isinstance(changes.tags, Unset) else normalize_tags(changes.tags)
    own_examples = (
        word.own_examples
        if isinstance(changes.own_examples, Unset)
        else normalize_lines(changes.own_examples)
    )
    return replace(
        word,
        text=text,
        translation=translation,
        context=context,
        source_url=source_url,
        entry=entry,
        entry_edited=entry_edited,
        notes=notes,
        tags=tags,
        own_examples=own_examples,
        updated_at=now,
    )


async def update_word(
    user: User,
    word_id: UUID,
    changes: WordChanges,
    unit_of_work: WordsUnitOfWork,
    now: datetime | None = None,
) -> Word:
    """Edit one of the user's words; its review schedule is kept."""
    async with unit_of_work:
        word = await unit_of_work.words.get(user.id, word_id, for_update=True)
        if word is None:
            raise WordNotFoundError(word_id)
        updated = apply_changes(word, changes, now or datetime.now(UTC))
        await unit_of_work.words.update(updated)
        await unit_of_work.commit()
    return updated


async def delete_word(user: User, word_id: UUID, unit_of_work: WordsUnitOfWork) -> None:
    """Delete one of the user's words together with its review history."""
    async with unit_of_work:
        if not await unit_of_work.words.delete(user.id, word_id):
            raise WordNotFoundError(word_id)
        await unit_of_work.commit()


async def get_owned_words(
    user: User, word_ids: Sequence[UUID], unit_of_work: WordsUnitOfWork
) -> list[Word]:
    """Lock the user's words inside an open unit of work, failing when any is missing."""
    words = await unit_of_work.words.get_many(user.id, word_ids)
    found = {word.id for word in words}
    for word_id in word_ids:
        if word_id not in found:
            raise WordNotFoundError(word_id)
    return words


async def tag_words(
    user: User,
    word_ids: Sequence[UUID],
    tags: tuple[str, ...],
    unit_of_work: WordsUnitOfWork,
    now: datetime | None = None,
) -> None:
    """Add tags to several words, changing all of them or none."""
    if not normalize_tags(tags):
        raise InvalidInputError("Tags must not be blank")
    async with unit_of_work:
        for word in await get_owned_words(user, word_ids, unit_of_work):
            merged = normalize_tags((*word.tags, *tags))
            if len(merged) > MAX_TAGS:
                raise InvalidInputError(f"“{word.text}” would have more than {MAX_TAGS} tags")
            if merged != word.tags:
                updated = replace(word, tags=merged, updated_at=now or datetime.now(UTC))
                await unit_of_work.words.update(updated)
        await unit_of_work.commit()


async def delete_words(user: User, word_ids: Sequence[UUID], unit_of_work: WordsUnitOfWork) -> None:
    """Delete several words with their review history, or none when any is missing."""
    async with unit_of_work:
        await get_owned_words(user, word_ids, unit_of_work)
        await unit_of_work.words.delete_many(user.id, word_ids)
        await unit_of_work.commit()


async def match_words(
    user: User, language: str, texts: Sequence[str], unit_of_work: WordsUnitOfWork
) -> dict[str, UUID]:
    """Map the texts already in the user's dictionary to their word ids."""
    normalized = {text: collapse_whitespace(text) for text in texts}
    async with unit_of_work:
        found = await unit_of_work.words.match(
            user.id, language, sorted({text for text in normalized.values() if text})
        )
    return {text: found[key] for text, key in normalized.items() if key in found}


async def refresh_word_entry(
    user: User, word_id: UUID, dictionary: DictionaryProvider, unit_of_work: WordsUnitOfWork
) -> Word:
    """Refresh a saved dictionary entry while preserving any concurrent edits."""
    original = await get_word(user, word_id, unit_of_work)
    if original.entry_edited:
        raise ConflictError("This dictionary entry was edited by hand.")
    text = original.text
    if original.entry is not None and original.entry.lemma == text:
        text = original.entry.headword
    fresh = await look_up_word(text, original.language, dictionary, user.native_language)

    async with unit_of_work:
        current = await unit_of_work.words.get(user.id, word_id, for_update=True)
        if current is None:
            raise WordNotFoundError(word_id)
        if (
            current.entry_edited
            or current.entry != original.entry
            or current.text != original.text
            or current.language != original.language
        ):
            raise ConflictError("The word changed during refresh. Reload it and try again.")
        entry = merge_entry(fresh, current.entry) if current.entry is not None else fresh
        updated = replace(current, entry=entry, updated_at=datetime.now(UTC))
        await unit_of_work.words.update(updated)
        await unit_of_work.commit()
    return updated
