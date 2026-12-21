from typing import Annotated
from uuid import UUID

from fastapi import APIRouter, Query, Response
from pydantic import BaseModel, Field

from app.api.dependencies.auth import CurrentUser
from app.api.dependencies.lexikon import UnitOfWork
from app.api.errors import problem_responses
from app.api.v1.schemas import LanguageCode, Timestamp
from app.api.v1.words import WordResponse, to_response
from app.services.reviews import (
    MAX_GRADE,
    MIN_GRADE,
    Answer,
    QueueRequest,
    Review,
    record_review,
    review_history,
    review_queue,
    undo_review,
)

REVIEW_ID_HEADER = "X-Review-Id"

router = APIRouter(tags=["reviews"], responses=problem_responses(401))


class QueueQuery(BaseModel):
    """Choose the language and size of a review session."""

    language: LanguageCode | None = None
    limit: int = Field(default=20, ge=1, le=100, description="Words in the session")
    new_limit: int = Field(default=10, ge=0, le=100, description="Never-reviewed words at most")


class QueueResponse(BaseModel):
    """Return the session's words, due ones first, and the totals waiting."""

    words: list[WordResponse]
    due: int = Field(description="Reviewed words due now")
    new: int = Field(description="Words never reviewed")


class CreateReview(BaseModel):
    """Grade an answer: 0 to 2 forgotten, 3 hard, 4 good, 5 easy."""

    exercise_type: str = Field(pattern=r"^[a-z][a-z_]{0,31}$", examples=["flashcard"])
    grade: int = Field(ge=MIN_GRADE, le=MAX_GRADE)


class ReviewResponse(BaseModel):
    """Represent one graded answer."""

    id: UUID
    reviewed_at: Timestamp
    exercise_type: str
    grade: int
    interval_days: int | None = Field(
        description="Days until the next review it assigned; null for older reviews"
    )


def to_review_response(review: Review) -> ReviewResponse:
    """Map a service review to its HTTP response."""
    return ReviewResponse(
        id=review.id,
        reviewed_at=review.reviewed_at,
        exercise_type=review.exercise_type,
        grade=review.grade,
        interval_days=review.interval_days,
    )


@router.get("/reviews/queue")
async def queue(
    query: Annotated[QueueQuery, Query()], user: CurrentUser, unit_of_work: UnitOfWork
) -> QueueResponse:
    """Return words to review now: due words first, then new ones up to `new_limit`."""
    request = QueueRequest(language=query.language, limit=query.limit, new_limit=query.new_limit)
    result = await review_queue(user, request, unit_of_work)
    return QueueResponse(
        words=[to_response(word) for word in result.words],
        due=result.counts.due,
        new=result.counts.new,
    )


@router.post("/words/{word_id}/reviews", status_code=201, responses=problem_responses(404))
async def create(
    word_id: UUID,
    payload: CreateReview,
    user: CurrentUser,
    unit_of_work: UnitOfWork,
    response: Response,
) -> WordResponse:
    """Record a graded answer and return the word with its next review date.

    `X-Review-Id` holds the id to undo the answer with.
    """
    answer = Answer(exercise_type=payload.exercise_type, grade=payload.grade)
    recorded = await record_review(user, word_id, answer, unit_of_work)
    response.headers[REVIEW_ID_HEADER] = str(recorded.review.id)
    return to_response(recorded.word)


@router.delete("/words/{word_id}/reviews/{review_id}", responses=problem_responses(404, 409))
async def undo(
    word_id: UUID, review_id: UUID, user: CurrentUser, unit_of_work: UnitOfWork
) -> WordResponse:
    """Delete the word's latest answer and restore its schedule; 409 when it cannot be undone."""
    return to_response(await undo_review(user, word_id, review_id, unit_of_work))


@router.get("/words/{word_id}/reviews", responses=problem_responses(404))
async def history(
    word_id: UUID, user: CurrentUser, unit_of_work: UnitOfWork
) -> list[ReviewResponse]:
    """Return a word's graded answers, newest first."""
    reviews = await review_history(user, word_id, unit_of_work)
    return [to_review_response(review) for review in reviews]
