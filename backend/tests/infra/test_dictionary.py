import sys
from typing import Any

import httpx2
import pytest

from app.config import FrequencySettings, KaikkiSettings, TatoebaSettings, WiktionarySettings
from app.infra.dictionary import wiktionary
from app.infra.dictionary.factory import create_dictionary
from app.infra.dictionary.kaikki import KaikkiDictionary
from app.infra.dictionary.stub import StubDictionaryProvider
from app.infra.dictionary.wiktionary import (
    WiktionaryDictionaryProvider,
    parse_definition,
    section_key,
    title_variants,
)
from app.services.dictionary import DictionaryEntry, DictionaryUnavailableError, Lexeme, Sense

BASE_URL = "https://wiktionary.test"
HAUS_NOUN = (
    '<a rel="mw:WikiLink" href="/wiki/house" title="house">house</a>, '
    '<a rel="mw:WikiLink" href="/wiki/building" title="building">building</a>'
)
HAEUSER_PLURAL = (
    '<span class="form-of-definition use-with-mention"><a href="/wiki/Appendix:Glossary">'
    'nominative</a> plural of <span class="form-of-definition-link"><i class="Latn mention" '
    'lang="de"><a href="/wiki/Haus#German" title="Haus">Haus</a></i></span></span>'
)
HAUS_PAGE = {
    "de": [
        {
            "partOfSpeech": "Noun",
            "language": "German",
            "definitions": [
                {
                    "definition": HAUS_NOUN,
                    "parsedExamples": [
                        {
                            "example": "In dem <b>Haus</b> haben wir gewohnt.",
                            "translation": "We lived in that <b>house</b>.",
                        }
                    ],
                },
                {"definition": "", "examples": ["dropped"]},
                {"definition": "home", "examples": ["nach <b>Hause</b>", "", "zu Hause", "x"]},
            ],
        }
    ],
    "en": [{"partOfSpeech": "Noun", "language": "English", "definitions": [{"definition": "x"}]}],
}
HAEUSER_PAGE = {
    "de": [
        {
            "partOfSpeech": "Noun",
            "language": "German",
            "definitions": [{"definition": HAEUSER_PLURAL}],
        }
    ]
}
HAUS_LEXEMES = (
    Lexeme(
        "Noun",
        (
            Sense("house, building", ("In dem Haus haben wir gewohnt. — We lived in that house.",)),
            Sense("home", ("nach Hause", "zu Hause")),
        ),
    ),
)


def provider(
    pages: dict[str, Any], status: int = 200
) -> tuple[WiktionaryDictionaryProvider, list[str]]:
    requested: list[str] = []

    def handle(request: httpx2.Request) -> httpx2.Response:
        title = request.url.path.removeprefix("/api/rest_v1/page/definition/")
        requested.append(title)
        if status != 200:
            return httpx2.Response(status)
        if title not in pages:
            return httpx2.Response(404, json={"title": "Not found."})
        return httpx2.Response(200, json=pages[title])

    client = httpx2.AsyncClient(base_url=BASE_URL, transport=httpx2.MockTransport(handle))
    return WiktionaryDictionaryProvider(client), requested


async def test_stub_marks_its_placeholder() -> None:
    stub = StubDictionaryProvider()
    entry = await stub.lookup("Haus", "de")
    assert entry.lexemes[0].senses[0].definition == "«Haus» [de]"
    await stub.close()


def test_parse_definition_strips_html_and_finds_lemma() -> None:
    plain = parse_definition(HAUS_NOUN)
    form = parse_definition(HAEUSER_PLURAL)

    assert (plain.text, plain.lemma, plain.is_form_of) == ("house, building", None, False)
    assert (form.text, form.lemma, form.is_form_of) == ("nominative plural of Haus", "Haus", True)


def test_section_key_and_title_variants() -> None:
    assert section_key("pt-BR") == "pt"
    assert title_variants("Haus") == ["Haus", "haus"]
    assert title_variants("über") == ["über", "Über"]
    assert title_variants("ab") == ["ab", "Ab"]


async def test_lookup_reads_language_section_and_caps_examples() -> None:
    dictionary, requested = provider({"Haus": HAUS_PAGE})

    entry = await dictionary.lookup("Haus", "de")

    assert entry == DictionaryEntry(
        headword="Haus",
        lexemes=HAUS_LEXEMES,
        source_url=f"{BASE_URL}/wiki/Haus#German",
    )
    assert requested == ["Haus"]
    await dictionary.close()


async def test_word_form_follows_lemma() -> None:
    dictionary, requested = provider({"Häuser": HAEUSER_PAGE, "Haus": HAUS_PAGE})

    entry = await dictionary.lookup("Häuser", "de")

    assert entry == DictionaryEntry(
        headword="Häuser",
        lexemes=HAUS_LEXEMES,
        lemma="Haus",
        form_of="nominative plural of Haus",
        source_url=f"{BASE_URL}/wiki/Haus#German",
    )
    assert requested == ["Häuser", "Haus"]


