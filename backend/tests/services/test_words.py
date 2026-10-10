from datetime import UTC, datetime, timedelta

import pytest

from app.services.accounts import User
from app.services.errors import InvalidInputError
from app.services.words import (
    INITIAL_EASE,
    WordAlreadyExistsError,
    WordDraft,
    add_word,
    recent_words,
)
from tests.contracts.unit_of_work import make_user
from tests.fakes import FakeDatabase, FakeUnitOfWork

NOW = datetime(2026, 1, 1, tzinfo=UTC)


@pytest.fixture
def user() -> User:
    return make_user()


async def test_add_word_normalizes_and_schedules_first_review(user: User) -> None:
    database = FakeDatabase()
    draft = WordDraft(
        text="  ice \n cream ",
        language="en",
        translation=" мороженое ",
        context="  ",
        source_app=" Safari ",
        source_url="https://example.test",
    )

    word = await add_word(user, draft, FakeUnitOfWork(database), now=NOW)

    assert (word.text, word.translation, word.native_language) == ("ice cream", "мороженое", "ru")
    assert (word.context, word.source_app, word.source_url) == (
        None,
        "Safari",
        "https://example.test",
    )
    assert (word.created_at, word.updated_at, word.schedule.due_at) == (NOW, NOW, NOW)
    assert (word.schedule.interval_days, word.schedule.ease, word.schedule.repetitions) == (
        0,
        INITIAL_EASE,
        0,
    )
    assert database.words == {word.id: word}


@pytest.mark.parametrize(("text", "translation"), [(" \t", "x"), ("word", "  ")])
async def test_add_word_rejects_blank_values(user: User, text: str, translation: str) -> None:
    with pytest.raises(InvalidInputError):
        await add_word(user, WordDraft(text, "en", translation), FakeUnitOfWork())


async def test_add_word_rejects_duplicates_ignoring_case(user: User) -> None:
    database = FakeDatabase()
    await add_word(user, WordDraft("Haus", "de", "дом"), FakeUnitOfWork(database))

    with pytest.raises(WordAlreadyExistsError, match="haus"):
        await add_word(user, WordDraft("haus", "de", "дом"), FakeUnitOfWork(database))
    assert len(database.words) == 1


async def test_recent_words_are_newest_first(user: User) -> None:
    database = FakeDatabase()
    first = await add_word(user, WordDraft("one", "en", "один"), FakeUnitOfWork(database), now=NOW)
    second = await add_word(
        user, WordDraft("two", "en", "два"), FakeUnitOfWork(database), now=NOW + timedelta(1)
    )

    assert await recent_words(user, 10, FakeUnitOfWork(database)) == [second, first]
    assert await recent_words(user, 1, FakeUnitOfWork(database)) == [second]
