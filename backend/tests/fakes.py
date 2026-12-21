from collections.abc import Awaitable, Callable
from dataclasses import dataclass, field, replace
from datetime import datetime
from types import TracebackType
from typing import Self
from unittest.mock import AsyncMock
from uuid import UUID

from app.infra.security.tokens import HmacTokenSigner
from app.infra.storage.base import StorageHandle
from app.services.accounts import (
    ApiToken,
    PreferenceChanges,
    SessionOwner,
    TokenOwner,
    User,
    UserAlreadyExistsError,
    WebSession,
)
from app.services.dictionary import DictionaryEntry, DictionaryUnavailableError, Lexeme, Sense
from app.services.errors import UnavailableError
from app.services.reviews import QueueCounts, Review
from app.services.translation import TranslationRequest, TranslationUnavailableError
from app.services.words import (
    Word,
    WordAlreadyExistsError,
    WordCursor,
    WordFilter,
    word_status,
)

TOKEN_SECRET = "test-signing-key-0123456789abcdef"
TOKEN_SIGNER = HmacTokenSigner(TOKEN_SECRET.encode())


@dataclass
class FakeDatabase:
    """In-memory tables shared by every `FakeUnitOfWork` built on them."""

    users: dict[UUID, User] = field(default_factory=dict)
    tokens: dict[str, ApiToken] = field(default_factory=dict)
    words: dict[UUID, Word] = field(default_factory=dict)
    password_hashes: dict[UUID, str] = field(default_factory=dict)
    sessions: dict[str, WebSession] = field(default_factory=dict)
    reviews: dict[UUID, Review] = field(default_factory=dict)

    def copy(self) -> FakeDatabase:
        """Snapshot the tables for a transaction."""
        return FakeDatabase(
            dict(self.users),
            dict(self.tokens),
            dict(self.words),
            dict(self.password_hashes),
            dict(self.sessions),
            dict(self.reviews),
        )


class FakeUsers:
    """Mirror the PostgreSQL user repository, including the unique email."""

    def __init__(self, database: FakeDatabase) -> None:
        self._database = database

    async def add(self, user: User) -> None:
        """Stage a user unless the email is taken."""
        if any(existing.email == user.email for existing in self._database.users.values()):
            raise UserAlreadyExistsError(user.email)
        self._database.users[user.id] = user

    async def get_by_email(self, email: str) -> User | None:
        """Find a user by email."""
        return next((u for u in self._database.users.values() if u.email == email), None)

    async def list_all(self) -> list[User]:
        """Return users ordered by creation time."""
        return sorted(self._database.users.values(), key=lambda user: user.created_at)

    async def update_preferences(self, user_id: UUID, changes: PreferenceChanges) -> User | None:
        """Update supplied preferences for an existing user."""
        user = self._database.users.get(user_id)
        if user is None:
            return None
        updated = replace(user, preferences=replace(user.preferences, **changes))
        self._database.users[user_id] = updated
        return updated

    async def get_password_hash(self, user_id: UUID) -> str | None:
        """Return the user's password hash."""
        return self._database.password_hashes.get(user_id)

    async def set_password_hash(self, user_id: UUID, password_hash: str) -> None:
        """Replace the user's password hash."""
        self._database.password_hashes[user_id] = password_hash


class FakeTokens:
    """Mirror the PostgreSQL token repository keyed by hash."""

    def __init__(self, database: FakeDatabase) -> None:
        self._database = database

    async def add(self, token: ApiToken, token_hash: str) -> None:
        """Stage a token under its hash."""
        self._database.tokens[token_hash] = token

    async def find_owner(self, token_hash: str) -> TokenOwner | None:
        """Find a token and its user."""
        token = self._database.tokens.get(token_hash)
        if token is None:
            return None
        return TokenOwner(token=token, user=self._database.users[token.user_id])

    async def mark_used(self, token_id: UUID, used_at: datetime) -> None:
        """Update the token's last use."""
        for token_hash, token in self._database.tokens.items():
            if token.id == token_id:
                self._database.tokens[token_hash] = replace(token, last_used_at=used_at)