async def test_word_form_without_lemma_page_keeps_form_entry() -> None:
    dictionary, _ = provider({"Häuser": HAEUSER_PAGE})

    entry = await dictionary.lookup("Häuser", "de")

    assert entry is not None
    assert entry.lemma == "Haus"
    assert entry.lexemes[0].senses[0].definition == "nominative plural of Haus"
    assert entry.source_url == f"{BASE_URL}/wiki/H%C3%A4user#German"


async def test_lookup_tries_other_capitalizations() -> None:
    dictionary, requested = provider({"Haus": HAUS_PAGE})

    entry = await dictionary.lookup("haus", "de")

    assert entry is not None
    assert entry.headword == "haus"
    assert requested == ["haus", "Haus"]


async def test_page_without_language_section_is_missing() -> None:
    dictionary, requested = provider({"Haus": HAUS_PAGE})

    assert await dictionary.lookup("Haus", "fr") is None
    assert requested == ["Haus", "haus"]


async def test_lexemes_and_senses_are_capped() -> None:
    lexemes = [
        {
            "partOfSpeech": f"Part {part}",
            "language": "German",
            "definitions": [{"definition": f"sense {n}"} for n in range(9)],
        }
        for part in range(6)
    ]
    dictionary, _ = provider({"Haus": {"de": lexemes}})

    entry = await dictionary.lookup("Haus", "de")

    assert entry is not None
    assert len(entry.lexemes) == wiktionary.MAX_LEXEMES
    assert len(entry.lexemes[0].senses) == wiktionary.MAX_SENSES


@pytest.mark.parametrize(("status", "message"), [(429, "rate limit"), (503, "HTTP 503")])
async def test_errors_become_unavailable(status: int, message: str) -> None:
    dictionary, _ = provider({}, status)

    with pytest.raises(DictionaryUnavailableError, match=message):
        await dictionary.lookup("Haus", "de")


async def test_network_failure_becomes_unavailable() -> None:
    def fail(request: httpx2.Request) -> httpx2.Response:
        raise httpx2.ConnectError("refused", request=request)

    client = httpx2.AsyncClient(base_url=BASE_URL, transport=httpx2.MockTransport(fail))
    with pytest.raises(DictionaryUnavailableError, match="unreachable"):
        await WiktionaryDictionaryProvider(client).lookup("Haus", "de")


@pytest.mark.parametrize(
    "body", [b"not json", b"[]", b'{"de": [{"definitions": [{"definition": "x"}]}]}']
)
async def test_unexpected_body_becomes_unavailable(body: bytes) -> None:
    client = httpx2.AsyncClient(
        base_url=BASE_URL,
        transport=httpx2.MockTransport(lambda _: httpx2.Response(200, content=body)),
    )

    with pytest.raises(DictionaryUnavailableError, match="unexpected"):
        await WiktionaryDictionaryProvider(client).lookup("Haus", "de")


async def test_factory_uses_stub_without_settings() -> None:
    assert isinstance(create_dictionary(None), StubDictionaryProvider)


async def test_factory_creates_client_with_user_agent() -> None:
    settings = WiktionarySettings(user_agent="Lexikon/0.1 (ada@example.test)", timeout=2)
    dictionary = create_dictionary(settings)

    assert isinstance(dictionary, WiktionaryDictionaryProvider)
    client = dictionary._client
    assert client.headers["User-Agent"] == "Lexikon/0.1 (ada@example.test)"
    assert str(client.base_url).startswith("https://en.wiktionary.org")
    await dictionary.close()


def test_factory_reports_missing_extra(monkeypatch: pytest.MonkeyPatch) -> None:
    monkeypatch.delitem(sys.modules, wiktionary.__name__)
    monkeypatch.setitem(sys.modules, "httpx2", None)

    with pytest.raises(RuntimeError, match="'wiktionary' extra"):
        create_dictionary(WiktionarySettings(user_agent="Lexikon"))


def test_factory_does_not_hide_other_import_errors(monkeypatch: pytest.MonkeyPatch) -> None:
    monkeypatch.setitem(sys.modules, wiktionary.__name__, None)

    with pytest.raises(ModuleNotFoundError):
        create_dictionary(WiktionarySettings(user_agent="Lexikon"))


def test_synonym_of_is_a_plain_sense() -> None:
    html = (
        '<span class="form-of-definition use-with-mention">Synonym of '
        '<span class="form-of-definition-link"><a href="/wiki/language_arts">language arts</a>'
        "</span></span>"
    )

    definition = parse_definition(html)

    assert (definition.text, definition.lemma, definition.is_form_of) == (
        "Synonym of language arts",
        None,
        False,
    )


class FailingSynonyms:
    async def synonyms(self, word: str, language: str) -> tuple[str, ...]:
        raise httpx2.ConnectError("refused")


class RecordingSynonyms:
    def __init__(self) -> None:
        self.words: list[tuple[str, str]] = []

    async def synonyms(self, word: str, language: str) -> tuple[str, ...]:
        self.words.append((word, language))
        return ("Gebäude",)


