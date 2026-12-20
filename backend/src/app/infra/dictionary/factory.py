from typing import Protocol

from app.config import WiktionarySettings
from app.infra.dictionary.stub import StubDictionaryProvider
from app.services.dictionary import DictionaryProvider


class ClosableDictionaryProvider(DictionaryProvider, Protocol):
    """A dictionary provider whose resources the application lifespan releases."""

    async def close(self) -> None:
        """Release clients and connections."""
        ...


def create_dictionary(
    settings: WiktionarySettings | None, *, proxy_url: str | None = None
) -> ClosableDictionaryProvider:
    """Use Wiktionary when configured, otherwise the local stub."""
    if settings is None:
        return StubDictionaryProvider()
    try:
        # Imported lazily because httpx2 comes from the optional wiktionary extra.
        from app.infra.dictionary.wiktionary import WiktionaryDictionaryProvider  # noqa: PLC0415
    except ModuleNotFoundError as exc:
        if exc.name != "httpx2":
            raise
        raise RuntimeError("Install the 'wiktionary' extra to configure Wiktionary") from exc
    return WiktionaryDictionaryProvider.from_settings(settings, proxy_url=proxy_url)
