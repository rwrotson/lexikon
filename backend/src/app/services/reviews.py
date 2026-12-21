import re
from collections.abc import Sequence
from dataclasses import dataclass, replace
from datetime import UTC, datetime, timedelta
from typing import Protocol
from uuid import UUID, uuid4

from app.services.accounts import User
from app.services.errors import ConflictError, InvalidInputError, NotFoundError
from app.services.words import Schedule, Word, WordNotFoundError, WordsUnitOfWork

MIN_GRADE = 0
MAX_GRADE = 5
# SM-2 counts grades below 3 as forgotten.
PASSING_GRADE = 3
MIN_EASE = 1.3
FORGOTTEN_INTERVAL_DAYS = 1
# Intervals for hard, good and easy after the first and second successful reviews.
FIXED_INTERVAL_DAYS = ((1, 1, 3), (3, 6, 8))
HARD_FACTOR = 1.2
EASY_FACTOR = 1.3
# Keeps due dates representable; the order of the grades no longer matters a century ahead.
MAX_INTERVAL_DAYS = 36_500
# A word is difficult while it was forgotten at least twice in its last six reviews.
DIFFICULT_WINDOW = 6
DIFFICULT_MISSES = 2
EXERCISE_TYPE = re.compile(r"^[a-z][a-z_]{0,31}$")


@dataclass(frozen=True, slots=True)
class Review:
    """Record one graded exercise answer for a word.

    `interval_days` is the interval it assigned and `previous` the schedule it replaced; reviews
    stored before these were recorded have neither and cannot be undone.
    """

    id: UUID
    word_id: UUID
    reviewed_at: datetime
    exercise_type: str
    grade: int
    interval_days: int | None = None
    previous: Schedule | None = None


@dataclass(frozen=True, slots=True)
class RecordedReview:
    """Return a stored review together with the rescheduled word."""

    word: Word
    review: Review


@dataclass(frozen=True, slots=True)
class NextIntervals:
    """Hold the interval in days each answer would assign to a word."""

    again: int
    hard: int
    good: int
    easy: int


@dataclass(frozen=True, slots=True)
class Answer:
    """Grade an exercise answer from 0 (forgotten) to 5 (perfect recall)."""

    exercise_type: str
    grade: int


@dataclass(frozen=True, slots=True)
class QueueRequest:
    """Ask for up to `limit` words: due ones first, then at most `new_limit` new ones."""

    language: str | None = None
    limit: int = 20
    new_limit: int = 10


@dataclass(frozen=True, slots=True)
class QueueCounts:
    """Count the words waiting for review: due repetitions and never-reviewed words."""

    due: int
    new: int


@dataclass(frozen=True, slots=True)
class ReviewQueue:
    """Return the words to review now, due words first, and the totals behind them."""

    words: list[Word]
    counts: QueueCounts


@dataclass(frozen=True, slots=True)
class LanguageOverview:
    """Count a language's words by learning stage and by review date."""

    language: str
    total: int
    due: int
    new: int
    learning: int
    mature: int
    due_next_day: int


@dataclass(frozen=True, slots=True)
class TagCount:
    """Count the words with a tag, ignoring its case."""

    tag: str
    count: int


@dataclass(frozen=True, slots=True)
class DictionaryOverview:
    """Summarize a user's dictionary by language and tag."""

    languages: list[LanguageOverview]
    tags: list[TagCount]
    difficult: int


class ReviewNotFoundError(NotFoundError):
    """Identify a review the word does not have."""

    def __init__(self, review_id: UUID) -> None:
        self.review_id = review_id
        super().__init__(f"Review {review_id} was not found")


class ReviewRepository(Protocol):
    """Store graded answers and select words for review within a unit of work."""

    async def add(self, review: Review) -> None:
        """Stage a review."""
        ...

    async def for_word(self, word_id: UUID) -> list[Review]:
        """Return a word's reviews, newest first."""
        ...

    async def delete(self, review_id: UUID) -> None:
        """Delete a review."""
        ...

    async def due(
        self, user_id: UUID, language: str | None, now: datetime, limit: int
    ) -> list[Word]:
        """Return reviewed words due by `now`, most overdue first."""
        ...

    async def new(self, user_id: UUID, language: str | None, limit: int) -> list[Word]:
        """Return never-reviewed words, oldest first."""
        ...

    async def counts(self, user_id: UUID, language: str | None, now: datetime) -> QueueCounts:
        """Count due and never-reviewed words."""
        ...

    async def overview(self, user_id: UUID, now: datetime) -> DictionaryOverview:
        """Count words by language and tag, in any order, and the difficult ones."""
        ...


class ReviewsUnitOfWork(WordsUnitOfWork, Protocol):
    """Expose words and their reviews bound to one transaction."""

    @property
    def reviews(self) -> ReviewRepository:
        """Reviews in this transaction."""
        ...


def next_ease(ease: float, grade: int) -> float:
    """Adjust the ease factor with the SM-2 formula, never below 1.3."""
    miss = MAX_GRADE - grade
    return max(MIN_EASE, ease + 0.1 - miss * (0.08 + miss * 0.02))


def success_intervals(schedule: Schedule) -> tuple[int, int, int]:
    """Return the intervals after a hard, good and easy answer, multiplied by the current ease."""
    if schedule.repetitions < len(FIXED_INTERVAL_DAYS):
        return FIXED_INTERVAL_DAYS[schedule.repetitions]
    current = schedule.interval_days
    hard = max(current, round(current * HARD_FACTOR))
    good = max(hard + 1, round(current * schedule.ease))
    easy = max(good + 1, round(current * schedule.ease * EASY_FACTOR))
    return hard, good, easy


