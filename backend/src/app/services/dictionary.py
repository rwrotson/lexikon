from collections.abc import Iterable
from dataclasses import dataclass, fields, replace
from typing import Any, Protocol

from app.services.errors import InvalidInputError, NotFoundError, ServiceError


@dataclass(frozen=True, slots=True)
class Example:
    """A sentence using the word, with its translation when a source provides one."""

    text: str
    translation: str | None = None
    source: str | None = None


@dataclass(frozen=True, slots=True)
class Sense:
    """One meaning of a word with optional usage examples."""

    definition: str
    examples: tuple[str, ...] = ()
    labels: tuple[str, ...] = ()
    synonyms: tuple[str, ...] = ()
    antonyms: tuple[str, ...] = ()
    translated_examples: tuple[Example, ...] = ()


@dataclass(frozen=True, slots=True)
class Lexeme:
    """Meanings of a word as one part of speech."""

    part_of_speech: str
    senses: tuple[Sense, ...]


@dataclass(frozen=True, slots=True)
class Pronunciation:
    """How a word is pronounced: IPA, the region it belongs to and a recording."""

    ipa: str | None = None
    region: str | None = None
    audio_url: str | None = None


@dataclass(frozen=True, slots=True)
class Form:
    """An inflected form with its grammatical tags, such as plural or genitive."""

    form: str
    tags: tuple[str, ...] = ()


@dataclass(frozen=True, slots=True)
class Grammar:
    """Grammatical gender and inflected forms of a word."""

    gender: str | None = None
    forms: tuple[Form, ...] = ()


@dataclass(frozen=True, slots=True)
class Frequency:
    """How common a word is: a Zipf value (about 1 to 8) and a readable band."""

    source: str
    band: str | None = None
    zipf: float | None = None


@dataclass(frozen=True, slots=True)
class Source:
    """Where a part of an entry comes from and under which license it may be reused."""

    name: str
    url: str | None = None
    license: str | None = None


@dataclass(frozen=True, slots=True)
class DictionaryEntry:
    """Describe a word as a dictionary does: lemma, parts of speech, meanings, synonyms."""

    headword: str
    lexemes: tuple[Lexeme, ...]
    lemma: str | None = None
    form_of: str | None = None
    source_url: str | None = None
    synonyms: tuple[str, ...] = ()
    antonyms: tuple[str, ...] = ()
    derived: tuple[str, ...] = ()
    collocations: tuple[str, ...] = ()
    related: tuple[str, ...] = ()
    pronunciations: tuple[Pronunciation, ...] = ()
    etymology: str | None = None
    grammar: Grammar | None = None
    examples: tuple[Example, ...] = ()
    frequency: Frequency | None = None
    sources: tuple[Source, ...] = ()
    # Meanings in the word's own language; filled from an offline import.
    monolingual_lexemes: tuple[Lexeme, ...] = ()


class DictionaryUnavailableError(ServiceError):
    """The dictionary provider failed or returned nothing usable."""


class DictionaryProvider(Protocol):
    """Look words up in an external or local dictionary."""

    async def lookup(
        self, text: str, language: str, native_language: str | None = None
    ) -> DictionaryEntry | None:
        """Return an entry, or None when the dictionary has none; raise on provider failure.

        The native language selects the translations of example sentences.
        """
        ...


async def look_up_word(
    text: str, language: str, provider: DictionaryProvider, native_language: str | None = None
) -> DictionaryEntry:
    """Find a dictionary entry the user sees next to the suggested translation."""
    headword = " ".join(text.split())
    if not headword:
        raise InvalidInputError("Text to look up must not be blank")
    entry = await provider.lookup(headword, language, native_language)
    if entry is None:
        raise NotFoundError(f"No dictionary entry for “{headword}”")
    return entry


def _strings(value: Iterable[str] | None) -> tuple[str, ...]:
    return tuple(value or ())


def _example(data: dict[str, Any]) -> Example:
    return Example(data["text"], data.get("translation"), data.get("source"))


