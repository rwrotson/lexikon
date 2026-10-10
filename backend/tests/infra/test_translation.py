import json
import sys

import httpx2
import pytest
from pydantic import SecretStr

from app.config import DeepLSettings
from app.infra.translation import deepl
from app.infra.translation.deepl import DeepLTranslationProvider, api_url
from app.infra.translation.factory import create_translator
from app.infra.translation.stub import StubTranslationProvider
from app.services.translation import TranslationRequest, TranslationUnavailableError

REQUEST = TranslationRequest("Haus", "de", "en", "Das Haus ist alt.")


def provider(handler: httpx2.MockTransport) -> DeepLTranslationProvider:
    return DeepLTranslationProvider(
        httpx2.AsyncClient(base_url="https://deepl.test", transport=handler)
    )


async def test_stub_marks_its_placeholder() -> None:
    stub = StubTranslationProvider()
    assert await stub.suggest(REQUEST) == "«Haus» [de→en]"
    await stub.close()


@pytest.mark.parametrize(
    ("key", "base_url", "expected"),
    [
        ("abc:fx", None, "https://api-free.deepl.com"),
        ("abc", None, "https://api.deepl.com"),
        ("abc:fx", "https://proxy.test", "https://proxy.test"),
    ],
)
def test_api_url_follows_key_type(key: str, base_url: str | None, expected: str) -> None:
    assert api_url(DeepLSettings(api_key=SecretStr(key), base_url=base_url)) == expected


async def test_deepl_sends_codes_and_context() -> None:
    sent: list[httpx2.Request] = []

    def handle(request: httpx2.Request) -> httpx2.Response:
        sent.append(request)
        return httpx2.Response(200, json={"translations": [{"text": "house"}]})

    translator = provider(httpx2.MockTransport(handle))

    assert await translator.suggest(REQUEST) == "house"
    assert json.loads(sent[0].content) == {
        "text": ["Haus"],
        "source_lang": "DE",
        "target_lang": "EN-US",
        "context": "Das Haus ist alt.",
    }
    assert sent[0].url.path == "/v2/translate"

    await translator.suggest(TranslationRequest("casa", "pt-BR", "zh"))
    assert json.loads(sent[1].content) == {
        "text": ["casa"],
        "source_lang": "PT",
        "target_lang": "ZH",
    }
    await translator.close()


@pytest.mark.parametrize(
    ("status", "message"),
    [(456, "quota"), (403, "API key"), (429, "rate limit"), (500, "HTTP 500")],
)
async def test_deepl_errors_become_unavailable(status: int, message: str) -> None:
    translator = provider(httpx2.MockTransport(lambda _: httpx2.Response(status)))

    with pytest.raises(TranslationUnavailableError, match=message):
        await translator.suggest(REQUEST)


async def test_deepl_network_failure_becomes_unavailable() -> None:
    def fail(request: httpx2.Request) -> httpx2.Response:
        raise httpx2.ConnectError("refused", request=request)

    with pytest.raises(TranslationUnavailableError, match="unreachable"):
        await provider(httpx2.MockTransport(fail)).suggest(REQUEST)


@pytest.mark.parametrize("body", [b"not json", b"{}", b'{"translations": []}'])
async def test_deepl_unexpected_body_becomes_unavailable(body: bytes) -> None:
    translator = provider(httpx2.MockTransport(lambda _: httpx2.Response(200, content=body)))

    with pytest.raises(TranslationUnavailableError, match="unexpected"):
        await translator.suggest(REQUEST)


async def test_factory_uses_stub_without_deepl_settings() -> None:
    assert isinstance(create_translator(None), StubTranslationProvider)


async def test_factory_creates_deepl_client_with_auth_header() -> None:
    translator = create_translator(DeepLSettings(api_key=SecretStr("secret:fx"), timeout=2))

    assert isinstance(translator, DeepLTranslationProvider)
    client = translator._client
    assert client.headers["Authorization"] == "DeepL-Auth-Key secret:fx"
    assert str(client.base_url).startswith("https://api-free.deepl.com")
    await translator.close()


def test_factory_reports_missing_extra(monkeypatch: pytest.MonkeyPatch) -> None:
    monkeypatch.delitem(sys.modules, deepl.__name__)
    monkeypatch.setitem(sys.modules, "httpx2", None)

    with pytest.raises(RuntimeError, match="'deepl' extra"):
        create_translator(DeepLSettings(api_key=SecretStr("key")))


def test_factory_does_not_hide_other_import_errors(monkeypatch: pytest.MonkeyPatch) -> None:
    monkeypatch.setitem(sys.modules, deepl.__name__, None)

    with pytest.raises(ModuleNotFoundError):
        create_translator(DeepLSettings(api_key=SecretStr("key")))
