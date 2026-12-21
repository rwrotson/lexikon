import asyncio
import logging
from dataclasses import replace
from html.parser import HTMLParser
from typing import Protocol
from urllib.parse import quote, unquote, urlsplit

import httpx2

from app.infra.dictionary.cache import TTLCache
from app.infra.dictionary.languages import KAIKKI_LANGUAGES
from app.services.dictionary import DictionaryEntry, Source

logger = logging.getLogger(__name__)

DATAMUSE_URL = "https://api.datamuse.com"
MAX_SYNONYMS = 10
MAX_TERM_LENGTH = 200
RELATION_HEADINGS = {
    "synonyms": "Synonyms",
    "antonyms": "Antonyms",
    "related": "Related terms",
    "collocations": "Collocations",
}
RELATION_ERRORS = (httpx2.HTTPError, ValueError, KeyError, TypeError)
HEADINGS = frozenset({"h2", "h3", "h4", "h5", "h6"})


class SynonymSource(Protocol):
    """Find synonyms of a word in its dictionary form."""

    async def synonyms(self, word: str, language: str) -> tuple[str, ...]:
        """Return synonyms, best first; raise `httpx2.HTTPError` or `ValueError` on failure."""
        ...


def language_key(language: str) -> str:
    """Map a language tag to its base code, which Wiktionary uses in `lang` attributes."""
    return language.split("-", 1)[0].lower()


def unique(words: list[str], headword: str) -> tuple[str, ...]:
    """Drop blanks, duplicates and the headword itself, keeping order."""
    seen = {headword.casefold()}
    result: list[str] = []
    for word in (" ".join(word.split()) for word in words):
        if word and len(word) <= MAX_TERM_LENGTH and word.casefold() not in seen:
            seen.add(word.casefold())
            result.append(word)
    return tuple(result[:MAX_SYNONYMS])


class DatamuseSynonyms:
    """English synonyms from the Datamuse API, which needs no key."""

    def __init__(self, client: httpx2.AsyncClient) -> None:
        self._client = client

    async def synonyms(self, word: str, _language: str) -> tuple[str, ...]:
        """Ask Datamuse for words with the same meaning; it covers English only."""
        response = await self._client.get(
            "/words", params={"rel_syn": word, "max": str(MAX_SYNONYMS)}
        )
        response.raise_for_status()
        return unique([str(item["word"]) for item in response.json()], word)


class _RelationParser(HTMLParser):
    """Collect words and thesaurus references in one language and relation."""

    def __init__(self, language: str, relation: str, section: str = "") -> None:
        super().__init__(convert_charrefs=True)
        self.words: list[str] = []
        self.thesaurus: list[str] = []
        self._relation = relation
        self._in_language = False
        self._language = language
        self._language_name = section or KAIKKI_LANGUAGES.get(language, "")
        self._open: list[tuple[str, bool, bool]] = []  # tag, opens a synonym list, is a word span
        self._under_heading = False
        self._heading: list[str] | None = None
        self._link: list[str] | None = None

    def _in(self, index: int) -> bool:
        return any(entry[index] for entry in self._open)

    def handle_starttag(self, tag: str, attrs: list[tuple[str, str | None]]) -> None:
        attributes = dict(attrs)
        if tag in HEADINGS:
            self._heading = []
            self._under_heading = False
        nyms = (
            self._relation in {"synonyms", "antonyms"}
            and self._relation[:-1] in (attributes.get("class") or "").split()
        )
        word_span = attributes.get("lang") == self._language
        if tag == "a" and self._in_language and (self._in(1) or self._under_heading):
            href = attributes.get("href") or ""
            title = unquote(urlsplit(href).path.rsplit("/", 1)[-1])
            if title.startswith("Thesaurus:"):
                self.thesaurus.append(title)
            elif self._in(2) or word_span:
                self._link = []
        if tag not in {"br", "img", "link", "meta", "wbr", "hr"}:
            self._open.append((tag, nyms, word_span))

    def handle_endtag(self, tag: str) -> None:
        if tag in HEADINGS and self._heading is not None:
            heading = "".join(self._heading).strip().removesuffix("[edit]").strip()
            if tag == "h2":
                self._in_language = heading in {self._language_name, self._language}
            self._under_heading = heading == RELATION_HEADINGS[self._relation]
            self._heading = None
        if tag == "a" and self._link is not None:
            self.words.append("".join(self._link))
            self._link = None
        while self._open:
            if self._open.pop()[0] == tag:
                break

    def handle_data(self, data: str) -> None:
        if self._heading is not None:
            self._heading.append(data)
        if self._link is not None:
            self._link.append(data)


def page_synonyms(html: str, language: str, headword: str) -> tuple[str, ...]:
    """Synonyms in one language from inline synonym lists and Synonyms sections of a page."""
    return unique(_parse(html, language, "synonyms").words, headword)