class FakeSessions:
    """Mirror the PostgreSQL session repository keyed by hash."""

    def __init__(self, database: FakeDatabase) -> None:
        self._database = database

    async def add(self, session: WebSession, token_hash: str) -> None:
        """Stage a session under its hash."""
        self._database.sessions[token_hash] = session

    async def find_owner(self, token_hash: str) -> SessionOwner | None:
        """Find a session and its user."""
        session = self._database.sessions.get(token_hash)
        if session is None:
            return None
        return SessionOwner(session=session, user=self._database.users[session.user_id])

    async def mark_used(self, session_id: UUID, used_at: datetime) -> None:
        """Update the session's last use."""
        for token_hash, session in self._database.sessions.items():
            if session.id == session_id:
                self._database.sessions[token_hash] = replace(session, last_used_at=used_at)

    async def delete(self, token_hash: str) -> None:
        """Remove the session with this hash."""
        self._database.sessions.pop(token_hash, None)


class FakeWords:
    """Mirror the PostgreSQL word repository, including case-insensitive uniqueness."""

    def __init__(self, database: FakeDatabase) -> None:
        self._database = database

    def _is_duplicate(self, word: Word) -> bool:
        return any(
            (existing.user_id, existing.language, existing.text.lower())
            == (word.user_id, word.language, word.text.lower())
            for existing in self._database.words.values()
            if existing.id != word.id
        )

    async def add(self, word: Word) -> None:
        """Stage a word unless the user already saved it in that language."""
        if self._is_duplicate(word):
            raise WordAlreadyExistsError(word.text, word.language)
        self._database.words[word.id] = word

    async def get(self, user_id: UUID, word_id: UUID, *, for_update: bool = False) -> Word | None:
        """Find one of the user's words."""
        word = self._database.words.get(word_id)
        return word if word is not None and word.user_id == user_id else None

    async def search(
        self, user_id: UUID, word_filter: WordFilter, limit: int, after: WordCursor | None
    ) -> list[Word]:
        """Filter like the SQL query: substring in text or translation, language, status."""
        query = (word_filter.query or "").lower()
        words = [
            word
            for word in self._database.words.values()
            if word.user_id == user_id
            and (query in word.text.lower() or query in word.translation.lower())
            and word_filter.language in (None, word.language)
            and word_filter.status in (None, word_status(word.schedule))
            and (after is None or (word.created_at, word.id) < (after.created_at, after.id))
        ]
        words.sort(key=lambda word: (word.created_at, word.id), reverse=True)
        return words[:limit]

    async def update(self, word: Word) -> None:
        """Replace a stored word unless the new text duplicates another word."""
        if self._is_duplicate(word):
            raise WordAlreadyExistsError(word.text, word.language)
        if word.id in self._database.words:
            self._database.words[word.id] = word

    async def delete(self, user_id: UUID, word_id: UUID) -> bool:
        """Remove one of the user's words."""
        if await self.get(user_id, word_id) is None:
            return False
        del self._database.words[word_id]
        for review_id in [r.id for r in self._database.reviews.values() if r.word_id == word_id]:
            del self._database.reviews[review_id]
        return True


class FakeReviews:
    """Mirror the PostgreSQL review repository and its queue queries."""

    def __init__(self, database: FakeDatabase) -> None:
        self._database = database

    def _scope(self, user_id: UUID, language: str | None) -> list[Word]:
        return [
            word
            for word in self._database.words.values()
            if word.user_id == user_id and language in (None, word.language)
        ]

    async def add(self, review: Review) -> None:
        """Stage a review."""
        self._database.reviews[review.id] = review

    async def for_word(self, word_id: UUID) -> list[Review]:
        """Return a word's reviews, newest first."""
        reviews = [r for r in self._database.reviews.values() if r.word_id == word_id]
        return sorted(reviews, key=lambda review: (review.reviewed_at, review.id), reverse=True)

    async def due(
        self, user_id: UUID, language: str | None, now: datetime, limit: int
    ) -> list[Word]:
        """Return reviewed words due by `now`, most overdue first."""
        words = [
            word
            for word in self._scope(user_id, language)
            if word.schedule.interval_days > 0 and word.schedule.due_at <= now
        ]
        return sorted(words, key=lambda word: (word.schedule.due_at, word.id))[:limit]

    async def new(self, user_id: UUID, language: str | None, limit: int) -> list[Word]:
        """Return never-reviewed words, oldest first."""
        words = [w for w in self._scope(user_id, language) if w.schedule.interval_days == 0]
        return sorted(words, key=lambda word: (word.created_at, word.id))[:limit]

    async def counts(self, user_id: UUID, language: str | None, now: datetime) -> QueueCounts:
        """Count due and never-reviewed words."""
        words = self._scope(user_id, language)
        due = sum(1 for w in words if w.schedule.interval_days > 0 and w.schedule.due_at <= now)
        return QueueCounts(due=due, new=sum(1 for w in words if w.schedule.interval_days == 0))