async def test_synonyms_come_from_the_lemma_page() -> None:
    synonyms = RecordingSynonyms()
    pages = {"Häuser": HAEUSER_PAGE, "Haus": HAUS_PAGE}
    dictionary = WiktionaryDictionaryProvider(provider(pages)[0]._client, synonyms)

    entry = await dictionary.lookup("Häuser", "de")

    assert entry is not None
    assert entry.synonyms == ("Gebäude",)
    assert synonyms.words == [("Haus", "de")]


async def test_synonym_failure_keeps_the_entry() -> None:
    dictionary = WiktionaryDictionaryProvider(
        provider({"Haus": HAUS_PAGE})[0]._client, FailingSynonyms()
    )

    entry = await dictionary.lookup("Haus", "de")

    assert entry is not None
    assert entry.synonyms == ()
    assert entry.lexemes == HAUS_LEXEMES


async def test_factory_closes_every_client() -> None:
    dictionary = create_dictionary(WiktionarySettings(user_agent="Lexikon"))
    assert isinstance(dictionary, WiktionaryDictionaryProvider)

    await dictionary.close()

    assert all(client.is_closed for client in (dictionary._client, *dictionary._extra_clients))


def test_parse_definition_skips_inline_styles() -> None:
    html = 'a result. <style data-mw="x">.mw-parser-output .defdate{font-size:smaller}</style>'

    assert parse_definition(html).text == "a result."


async def test_word_with_own_meanings_merges_parts_of_speech_and_keeps_form_line() -> None:
    plural = HAEUSER_PLURAL.replace("Haus", "mean").replace("nominative", "")
    means = {
        "en": [
            {
                "partOfSpeech": "Noun",
                "language": "English",
                "definitions": [{"definition": plural}],
            },
            {
                "partOfSpeech": "Noun",
                "language": "English",
                "definitions": [{"definition": "a way"}],
            },
            {
                "partOfSpeech": "Noun",
                "language": "English",
                "definitions": [{"definition": "wealth"}],
            },
            {
                "partOfSpeech": "Verb",
                "language": "English",
                "definitions": [{"definition": "x of y"}],
            },
        ]
    }
    dictionary, requested = provider({"means": means})

    entry = await dictionary.lookup("means", "en")

    assert entry == DictionaryEntry(
        headword="means",
        lexemes=(
            Lexeme("Noun", (Sense("a way"), Sense("wealth"))),
            Lexeme("Verb", (Sense("x of y"),)),
        ),
        lemma="mean",
        form_of="plural of mean",
        source_url=f"{BASE_URL}/wiki/means#English",
    )
    assert requested == ["means"]


async def test_enrichment_is_on_by_default_with_wiktionary() -> None:
    from app.infra.dictionary.combined import EnrichedDictionaryProvider  # noqa: PLC0415

    dictionary = create_dictionary(
        WiktionarySettings(user_agent="Lexikon/1"),
        kaikki=KaikkiSettings(),
        tatoeba=TatoebaSettings(),
        frequency=FrequencySettings(),
    )

    assert isinstance(dictionary, EnrichedDictionaryProvider)
    assert isinstance(dictionary._kaikki, KaikkiDictionary)
    assert dictionary._kaikki._client.headers["User-Agent"] == "Lexikon/1"
    assert dictionary._examples is not None
    assert dictionary._frequency is not None
    await dictionary.close()


async def test_enrichment_sources_can_be_disabled() -> None:
    dictionary = create_dictionary(
        WiktionarySettings(user_agent="Lexikon/1"),
        kaikki=KaikkiSettings(enabled=False),
        tatoeba=TatoebaSettings(enabled=False),
        frequency=FrequencySettings(enabled=False),
    )

    assert isinstance(dictionary, WiktionaryDictionaryProvider)
    await dictionary.close()


def test_defaults_without_wiktionary_use_the_stub() -> None:
    dictionary = create_dictionary(
        None, kaikki=KaikkiSettings(), tatoeba=TatoebaSettings(), frequency=FrequencySettings()
    )

    assert isinstance(dictionary, StubDictionaryProvider)


async def test_missing_lexicon_extra_falls_back_to_wiktionary(
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    monkeypatch.setitem(sys.modules, "app.infra.dictionary.kaikki", None)
    monkeypatch.setitem(sys.modules, "wordfreq", None)

    dictionary = create_dictionary(
        WiktionarySettings(user_agent="Lexikon/1"),
        kaikki=KaikkiSettings(),
        tatoeba=TatoebaSettings(),
        frequency=FrequencySettings(),
    )

    assert isinstance(dictionary, WiktionaryDictionaryProvider)
    await dictionary.close()


def test_missing_lexicon_extra_with_explicit_source_fails(
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    monkeypatch.setitem(sys.modules, "wordfreq", None)
    monkeypatch.delitem(sys.modules, "app.infra.dictionary.frequency", raising=False)

    with pytest.raises(RuntimeError, match="'lexicon' extra"):
        create_dictionary(None, frequency=FrequencySettings(wordlist="small"))


def test_explicit_source_without_user_agent_fails() -> None:
    with pytest.raises(RuntimeError, match="APP_KAIKKI__USER_AGENT"):
        create_dictionary(None, kaikki=KaikkiSettings(base_url="https://kaikki.org"))