def _lexeme(data: dict[str, Any]) -> Lexeme:
    senses = tuple(
        Sense(
            sense["definition"],
            _strings(sense.get("examples")),
            _strings(sense.get("labels")),
            _strings(sense.get("synonyms")),
            _strings(sense.get("antonyms")),
            tuple(_example(item) for item in sense.get("translated_examples") or ()),
        )
        for sense in data["senses"]
    )
    return Lexeme(data["part_of_speech"], senses)


def entry_from_data(data: dict[str, Any]) -> DictionaryEntry:
    """Build an entry from its dict form; fields missing in older data become empty."""
    grammar = data.get("grammar")
    frequency = data.get("frequency")
    return DictionaryEntry(
        headword=data["headword"],
        lexemes=tuple(_lexeme(lexeme) for lexeme in data["lexemes"]),
        lemma=data.get("lemma"),
        form_of=data.get("form_of"),
        source_url=data.get("source_url"),
        synonyms=_strings(data.get("synonyms")),
        antonyms=_strings(data.get("antonyms")),
        derived=_strings(data.get("derived")),
        collocations=_strings(data.get("collocations")),
        related=_strings(data.get("related")),
        pronunciations=tuple(
            Pronunciation(item.get("ipa"), item.get("region"), item.get("audio_url"))
            for item in data.get("pronunciations") or ()
        ),
        etymology=data.get("etymology"),
        grammar=(
            Grammar(
                grammar.get("gender"),
                tuple(
                    Form(item["form"], _strings(item.get("tags")))
                    for item in grammar.get("forms") or ()
                ),
            )
            if grammar
            else None
        ),
        examples=tuple(_example(item) for item in data.get("examples") or ()),
        frequency=(
            Frequency(frequency["source"], frequency.get("band"), frequency.get("zipf"))
            if frequency
            else None
        ),
        sources=tuple(
            Source(item["name"], item.get("url"), item.get("license"))
            for item in data.get("sources") or ()
        ),
        monolingual_lexemes=tuple(_lexeme(item) for item in data.get("monolingual_lexemes") or ()),
    )


def _fill_missing[T: (DictionaryEntry, Sense, Grammar)](
    fresh: T, previous: T, attributes: tuple[str, ...]
) -> T:
    return replace(
        fresh,
        **{name: getattr(previous, name) for name in attributes if not getattr(fresh, name)},
    )


def _merge_lexemes(fresh: tuple[Lexeme, ...], previous: tuple[Lexeme, ...]) -> tuple[Lexeme, ...]:
    old_senses = {
        (lexeme.part_of_speech, sense.definition): sense
        for lexeme in previous
        for sense in lexeme.senses
    }
    attributes = tuple(item.name for item in fields(Sense) if item.name != "definition")
    return tuple(
        replace(
            lexeme,
            senses=tuple(
                _fill_missing(sense, old, attributes)
                if (old := old_senses.get((lexeme.part_of_speech, sense.definition))) is not None
                else sense
                for sense in lexeme.senses
            ),
        )
        for lexeme in fresh
    )


def merge_entry(fresh: DictionaryEntry, previous: DictionaryEntry) -> DictionaryEntry:
    """Keep previously fetched enrichment when the fresh lookup omits it."""
    attributes = tuple(
        item.name
        for item in fields(DictionaryEntry)
        if item.name not in {"headword", "lexemes", "monolingual_lexemes", "sources", "grammar"}
    )
    entry = _fill_missing(fresh, previous, attributes)
    grammar = fresh.grammar or previous.grammar
    if fresh.grammar is not None and previous.grammar is not None:
        grammar = _fill_missing(fresh.grammar, previous.grammar, ("gender", "forms"))
    sources = {source.name: source for source in (*previous.sources, *fresh.sources)}
    return replace(
        entry,
        lexemes=_merge_lexemes(fresh.lexemes, previous.lexemes),
        monolingual_lexemes=(
            _merge_lexemes(fresh.monolingual_lexemes, previous.monolingual_lexemes)
            or previous.monolingual_lexemes
        ),
        grammar=grammar,
        sources=tuple(sources.values())[:10],
    )
