import json
from pathlib import Path
from typing import Any

import httpx2
import pytest

from app.config import FrequencySettings, KaikkiSettings, TatoebaSettings, WiktionarySettings
from app.infra.dictionary.cache import TTLCache
from app.infra.dictionary.combined import EnrichedDictionaryProvider
from app.infra.dictionary.factory import create_dictionary
from app.infra.dictionary.frequency import WordfreqFrequency, band_for
from app.infra.dictionary.kaikki import KaikkiDictionary, clean_etymology, page_path
from app.infra.dictionary.stub import StubDictionaryProvider
from app.infra.dictionary.tatoeba import TatoebaExamples
from app.infra.dictionary.wiktionary import WiktionaryDictionaryProvider
from app.infra.storage.repositories import entry_from_json, entry_to_json
from app.services.dictionary import (
    DictionaryEntry,
    DictionaryUnavailableError,
    Example,
    Frequency,
    Lexeme,
    Sense,
    entry_from_data,
)

FIXTURES = Path(__file__).parents[1] / "fixtures"
HAUS = (FIXTURES / "kaikki_de_haus.jsonl").read_text()
MAISON = (FIXTURES / "kaikki_fr_maison.jsonl").read_text()
TATOEBA = json.loads((FIXTURES / "tatoeba_deu_haus_rus.json").read_text())
FORM_PAGE = json.dumps(
    {
        "word": "Häuser",
        "lang": "German",
        "pos": "noun",
        "senses": [
            {
                "glosses": ["plural of Haus"],
                "tags": ["form-of", "plural"],
                "form_of": [{"word": "Haus"}],
            }
        ],
        "sounds": [{"ipa": "[hɔyzɐ]"}],
    }
)


def kaikki(pages: dict[str, str], requested: list[str] | None = None) -> KaikkiDictionary:
    def handle(request: httpx2.Request) -> httpx2.Response:
        if requested is not None:
            requested.append(request.url.path)
        body = pages.get(request.url.path)
        return httpx2.Response(404) if body is None else httpx2.Response(200, text=body)

    client = httpx2.AsyncClient(
        base_url="https://kaikki.test", transport=httpx2.MockTransport(handle)
    )
    return KaikkiDictionary(client)


def tatoeba(
    body: dict[str, Any] | None = None,
    status: int = 200,
    requests: list[httpx2.Request] | None = None,
) -> TatoebaExamples:
    def handle(request: httpx2.Request) -> httpx2.Response:
        if requests is not None:
            requests.append(request)
        return httpx2.Response(status, json=body or TATOEBA)

    client = httpx2.AsyncClient(
        base_url="https://tatoeba.test", transport=httpx2.MockTransport(handle)
    )
    return TatoebaExamples(client)


class FailingFrequency:
    async def frequency(self, word: str, language: str) -> Frequency | None:
        raise LookupError(language)

    async def close(self) -> None: ...


class StaticBase:
    def __init__(self, entry: DictionaryEntry | None, error: Exception | None = None) -> None:
        self.entry = entry
        self.error = error
        self.calls = 0

    async def lookup(
        self, text: str, language: str, native_language: str | None = None
    ) -> DictionaryEntry | None:
        self.calls += 1
        if self.error:
            raise self.error
        return self.entry

    async def close(self) -> None: ...


def test_page_path_shards_by_first_characters() -> None:
    assert page_path("German", "Haus") == "/dictionary/German/meaning/H/Ha/Haus.jsonl"
    assert page_path("German", "Ä") == "/dictionary/German/meaning/%C3%84/%C3%84/%C3%84.jsonl"
    assert page_path("French", "a") == "/dictionary/French/meaning/a/a/a.jsonl"