def next_schedule(schedule: Schedule, grade: int, now: datetime) -> Schedule:
    """Schedule the next review after an answer graded 0 to 5, following SuperMemo SM-2."""
    if not MIN_GRADE <= grade <= MAX_GRADE:
        raise InvalidInputError(f"Grade must be between {MIN_GRADE} and {MAX_GRADE}")
    ease = next_ease(schedule.ease, grade)
    if grade < PASSING_GRADE:
        repetitions, interval = 0, FORGOTTEN_INTERVAL_DAYS
    else:
        repetitions = schedule.repetitions + 1
        interval = min(success_intervals(schedule)[grade - PASSING_GRADE], MAX_INTERVAL_DAYS)
    return Schedule(
        due_at=now + timedelta(days=interval),
        interval_days=interval,
        ease=round(ease, 4),
        repetitions=repetitions,
    )


def next_intervals(schedule: Schedule) -> NextIntervals:
    """Preview the interval each answer would assign."""

    def interval(grade: int) -> int:
        return next_schedule(schedule, grade, schedule.due_at).interval_days

    return NextIntervals(again=interval(1), hard=interval(3), good=interval(4), easy=interval(5))


def is_difficult(grades: Sequence[int]) -> bool:
    """Tell whether a word with these grades, newest first, keeps being forgotten."""
    misses = sum(grade < PASSING_GRADE for grade in grades[:DIFFICULT_WINDOW])
    return misses >= DIFFICULT_MISSES


async def record_review(
    user: User,
    word_id: UUID,
    answer: Answer,
    unit_of_work: ReviewsUnitOfWork,
    now: datetime | None = None,
) -> RecordedReview:
    """Store a graded answer with the schedule it replaces and reschedule the word."""
    if not EXERCISE_TYPE.fullmatch(answer.exercise_type):
        raise InvalidInputError(f"Invalid exercise type: {answer.exercise_type!r}")
    async with unit_of_work:
        word = await unit_of_work.words.get(user.id, word_id, for_update=True)
        if word is None:
            raise WordNotFoundError(word_id)
        # Taken under the row lock, so concurrent answers are ordered as they were applied.
        now = now or datetime.now(UTC)
        updated = replace(word, schedule=next_schedule(word.schedule, answer.grade, now))
        await unit_of_work.words.update(updated)
        review = Review(
            id=uuid4(),
            word_id=word.id,
            reviewed_at=now,
            exercise_type=answer.exercise_type,
            grade=answer.grade,
            interval_days=updated.schedule.interval_days,
            previous=word.schedule,
        )
        await unit_of_work.reviews.add(review)
        await unit_of_work.commit()
    return RecordedReview(updated, review)


async def undo_review(
    user: User, word_id: UUID, review_id: UUID, unit_of_work: ReviewsUnitOfWork
) -> Word:
    """Delete a word's latest review and restore the schedule it replaced."""
    async with unit_of_work:
        word = await unit_of_work.words.get(user.id, word_id, for_update=True)
        if word is None:
            raise WordNotFoundError(word_id)
        reviews = await unit_of_work.reviews.for_word(word_id)
        review = next((item for item in reviews if item.id == review_id), None)
        if review is None:
            raise ReviewNotFoundError(review_id)
        if review != reviews[0]:
            raise ConflictError("Only the latest review of a word can be undone")
        if review.previous is None:
            raise ConflictError("This review was recorded without the schedule it replaced")
        restored = replace(word, schedule=review.previous)
        await unit_of_work.words.update(restored)
        await unit_of_work.reviews.delete(review_id)
        await unit_of_work.commit()
    return restored


async def review_history(
    user: User, word_id: UUID, unit_of_work: ReviewsUnitOfWork
) -> list[Review]:
    """Return the reviews of one of the user's words, newest first."""
    async with unit_of_work:
        if await unit_of_work.words.get(user.id, word_id) is None:
            raise WordNotFoundError(word_id)
        return await unit_of_work.reviews.for_word(word_id)


async def review_queue(
    user: User,
    request: QueueRequest,
    unit_of_work: ReviewsUnitOfWork,
    now: datetime | None = None,
) -> ReviewQueue:
    """Return due words, then fill the rest of the limit with new words."""
    now = now or datetime.now(UTC)
    async with unit_of_work:
        reviews = unit_of_work.reviews
        due = await reviews.due(user.id, request.language, now, request.limit)
        room = min(request.new_limit, request.limit - len(due))
        new = await reviews.new(user.id, request.language, room) if room > 0 else []
        counts = await reviews.counts(user.id, request.language, now)
    return ReviewQueue([*due, *new], counts)


async def dictionary_overview(
    user: User, unit_of_work: ReviewsUnitOfWork, now: datetime | None = None
) -> DictionaryOverview:
    """Summarize the user's dictionary, largest languages and most used tags first."""
    async with unit_of_work:
        overview = await unit_of_work.reviews.overview(user.id, now or datetime.now(UTC))
    return replace(
        overview,
        languages=sorted(overview.languages, key=lambda item: (-item.total, item.language)),
        tags=sorted(overview.tags, key=lambda item: (-item.count, item.tag.casefold())),
    )
