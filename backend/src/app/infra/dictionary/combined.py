import asyncio
import logging
from collections.abc import Awaitable, Callable
from dataclasses import replace
from typing import Protocol

import httpx2

from app.infra.dictionary.frequency import WORDFREQ_SOURCE
from app.infra.dictionary.tatoeba import TATOEBA_SOURCE
from app.services.dictionary import (
    DictionaryEntry,
    DictionaryProvider,
    Example,
    Frequency,
    Source,
)

logger = logging.getLogger(__name__)

# Failures that make a source skipped instead of failing the whole lookup.
SOURCE_ERRORS = (httpx2.HTTPError, ValueError, KeyError, TypeError, AttributeError, LookupError)


class EntrySource(Protocol):
    """A source of full entries, such as kaikki.org."""

    async def lookup(self, text: str, language: str) -> DictionaryEntry | None:
        """Return an entry or None; raise on failure."""
        ...

    async def close(self) -> None:
        """Release connections."""
        ...


class ExampleSource(Protocol):
    """A source of example sentences, such as Tatoeba."""

    async def examples(
        self, text: str, language: str, native_language: str | None
    ) -> tuple[Example, ...]:
        """Return sentences; raise on failure."""
        ...

    async def close(self) -> None:
        """Release connections."""
        ...


class FrequencySource(Protocol):
    """A source of word frequencies, such as wordfreq."""

    async def frequency(self, word: str, language: str) -> Frequency | None:
        """Return the frequency or None when unknown; raise on failure."""
        ...

    async def close(self) -> None:
        """Release resources."""
        ...


class ClosableProvider(DictionaryProvider, Protocol):
    """A dictionary provider that can be closed."""

    async def close(self) -> None:
        """Release connections."""
        ...


def add_source(sources: tuple[Source, ...], source: Source) -> tuple[Source, ...]:
    """Append a source unless an entry with the same name is already listed."""
    return sources if any(item.name == source.name for item in sources) else (*sources, source)


class EnrichedDictionaryProvider:
    """Prefer kaikki.org's entry, fall back to the base provider, add examples and frequency."""

    def __init__(
        self,
        base: ClosableProvider | None = None,
        kaikki: EntrySource | None = None,
        examples: ExampleSource | None = None,
        frequency: FrequencySource | None = None,
        enrich_relations: Callable[[DictionaryEntry, str], Awaitable[DictionaryEntry]]
        | None = None,
    ) -> None:
        self._base = base
        self._kaikki = kaikki
        self._examples = examples
        self._frequency = frequency
        self._enrich_relations = enrich_relations

    async def lookup(
        self, text: str, language: str, native_language: str | None = None
    ) -> DictionaryEntry | None:
        """Combine the sources; only a failing base provider with nothing else raises."""
        entry = await self._rich_entry(text, language)
        if entry is None and self._base is not None:
            entry = await self._base.lookup(text, language, native_language)
        elif entry is not None and self._enrich_relations is not None:
            entry = await self._enrich_relations(entry, language)
        if entry is None:
            return None
        sentences, frequency = await asyncio.gather(
            self._sentences(text, language, native_language),
            self._word_frequency(entry.lemma or entry.headword, language),
        )
        sources = entry.sources
        if sentences:
            entry = replace(entry, examples=sentences)
            sources = add_source(sources, TATOEBA_SOURCE)
        if frequency is not None:
            entry = replace(entry, frequency=frequency)
            sources = add_source(sources, WORDFREQ_SOURCE)
        return replace(entry, sources=sources)

    async def _rich_entry(self, text: str, language: str) -> DictionaryEntry | None:
        """The kaikki entry for the word, following an inflected form to its lemma."""
        if self._kaikki is None:
            return None
        try:
            entry = await self._kaikki.lookup(text, language)
            if entry is not None and entry.lemma:
                lemma_entry = await self._kaikki.lookup(entry.lemma, language)
                if lemma_entry is not None:
                    entry = replace(
                        lemma_entry,
                        headword=text,
                        lemma=entry.lemma,
                        form_of=entry.form_of,
                        pronunciations=entry.pronunciations or lemma_entry.pronunciations,
                    )
        except SOURCE_ERRORS as exc:
            logger.warning("kaikki.org is unavailable: %s", type(exc).__name__)
            return None
        return entry

    async def _sentences(
        self, text: str, language: str, native_language: str | None
    ) -> tuple[Example, ...]:
        if self._examples is None:
            return ()
        try:
            return await self._examples.examples(text, language, native_language)
        except SOURCE_ERRORS as exc:
            logger.warning("Tatoeba is unavailable: %s", type(exc).__name__)
            return ()

    async def _word_frequency(self, word: str, language: str) -> Frequency | None:
        if self._frequency is None:
            return None
        try:
            return await self._frequency.frequency(word, language)
        except SOURCE_ERRORS as exc:
            logger.warning("Word frequency is unavailable: %s", type(exc).__name__)
            return None

    async def close(self) -> None:
        """Close every source."""
        for source in (self._base, self._kaikki, self._examples, self._frequency):
            if source is not None:
                await source.close()