async def test_kaikki_parses_german_noun() -> None:
    requested: list[str] = []
    source = kaikki({"/dictionary/German/meaning/H/Ha/Haus.jsonl": HAUS}, requested)

    entry = await source.lookup("Haus", "de")

    assert entry is not None
    assert requested == ["/dictionary/German/meaning/H/Ha/Haus.jsonl"]
    assert [lexeme.part_of_speech for lexeme in entry.lexemes] == ["Noun", "Name"]
    first = entry.lexemes[0].senses[0]
    assert first.definition == "house, building"
    assert first.translated_examples[0] == Example(
        "In dem Haus haben wir mal gewohnt.", "We used to live in that house."
    )
    assert entry.lexemes[0].senses[1].synonyms == ("Zuhause", "Heimat")
    assert entry.grammar is not None
    assert entry.grammar.gender == "neuter"
    assert [(f.form, f.tags) for f in entry.grammar.forms[:2]] == [
        ("Hauses", ("genitive",)),
        ("Häuser", ("plural",)),
    ]
    assert entry.pronunciations[0].ipa == "[haʊ̯s]"
    audio = [p for p in entry.pronunciations if p.audio_url]
    assert audio[0].audio_url is not None
    assert audio[0].audio_url.endswith(".mp3")
    assert audio[1].region == "Germany, Berlin"
    assert entry.etymology is not None
    assert entry.etymology.startswith("From Middle High German hūs")
    assert "Etymology tree" not in entry.etymology
    assert entry.derived[0] == "hausartig"
    assert "Zuhause" in entry.synonyms
    assert entry.sources[0].license == "CC BY-SA 4.0"
    assert entry.source_url == "https://en.wiktionary.org/wiki/Haus#German"


async def test_kaikki_parses_french_noun_and_adjective_labels() -> None:
    source = kaikki({"/dictionary/French/meaning/m/ma/maison.jsonl": MAISON})

    entry = await source.lookup("maison", "fr")

    assert entry is not None
    assert [lexeme.part_of_speech for lexeme in entry.lexemes] == ["Noun", "Adj"]
    assert entry.grammar is not None
    assert entry.grammar.gender == "feminine"
    assert entry.pronunciations[0].ipa == "/mɛ.zɔ̃/"
    assert entry.derived[0] == "à la maison"
    adjective_senses = entry.lexemes[1].senses
    assert "colloquial" in adjective_senses[2].labels
    assert adjective_senses[0].synonyms == ("domestique", "fait maison")


async def test_kaikki_tries_title_variants_and_caches() -> None:
    requested: list[str] = []
    source = kaikki({"/dictionary/German/meaning/H/Ha/Haus.jsonl": HAUS}, requested)

    entry = await source.lookup("haus", "de")
    again = await source.lookup("haus", "de")

    assert entry is not None
    assert entry.headword == "haus"
    assert again == entry
    assert requested == [
        "/dictionary/German/meaning/h/ha/haus.jsonl",
        "/dictionary/German/meaning/H/Ha/Haus.jsonl",
    ]


async def test_kaikki_ignores_unknown_language_and_missing_pages() -> None:
    source = kaikki({})

    assert await source.lookup("Haus", "xx") is None
    assert await source.lookup("Haus", "de") is None


async def test_kaikki_page_without_senses_has_no_entry() -> None:
    page = json.dumps({"word": "x", "lang": "German", "pos": "noun", "senses": [{"glosses": []}]})

    assert await kaikki({"/dictionary/German/meaning/x/x/x.jsonl": page}).lookup("x", "de") is None


async def test_kaikki_error_raises() -> None:
    client = httpx2.AsyncClient(
        base_url="https://kaikki.test",
        transport=httpx2.MockTransport(lambda request: httpx2.Response(500)),
    )

    with pytest.raises(httpx2.HTTPStatusError):
        await KaikkiDictionary(client).lookup("Haus", "de")


def test_clean_etymology_keeps_plain_text() -> None:
    assert clean_etymology("From Latin.", "German", "Haus") == "From Latin."
    assert clean_etymology("Etymology tree\nno marker here", "German", "Haus") is not None
    assert clean_etymology("", "German", "Haus") is None


