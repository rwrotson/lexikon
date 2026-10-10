from dataclasses import dataclass
from typing import Protocol

from app.services.errors import InvalidInputError, ServiceError


@dataclass(frozen=True, slots=True)
class TranslationRequest:
    """Ask for a translation of a word, optionally with its sentence."""

    text: str
    source_language: str
    target_language: str
    context: str | None = None


class TranslationUnavailableError(ServiceError):
    """The translation provider failed or returned nothing usable."""


class TranslationProvider(Protocol):
    """Translate words with an external or local provider."""

    async def suggest(self, request: TranslationRequest) -> str:
        """Return a translation; raise `TranslationUnavailableError` on provider failure."""
        ...


async def suggest_translation(request: TranslationRequest, provider: TranslationProvider) -> str:
    """Suggest a translation the user can edit before saving the word."""
    text = " ".join(request.text.split())
    if not text:
        raise InvalidInputError("Text to translate must not be blank")
    context = request.context.strip() if request.context else None
    normalized = TranslationRequest(text, request.source_language, request.target_language, context)
    translation = (await provider.suggest(normalized)).strip()
    if not translation:
        raise TranslationUnavailableError("The translation provider returned an empty result")
    return translation
