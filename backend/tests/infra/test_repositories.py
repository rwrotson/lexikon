from types import SimpleNamespace
from unittest.mock import AsyncMock, MagicMock, create_autospec

import pytest
from sqlalchemy.exc import IntegrityError, OperationalError
from sqlalchemy.ext.asyncio import AsyncSession, AsyncSessionTransaction

from app.infra.storage.repositories import (
    USER_EMAIL_UNIQUE_CONSTRAINT,
    PostgresApiTokenRepository,
    PostgresReviewRepository,
    PostgresSessionRepository,
    PostgresUnitOfWork,
    PostgresUserRepository,
    PostgresWordRepository,
    entry_from_json,
    entry_to_json,
    filter_condition,
    like_pattern,
)
from app.infra.storage.tables import (
    WORD_TEXT_UNIQUE_INDEX,
    ApiTokenRow,
    ReviewRow,
    UserRow,
    WebSessionRow,
    WordRow,
)
from app.services.accounts import ApiToken, UserAlreadyExistsError, WebSession
from app.services.errors import UnavailableError
from app.services.reviews import QueueCounts, Review
from app.services.words import WordAlreadyExistsError, WordCursor, WordFilter, WordStatus
from tests.contracts.unit_of_work import START, make_user, make_word

# Behaviour against a real database is covered by tests/integration/test_unit_of_work.py.


class DriverError(Exception):
    """Carry PostgreSQL diagnostics like psycopg errors do."""

    def __init__(self, constraint_name: str) -> None:
        super().__init__(constraint_name)
        self.diag = SimpleNamespace(constraint_name=constraint_name)


def violation(constraint_name: str) -> IntegrityError:
    return IntegrityError("INSERT", {}, DriverError(constraint_name))


@pytest.fixture
def session() -> MagicMock:
    mock: MagicMock = create_autospec(AsyncSession, instance=True)
    return mock


def user_row() -> UserRow:
    user = make_user()
    return UserRow(
        id=user.id,
        email=user.email,
        native_language=user.native_language,
        created_at=user.created_at,
        show_dictionary_sources=user.preferences.show_dictionary_sources,
        theme=user.preferences.theme,
        show_review_context_before_answer=user.preferences.show_review_context_before_answer,
    )


async def test_user_add_flushes_new_row(session: MagicMock) -> None:
    user = make_user()

    await PostgresUserRepository(session).add(user)

    row = session.add.call_args.args[0]
    assert (row.id, row.email) == (user.id, user.email)
    session.flush.assert_awaited_once()


async def test_user_add_translates_taken_email(session: MagicMock) -> None:
    session.flush.side_effect = violation(USER_EMAIL_UNIQUE_CONSTRAINT)

    with pytest.raises(UserAlreadyExistsError):
        await PostgresUserRepository(session).add(make_user())


async def test_other_integrity_errors_propagate(session: MagicMock) -> None:
    session.flush.side_effect = violation("some_other_constraint")
    user = make_user()

    with pytest.raises(IntegrityError):
        await PostgresUserRepository(session).add(user)
    with pytest.raises(IntegrityError):
        await PostgresWordRepository(session).add(make_word(user, "word"))


async def test_user_queries_map_rows(session: MagicMock) -> None:
    row = user_row()
    session.scalar.return_value = row
    session.scalars.return_value = [row]
    users = PostgresUserRepository(session)

    found = await users.get_by_email(row.email)

    assert found is not None
    assert (found.id, found.email) == (row.id, row.email)
    assert await users.list_all() == [found]
    session.scalar.return_value = None
    assert await users.get_by_email("missing@example.test") is None


async def test_user_password_hash_is_read_and_written(session: MagicMock) -> None:
    users = PostgresUserRepository(session)
    session.scalar.return_value = "hash"

    assert await users.get_password_hash(make_user().id) == "hash"
    await users.set_password_hash(make_user().id, "new hash")
    session.execute.assert_awaited_once()


