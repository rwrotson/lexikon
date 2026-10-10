import pytest

from app.services.errors import InvalidInputError
from app.services.translation import (
    TranslationRequest,
    TranslationUnavailableError,
    suggest_translation,
)
from tests.fakes import FakeTranslator


async def test_suggestion_normalizes_request_and_result() -> None:
    translator = FakeTranslator("  дом \n")

    result = await suggest_translation(
        TranslationRequest("  das \n Haus ", "de", "ru", "  Das Haus ist alt. "), translator
    )

    assert result == "дом"
    assert translator.requests == [TranslationRequest("das Haus", "de", "ru", "Das Haus ist alt.")]


async def test_blank_context_is_dropped() -> None:
    translator = FakeTranslator()

    await suggest_translation(TranslationRequest("Haus", "de", "ru", ""), translator)

    assert translator.requests[0].context is None


async def test_blank_text_is_rejected() -> None:
    with pytest.raises(InvalidInputError):
        await suggest_translation(TranslationRequest(" ", "de", "ru"), FakeTranslator())


async def test_empty_translation_means_unavailable() -> None:
    with pytest.raises(TranslationUnavailableError):
        await suggest_translation(TranslationRequest("Haus", "de", "ru"), FakeTranslator("  "))