class FakeUnitOfWork:
    """Mirror `PostgresUnitOfWork`: uncommitted changes are dropped on exit."""

    def __init__(self, database: FakeDatabase | None = None) -> None:
        self.database = database if database is not None else FakeDatabase()
        self.commits = 0
        self._working = self.database.copy()

    @property
    def users(self) -> FakeUsers:
        """Users in the current transaction."""
        return FakeUsers(self._working)

    @property
    def tokens(self) -> FakeTokens:
        """Tokens in the current transaction."""
        return FakeTokens(self._working)

    @property
    def sessions(self) -> FakeSessions:
        """Sessions in the current transaction."""
        return FakeSessions(self._working)

    @property
    def words(self) -> FakeWords:
        """Words in the current transaction."""
        return FakeWords(self._working)

    @property
    def reviews(self) -> FakeReviews:
        """Reviews in the current transaction."""
        return FakeReviews(self._working)

    async def __aenter__(self) -> Self:
        self._working = self.database.copy()
        return self

    async def __aexit__(
        self,
        exc_type: type[BaseException] | None,
        exc: BaseException | None,
        traceback: TracebackType | None,
    ) -> None:
        self._working = self.database.copy()

    async def commit(self) -> None:
        """Publish the transaction's changes to the shared tables."""
        self.database.users = dict(self._working.users)
        self.database.tokens = dict(self._working.tokens)
        self.database.words = dict(self._working.words)
        self.database.password_hashes = dict(self._working.password_hashes)
        self.database.sessions = dict(self._working.sessions)
        self.database.reviews = dict(self._working.reviews)
        self.commits += 1


class FakePasswordHasher:
    """Hash passwords reversibly and count calls, so tests stay fast and inspectable."""

    def __init__(self) -> None:
        self.hashed: list[str] = []

    def hash(self, password: str) -> str:
        """Return a recognizable fake hash."""
        self.hashed.append(password)
        return f"fake${password}"

    def verify(self, password_hash: str, password: str) -> bool:
        """Compare against the fake hash."""
        return password_hash == f"fake${password}"


class FakeTranslator:
    """Return a fixed translation, or fail like an unavailable provider."""

    def __init__(self, translation: str = "translation", *, fail: bool = False) -> None:
        self.translation = translation
        self.fail = fail
        self.requests: list[TranslationRequest] = []

    async def suggest(self, request: TranslationRequest) -> str:
        """Record the request and return the configured translation."""
        self.requests.append(request)
        if self.fail:
            raise TranslationUnavailableError("Translation provider is unavailable")
        return self.translation


class FakeDictionary:
    """Return a fixed entry, nothing, or fail like an unavailable provider."""

    def __init__(self, *, missing: bool = False, fail: bool = False) -> None:
        self.missing = missing
        self.fail = fail
        self.requests: list[tuple[str, str]] = []
        self.native_languages: list[str | None] = []

    async def lookup(
        self, text: str, language: str, native_language: str | None = None
    ) -> DictionaryEntry | None:
        """Record the request and return an entry for the text."""
        self.requests.append((text, language))
        self.native_languages.append(native_language)
        if self.fail:
            raise DictionaryUnavailableError("Dictionary provider is unavailable")
        if self.missing:
            return None
        sense = Sense("a building", ("Das Haus ist alt.",))
        return DictionaryEntry(text, (Lexeme("Noun", (sense,)),), lemma=text)


def make_handle(
    client: object,
    check: Callable[[], Awaitable[None]] | None = None,
    close: Callable[[], Awaitable[None]] | None = None,
) -> StorageHandle:
    """Wrap a fake client in a handle whose lifecycle calls are mocks by default."""
    return StorageHandle.of(client, check=check or AsyncMock(), close=close or AsyncMock())


class UnreachableUnitOfWork(FakeUnitOfWork):
    """Fail like `PostgresUnitOfWork` when the database cannot be reached."""

    async def __aenter__(self) -> Self:
        raise UnavailableError("Database is unavailable, try again later")
