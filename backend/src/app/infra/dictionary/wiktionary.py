import logging
from dataclasses import dataclass, replace
from html.parser import HTMLParser
from http import HTTPStatus
from typing import Any
from urllib.parse import quote, unquote, urlsplit

import httpx2

from app.config import WiktionarySettings
from app.infra.dictionary.synonyms import (
    DATAMUSE_URL,
    DatamuseSynonyms,
    SynonymSource,
    WiktionaryRelations,
)
from app.infra.http import create_client
from app.services.dictionary import DictionaryEntry, DictionaryUnavailableError, Lexeme, Sense

logger = logging.getLogger(__name__)

MAX_LEXEMES = 4
MAX_SENSES = 5
MAX_EXAMPLES = 2
FORM_OF_CLASS = "form-of-definition"
FORM_OF_LINK_CLASS = "form-of-definition-link"
# Inflections ("plural of", "simple past of") link grammatical terms to the glossary; "synonym of"
# and "alternative form of" use the same form-of markup without such links.
GLOSSARY_LINK = "Appendix:Glossary"
# Wiktionary inlines TemplateStyles CSS into definitions.
HIDDEN_TAGS = frozenset({"style", "script"})


@dataclass(slots=True)
class Definition:
    """Plain text of a definition and, for an inflected form, its dictionary form."""

    text: str
    lemma: str | None = None
    is_form_of: bool = False


class _DefinitionParser(HTMLParser):
    """Collect text and the form-of link from Wiktionary's definition HTML."""

    def __init__(self) -> None:
        super().__init__(convert_charrefs=True)
        self.parts: list[str] = []
        self.lemma_parts: list[str] = []
        self.is_form_of = False
        self.links_glossary = False
        self._lemma_depth = 0
        self._hidden_depth = 0

    def handle_starttag(self, tag: str, attrs: list[tuple[str, str | None]]) -> None:
        if tag in HIDDEN_TAGS:
            self._hidden_depth += 1
            return
        attributes = dict(attrs)
        classes = (attributes.get("class") or "").split()
        if GLOSSARY_LINK in (attributes.get("href") or ""):
            self.links_glossary = True
        if FORM_OF_CLASS in classes:
            self.is_form_of = True
        if self._lemma_depth:
            self._lemma_depth += 1
        elif FORM_OF_LINK_CLASS in classes and not self.lemma_parts:
            self._lemma_depth = 1

    def handle_endtag(self, tag: str) -> None:
        if tag in HIDDEN_TAGS:
            self._hidden_depth = max(self._hidden_depth - 1, 0)
        elif self._lemma_depth:
            self._lemma_depth -= 1

    def handle_data(self, data: str) -> None:
        if self._hidden_depth:
            return
        self.parts.append(data)
        if self._lemma_depth:
            self.lemma_parts.append(data)


def collapse(text: str) -> str:
    """Join whitespace-separated parts with single spaces."""
    return " ".join(text.split())


def parse_definition(html: str) -> Definition:
    """Convert definition HTML to plain text and find the lemma of an inflected form."""
    parser = _DefinitionParser()
    parser.feed(html)
    parser.close()
    lemma = collapse("".join(parser.lemma_parts)) or None
    is_inflection = parser.is_form_of and parser.links_glossary and bool(lemma)
    return Definition(
        collapse("".join(parser.parts)), lemma if is_inflection else None, is_inflection
    )


def plain_text(html: str) -> str:
    """Strip tags from an HTML fragment."""
    return parse_definition(html).text


def section_key(language: str) -> str:
    """Map a language tag to Wiktionary's section key, which has no regional variants."""
    return language.split("-", 1)[0].lower()


def title_variants(text: str) -> list[str]:
    """Spellings to try: as given, lowercase, and capitalized (German nouns, sentence starts)."""
    variants = [text, text.lower(), text[:1].upper() + text[1:]]
    return list(dict.fromkeys(variants))


def page_url(base_url: str, title: str, language_name: str | None) -> str:
    """Link to the word's page, at the language section when known."""
    url = f"{base_url.rstrip('/')}/wiki/{quote(title.replace(' ', '_'))}"
    if language_name:
        url += "#" + quote(language_name.replace(" ", "_"))
    return url


def example_text(example: object) -> str:
    """Render an example, with its English translation when Wiktionary provides one."""
    if isinstance(example, dict):
        text = plain_text(str(example.get("example", "")))
        translation = plain_text(str(example.get("translation") or ""))
        return f"{text} — {translation}" if text and translation else text
    return plain_text(str(example))


@dataclass(slots=True)
class ParsedSection:
    """Lexemes of one language section, with the first form-of definition found."""

    lexemes: list[Lexeme]
    language_name: str | None
    form_of: Definition | None
    only_forms: bool


def parse_section(section: list[dict[str, Any]]) -> ParsedSection:
    """Convert a language section into lexemes, one per part of speech across etymologies."""
    senses_by_part: dict[str, list[Sense]] = {}
    form_of: Definition | None = None
    only_forms = True
    language_name: str | None = None
    for raw_lexeme in section:
        language_name = language_name or raw_lexeme.get("language")
        senses: list[Sense] = []
        for raw_definition in raw_lexeme.get("definitions", []):
            definition = parse_definition(str(raw_definition.get("definition", "")))
            if not definition.text:
                continue
            if definition.is_form_of:
                form_of = form_of or definition
            else:
                only_forms = False
            examples = raw_definition.get("parsedExamples") or raw_definition.get("examples") or []
            rendered = (example_text(example) for example in examples)
            senses.append(
                Sense(definition.text, tuple(text for text in rendered if text)[:MAX_EXAMPLES])
            )
        if senses:
            senses_by_part.setdefault(str(raw_lexeme["partOfSpeech"]), []).extend(senses)
    lexemes = [Lexeme(part, tuple(senses[:MAX_SENSES])) for part, senses in senses_by_part.items()]
    return ParsedSection(lexemes[:MAX_LEXEMES], language_name, form_of, only_forms)


