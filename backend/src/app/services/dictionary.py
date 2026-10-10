from dataclasses import dataclass
from typing import Protocol

from app.services.errors import InvalidInputError, NotFoundError, ServiceError


@dataclass(frozen=True, slots=True)
class Sense:
    """One meaning of a word with optional usage examples."""

    definition: str
    examples: tuple[str, ...] = ()


@dataclass(frozen=True, slots=True)
class Lexeme:
    """Meanings of a word as one part of speech."""

    part_of_speech: str
    senses: tuple[Sense, ...]


@dataclass(frozen=True, slots=True)
class DictionaryEntry:
    """Describe a word as a dictionary does: lemma, parts of speech, meanings, synonyms."""

    headword: str
    lexemes: tuple[Lexeme, ...]
    lemma: str | None = None
    form_of: str | None = None
    source_url: str | None = None
    synonyms: tuple[str, ...] = ()


class DictionaryUnavailableError(ServiceError):
    """The dictionary provider failed or returned nothing usable."""


class DictionaryProvider(Protocol):
    """Look words up in an external or local dictionary."""

    async def lookup(self, text: str, language: str) -> DictionaryEntry | None:
        """Return an entry, or None when the dictionary has none; raise on provider failure."""
        ...


async def look_up_word(text: str, language: str, provider: DictionaryProvider) -> DictionaryEntry:
    """Find a dictionary entry the user sees next to the suggested translation."""
    headword = " ".join(text.split())
    if not headword:
        raise InvalidInputError("Text to look up must not be blank")
    entry = await provider.lookup(headword, language)
    if entry is None:
        raise NotFoundError(f"No dictionary entry for “{headword}”")
    return entry
