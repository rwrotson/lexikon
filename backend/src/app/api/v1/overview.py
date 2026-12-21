from fastapi import APIRouter
from pydantic import BaseModel, Field

from app.api.dependencies.auth import CurrentUser
from app.api.dependencies.lexikon import UnitOfWork
from app.api.errors import problem_responses
from app.services.reviews import dictionary_overview

router = APIRouter(prefix="/overview", tags=["overview"], responses=problem_responses(401))


class LanguageOverviewResponse(BaseModel):
    """Count the words of one language by learning stage and due date."""

    language: str
    total: int
    due: int = Field(description="Reviewed words due now")
    new: int = Field(description="Words never reviewed")
    learning: int
    mature: int
    due_next_day: int = Field(
        description="Reviewed words becoming due within 24 hours, without those due now"
    )


class TagCountResponse(BaseModel):
    """Count the words with one tag, ignoring its case."""

    tag: str
    count: int


class OverviewResponse(BaseModel):
    """Summarize the user's dictionary."""

    languages: list[LanguageOverviewResponse] = Field(description="Largest first")
    tags: list[TagCountResponse] = Field(description="Most used first")
    difficult: int = Field(
        description="Words forgotten at least twice in their last six reviews",
    )


@router.get("")
async def read(user: CurrentUser, unit_of_work: UnitOfWork) -> OverviewResponse:
    """Return word counts by language and tag and the number of difficult words."""
    overview = await dictionary_overview(user, unit_of_work)
    return OverviewResponse(
        languages=[
            LanguageOverviewResponse(
                language=item.language,
                total=item.total,
                due=item.due,
                new=item.new,
                learning=item.learning,
                mature=item.mature,
                due_next_day=item.due_next_day,
            )
            for item in overview.languages
        ],
        tags=[TagCountResponse(tag=item.tag, count=item.count) for item in overview.tags],
        difficult=overview.difficult,
    )
