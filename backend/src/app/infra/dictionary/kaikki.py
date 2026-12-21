import json
from dataclasses import replace
from typing import Any
from urllib.parse import quote

import httpx2

from app.config import KaikkiSettings
from app.infra.dictionary.cache import TTLCache
from app.infra.dictionary.languages import KAIKKI_LANGUAGES, base_code
from app.infra.http import create_client
from app.services.dictionary import (
    DictionaryEntry,
    Example,
    Form,
    Grammar,
    Lexeme,
    Pronunciation,
    Sense,
    Source,
)

MAX_LEXEMES = 4
MAX_SENSES = 6
MAX_EXAMPLES = 2
MAX_LABELS = 5
MAX_RELATED = 10
MAX_DERIVED = 15
MAX_FORMS = 12
MAX_PRONUNCIATIONS = 6
MAX_ETYMOLOGY = 1500
MAX_TEXT = 200
MAX_LONG_TEXT = 2000
WIKTIONARY_URL = "https://en.wiktionary.org"
LICENSE = "CC BY-SA 4.0"
GENDERS = ("masculine", "feminine", "neuter", "common")
# Sense tags that describe register or usage; the rest are grammar tags shown elsewhere.
LABEL_TAGS = frozenset(
    {
        "archaic",
        "colloquial",
        "dated",
        "derogatory",
        "dialectal",
        "figuratively",
        "formal",
        "historical",
        "humorous",
        "idiomatic",
        "informal",
        "literary",
        "obsolete",
        "offensive",
        "poetic",
        "rare",
        "regional",
        "slang",
        "vulgar",
    }
)
# Entries of the forms table and the inflection template are not real forms.
NON_FORM_TAGS = frozenset({"table-tags", "inflection-template", "class", "romanization"})


def title_variants(text: str) -> list[str]:
    """Spellings to try: as given, lowercase, and capitalized (German nouns, sentence starts)."""
    return list(dict.fromkeys([text, text.lower(), text[:1].upper() + text[1:]]))


def page_path(language_name: str, title: str) -> str:
    """Path of a word's JSONL file; kaikki shards words by their first one and two characters."""
    first = title[:1]
    shard = quote(title[:2], safe="")
    return (
        f"/dictionary/{quote(language_name)}/meaning/{quote(first, safe='')}/{shard}/"
        f"{quote(title.replace(' ', '_'), safe='')}.jsonl"
    )


def _words(items: list[dict[str, Any]] | None, headword: str) -> list[str]:
    seen = {headword.casefold()}
    words: list[str] = []
    for item in items or ():
        word = " ".join(str(item.get("word", "")).split())
        if word and len(word) <= MAX_TEXT and word.casefold() not in seen:
            seen.add(word.casefold())
            words.append(word)
    return words


def _merge_words(*groups: list[str]) -> tuple[str, ...]:
    merged = dict.fromkeys(word for group in groups for word in group)
    return tuple(merged)[:MAX_RELATED]


def clean_etymology(text: str, language_name: str, word: str) -> str | None:
    """Drop the ASCII etymology tree that Wiktextract puts before the prose."""
    lines = text.strip().splitlines()
    if lines and lines[0].strip() == "Etymology tree":
        marker = f"{language_name} {word}"
        for index, line in enumerate(lines):
            if line.strip() == marker:
                lines = lines[index + 1 :]
                break
    cleaned = "\n".join(line.strip() for line in lines if line.strip())
    return cleaned[:MAX_ETYMOLOGY] or None


def _pronunciations(raw_entries: list[dict[str, Any]]) -> tuple[Pronunciation, ...]:
    found: dict[tuple[str | None, str | None, str | None], Pronunciation] = {}
    for raw in raw_entries:
        for sound in raw.get("sounds", ()):
            region = ", ".join(sound.get("tags", ())) or None
            ipa = sound.get("ipa")
            audio = sound.get("mp3_url") or sound.get("ogg_url")
            if ipa or audio:
                key = (ipa, region, audio)
                found.setdefault(key, Pronunciation(ipa, region, audio))
    return tuple(found.values())[:MAX_PRONUNCIATIONS]


def _gender(raw_entries: list[dict[str, Any]]) -> str | None:
    for raw in raw_entries:
        for sense in raw.get("senses", ()):
            for gender in GENDERS:
                if gender in sense.get("tags", ()):
                    return gender
    return None


def _forms(raw_entries: list[dict[str, Any]]) -> tuple[Form, ...]:
    found: dict[tuple[str, tuple[str, ...]], Form] = {}
    for raw in raw_entries:
        for item in raw.get("forms", ()):
            form = str(item.get("form", "")).strip()
            tags = tuple(item.get("tags", ()))
            if (
                not form
                or "source" in item
                or form == "-"
                or len(form) > MAX_TEXT
                or NON_FORM_TAGS & set(tags)
            ):
                continue
            found.setdefault((form, tags), Form(form, tags[:20]))
    return tuple(found.values())[:MAX_FORMS]


def _example(raw: dict[str, Any]) -> Example | None:
    text = str(raw.get("text", "")).strip()
    if not text:
        return None
    translation = str(raw.get("translation") or raw.get("english") or "").strip()
    return Example(text[:MAX_LONG_TEXT], translation[:MAX_LONG_TEXT] or None)


