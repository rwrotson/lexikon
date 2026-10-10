from dataclasses import replace
from datetime import UTC, datetime, timedelta
from uuid import uuid4

import pytest

from app.services.accounts import User
from app.services.errors import InvalidInputError
from app.services.reviews import (
    MIN_EASE,
    Answer,
    QueueCounts,
    QueueRequest,
    ReviewQueue,
    next_ease,
    next_schedule,
    record_review,
    review_history,
    review_queue,
)
from app.services.words import INITIAL_EASE, Schedule, Word, WordNotFoundError, word_status
from tests.contracts.unit_of_work import START, make_user, make_word
from tests.fakes import FakeDatabase, FakeUnitOfWork

NOW = datetime(2026, 3, 1, 9, tzinfo=UTC)
NEW = Schedule(due_at=START)


@pytest.fixture
def user() -> User:
    return make_user()


@pytest.mark.parametrize(
    ("grade", "ease"),
    [(5, 2.6), (4, 2.5), (3, 2.36), (2, 2.18), (1, 1.96), (0, 1.7)],
)
def test_ease_follows_the_sm2_formula(grade: int, ease: float) -> None:
    assert next_ease(INITIAL_EASE, grade) == pytest.approx(ease)


def test_ease_never_drops_below_the_minimum() -> None:
    assert next_ease(MIN_EASE, 0) == MIN_EASE


def test_successful_reviews_follow_one_six_then_ease() -> None:
    first = next_schedule(NEW, 4, NOW)
    second = next_schedule(first, 4, NOW)
    third = next_schedule(second, 4, NOW)
    fourth = next_schedule(third, 5, NOW)

    assert [s.interval_days for s in (first, second, third, fourth)] == [1, 6, 15, 38]
    assert [s.repetitions for s in (first, second, third, fourth)] == [1, 2, 3, 4]
    assert fourth.ease == pytest.approx(2.6)
    assert fourth.due_at == NOW + timedelta(days=38)
    assert word_status(fourth) == "mature"


def test_forgetting_restarts_repetitions_but_keeps_the_word_in_learning() -> None:
    learned = Schedule(due_at=NOW, interval_days=38, ease=2.6, repetitions=4)

    forgotten = next_schedule(learned, 1, NOW)

    assert (forgotten.repetitions, forgotten.interval_days) == (0, 1)
    assert forgotten.ease == pytest.approx(2.06)
    assert forgotten.due_at == NOW + timedelta(days=1)
    assert word_status(forgotten) == "learning"
    assert next_schedule(forgotten, 4, NOW).interval_days == 1


@pytest.mark.parametrize("grade", [-1, 6])
def test_grade_out_of_range_is_rejected(grade: int) -> None:
    with pytest.raises(InvalidInputError, match="between 0 and 5"):
        next_schedule(NEW, grade, NOW)


async def save(database: FakeDatabase, *words: Word) -> None:
    async with FakeUnitOfWork(database) as unit_of_work:
        for word in words:
            await unit_of_work.words.add(word)
        await unit_of_work.commit()


async def test_record_review_reschedules_and_logs_the_answer(user: User) -> None:
    database = FakeDatabase()
    word = make_word(user, "Haus")
    await save(database, word)

    updated = await record_review(
        user, word.id, Answer("flashcard", 4), FakeUnitOfWork(database), now=NOW
    )

    assert updated.schedule == next_schedule(word.schedule, 4, NOW)
    assert database.words[word.id] == updated
    [review] = database.reviews.values()
    assert (review.word_id, review.reviewed_at, review.exercise_type, review.grade) == (
        word.id,
        NOW,
        "flashcard",
        4,
    )
    history = await review_history(user, word.id, FakeUnitOfWork(database))
    assert history == [review]


@pytest.mark.parametrize("answer", [Answer("Flashcard", 4), Answer("", 4), Answer("x", 9)])
async def test_record_review_rejects_invalid_answers(user: User, answer: Answer) -> None:
    database = FakeDatabase()
    word = make_word(user, "Haus")
    await save(database, word)

    with pytest.raises(InvalidInputError):
        await record_review(user, word.id, answer, FakeUnitOfWork(database))
    assert (database.words[word.id], database.reviews) == (word, {})


async def test_reviews_of_missing_or_foreign_words_are_not_found(user: User) -> None:
    database = FakeDatabase()
    word = make_word(user, "Haus")
    await save(database, word)
    stranger = make_user()

    with pytest.raises(WordNotFoundError):
        await record_review(stranger, word.id, Answer("flashcard", 4), FakeUnitOfWork(database))
    with pytest.raises(WordNotFoundError):
        await review_history(stranger, word.id, FakeUnitOfWork(database))
    with pytest.raises(WordNotFoundError):
        await record_review(user, uuid4(), Answer("flashcard", 4), FakeUnitOfWork(database))


async def test_queue_puts_due_words_first_and_caps_new_ones(user: User) -> None:
    database = FakeDatabase()
    due_schedule = Schedule(due_at=NOW - timedelta(hours=1), interval_days=1, repetitions=1)
    due = [replace(make_word(user, f"due-{i}"), schedule=due_schedule) for i in range(2)]
    new = [make_word(user, f"new-{i}", minutes=i) for i in range(5)]
    await save(database, *due, *new)

    async def run(request: QueueRequest) -> ReviewQueue:
        return await review_queue(user, request, FakeUnitOfWork(database), now=NOW)

    session = await run(QueueRequest(limit=10, new_limit=3))
    assert session.words[:2] == sorted(due, key=lambda word: word.id)
    assert session.words[2:] == new[:3]
    assert session.counts == QueueCounts(due=2, new=5)

    only_due = await run(QueueRequest(limit=2, new_limit=3))
    assert len(only_due.words) == 2
    no_new = await run(QueueRequest(limit=10, new_limit=0))
    assert len(no_new.words) == 2
