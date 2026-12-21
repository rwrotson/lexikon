import httpx2
import pytest

from app.infra.dictionary.synonyms import (
    CombinedSynonyms,
    DatamuseSynonyms,
    WiktionaryRelations,
    WiktionarySynonyms,
    page_synonyms,
)
from app.services.dictionary import DictionaryEntry

PAGE = """
<h2 id="English">English</h2>
<h4 id="Synonyms">Synonyms</h4>
<ul><li><span lang="en"><a href="./cosy">cosy</a></span></li></ul>
<h2 id="German">German</h2>
<h3 id="Noun">Noun</h3>
<ol><li>house
<span class="nyms synonym"><span>Synonyms:</span>
<span class="Latn" lang="de"><a href="./Zuhause#German">Zuhause</a></span>,
<span class="Latn" lang="de"><a href="./Heim#German">Heim</a></span>,
<span lang="de"><a href="./Thesaurus:Haus">Thesaurus:Haus</a></span></span>
<span lang="de"><a href="./Dach">Dach</a></span></li></ol>
<h4 id="Synonyms_2">Synonyms</h4>
<ul><li><span lang="de"><a href="./Gebäude">Gebäude</a></span>, <span lang="de"><a>Heim</a></span>,
<span lang="de"><a>Haus</a></span></li></ul>
<h4 id="Derived_terms">Derived terms</h4>
<ul><li><span lang="de"><a href="./Hausboot">Hausboot</a></span></li></ul>
"""


def client(handler: httpx2.MockTransport) -> httpx2.AsyncClient:
    return httpx2.AsyncClient(base_url="https://synonyms.test", transport=handler)


def test_page_synonyms_reads_one_language_from_lists_and_sections() -> None:
    assert page_synonyms(PAGE, "de-AT", "Haus") == ("Zuhause", "Heim", "Gebäude")
    assert page_synonyms(PAGE, "en", "house") == ("cosy",)
    assert page_synonyms(PAGE, "fr", "maison") == ()


async def test_datamuse_returns_synonyms_without_headword() -> None:
    sent: list[httpx2.Request] = []

    def handle(request: httpx2.Request) -> httpx2.Response:
        sent.append(request)
        words = [{"word": "citation"}, {"word": "quote"}, {"word": "Quotation"}, {"word": "quote"}]
        return httpx2.Response(200, json=words)

    source = DatamuseSynonyms(client(httpx2.MockTransport(handle)))

    assert await source.synonyms("quotation", "en") == ("citation", "quote")
    assert sent[0].url.path == "/words"
    assert sent[0].url.params["rel_syn"] == "quotation"


async def test_datamuse_errors_propagate() -> None:
    source = DatamuseSynonyms(client(httpx2.MockTransport(lambda _: httpx2.Response(500))))

    with pytest.raises(httpx2.HTTPStatusError):
        await source.synonyms("quotation", "en")


async def test_wiktionary_reads_page_html() -> None:
    def handle(request: httpx2.Request) -> httpx2.Response:
        assert request.url.path == "/api/rest_v1/page/html/Haus"
        return httpx2.Response(200, text=PAGE)

    source = WiktionarySynonyms(client(httpx2.MockTransport(handle)))

    assert await source.synonyms("Haus", "de") == ("Zuhause", "Heim", "Gebäude")


async def test_wiktionary_missing_page_has_no_synonyms() -> None:
    source = WiktionarySynonyms(client(httpx2.MockTransport(lambda _: httpx2.Response(404))))

    assert await source.synonyms("Haus", "de") == ()


class Fixed:
    def __init__(self, *words: str) -> None:
        self.words = words

    async def synonyms(self, word: str, language: str) -> tuple[str, ...]:
        return self.words


async def test_combined_uses_datamuse_for_english_only() -> None:
    combined = CombinedSynonyms(Fixed("english"), Fixed("other"))

    assert await combined.synonyms("x", "en-GB") == ("english",)
    assert await combined.synonyms("x", "de") == ("other",)


async def test_culprit_relations_follow_the_linked_thesaurus() -> None:
    pages = {
        "/api/rest_v1/page/html/culprit": """
        <h2>English</h2><h4>Synonyms</h4>
        <ul><li>See also <a href="./Thesaurus%3Acriminal">Thesaurus:criminal</a></li></ul>
        <h4>Related terms</h4>
        <ul><li><span lang="en"><a href="./culpable">culpable</a></span></li></ul>
        <h2>French</h2><h4>Antonyms</h4>
        <span lang="en"><a href="./innocent">innocent</a></span>
        """,
        "/api/rest_v1/page/html/Thesaurus:criminal": """
        <h2>English</h2><h5>Synonyms</h5>
        <span lang="en"><a href="./culprit">culprit</a><a href="./criminal">criminal</a></span>
        <h5>Hyponyms</h5><span lang="en"><a href="./burglar">burglar</a></span>
        """,
    }
    source = WiktionaryRelations(
        client(
            httpx2.MockTransport(lambda request: httpx2.Response(200, text=pages[request.url.path]))
        ),
        Fixed(),
    )
    entry = await source.enrich(DictionaryEntry("culprit", ()), "culprit", "en")
    assert entry.synonyms == ("criminal",)
    assert entry.related == ("culpable",)
    assert not entry.antonyms
    assert any(item.url and item.url.endswith("Thesaurus:criminal") for item in entry.sources)


async def test_wiktionary_relations_keep_available_data_when_thesaurus_fails() -> None:
    def handle(request: httpx2.Request) -> httpx2.Response:
        if request.url.path.endswith("/hot"):
            return httpx2.Response(
                200,
                text="""
                <h2>English</h2><h3>Adjective</h3>
                <div class="nyms antonym"><span lang="en"><a href="./cold">cold</a></span></div>
                <h4>Synonyms</h4><a href="./Thesaurus:hot">See also</a>
            """,
            )
        return httpx2.Response(503)

    source = WiktionaryRelations(client(httpx2.MockTransport(handle)), Fixed("heated"))
    entry = await source.enrich(DictionaryEntry("hot", ()), "hot", "en-GB")
    assert entry.synonyms == ("heated",)
    assert entry.antonyms == ("cold",)
