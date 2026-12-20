from typing import Protocol

from app.config import FrequencySettings, KaikkiSettings, TatoebaSettings, WiktionarySettings
from app.infra.dictionary.stub import StubDictionaryProvider
from app.services.dictionary import DictionaryProvider


class ClosableDictionaryProvider(DictionaryProvider, Protocol):
    """A dictionary provider whose resources the application lifespan releases."""

    async def close(self) -> None:
        """Release clients and connections."""
        ...


def missing_extra(exc: ModuleNotFoundError, module: str, extra: str, feature: str) -> RuntimeError:
    """Explain which extra provides a module that a configured feature needs."""
    if exc.name != module:
        raise exc
    return RuntimeError(f"Install the '{extra}' extra to configure {feature}")


def create_dictionary(
    settings: WiktionarySettings | None,
    *,
    kaikki: KaikkiSettings | None = None,
    tatoeba: TatoebaSettings | None = None,
    frequency: FrequencySettings | None = None,
    proxy_url: str | None = None,
) -> ClosableDictionaryProvider:
    """Combine the configured sources; use the local stub when none is configured."""
    if settings is None and kaikki is None and tatoeba is None and frequency is None:
        return StubDictionaryProvider()
    base: ClosableDictionaryProvider | None = None
    if settings is not None:
        try:
            # Imported lazily because httpx2 comes from an optional extra.
            from app.infra.dictionary.wiktionary import (  # noqa: PLC0415
                WiktionaryDictionaryProvider,
            )
        except ModuleNotFoundError as exc:
            raise missing_extra(exc, "httpx2", "wiktionary", "Wiktionary") from exc
        base = WiktionaryDictionaryProvider.from_settings(settings, proxy_url=proxy_url)
    if kaikki is None and tatoeba is None and frequency is None:
        return base or StubDictionaryProvider()
    try:
        from app.infra.dictionary.combined import EnrichedDictionaryProvider  # noqa: PLC0415
        from app.infra.dictionary.kaikki import KaikkiDictionary  # noqa: PLC0415
        from app.infra.dictionary.tatoeba import TatoebaExamples  # noqa: PLC0415

        kaikki_source = (
            KaikkiDictionary.from_settings(kaikki, proxy_url=proxy_url) if kaikki else None
        )
        examples = TatoebaExamples.from_settings(tatoeba, proxy_url=proxy_url) if tatoeba else None
        frequency_source = None
        if frequency is not None:
            from app.infra.dictionary.frequency import WordfreqFrequency  # noqa: PLC0415

            frequency_source = WordfreqFrequency.from_settings(frequency)
    except ModuleNotFoundError as exc:
        if exc.name == "wordfreq":
            raise missing_extra(exc, "wordfreq", "lexicon", "word frequencies") from exc
        raise missing_extra(exc, "httpx2", "lexicon", "kaikki.org and Tatoeba") from exc
    return EnrichedDictionaryProvider(base, kaikki_source, examples, frequency_source)
