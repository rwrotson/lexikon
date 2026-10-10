from collections.abc import Callable
from datetime import UTC, datetime, timedelta
from typing import Protocol
from uuid import uuid4

import pytest

from app.services.accounts import (
    AccountsUnitOfWork,
    ApiToken,
    User,
    UserAlreadyExistsError,
    WebSession,
)
from app.services.dictionary import DictionaryEntry, Lexeme, Sense
from app.services.words import Schedule, Word, WordAlreadyExistsError, WordsUnitOfWork

START = datetime(2026, 1, 1, 12, tzinfo=UTC)


class LexikonUnitOfWork(AccountsUnitOfWork, WordsUnitOfWork, Protocol):
    """Combine every repository, as the PostgreSQL unit of work does."""


type UnitOfWorkFactory = Callable[[], LexikonUnitOfWork]


def make_user(email: str | None = None) -> User:
    return User(
        id=uuid4(),
        email=email or f"{uuid4()}@example.test",
        native_language="ru",
        created_at=START,
    )


def make_word(user: User, text: str, language: str = "en", minutes: int = 0) -> Word:
    created_at = START + timedelta(minutes=minutes)
    return Word(
        id=uuid4(),
        user_id=user.id,
        text=text,
        language=language,
        translation=f"{text} (ru)",
        native_language=user.native_language,
        context=f"A sentence with {text}.",
        source_app="Safari",
        source_url="https://example.test/article",
        created_at=created_at,
        updated_at=created_at,
        schedule=Schedule(due_at=created_at),
        entry=DictionaryEntry(
            headword=text,
            lexemes=(Lexeme("Noun", (Sense(f"meaning of {text}", (f"{text} here.",)),)),),
            lemma=text,
            form_of=f"form of {text}",
            source_url=f"https://en.wiktionary.org/wiki/{text}",
            synonyms=(f"{text} synonym",),
        ),
    )


async def save_user(factory: UnitOfWorkFactory, user: User | None = None) -> User:
    user = user or make_user()
    async with factory() as unit_of_work:
        await unit_of_work.users.add(user)
        await unit_of_work.commit()
    return user