async def test_preference_update_returns_the_updated_user_or_none(session: MagicMock) -> None:
    row = user_row()
    row.theme = "dark"
    session.scalar.side_effect = [row, None]
    users = PostgresUserRepository(session)

    updated = await users.update_preferences(row.id, {"theme": "dark"})

    assert updated is not None
    assert updated.preferences.theme == "dark"
    assert await users.update_preferences(row.id, {"theme": "light"}) is None


async def test_session_repository_maps_owner_updates_and_deletes(session: MagicMock) -> None:
    owner = user_row()
    web_session = WebSession(
        id=make_user().id, user_id=owner.id, created_at=START, expires_at=START
    )
    sessions = PostgresSessionRepository(session)

    await sessions.add(web_session, "hash")
    stored = session.add.call_args.args[0]
    assert isinstance(stored, WebSessionRow)
    assert stored.token_hash == "hash"

    result = MagicMock()
    result.one_or_none.return_value = SimpleNamespace(WebSessionRow=stored, UserRow=owner)
    session.execute.return_value = result
    found = await sessions.find_owner("hash")
    assert found is not None
    assert (found.session, found.user.id) == (web_session, owner.id)

    result.one_or_none.return_value = None
    assert await sessions.find_owner("unknown") is None

    await sessions.mark_used(web_session.id, START)
    await sessions.delete("hash")
    assert session.execute.await_count == 4


async def test_token_repository_maps_owner_and_updates_last_use(session: MagicMock) -> None:
    owner = user_row()
    token = ApiToken(id=make_user().id, user_id=owner.id, name="macbook", created_at=START)
    tokens = PostgresApiTokenRepository(session)

    await tokens.add(token, "hash")
    stored = session.add.call_args.args[0]
    assert isinstance(stored, ApiTokenRow)
    assert (stored.token_hash, stored.name) == ("hash", "macbook")

    result = MagicMock()
    result.one_or_none.return_value = SimpleNamespace(ApiTokenRow=stored, UserRow=owner)
    session.execute.return_value = result
    found = await tokens.find_owner("hash")
    assert found is not None
    assert (found.token, found.user.id) == (token, owner.id)

    result.one_or_none.return_value = None
    assert await tokens.find_owner("unknown") is None

    await tokens.mark_used(token.id, START)
    assert session.execute.await_count == 3


async def test_word_repository_round_trips_rows(session: MagicMock) -> None:
    word = make_word(make_user(), "serendipity")
    words = PostgresWordRepository(session)

    await words.add(word)
    row = session.add.call_args.args[0]
    assert isinstance(row, WordRow)
    session.scalars.return_value = [row]
    session.scalar.return_value = row

    assert await words.search(word.user_id, WordFilter(), 5, None) == [word]
    after = WordCursor(word.created_at, word.id)
    assert await words.search(word.user_id, WordFilter(query="x"), 5, after) == [word]
    assert await words.get(word.user_id, word.id) == word
    session.scalar.return_value = None
    assert await words.get(word.user_id, word.id) is None


async def test_word_update_and_delete_execute_statements(session: MagicMock) -> None:
    word = make_word(make_user(), "Haus")
    words = PostgresWordRepository(session)

    await words.update(word)
    session.execute.assert_awaited_once()
    session.scalar.return_value = word.id
    assert await words.delete(word.user_id, word.id)
    session.scalar.return_value = None
    assert not await words.delete(word.user_id, word.id)


async def test_word_update_translates_duplicate(session: MagicMock) -> None:
    session.execute.side_effect = violation(WORD_TEXT_UNIQUE_INDEX)
    word = make_word(make_user(), "Haus")

    with pytest.raises(WordAlreadyExistsError):
        await PostgresWordRepository(session).update(word)
    session.execute.side_effect = violation("some_other_constraint")
    with pytest.raises(IntegrityError):
        await PostgresWordRepository(session).update(word)


