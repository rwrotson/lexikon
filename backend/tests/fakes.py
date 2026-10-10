from collections.abc import Awaitable, Callable
from dataclasses import dataclass, field, replace
from datetime import datetime
from types import TracebackType
from typing import Self
from unittest.mock import AsyncMock
from uuid import UUID

from app.infra.storage.base import StorageHandle
from app.services.accounts import ApiToken, TokenOwner, User, UserAlreadyExistsError
from app.services.dictionary import DictionaryEntry, DictionaryUnavailableError, Lexeme, Sense
from app.services.translation import TranslationRequest, TranslationUnavailableError
from app.services.words import Word, WordAlreadyExistsError


@dataclass
class FakeDatabase:
    """In-memory tables shared by every `FakeUnitOfWork` built on them."""

    users: dict[UUID, User] = field(default_factory=dict)
    tokens: dict[str, ApiToken] = field(default_factory=dict)
    words: dict[UUID, Word] = field(default_factory=dict)

    def copy(self) -> FakeDatabase:
        """Snapshot the tables for a transaction."""
        return FakeDatabase(dict(self.users), dict(self.tokens), dict(self.words))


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


class FakeWords:
    """Mirror the PostgreSQL word repository, including case-insensitive uniqueness."""

    def __init__(self, database: FakeDatabase) -> None:
        self._database = database

    async def add(self, word: Word) -> None:
        """Stage a word unless the user already saved it in that language."""
        for existing in self._database.words.values():
            if (existing.user_id, existing.language, existing.text.lower()) == (
                word.user_id,
                word.language,
                word.text.lower(),
            ):
                raise WordAlreadyExistsError(word.text, word.language)
        self._database.words[word.id] = word

    async def recent(self, user_id: UUID, limit: int) -> list[Word]:
        """Return the user's newest words first."""
        words = [word for word in self._database.words.values() if word.user_id == user_id]
        return sorted(words, key=lambda word: word.created_at, reverse=True)[:limit]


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
    def words(self) -> FakeWords:
        """Words in the current transaction."""
        return FakeWords(self._working)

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
        self.commits += 1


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

    async def lookup(self, text: str, language: str) -> DictionaryEntry | None:
        """Record the request and return an entry for the text."""
        self.requests.append((text, language))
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
