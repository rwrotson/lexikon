import logging
from html.parser import HTMLParser
from typing import Protocol
from urllib.parse import quote

import httpx2

logger = logging.getLogger(__name__)

DATAMUSE_URL = "https://api.datamuse.com"
MAX_SYNONYMS = 10
NYMS_CLASS = "synonym"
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
        if word and word.casefold() not in seen:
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


class _SynonymParser(HTMLParser):
    """Collect linked words in one language from synonym lists on a Wiktionary page."""

    def __init__(self, language: str) -> None:
        super().__init__(convert_charrefs=True)
        self.words: list[str] = []
        self._language = language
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
        nyms = NYMS_CLASS in (attributes.get("class") or "").split()
        word_span = attributes.get("lang") == self._language
        if tag == "a" and (self._in(2) or word_span) and (self._in(1) or self._under_heading):
            href = attributes.get("href") or ""
            self._link = None if "Thesaurus:" in href else []
        if tag not in {"br", "img", "link", "meta", "wbr", "hr"}:
            self._open.append((tag, nyms, word_span))

    def handle_endtag(self, tag: str) -> None:
        if tag in HEADINGS and self._heading is not None:
            self._under_heading = "".join(self._heading).strip() == "Synonyms"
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
    parser = _SynonymParser(language_key(language))
    parser.feed(html)
    parser.close()
    return unique(parser.words, headword)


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
