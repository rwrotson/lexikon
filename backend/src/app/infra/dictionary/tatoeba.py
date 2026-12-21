from typing import Any

import httpx2

from app.config import TatoebaSettings
from app.infra.dictionary.cache import TTLCache
from app.infra.dictionary.languages import TATOEBA_LANGUAGES, base_code
from app.infra.http import create_client
from app.services.dictionary import Example, Source

MAX_EXAMPLES = 3
MAX_SENTENCE = 500
# Search is fuzzy, so ask for more sentences than needed and keep those containing the word.
FETCH_LIMIT = 15
TATOEBA_SOURCE = Source("Tatoeba", "https://tatoeba.org", "CC BY 2.0 FR")


def parse_sentences(data: dict[str, Any], text: str) -> tuple[Example, ...]:
    """Pick sentences that contain the word, each with its first translation."""
    needle = text.casefold()
    examples: list[Example] = []
    for sentence in data["data"]:
        sentence_text = str(sentence["text"]).strip()
        if needle not in sentence_text.casefold() or len(sentence_text) > MAX_SENTENCE:
            continue
        translations = sentence.get("translations") or ()
        translation = str(translations[0]["text"]).strip() if translations else None
        owner = sentence.get("owner")
        examples.append(
            Example(sentence_text, translation, f"Tatoeba, {owner}" if owner else "Tatoeba")
        )
        if len(examples) == MAX_EXAMPLES:
            break
    return tuple(examples)


class TatoebaExamples:
    """Example sentences with translations from Tatoeba (CC BY), which needs no key."""

    def __init__(self, client: httpx2.AsyncClient, cache_ttl: float = 3600.0) -> None:
        self._client = client
        self._cache: TTLCache[tuple[Example, ...]] = TTLCache(cache_ttl)

    @classmethod
    def from_settings(
        cls, settings: TatoebaSettings, *, user_agent: str, proxy_url: str | None = None
    ) -> TatoebaExamples:
        """Create a source with its own connection pool."""
        client = create_client(
            settings.base_url,
            {"User-Agent": user_agent},
            settings.timeout,
            proxy_url=proxy_url,
        )
        return cls(client, settings.cache_ttl)

    async def examples(
        self, text: str, language: str, native_language: str | None
    ) -> tuple[Example, ...]:
        """Sentences in the language, translated into the native one when it is known."""
        code = TATOEBA_LANGUAGES.get(base_code(language))
        if code is None:
            return ()
        target = TATOEBA_LANGUAGES.get(base_code(native_language)) if native_language else None
        params = {
            "lang": code,
            "q": text,
            "sort": "relevance",
            "limit": str(FETCH_LIMIT),
            "is_unapproved": "no",
        }
        if target is not None and target != code:
            params["trans:lang"] = target
        key = tuple(params.items())
        if (cached := self._cache.get(key)) is not None:
            return cached[0]
        response = await self._client.get("/v1/sentences", params=params)
        response.raise_for_status()
        examples = parse_sentences(response.json(), text)
        self._cache.put(key, examples)
        return examples

    async def close(self) -> None:
        """Close the connection pool."""
        await self._client.aclose()