def _sense(raw: dict[str, Any]) -> Sense | None:
    glosses = [gloss for gloss in raw.get("glosses", ()) if gloss]
    definition = ": ".join(glosses)[:MAX_LONG_TEXT]
    if not definition:
        return None
    examples = [example for item in raw.get("examples", ()) if (example := _example(item))]
    labels = [tag for tag in raw.get("tags", ()) if tag in LABEL_TAGS]
    labels += [str(topic) for topic in raw.get("topics", ()) if len(str(topic)) <= MAX_TEXT]
    return Sense(
        definition,
        examples=tuple(e.text for e in examples if e.translation is None)[:MAX_EXAMPLES],
        labels=tuple(dict.fromkeys(labels))[:MAX_LABELS],
        synonyms=_merge_words(_words(raw.get("synonyms"), "")),
        antonyms=_merge_words(_words(raw.get("antonyms"), "")),
        translated_examples=tuple(e for e in examples if e.translation is not None)[:MAX_EXAMPLES],
    )


def parse_entry(raw_entries: list[dict[str, Any]], text: str, page: str) -> DictionaryEntry | None:
    """Convert the JSONL records of one word (one per part of speech) into an entry."""
    senses_by_part: dict[str, list[Sense]] = {}
    lemma: str | None = None
    form_of: str | None = None
    synonyms: list[str] = []
    antonyms: list[str] = []
    derived: list[str] = []
    related: list[str] = []
    collocations: list[str] = []
    only_forms = True
    for raw in raw_entries:
        part = str(raw.get("pos", "")).strip()
        headword = str(raw.get("word", text))
        for raw_sense in raw.get("senses", ()):
            sense = _sense(raw_sense)
            if sense is None:
                continue
            target = next((item.get("word") for item in raw_sense.get("form_of", ())), None)
            if target and ("form-of" in raw_sense.get("tags", ())):
                lemma = lemma or str(target)
                form_of = form_of or sense.definition
            else:
                only_forms = False
            if part:
                senses_by_part.setdefault(part, []).append(sense)
            synonyms += _words(raw_sense.get("synonyms"), headword)
            antonyms += _words(raw_sense.get("antonyms"), headword)
        for section in (*raw.get("senses", ()), raw):
            related += _words(section.get("related"), headword)
            collocations += _words(section.get("collocations"), headword)
        synonyms += _words(raw.get("synonyms"), headword)
        antonyms += _words(raw.get("antonyms"), headword)
        derived += _words(raw.get("derived"), headword)
    if not senses_by_part:
        return None
    lexemes = tuple(
        Lexeme(part.capitalize(), tuple(senses[:MAX_SENSES]))
        for part, senses in senses_by_part.items()
    )[:MAX_LEXEMES]
    first = raw_entries[0]
    language_name = str(first.get("lang", ""))
    etymology = next(
        (
            cleaned
            for raw in raw_entries
            if (
                cleaned := clean_etymology(
                    str(raw.get("etymology_text", "")), language_name, str(raw.get("word", text))
                )
            )
        ),
        None,
    )
    gender = _gender(raw_entries)
    forms = _forms(raw_entries)
    return DictionaryEntry(
        headword=text,
        lexemes=lexemes,
        lemma=lemma if only_forms else None,
        form_of=form_of if only_forms else None,
        source_url=page,
        synonyms=_merge_words(synonyms),
        antonyms=_merge_words(antonyms),
        derived=tuple(dict.fromkeys(derived))[:MAX_DERIVED],
        related=_merge_words(related),
        collocations=_merge_words(collocations),
        pronunciations=_pronunciations(raw_entries),
        etymology=etymology,
        grammar=Grammar(gender, forms) if gender or forms else None,
        sources=(Source("Wiktionary via kaikki.org (Wiktextract)", page, LICENSE),),
    )


class KaikkiDictionary:
    """Rich entries from kaikki.org's per-word extracts of English Wiktionary (CC BY-SA)."""

    def __init__(self, client: httpx2.AsyncClient, cache_ttl: float = 3600.0) -> None:
        self._client = client
        self._cache: TTLCache[DictionaryEntry | None] = TTLCache(cache_ttl)

    @classmethod
    def from_settings(
        cls, settings: KaikkiSettings, *, user_agent: str, proxy_url: str | None = None
    ) -> KaikkiDictionary:
        """Create a source with its own connection pool."""
        client = create_client(
            settings.base_url,
            {"User-Agent": user_agent},
            settings.timeout,
            follow_redirects=True,
            proxy_url=proxy_url,
        )
        return cls(client, settings.cache_ttl)

    async def lookup(self, text: str, language: str) -> DictionaryEntry | None:
        """Find the word's entry in its language; raise `httpx2.HTTPError` on failure."""
        language_name = KAIKKI_LANGUAGES.get(base_code(language))
        if language_name is None:
            return None
        for title in title_variants(text):
            key = (language_name, title)
            if (cached := self._cache.get(key)) is not None:
                entry = cached[0]
            else:
                entry = await self._fetch(title, language_name, text)
                self._cache.put(key, entry)
            if entry is not None:
                return replace(entry, headword=text)
        return None

    async def _fetch(self, title: str, language_name: str, text: str) -> DictionaryEntry | None:
        response = await self._client.get(page_path(language_name, title))
        if response.status_code == httpx2.codes.NOT_FOUND:
            return None
        response.raise_for_status()
        raw_entries = [json.loads(line) for line in response.text.splitlines() if line.strip()]
        wiktionary = (
            f"{WIKTIONARY_URL}/wiki/{quote(title.replace(' ', '_'))}#"
            f"{quote(language_name.replace(' ', '_'))}"
        )
        return parse_entry(raw_entries, text, wiktionary)

    async def close(self) -> None:
        """Close the connection pool."""
        await self._client.aclose()
