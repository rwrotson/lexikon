import re
from dataclasses import dataclass, replace
from datetime import UTC, datetime, timedelta
from typing import Protocol
from uuid import UUID, uuid4

from app.services.accounts import User
from app.services.errors import InvalidInputError
from app.services.words import Schedule, Word, WordNotFoundError, WordsUnitOfWork

MIN_GRADE = 0
MAX_GRADE = 5
# SM-2 counts grades below 3 as forgotten.
PASSING_GRADE = 3
MIN_EASE = 1.3
# Intervals after the first and second successful reviews; later ones multiply by the ease.
FIXED_INTERVAL_DAYS = (1, 6)
EXERCISE_TYPE = re.compile(r"^[a-z][a-z_]{0,31}$")


@dataclass(frozen=True, slots=True)
class Review:
    """Record one graded exercise answer for a word."""

    id: UUID
    word_id: UUID
    reviewed_at: datetime
    exercise_type: str
    grade: int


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


class ReviewRepository(Protocol):
    """Store graded answers and select words for review within a unit of work."""

    async def add(self, review: Review) -> None:
        """Stage a review."""
        ...

    async def for_word(self, word_id: UUID) -> list[Review]:
        """Return a word's reviews, newest first."""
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


def next_schedule(schedule: Schedule, grade: int, now: datetime) -> Schedule:
    """Schedule the next review after an answer graded 0 to 5, following SuperMemo SM-2."""
    if not MIN_GRADE <= grade <= MAX_GRADE:
        raise InvalidInputError(f"Grade must be between {MIN_GRADE} and {MAX_GRADE}")
    ease = next_ease(schedule.ease, grade)
    if grade < PASSING_GRADE:
        repetitions, interval = 0, FIXED_INTERVAL_DAYS[0]
    else:
        repetitions = schedule.repetitions + 1
        if repetitions <= len(FIXED_INTERVAL_DAYS):
            interval = FIXED_INTERVAL_DAYS[repetitions - 1]
        else:
            interval = max(1, round(schedule.interval_days * schedule.ease))
    return Schedule(
        due_at=now + timedelta(days=interval),
        interval_days=interval,
        ease=round(ease, 4),
        repetitions=repetitions,
    )


async def record_review(
    user: User,
    word_id: UUID,
    answer: Answer,
    unit_of_work: ReviewsUnitOfWork,
    now: datetime | None = None,
) -> Word:
    """Store a graded answer and reschedule the word."""
    if not EXERCISE_TYPE.fullmatch(answer.exercise_type):
        raise InvalidInputError(f"Invalid exercise type: {answer.exercise_type!r}")
    now = now or datetime.now(UTC)
    async with unit_of_work:
        word = await unit_of_work.words.get(user.id, word_id, for_update=True)
        if word is None:
            raise WordNotFoundError(word_id)
        updated = replace(word, schedule=next_schedule(word.schedule, answer.grade, now))
        await unit_of_work.words.update(updated)
        review = Review(uuid4(), word.id, now, answer.exercise_type, answer.grade)
        await unit_of_work.reviews.add(review)
        await unit_of_work.commit()
    return updated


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
