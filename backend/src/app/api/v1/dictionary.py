from fastapi import APIRouter, Depends
from pydantic import BaseModel, Field

from app.api.dependencies.auth import require_lookup_access
from app.api.dependencies.lexikon import Dictionary
from app.api.errors import problem_responses
from app.api.v1.schemas import DictionaryEntry, LanguageCode
from app.services.dictionary import look_up_word

router = APIRouter(
    prefix="/dictionary",
    tags=["dictionary"],
    dependencies=[Depends(require_lookup_access)],
    responses=problem_responses(401, 403, 404, 502, 503),
)


class LookUpWord(BaseModel):
    """Validate a word to look up in a language's dictionary."""

    text: str = Field(min_length=1, max_length=200)
    language: LanguageCode
    native_language: LanguageCode | None = Field(
        default=None, description="Language of the example translations; none without it"
    )


@router.post("/lookup")
async def lookup(payload: LookUpWord, dictionary: Dictionary) -> DictionaryEntry:
    """Return a dictionary entry; 404 when the dictionary has none, 502 when it fails."""
    entry = await look_up_word(payload.text, payload.language, dictionary, payload.native_language)
    return DictionaryEntry.from_entry(entry)
