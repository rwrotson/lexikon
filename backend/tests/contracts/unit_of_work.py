from collections.abc import Callable
from dataclasses import replace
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
from app.services.reviews import QueueCounts, Review, ReviewsUnitOfWork
from app.services.words import (
    Schedule,
    Word,
    WordAlreadyExistsError,
    WordCursor,
    WordFilter,
)

START = datetime(2026, 1, 1, 12, tzinfo=UTC)


class LexikonUnitOfWork(AccountsUnitOfWork, ReviewsUnitOfWork, Protocol):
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
        entry_edited=True,
        notes=f"Remember {text}",
        tags=("travel", "b1"),
        own_examples=(f"My own {text}.",),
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

    async def test_preference_updates_preserve_omitted_columns_and_other_users(
        self, unit_of_work_factory: UnitOfWorkFactory
    ) -> None:
        user = await save_user(unit_of_work_factory)
        other = await save_user(unit_of_work_factory)
        async with unit_of_work_factory() as unit_of_work:
            assert await unit_of_work.users.get_by_email(user.email) == user
            updated = await unit_of_work.users.update_preferences(
                user.id, {"theme": "dark", "default_word_language": "de"}
            )
            assert updated is not None
            assert updated.preferences.theme == "dark"
            assert updated.preferences.default_word_language == "de"
            await unit_of_work.commit()

        async with unit_of_work_factory() as unit_of_work:
            updated = await unit_of_work.users.update_preferences(
                user.id, {"show_dictionary_sources": False}
            )
            assert updated is not None
            assert not updated.preferences.show_dictionary_sources
            assert updated.preferences.theme == "dark"
            assert updated.preferences.default_word_language == "de"
            await unit_of_work.commit()

        async with unit_of_work_factory() as unit_of_work:
            assert await unit_of_work.users.get_by_email(user.email) == updated
            assert await unit_of_work.users.get_by_email(other.email) == other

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
            assert await unit_of_work.words.search(user.id, WordFilter(), 10, None) == [word]
            assert await unit_of_work.words.get(user.id, word.id) == word
            assert await unit_of_work.words.get(uuid4(), word.id) is None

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

    async def test_search_pages_newest_first_per_user(
        self, unit_of_work_factory: UnitOfWorkFactory
    ) -> None:
        user = await save_user(unit_of_work_factory)
        other = await save_user(unit_of_work_factory)
        words = [make_word(user, f"word-{minutes}", minutes=minutes) for minutes in range(3)]
        # Same timestamp as words[1]: the id breaks the tie.
        twin = make_word(user, "twin", minutes=1)
        async with unit_of_work_factory() as unit_of_work:
            for word in [*words, twin, make_word(other, "foreign", minutes=10)]:
                await unit_of_work.words.add(word)
            await unit_of_work.commit()

        tied = sorted([words[1], twin], key=lambda word: word.id, reverse=True)
        everything = [words[2], *tied, words[0]]
        async with unit_of_work_factory() as unit_of_work:
            search = unit_of_work.words.search
            assert await search(user.id, WordFilter(), 10, None) == everything
            assert await search(user.id, WordFilter(), 2, None) == everything[:2]
            after = WordCursor(everything[1].created_at, everything[1].id)
            assert await search(user.id, WordFilter(), 10, after) == everything[2:]

    async def test_search_filters_by_text_language_and_status(
        self, unit_of_work_factory: UnitOfWorkFactory
    ) -> None:
        user = await save_user(unit_of_work_factory)
        haus = replace(make_word(user, "Haus", "de", minutes=1), translation="дом")
        percent = replace(make_word(user, "100%", "en", minutes=2), translation="полностью")
        learning = replace(
            make_word(user, "learning", "en", minutes=3),
            schedule=Schedule(due_at=START, interval_days=6, repetitions=2),
        )
        mature = replace(
            make_word(user, "mature", "en", minutes=4),
            schedule=Schedule(due_at=START, interval_days=21, repetitions=5),
        )
        async with unit_of_work_factory() as unit_of_work:
            for word in (haus, percent, learning, mature):
                await unit_of_work.words.add(word)
            await unit_of_work.commit()

        async def texts(word_filter: WordFilter) -> list[str]:
            async with unit_of_work_factory() as unit_of_work:
                found = await unit_of_work.words.search(user.id, word_filter, 10, None)
            return [word.text for word in found]

        assert await texts(WordFilter(query="hau")) == ["Haus"]
        assert await texts(WordFilter(query="ДОМ")) == ["Haus"]
        assert await texts(WordFilter(query="%")) == ["100%"]
        assert await texts(WordFilter(query="_")) == []
        assert await texts(WordFilter(language="de")) == ["Haus"]
        assert await texts(WordFilter(status="new")) == ["100%", "Haus"]
        assert await texts(WordFilter(status="learning")) == ["learning"]
        assert await texts(WordFilter(status="mature")) == ["mature"]
        assert await texts(WordFilter(query="a", language="en", status="mature")) == ["mature"]

    async def test_update_replaces_editable_fields(
        self, unit_of_work_factory: UnitOfWorkFactory
    ) -> None:
        user = await save_user(unit_of_work_factory)
        word = make_word(user, "Haus", "de")
        other = make_word(user, "Baum", "de")
        async with unit_of_work_factory() as unit_of_work:
            await unit_of_work.words.add(word)
            await unit_of_work.words.add(other)
            await unit_of_work.commit()

        edited = replace(
            word,
            text="haus",
            translation="здание",
            context=None,
            source_url=None,
            entry=None,
            entry_edited=False,
            notes=None,
            tags=(),
            own_examples=("Neues Haus.", "Altes Haus."),
            updated_at=START + timedelta(days=1),
        )
        async with unit_of_work_factory() as unit_of_work:
            await unit_of_work.words.update(edited)
            await unit_of_work.commit()

        async with unit_of_work_factory() as unit_of_work:
            assert await unit_of_work.words.get(user.id, word.id) == edited
            with pytest.raises(WordAlreadyExistsError):
                await unit_of_work.words.update(replace(other, text="HAUS"))

    async def test_delete_removes_only_the_owners_word(
        self, unit_of_work_factory: UnitOfWorkFactory
    ) -> None:
        user = await save_user(unit_of_work_factory)
        stranger = await save_user(unit_of_work_factory)
        word = make_word(user, "Haus", "de")
        async with unit_of_work_factory() as unit_of_work:
            await unit_of_work.words.add(word)
            await unit_of_work.commit()

        async with unit_of_work_factory() as unit_of_work:
            assert not await unit_of_work.words.delete(stranger.id, word.id)
            assert await unit_of_work.words.delete(user.id, word.id)
            await unit_of_work.commit()

        async with unit_of_work_factory() as unit_of_work:
            assert await unit_of_work.words.get(user.id, word.id) is None
            assert not await unit_of_work.words.delete(user.id, word.id)

    async def test_reviews_are_stored_newest_first_and_deleted_with_the_word(
        self, unit_of_work_factory: UnitOfWorkFactory
    ) -> None:
        user = await save_user(unit_of_work_factory)
        word, other = make_word(user, "Haus", "de"), make_word(user, "Baum", "de")
        reviews = [
            Review(uuid4(), word.id, START + timedelta(days=day), "flashcard", grade)
            for day, grade in ((0, 4), (2, 1))
        ]
        async with unit_of_work_factory() as unit_of_work:
            await unit_of_work.words.add(word)
            await unit_of_work.words.add(other)
            for review in reviews:
                await unit_of_work.reviews.add(review)
            await unit_of_work.commit()

        async with unit_of_work_factory() as unit_of_work:
            assert await unit_of_work.reviews.for_word(word.id) == reviews[::-1]
            assert await unit_of_work.reviews.for_word(other.id) == []
            await unit_of_work.words.delete(user.id, word.id)
            await unit_of_work.commit()

        async with unit_of_work_factory() as unit_of_work:
            assert await unit_of_work.reviews.for_word(word.id) == []

    async def test_queue_selects_due_and_new_words(
        self, unit_of_work_factory: UnitOfWorkFactory
    ) -> None:
        user = await save_user(unit_of_work_factory)
        stranger = await save_user(unit_of_work_factory)
        now = START + timedelta(days=10)

        def reviewed(text: str, language: str, due_in_days: int) -> Word:
            schedule = Schedule(
                due_at=now + timedelta(days=due_in_days), interval_days=3, repetitions=2
            )
            return replace(make_word(user, text, language), schedule=schedule)

        overdue = reviewed("overdue", "en", -2)
        due_now = reviewed("due-now", "en", 0)
        due_german = reviewed("fällig", "de", -1)
        later = reviewed("later", "en", 1)
        new_first = make_word(user, "new-first", "en", minutes=1)
        new_second = make_word(user, "new-second", "en", minutes=2)
        new_german = make_word(user, "neu", "de", minutes=3)
        async with unit_of_work_factory() as unit_of_work:
            for word in (overdue, due_now, due_german, later, new_second, new_first, new_german):
                await unit_of_work.words.add(word)
            foreign = replace(make_word(stranger, "foreign"), schedule=overdue.schedule)
            await unit_of_work.words.add(foreign)
            await unit_of_work.commit()

        async with unit_of_work_factory() as unit_of_work:
            reviews = unit_of_work.reviews
            assert await reviews.due(user.id, None, now, 10) == [overdue, due_german, due_now]
            assert await reviews.due(user.id, "en", now, 1) == [overdue]
            assert await reviews.new(user.id, None, 10) == [new_first, new_second, new_german]
            assert await reviews.new(user.id, "de", 10) == [new_german]
            assert await reviews.counts(user.id, None, now) == QueueCounts(due=3, new=3)
            assert await reviews.counts(user.id, "de", now) == QueueCounts(due=1, new=1)