async def test_tatoeba_keeps_matching_sentences_with_translations() -> None:
    requests: list[httpx2.Request] = []
    source = tatoeba(requests=requests)

    examples = await source.examples("Haus", "de", "ru")

    assert [example.text for example in examples] == [
        "Haus!",
        "Welches Haus?",
        "Verlass' mein Haus!",
    ]
    assert examples[0].translation
    assert examples[0].source is not None
    assert examples[0].source.startswith("Tatoeba, ")
    params = requests[0].url.params
    assert params["lang"] == "deu"
    assert params["trans:lang"] == "rus"
    assert params["q"] == "Haus"
    await source.examples("Haus", "de", "ru")
    assert len(requests) == 1


async def test_tatoeba_without_native_language_skips_translation_filter() -> None:
    requests: list[httpx2.Request] = []
    source = tatoeba({"data": [{"id": 1, "text": "Das Haus."}]}, requests=requests)

    examples = await source.examples("Haus", "de", None)

    assert examples == (Example("Das Haus.", None, "Tatoeba"),)
    assert "trans:lang" not in requests[0].url.params
    assert await tatoeba().examples("Haus", "xx", "ru") == ()


async def test_tatoeba_error_raises() -> None:
    with pytest.raises(httpx2.HTTPStatusError):
        await tatoeba(status=503).examples("Haus", "de", "ru")


async def test_wordfreq_reports_band() -> None:
    source = WordfreqFrequency("small")

    frequency = await source.frequency("Haus", "de")

    assert frequency is not None
    assert frequency.source == "wordfreq"
    assert frequency.zipf is not None
    assert frequency.zipf > 4
    assert frequency.band in {"common", "very_common"}
    assert await source.frequency("qqzzxxyy", "de") is None
    await source.close()


@pytest.mark.parametrize(
    ("zipf", "band"),
    [(6.5, "very_common"), (5.2, "common"), (4.0, "frequent"), (3.1, "uncommon"), (1.0, "rare")],
)
def test_band_for(zipf: float, band: str) -> None:
    assert band_for(zipf) == band


def test_ttl_cache_expires_and_evicts() -> None:
    cache: TTLCache[int] = TTLCache(0)
    cache.put("a", 1)
    assert cache.get("a") is None
    small: TTLCache[int] = TTLCache(60, max_size=1)
    small.put("a", 1)
    small.put("b", 2)
    assert small.get("a") is None
    assert small.get("b") == (2,)
    expired: TTLCache[int] = TTLCache(1e-9)
    expired.put("a", 1)
    assert expired.get("a") is None


async def test_combined_enriches_kaikki_entry() -> None:
    provider = EnrichedDictionaryProvider(
        None,
        kaikki({"/dictionary/German/meaning/H/Ha/Haus.jsonl": HAUS}),
        tatoeba(),
        WordfreqFrequency("small"),
    )

    entry = await provider.lookup("Haus", "de", "ru")

    assert entry is not None
    assert len(entry.examples) == 3
    assert entry.frequency is not None
    assert [source.name for source in entry.sources] == [
        "Wiktionary via kaikki.org (Wiktextract)",
        "Tatoeba",
        "wordfreq",
    ]
    await provider.close()


async def test_combined_follows_inflected_form_to_lemma() -> None:
    provider = EnrichedDictionaryProvider(
        None,
        kaikki(
            {
                "/dictionary/German/meaning/H/Hä/Häuser.jsonl": FORM_PAGE,
                "/dictionary/German/meaning/H/Ha/Haus.jsonl": HAUS,
            }
        ),
    )

    entry = await provider.lookup("Häuser", "de")

    assert entry is not None
    assert (entry.headword, entry.lemma, entry.form_of) == ("Häuser", "Haus", "plural of Haus")
    assert entry.lexemes[0].senses[0].definition == "house, building"
    assert entry.pronunciations[0].ipa == "[hɔyzɐ]"


async def test_combined_falls_back_to_base_when_kaikki_fails_or_misses() -> None:
    base_entry = DictionaryEntry("Haus", (Lexeme("Noun", (Sense("house"),)),))
    base = StaticBase(base_entry)
    broken = httpx2.AsyncClient(
        base_url="https://kaikki.test",
        transport=httpx2.MockTransport(lambda request: httpx2.Response(500)),
    )
    provider = EnrichedDictionaryProvider(
        base, KaikkiDictionary(broken), tatoeba(status=500), FailingFrequency()
    )

    assert await provider.lookup("Haus", "de", "ru") == base_entry
    assert base.calls == 1
    assert await EnrichedDictionaryProvider(base, kaikki({})).lookup("Haus", "de") == base_entry