def without_sense(lexemes: list[Lexeme], definition: str) -> list[Lexeme]:
    """Drop a sense shown elsewhere and lexemes left empty; keep everything if none would remain."""
    kept = [
        Lexeme(lexeme.part_of_speech, senses)
        for lexeme in lexemes
        if (senses := tuple(s for s in lexeme.senses if s.definition != definition))
    ]
    return kept or lexemes


class WiktionaryDictionaryProvider:
    """Look words up with English Wiktionary's definition API, following word forms to lemmas."""

    def __init__(
        self,
        client: httpx2.AsyncClient,
        synonyms: SynonymSource | None = None,
        extra_clients: tuple[httpx2.AsyncClient, ...] = (),
        relations: WiktionaryRelations | None = None,
    ) -> None:
        self._client = client
        self._synonyms = synonyms
        self._extra_clients = extra_clients
        self._relations = relations

    @classmethod
    def from_settings(
        cls, settings: WiktionarySettings, *, proxy_url: str | None = None
    ) -> WiktionaryDictionaryProvider:
        """Create a provider with its own connection pool."""
        headers = {"User-Agent": settings.user_agent}
        client = create_client(
            settings.base_url, headers, settings.timeout, follow_redirects=True, proxy_url=proxy_url
        )
        datamuse = create_client(DATAMUSE_URL, headers, settings.timeout, proxy_url=proxy_url)
        relations = WiktionaryRelations(client, DatamuseSynonyms(datamuse))
        return cls(client, extra_clients=(datamuse,), relations=relations)

    async def lookup(
        self,
        text: str,
        language: str,
        native_language: str | None = None,  # noqa: ARG002 - part of the provider port
    ) -> DictionaryEntry | None:
        """Find the entry for a word or its lemma; raise `DictionaryUnavailableError` on failure."""
        found = await self._entry(text, language)
        if found is None:
            return None
        entry, title = found
        if self._relations is not None:
            return await self._relations.enrich(entry, title, language)
        return replace(entry, synonyms=await self._find_synonyms(title, language))

    async def enrich_relations(self, entry: DictionaryEntry, language: str) -> DictionaryEntry:
        """Fill relation gaps in an entry supplied by another adapter."""
        if self._relations is None:
            return entry
        title = entry.lemma or entry.headword
        if entry.source_url and "/wiki/" in entry.source_url:
            title = unquote(urlsplit(entry.source_url).path.split("/wiki/", 1)[1])
        return await self._relations.enrich(entry, title, language)

    async def _find_synonyms(self, title: str, language: str) -> tuple[str, ...]:
        """Synonyms of the page's word; a failure leaves the entry without them."""
        if self._synonyms is None:
            return ()
        try:
            return await self._synonyms.synonyms(title, language)
        except (httpx2.HTTPError, ValueError, KeyError, TypeError) as exc:
            logger.warning("Synonyms are unavailable: %s", type(exc).__name__)
            return ()

    async def _entry(self, text: str, language: str) -> tuple[DictionaryEntry, str] | None:
        """The entry and the title of the page it describes."""
        key = section_key(language)
        for title in title_variants(text):
            parsed = await self._section(title, key)
            if parsed is None:
                continue
            form_of = parsed.form_of
            if form_of is not None and form_of.lemma and parsed.only_forms:
                lemma_section = await self._section(form_of.lemma, key)
                if lemma_section is not None:
                    entry = DictionaryEntry(
                        headword=text,
                        lexemes=tuple(lemma_section.lexemes),
                        lemma=form_of.lemma,
                        form_of=form_of.text,
                        source_url=self._url(form_of.lemma, lemma_section.language_name),
                    )
                    return entry, form_of.lemma
            lexemes = without_sense(parsed.lexemes, form_of.text) if form_of else parsed.lexemes
            entry = DictionaryEntry(
                headword=text,
                lexemes=tuple(lexemes),
                lemma=form_of.lemma if form_of else None,
                form_of=form_of.text if form_of else None,
                source_url=self._url(title, parsed.language_name),
            )
            return entry, title
        return None

    async def _section(self, title: str, key: str) -> ParsedSection | None:
        """Lexemes of a page's language section; None when the page or section is missing."""
        path = f"/api/rest_v1/page/definition/{quote(title.replace(' ', '_'), safe='')}"
        try:
            response = await self._client.get(path)
        except httpx2.HTTPError as exc:
            logger.warning("Wiktionary is unreachable: %s", type(exc).__name__)
            raise DictionaryUnavailableError("Wiktionary is unreachable") from exc
        if response.status_code == HTTPStatus.NOT_FOUND:
            return None
        if response.status_code == HTTPStatus.TOO_MANY_REQUESTS:
            raise DictionaryUnavailableError("Wiktionary rate limit reached; try again shortly")
        if response.is_error:
            logger.warning("Wiktionary request failed with HTTP %s", response.status_code)
            raise DictionaryUnavailableError(f"Wiktionary returned HTTP {response.status_code}")
        try:
            section = response.json().get(key)
            parsed = parse_section(section) if section else None
        except (ValueError, KeyError, TypeError, AttributeError) as exc:
            raise DictionaryUnavailableError("Wiktionary returned an unexpected response") from exc
        return parsed if parsed is not None and parsed.lexemes else None

    def _url(self, title: str, language_name: str | None) -> str:
        return page_url(str(self._client.base_url), title, language_name)

    async def close(self) -> None:
        """Close the connection pools."""
        for client in (self._client, *self._extra_clients):
            await client.aclose()