def test_like_pattern_matches_wildcards_literally() -> None:
    assert like_pattern("100%_a\\b") == "%100\\%\\_a\\\\b%"


@pytest.mark.parametrize("status", ["new", "learning", "mature"])
def test_filter_condition_covers_every_field(status: WordStatus) -> None:
    condition = filter_condition(WordFilter(query="haus", language="de", status=status))

    sql = str(condition.compile(compile_kwargs={"literal_binds": True}))
    assert "lower(words.text) LIKE lower('%haus%')" in sql
    assert "words.language = 'de'" in sql
    assert "words.interval_days" in sql


async def test_word_add_translates_duplicate(session: MagicMock) -> None:
    session.flush.side_effect = violation(WORD_TEXT_UNIQUE_INDEX)

    with pytest.raises(WordAlreadyExistsError):
        await PostgresWordRepository(session).add(make_word(make_user(), "Haus"))


async def test_unit_of_work_commits_or_rolls_back(session: MagicMock) -> None:
    transaction = create_autospec(AsyncSessionTransaction, instance=True)
    transaction.is_active = True
    # AsyncSession.begin() returns an awaitable transaction.
    session.begin = AsyncMock(return_value=transaction)

    with pytest.raises(RuntimeError, match="not active"):
        await PostgresUnitOfWork(session).commit()

    async with PostgresUnitOfWork(session) as unit_of_work:
        await unit_of_work.commit()
    transaction.commit.assert_awaited_once()
    transaction.rollback.assert_awaited_once()


async def test_unit_of_work_reports_an_unreachable_database(session: MagicMock) -> None:
    transaction = create_autospec(AsyncSessionTransaction, instance=True)
    transaction.is_active = True
    lost = OperationalError("SELECT 1", {}, Exception("connection refused"))
    transaction.rollback.side_effect = lost
    session.begin = AsyncMock(return_value=transaction)

    with pytest.raises(UnavailableError, match="Database is unavailable") as caught:
        async with PostgresUnitOfWork(session):
            raise lost

    assert caught.value.__cause__ is lost


async def test_unit_of_work_keeps_statement_errors_when_rollback_fails(
    session: MagicMock,
) -> None:
    transaction = create_autospec(AsyncSessionTransaction, instance=True)
    transaction.is_active = True
    transaction.rollback.side_effect = OperationalError("ROLLBACK", {}, Exception("gone"))
    session.begin = AsyncMock(return_value=transaction)

    with pytest.raises(OperationalError, match="ROLLBACK"):
        async with PostgresUnitOfWork(session):
            raise ValueError("statement failed")


def test_entries_saved_before_synonyms_still_load() -> None:
    stored = {
        "headword": "Haus",
        "lexemes": [
            {"part_of_speech": "Noun", "senses": [{"definition": "house", "examples": []}]}
        ],
        "lemma": None,
        "form_of": None,
        "source_url": None,
    }

    entry = entry_from_json(stored)

    assert entry is not None
    assert entry.synonyms == ()
    saved = entry_to_json(entry)
    assert saved is not None
    assert saved["synonyms"] == ()


async def test_review_repository_maps_rows_and_queue_queries(session: MagicMock) -> None:
    word = make_word(make_user(), "Haus")
    review = Review(make_user().id, word.id, START, "flashcard", 4)
    reviews = PostgresReviewRepository(session)

    await reviews.add(review)
    stored = session.add.call_args.args[0]
    assert isinstance(stored, ReviewRow)
    session.scalars.return_value = [stored]
    assert await reviews.for_word(word.id) == [review]

    await PostgresWordRepository(session).add(word)
    session.scalars.return_value = [session.add.call_args.args[0]]
    assert await reviews.due(word.user_id, "en", START, 5) == [word]
    assert await reviews.new(word.user_id, None, 5) == [word]

    result = MagicMock()
    result.one.return_value = (2, 3)
    session.execute.return_value = result
    assert await reviews.counts(word.user_id, None, START) == QueueCounts(due=2, new=3)