async def test_combined_reports_nothing_found_and_base_failure() -> None:
    assert await EnrichedDictionaryProvider(None, kaikki({})).lookup("Haus", "de") is None
    assert await EnrichedDictionaryProvider(StaticBase(None)).lookup("Haus", "de") is None
    failing = StaticBase(None, DictionaryUnavailableError("down"))
    with pytest.raises(DictionaryUnavailableError):
        await EnrichedDictionaryProvider(failing, kaikki({})).lookup("Haus", "de")


async def test_factory_combines_configured_sources() -> None:
    provider = create_dictionary(
        WiktionarySettings(user_agent="Lexikon/0.1"),
        kaikki=KaikkiSettings(user_agent="Lexikon/0.1"),
        tatoeba=TatoebaSettings(user_agent="Lexikon/0.1"),
        frequency=FrequencySettings(),
    )

    assert isinstance(provider, EnrichedDictionaryProvider)
    await provider.close()
    assert isinstance(
        create_dictionary(None, frequency=FrequencySettings(wordlist="best")),
        EnrichedDictionaryProvider,
    )
    only_base = create_dictionary(WiktionarySettings(user_agent="Lexikon/0.1"))
    assert isinstance(only_base, WiktionaryDictionaryProvider)
    await only_base.close()
    assert isinstance(create_dictionary(None), StubDictionaryProvider)


async def test_factory_reports_missing_extras(monkeypatch: pytest.MonkeyPatch) -> None:
    monkeypatch.setitem(__import__("sys").modules, "wordfreq", None)
    monkeypatch.delitem(__import__("sys").modules, "app.infra.dictionary.frequency", raising=False)

    with pytest.raises(RuntimeError, match="lexicon"):
        create_dictionary(None, frequency=FrequencySettings(wordlist="best"))


def test_entry_roundtrip_keeps_every_field() -> None:
    entry = entry_from_data(
        {
            "headword": "Haus",
            "lexemes": [
                {
                    "part_of_speech": "Noun",
                    "senses": [
                        {
                            "definition": "house",
                            "labels": ["rare"],
                            "synonyms": ["Heim"],
                            "antonyms": ["Hütte"],
                            "translated_examples": [{"text": "a", "translation": "b"}],
                        }
                    ],
                }
            ],
            "pronunciations": [{"ipa": "[x]", "audio_url": "https://a.test/x.mp3"}],
            "etymology": "From hūs.",
            "grammar": {"gender": "neuter", "forms": [{"form": "Häuser", "tags": ["plural"]}]},
            "examples": [{"text": "Haus!", "translation": "Дом!", "source": "Tatoeba"}],
            "frequency": {"source": "wordfreq", "band": "common", "zipf": 5.4},
            "sources": [{"name": "Tatoeba", "license": "CC BY 2.0 FR"}],
            "monolingual_lexemes": [{"part_of_speech": "Substantiv", "senses": []}],
            "derived": ["Hausbau"],
            "collocations": ["zu Hause"],
        }
    )

    assert entry_from_json(entry_to_json(entry)) == entry
    assert entry.frequency == Frequency("wordfreq", "common", 5.4)
    assert entry.sources[0].url is None


def test_old_stored_entry_without_new_fields_reads_empty() -> None:
    entry = entry_from_json(
        {
            "headword": "Haus",
            "lexemes": [
                {"part_of_speech": "Noun", "senses": [{"definition": "x", "examples": []}]}
            ],
            "synonyms": ["a"],
        }
    )

    assert entry is not None
    assert entry.synonyms == ("a",)
    assert entry.pronunciations == ()
    assert entry.grammar is None
    assert entry.frequency is None
    assert entry.lexemes[0].senses[0].translated_examples == ()
    assert entry_from_json(None) is None