class LexikonUnitOfWorkContract:
    """Behaviour shared by the fake and PostgreSQL units of work."""

    @pytest.fixture
    def unit_of_work_factory(self) -> UnitOfWorkFactory:
        raise NotImplementedError

    async def test_committed_user_is_visible_in_a_new_unit_of_work(
        self, unit_of_work_factory: UnitOfWorkFactory
    ) -> None:
        user = await save_user(unit_of_work_factory)

        async with unit_of_work_factory() as unit_of_work:
            assert await unit_of_work.users.get_by_email(user.email) == user
            assert user in await unit_of_work.users.list_all()

    async def test_uncommitted_changes_are_discarded(
        self, unit_of_work_factory: UnitOfWorkFactory
    ) -> None:
        user = make_user()
        async with unit_of_work_factory() as unit_of_work:
            await unit_of_work.users.add(user)

        async with unit_of_work_factory() as unit_of_work:
            assert await unit_of_work.users.get_by_email(user.email) is None

    async def test_duplicate_email_is_rejected(
        self, unit_of_work_factory: UnitOfWorkFactory
    ) -> None:
        user = await save_user(unit_of_work_factory)

        async with unit_of_work_factory() as unit_of_work:
            with pytest.raises(UserAlreadyExistsError):
                await unit_of_work.users.add(make_user(user.email))

    async def test_token_hash_finds_owner_and_records_use(
        self, unit_of_work_factory: UnitOfWorkFactory
    ) -> None:
        user = await save_user(unit_of_work_factory)
        token = ApiToken(id=uuid4(), user_id=user.id, name="macbook", created_at=START)
        token_hash = uuid4().hex * 2
        async with unit_of_work_factory() as unit_of_work:
            await unit_of_work.tokens.add(token, token_hash)
            await unit_of_work.commit()

        used_at = START + timedelta(hours=1)
        async with unit_of_work_factory() as unit_of_work:
            owner = await unit_of_work.tokens.find_owner(token_hash)
            assert owner is not None
            assert (owner.token, owner.user) == (token, user)
            assert await unit_of_work.tokens.find_owner(uuid4().hex * 2) is None
            await unit_of_work.tokens.mark_used(token.id, used_at)
            await unit_of_work.commit()

        async with unit_of_work_factory() as unit_of_work:
            owner = await unit_of_work.tokens.find_owner(token_hash)
            assert owner is not None
            assert owner.token.last_used_at == used_at

    async def test_password_hash_is_stored_per_user(
        self, unit_of_work_factory: UnitOfWorkFactory
    ) -> None:
        user = await save_user(unit_of_work_factory)
        other = await save_user(unit_of_work_factory)
        async with unit_of_work_factory() as unit_of_work:
            assert await unit_of_work.users.get_password_hash(user.id) is None
            await unit_of_work.users.set_password_hash(user.id, "$argon2id$hash")
            await unit_of_work.commit()

        async with unit_of_work_factory() as unit_of_work:
            assert await unit_of_work.users.get_password_hash(user.id) == "$argon2id$hash"
            assert await unit_of_work.users.get_password_hash(other.id) is None

    async def test_session_hash_finds_owner_records_use_and_deletes(
        self, unit_of_work_factory: UnitOfWorkFactory
    ) -> None:
        user = await save_user(unit_of_work_factory)
        session = WebSession(
            id=uuid4(), user_id=user.id, created_at=START, expires_at=START + timedelta(days=30)
        )
        token_hash = uuid4().hex * 2
        async with unit_of_work_factory() as unit_of_work:
            await unit_of_work.sessions.add(session, token_hash)
            await unit_of_work.commit()

        used_at = START + timedelta(hours=1)
        async with unit_of_work_factory() as unit_of_work:
            owner = await unit_of_work.sessions.find_owner(token_hash)
            assert owner is not None
            assert (owner.session, owner.user) == (session, user)
            assert await unit_of_work.sessions.find_owner(uuid4().hex * 2) is None
            await unit_of_work.sessions.mark_used(session.id, used_at)
            await unit_of_work.commit()

        async with unit_of_work_factory() as unit_of_work:
            owner = await unit_of_work.sessions.find_owner(token_hash)
            assert owner is not None
            assert owner.session.last_used_at == used_at
            await unit_of_work.sessions.delete(token_hash)
            await unit_of_work.commit()

        async with unit_of_work_factory() as unit_of_work:
            assert await unit_of_work.sessions.find_owner(token_hash) is None

    async def test_word_round_trips(self, unit_of_work_factory: UnitOfWorkFactory) -> None:
        user = await save_user(unit_of_work_factory)
        word = make_word(user, "serendipity")
        async with unit_of_work_factory() as unit_of_work:
            await unit_of_work.words.add(word)
            await unit_of_work.commit()

        async with unit_of_work_factory() as unit_of_work:
            assert await unit_of_work.words.recent(user.id, 10) == [word]

    async def test_duplicate_word_is_rejected_ignoring_case(
        self, unit_of_work_factory: UnitOfWorkFactory
    ) -> None:
        user = await save_user(unit_of_work_factory)
        other = await save_user(unit_of_work_factory)
        async with unit_of_work_factory() as unit_of_work:
            await unit_of_work.words.add(make_word(user, "Haus", "de"))
            await unit_of_work.words.add(make_word(user, "Haus", "nl"))
            await unit_of_work.words.add(make_word(other, "Haus", "de"))
            await unit_of_work.commit()

        async with unit_of_work_factory() as unit_of_work:
            with pytest.raises(WordAlreadyExistsError) as raised:
                await unit_of_work.words.add(make_word(user, "haus", "de"))
        assert (raised.value.text, raised.value.language) == ("haus", "de")

    async def test_recent_words_are_newest_first_limited_and_per_user(
        self, unit_of_work_factory: UnitOfWorkFactory
    ) -> None:
        user = await save_user(unit_of_work_factory)
        other = await save_user(unit_of_work_factory)
        words = [make_word(user, f"word-{minutes}", minutes=minutes) for minutes in range(3)]
        async with unit_of_work_factory() as unit_of_work:
            for word in [*words, make_word(other, "foreign", minutes=10)]:
                await unit_of_work.words.add(word)
            await unit_of_work.commit()

        async with unit_of_work_factory() as unit_of_work:
            assert await unit_of_work.words.recent(user.id, 2) == [words[2], words[1]]
