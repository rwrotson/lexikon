from dataclasses import replace
from datetime import UTC, datetime, timedelta
from uuid import uuid4

import pytest

from app.services.accounts import User
from app.services.errors import ConflictError, InvalidInputError
from app.services.reviews import (
    MAX_INTERVAL_DAYS,
    MIN_EASE,
    Answer,
    NextIntervals,
    QueueCounts,
    QueueRequest,
    Review,
    ReviewNotFoundError,
    ReviewQueue,
    TagCount,
    dictionary_overview,
    is_difficult,
    next_ease,
    next_intervals,
    next_schedule,
    record_review,
    review_history,
    review_queue,
    undo_review,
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


@pytest.mark.parametrize(
    ("schedule", "expected"),
    [
        (NEW, NextIntervals(again=1, hard=1, good=1, easy=3)),
        (Schedule(NOW, 1, 2.5, 1), NextIntervals(again=1, hard=3, good=6, easy=8)),
        (Schedule(NOW, 6, 2.5, 2), NextIntervals(again=1, hard=7, good=15, easy=20)),
        (Schedule(NOW, 15, 2.36, 3), NextIntervals(again=1, hard=18, good=35, easy=46)),
        # Rounding alone would give equal intervals here.
        (Schedule(NOW, 1, 1.3, 2), NextIntervals(again=1, hard=1, good=2, easy=3)),
        (Schedule(NOW, 2, 1.3, 2), NextIntervals(again=1, hard=2, good=3, easy=4)),
        (
            Schedule(NOW, MAX_INTERVAL_DAYS, 2.5, 9),
            NextIntervals(1, MAX_INTERVAL_DAYS, MAX_INTERVAL_DAYS, MAX_INTERVAL_DAYS),
        ),
    ],
)
def test_each_answer_has_its_own_interval(schedule: Schedule, expected: NextIntervals) -> None:
    assert next_intervals(schedule) == expected
    for grade, interval in ((0, expected.again), (2, expected.again), (3, expected.hard)):
        assert next_schedule(schedule, grade, NOW).interval_days == interval


def test_later_intervals_are_strictly_ordered_and_never_shrink() -> None:
    for interval in range(1, 400):
        for ease in (1.3, 1.36, 1.7, 2.5, 3.1):
            result = next_intervals(Schedule(NOW, interval, ease, 2))
            assert interval <= result.hard < result.good < result.easy


@pytest.mark.parametrize(
    ("grades", "difficult"),
    [
        ([], False),
        ([1], False),
        ([1, 0], True),
        ([4, 4, 2, 4, 4, 1], True),
        ([4, 4, 2, 4, 4, 4, 1], False),
        ([3, 3, 3], False),
    ],
)
def test_difficult_words_were_forgotten_twice_in_six_reviews(
    grades: list[int], difficult: bool
) -> None:
    assert is_difficult(grades) is difficult


def test_successful_reviews_follow_one_six_then_ease() -> None:
    first = next_schedule(NEW, 4, NOW)
    second = next_schedule(first, 4, NOW)
    third = next_schedule(second, 4, NOW)
    fourth = next_schedule(third, 5, NOW)

    assert [s.interval_days for s in (first, second, third, fourth)] == [1, 6, 15, 49]
    assert [s.repetitions for s in (first, second, third, fourth)] == [1, 2, 3, 4]
    assert fourth.ease == pytest.approx(2.6)
    assert fourth.due_at == NOW + timedelta(days=49)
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

    recorded = await record_review(
        user, word.id, Answer("flashcard", 4), FakeUnitOfWork(database), now=NOW
    )

    updated = recorded.word
    assert updated.schedule == next_schedule(word.schedule, 4, NOW)
    assert database.words[word.id] == updated
    [review] = database.reviews.values()
    assert review == recorded.review
    assert (review.interval_days, review.previous) == (1, word.schedule)
    assert (review.word_id, review.reviewed_at, review.exercise_type, review.grade) == (
        word.id,
        NOW,
        "flashcard",
        4,
    )
    history = await review_history(user, word.id, FakeUnitOfWork(database))
    assert history == [review]


async def test_undo_restores_the_exact_schedule_answer_by_answer(user: User) -> None:
    database = FakeDatabase()
    schedule = Schedule(NOW + timedelta(microseconds=7), 9, 2.3456, 4)
    word = replace(make_word(user, "Haus"), schedule=schedule)
    await save(database, word)
    answer = Answer("typing", 1)
    first = await record_review(user, word.id, answer, FakeUnitOfWork(database), now=NOW)
    second = await record_review(
        user, word.id, answer, FakeUnitOfWork(database), now=NOW + timedelta(days=1)
    )

    with pytest.raises(ConflictError, match="latest"):
        await undo_review(user, word.id, first.review.id, FakeUnitOfWork(database))
    assert database.words[word.id] == second.word

    undone = await undo_review(user, word.id, second.review.id, FakeUnitOfWork(database))
    assert undone == first.word
    assert await undo_review(user, word.id, first.review.id, FakeUnitOfWork(database)) == word
    assert (database.words[word.id], database.reviews) == (word, {})


async def test_undo_needs_an_own_word_its_review_and_a_snapshot(user: User) -> None:
    database = FakeDatabase()
    word, other = make_word(user, "Haus"), make_word(user, "Baum")
    await save(database, word, other)
    old = Review(uuid4(), word.id, NOW, "flashcard", 4)
    database.reviews[old.id] = old

    with pytest.raises(ConflictError, match="without the schedule"):
        await undo_review(user, word.id, old.id, FakeUnitOfWork(database))
    with pytest.raises(ReviewNotFoundError):
        await undo_review(user, other.id, old.id, FakeUnitOfWork(database))
    with pytest.raises(WordNotFoundError):
        await undo_review(make_user(), word.id, old.id, FakeUnitOfWork(database))
    assert database.reviews == {old.id: old}


async def test_overview_orders_languages_and_tags_by_size(user: User) -> None:
    database = FakeDatabase()
    await save(
        database,
        replace(make_word(user, "Haus", "de"), tags=("home",)),
        replace(make_word(user, "house", "en"), tags=("b1", "home")),
        replace(make_word(user, "tree", "en"), tags=()),
    )

    overview = await dictionary_overview(user, FakeUnitOfWork(database), now=NOW)

    assert [(item.language, item.total) for item in overview.languages] == [("en", 2), ("de", 1)]
    assert overview.tags == [TagCount("home", 2), TagCount("b1", 1)]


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
