from dataclasses import replace
from datetime import UTC, datetime, timedelta
from uuid import uuid4

import pytest

from app.services.accounts import User
from app.services.dictionary import DictionaryEntry
from app.services.errors import InvalidInputError
from app.services.words import (
    INITIAL_EASE,
    Schedule,
    Word,
    WordAlreadyExistsError,
    WordChanges,
    WordCursor,
    WordDraft,
    WordFilter,
    WordNotFoundError,
    add_word,
    delete_word,
    get_word,
    search_words,
    update_word,
    word_status,
)
from tests.contracts.unit_of_work import make_user, make_word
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


async def save(database: FakeDatabase, *words: Word) -> None:
    async with FakeUnitOfWork(database) as unit_of_work:
        for word in words:
            await unit_of_work.words.add(word)
        await unit_of_work.commit()


async def test_search_pages_with_a_cursor(user: User) -> None:
    database = FakeDatabase()
    words = [make_word(user, f"word-{minutes}", minutes=minutes) for minutes in range(5)]
    await save(database, *words)

    first = await search_words(user, WordFilter(), 2, FakeUnitOfWork(database))
    assert first.words == [words[4], words[3]]
    assert first.next_cursor == WordCursor(words[3].created_at, words[3].id)

    second = await search_words(user, WordFilter(), 2, FakeUnitOfWork(database), first.next_cursor)
    last = await search_words(user, WordFilter(), 2, FakeUnitOfWork(database), second.next_cursor)
    assert second.words == [words[2], words[1]]
    assert (last.words, last.next_cursor) == ([words[0]], None)


@pytest.mark.parametrize(("query", "found"), [("  ice   cream ", 1), ("   ", 2), (None, 2)])
async def test_search_normalizes_the_query(user: User, query: str | None, found: int) -> None:
    database = FakeDatabase()
    await save(database, make_word(user, "ice cream"), make_word(user, "Haus", minutes=1))

    page = await search_words(user, WordFilter(query=query), 10, FakeUnitOfWork(database))

    assert len(page.words) == found


@pytest.mark.parametrize(
    ("repetitions", "interval_days", "status"),
    [(0, 0, "new"), (1, 1, "learning"), (4, 20, "learning"), (5, 21, "mature")],
)
def test_word_status_follows_review_progress(
    repetitions: int, interval_days: int, status: str
) -> None:
    schedule = Schedule(due_at=NOW, interval_days=interval_days, repetitions=repetitions)

    assert word_status(schedule) == status


async def test_get_word_is_scoped_to_its_owner(user: User) -> None:
    database = FakeDatabase()
    word = make_word(user, "Haus")
    await save(database, word)

    assert await get_word(user, word.id, FakeUnitOfWork(database)) == word
    with pytest.raises(WordNotFoundError, match=str(word.id)):
        await get_word(make_user(), word.id, FakeUnitOfWork(database))


async def test_update_word_changes_only_sent_fields(user: User) -> None:
    database = FakeDatabase()
    word = replace(make_word(user, "Haus", "de"), schedule=Schedule(due_at=NOW, repetitions=3))
    await save(database, word)
    later = NOW + timedelta(days=1)

    updated = await update_word(
        user,
        word.id,
        WordChanges(translation=" здание ", context="  ", entry=None),
        FakeUnitOfWork(database),
        now=later,
    )

    assert (updated.text, updated.translation, updated.context, updated.entry) == (
        "Haus",
        "здание",
        None,
        None,
    )
    assert (updated.source_url, updated.schedule) == (word.source_url, word.schedule)
    assert (updated.created_at, updated.updated_at) == (word.created_at, later)
    assert database.words[word.id] == updated


async def test_update_word_normalizes_text_and_url(user: User) -> None:
    database = FakeDatabase()
    word = make_word(user, "ice")
    await save(database, word)
    entry = DictionaryEntry(headword="ice cream", lexemes=())

    updated = await update_word(
        user,
        word.id,
        WordChanges(text=" ice \n cream ", source_url=" ", entry=entry),
        FakeUnitOfWork(database),
    )

    assert (updated.text, updated.source_url, updated.entry) == ("ice cream", None, entry)


@pytest.mark.parametrize("changes", [WordChanges(text=" "), WordChanges(translation="\t")])
async def test_update_word_rejects_blank_values(user: User, changes: WordChanges) -> None:
    database = FakeDatabase()
    word = make_word(user, "Haus")
    await save(database, word)

    with pytest.raises(InvalidInputError):
        await update_word(user, word.id, changes, FakeUnitOfWork(database))
    assert database.words[word.id] == word


async def test_update_word_rejects_duplicates_and_unknown_words(user: User) -> None:
    database = FakeDatabase()
    haus, baum = make_word(user, "Haus", "de"), make_word(user, "Baum", "de")
    await save(database, haus, baum)

    with pytest.raises(WordAlreadyExistsError):
        await update_word(user, baum.id, WordChanges(text="haus"), FakeUnitOfWork(database))
    with pytest.raises(WordNotFoundError):
        await update_word(user, uuid4(), WordChanges(text="x"), FakeUnitOfWork(database))
    assert database.words[baum.id] == baum


async def test_delete_word_removes_it_once(user: User) -> None:
    database = FakeDatabase()
    word = make_word(user, "Haus")
    await save(database, word)

    with pytest.raises(WordNotFoundError):
        await delete_word(make_user(), word.id, FakeUnitOfWork(database))
    await delete_word(user, word.id, FakeUnitOfWork(database))

    assert database.words == {}
    with pytest.raises(WordNotFoundError):
        await delete_word(user, word.id, FakeUnitOfWork(database))


async def test_update_word_sets_user_fields_and_flags_entry_edits(user: User) -> None:
    database = FakeDatabase()
    word = replace(make_word(user, "Haus", "de"), entry_edited=False)
    await save(database, word)

    updated = await update_word(
        user,
        word.id,
        WordChanges(notes=" mnemonic ", tags=(" A1 ", "a1", ""), own_examples=(" x ", " ")),
        FakeUnitOfWork(database),
    )

    assert (updated.notes, updated.tags, updated.own_examples) == ("mnemonic", ("A1",), ("x",))
    assert updated.entry_edited is False
    edited = await update_word(
        user, word.id, WordChanges(entry=word.entry), FakeUnitOfWork(database)
    )
    assert edited.entry_edited is True
    kept = await update_word(user, word.id, WordChanges(notes=None), FakeUnitOfWork(database))
    assert (kept.entry_edited, kept.notes) == (True, None)
