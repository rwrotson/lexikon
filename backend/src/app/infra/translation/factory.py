from typing import Protocol

from app.config import DeepLSettings
from app.infra.translation.stub import StubTranslationProvider
from app.services.translation import TranslationProvider


class ClosableTranslationProvider(TranslationProvider, Protocol):
    """A translation provider whose resources the application lifespan releases."""

    async def close(self) -> None:
        """Release clients and connections."""
        ...


def create_translator(
    settings: DeepLSettings | None, *, proxy_url: str | None = None
) -> ClosableTranslationProvider:
    """Use DeepL when configured, otherwise the local stub."""
    if settings is None:
        return StubTranslationProvider()
    try:
        # Imported lazily because httpx2 comes from the optional deepl extra.
        from app.infra.translation.deepl import DeepLTranslationProvider  # noqa: PLC0415
    except ModuleNotFoundError as exc:
        if exc.name != "httpx2":
            raise
        raise RuntimeError("Install the 'deepl' extra to configure DeepL") from exc
    return DeepLTranslationProvider.from_settings(settings, proxy_url=proxy_url)
