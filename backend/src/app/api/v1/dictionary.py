from fastapi import APIRouter
from pydantic import BaseModel, Field

from app.api.dependencies.auth import ApiClient
from app.api.dependencies.lexikon import Dictionary
from app.api.errors import problem_responses
from app.api.v1.schemas import DictionaryEntry, LanguageCode
from app.services.dictionary import look_up_word

router = APIRouter(
    prefix="/dictionary", tags=["dictionary"], responses=problem_responses(401, 404, 502, 503)
)


class LookUpWord(BaseModel):
    """Validate a word to look up in a language's dictionary."""

    text: str = Field(min_length=1, max_length=200)
    language: LanguageCode


@router.post("/lookup")
async def lookup(
    payload: LookUpWord, _client: ApiClient, dictionary: Dictionary
) -> DictionaryEntry:
    """Return a dictionary entry; 404 when the dictionary has none, 502 when it fails."""
    entry = await look_up_word(payload.text, payload.language, dictionary)
    return DictionaryEntry.from_entry(entry)
