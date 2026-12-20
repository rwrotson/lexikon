import logging

import httpx2

from app.config import DeepLSettings
from app.infra.http import create_client
from app.services.translation import TranslationRequest, TranslationUnavailableError

logger = logging.getLogger(__name__)

FREE_API_URL = "https://api-free.deepl.com"
PRO_API_URL = "https://api.deepl.com"
# DeepL requires a regional variant for these target languages.
TARGET_VARIANTS = {"EN": "EN-US", "PT": "PT-BR"}
STATUS_MESSAGES = {
    403: "DeepL rejected the API key",
    429: "DeepL rate limit reached; try again shortly",
    456: "DeepL character quota is exhausted",
}


def api_url(settings: DeepLSettings) -> str:
    """Select the configured URL, or the Free or Pro API by key type."""
    if settings.base_url is not None:
        return settings.base_url
    return FREE_API_URL if settings.api_key.get_secret_value().endswith(":fx") else PRO_API_URL


def source_code(language: str) -> str:
    """Map a language tag to a DeepL source code, which has no regional variants."""
    return language.split("-", 1)[0].upper()


def target_code(language: str) -> str:
    """Map a language tag to a DeepL target code."""
    code = language.upper()
    return TARGET_VARIANTS.get(code, code)


class DeepLTranslationProvider:
    """Translate words with the DeepL API, passing the sentence as context."""

    def __init__(self, client: httpx2.AsyncClient) -> None:
        self._client = client

    @classmethod
    def from_settings(
        cls, settings: DeepLSettings, *, proxy_url: str | None = None
    ) -> DeepLTranslationProvider:
        """Create a provider with its own connection pool."""
        key = settings.api_key.get_secret_value()
        client = create_client(
            api_url(settings),
            {"Authorization": f"DeepL-Auth-Key {key}"},
            settings.timeout,
            proxy_url=proxy_url,
        )
        return cls(client)

    async def suggest(self, request: TranslationRequest) -> str:
        """Translate one word; raise `TranslationUnavailableError` on any API failure."""
        payload: dict[str, object] = {
            "text": [request.text],
            "source_lang": source_code(request.source_language),
            "target_lang": target_code(request.target_language),
        }
        if request.context:
            payload["context"] = request.context
        try:
            response = await self._client.post("/v2/translate", json=payload)
            response.raise_for_status()
        except httpx2.HTTPStatusError as exc:
            status = exc.response.status_code
            logger.warning("DeepL request failed with HTTP %s", status)
            message = STATUS_MESSAGES.get(status, f"DeepL returned HTTP {status}")
            raise TranslationUnavailableError(message) from exc
        except httpx2.HTTPError as exc:
            logger.warning("DeepL is unreachable: %s", type(exc).__name__)
            raise TranslationUnavailableError("DeepL is unreachable") from exc
        try:
            return str(response.json()["translations"][0]["text"])
        except (ValueError, KeyError, IndexError, TypeError) as exc:
            raise TranslationUnavailableError("DeepL returned an unexpected response") from exc

    async def close(self) -> None:
        """Close the connection pool."""
        await self._client.aclose()
