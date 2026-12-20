from fastapi import APIRouter, Depends
from pydantic import BaseModel, Field

from app.api.dependencies.auth import require_lookup_access
from app.api.dependencies.lexikon import Translator
from app.api.errors import problem_responses
from app.api.v1.schemas import LanguageCode
from app.services.translation import TranslationRequest, suggest_translation

router = APIRouter(
    prefix="/translations",
    tags=["translations"],
    dependencies=[Depends(require_lookup_access)],
    responses=problem_responses(401, 403, 502, 503),
)


class SuggestTranslation(BaseModel):
    """Validate a word to translate and its optional sentence."""

    text: str = Field(min_length=1, max_length=200)
    source_language: LanguageCode
    target_language: LanguageCode
    context: str | None = Field(default=None, max_length=2000)


class TranslationSuggestion(BaseModel):
    """Return a translation the user can edit before saving."""

    translation: str


@router.post("/suggest")
async def suggest(payload: SuggestTranslation, translator: Translator) -> TranslationSuggestion:
    """Suggest a translation; 502 when the provider fails."""
    request = TranslationRequest(**payload.model_dump())
    return TranslationSuggestion(translation=await suggest_translation(request, translator))