def _parse(html: str, language: str, relation: str, section: str = "") -> _RelationParser:
    parser = _RelationParser(language_key(language), relation, section)
    parser.feed(html)
    parser.close()
    return parser


class WiktionarySynonyms:
    """Synonyms from the full Wiktionary page, which the definition API leaves out."""

    def __init__(self, client: httpx2.AsyncClient) -> None:
        self._client = client

    async def synonyms(self, word: str, language: str) -> tuple[str, ...]:
        """Read synonym lists for the language from the word's page; empty when it has none."""
        response = await self._client.get(
            f"/api/rest_v1/page/html/{quote(word.replace(' ', '_'), safe='')}"
        )
        if response.status_code == httpx2.codes.NOT_FOUND:
            return ()
        response.raise_for_status()
        return page_synonyms(response.text, language, word)


class CombinedSynonyms:
    """Datamuse for English, Wiktionary pages for other languages."""

    def __init__(self, english: SynonymSource, other: SynonymSource) -> None:
        self._english = english
        self._other = other

    async def synonyms(self, word: str, language: str) -> tuple[str, ...]:
        """Pick the source by language."""
        source = self._english if language_key(language) == "en" else self._other
        return await source.synonyms(word, language)


class WiktionaryRelations:
    """Fill missing word relations from the article and its explicitly linked thesaurus."""

    def __init__(self, client: httpx2.AsyncClient, english: SynonymSource) -> None:
        self._client = client
        self._english = english
        self._pages: TTLCache[str] = TTLCache(3600)

    async def _page(self, word: str) -> str:
        title = word.replace(" ", "_")
        if (cached := self._pages.get(title)) is not None:
            return cached[0]
        response = await self._client.get(f"/api/rest_v1/page/html/{quote(title, safe='')}")
        if response.status_code == httpx2.codes.NOT_FOUND:
            self._pages.put(title, "")
            return ""
        response.raise_for_status()
        self._pages.put(title, response.text)
        return response.text

    async def _optional_page(self, word: str) -> str:
        try:
            return await self._page(word)
        except RELATION_ERRORS as exc:
            logger.warning("Wiktionary relations are unavailable: %s", type(exc).__name__)
            return ""

    async def _relation(
        self, html: str, word: str, language: str, relation: str, section: str
    ) -> tuple[str, tuple[str, ...], Source | None]:
        parsed = _parse(html, language, relation, section)
        terms = unique(parsed.words, word)
        if terms:
            return relation, terms, None
        if parsed.thesaurus and relation in {"synonyms", "antonyms"}:
            title = parsed.thesaurus[0]
            thesaurus = await self._optional_page(title)
            terms = unique(_parse(thesaurus, language, "synonyms", section).words, word)
            if terms:
                url = f"https://en.wiktionary.org/wiki/{quote(title.replace(' ', '_'), safe=':')}"
                return relation, terms, Source(f"Wiktionary {title}"[:100], url, "CC BY-SA 4.0")
        if relation == "synonyms" and language_key(language) == "en":
            try:
                terms = await self._english.synonyms(word, language)
            except RELATION_ERRORS as exc:
                logger.warning("Datamuse is unavailable: %s", type(exc).__name__)
            if terms:
                return relation, terms, Source("Datamuse", "https://www.datamuse.com/api/")
        return relation, (), None

    async def enrich(self, entry: DictionaryEntry, word: str, language: str) -> DictionaryEntry:
        """Fill empty relation groups and credit the sources that supplied terms."""
        senses = tuple(sense for lexeme in entry.lexemes for sense in lexeme.senses)
        missing = [key for key in RELATION_HEADINGS if not getattr(entry, key)]
        missing = [key for key in missing if not any(getattr(sense, key, ()) for sense in senses)]
        if not missing:
            return entry
        html = await self._optional_page(word)
        section = unquote(urlsplit(entry.source_url or "").fragment).replace("_", " ")
        results = await asyncio.gather(
            *(self._relation(html, word, language, relation, section) for relation in missing)
        )
        additions = {key: terms for key, terms, _ in results if terms}
        if not additions:
            return entry
        sources = list(entry.sources)
        for _, terms, supplied_source in results:
            if not terms:
                continue
            source = supplied_source
            if source is None and not any(item.url == entry.source_url for item in sources):
                source = Source("Wiktionary", entry.source_url, "CC BY-SA 4.0")
            if source is not None and source not in sources:
                sources.append(source)
        return replace(
            entry,
            synonyms=additions.get("synonyms", entry.synonyms),
            antonyms=additions.get("antonyms", entry.antonyms),
            related=additions.get("related", entry.related),
            collocations=additions.get("collocations", entry.collocations),
            sources=tuple(sources),
        )
