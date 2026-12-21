from typing import Protocol

import structlog
from pydantic import BaseModel

from app.config import FrequencySettings, KaikkiSettings, TatoebaSettings, WiktionarySettings
from app.infra.dictionary.stub import StubDictionaryProvider
from app.services.dictionary import DictionaryProvider

LOGGER = structlog.get_logger()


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


def wanted[S: BaseModel](source: S | None, wiktionary: WiktionarySettings | None) -> S | None:
    """Return an enabled source: any with Wiktionary configured, else only explicit ones."""
    if source is None or not getattr(source, "enabled", True):
        return None
    if wiktionary is None and not source.model_fields_set:
        return None
    return source


def user_agent(source: KaikkiSettings | TatoebaSettings, fallback: str | None, name: str) -> str:
    """Pick the source's own User-Agent or the Wiktionary one."""
    agent = source.user_agent or fallback
    if agent is None:
        raise RuntimeError(f"Set APP_{name}__USER_AGENT or configure Wiktionary")
    return agent


def create_dictionary(
    settings: WiktionarySettings | None,
    *,
    kaikki: KaikkiSettings | None = None,
    tatoeba: TatoebaSettings | None = None,
    frequency: FrequencySettings | None = None,
    proxy_url: str | None = None,
) -> ClosableDictionaryProvider:
    """Combine the configured sources; use the local stub when none is configured."""
    base = None
    if settings is not None:
        try:
            # Imported lazily because httpx2 comes from an optional extra.
            from app.infra.dictionary.wiktionary import (  # noqa: PLC0415
                WiktionaryDictionaryProvider,
            )
        except ModuleNotFoundError as exc:
            raise missing_extra(exc, "httpx2", "wiktionary", "Wiktionary") from exc
        base = WiktionaryDictionaryProvider.from_settings(settings, proxy_url=proxy_url)
    # Without Wiktionary only sources the operator configured explicitly are used.
    kaikki_on = wanted(kaikki, settings)
    tatoeba_on = wanted(tatoeba, settings)
    frequency_on = wanted(frequency, settings)
    if kaikki_on is None and tatoeba_on is None and frequency_on is None:
        return base or StubDictionaryProvider()
    explicit = any(
        source is not None and source.model_fields_set
        for source in (kaikki_on, tatoeba_on, frequency_on)
    )
    agent = settings.user_agent if settings is not None else None
    try:
        from app.infra.dictionary.combined import EnrichedDictionaryProvider  # noqa: PLC0415
        from app.infra.dictionary.kaikki import KaikkiDictionary  # noqa: PLC0415
        from app.infra.dictionary.tatoeba import TatoebaExamples  # noqa: PLC0415

        kaikki_source = (
            KaikkiDictionary.from_settings(
                kaikki_on, user_agent=user_agent(kaikki_on, agent, "KAIKKI"), proxy_url=proxy_url
            )
            if kaikki_on
            else None
        )
        examples = (
            TatoebaExamples.from_settings(
                tatoeba_on, user_agent=user_agent(tatoeba_on, agent, "TATOEBA"), proxy_url=proxy_url
            )
            if tatoeba_on
            else None
        )
        frequency_source = None
        if frequency_on is not None:
            from app.infra.dictionary.frequency import WordfreqFrequency  # noqa: PLC0415

            frequency_source = WordfreqFrequency.from_settings(frequency_on)
    except ModuleNotFoundError as exc:
        if not explicit:
            LOGGER.warning(
                "dictionary_enrichment_unavailable", missing=exc.name, hint="install extra lexicon"
            )
            return base or StubDictionaryProvider()
        if exc.name == "wordfreq":
            raise missing_extra(exc, "wordfreq", "lexicon", "word frequencies") from exc
        raise missing_extra(exc, "httpx2", "lexicon", "kaikki.org and Tatoeba") from exc
    return EnrichedDictionaryProvider(
        base, kaikki_source, examples, frequency_source, base.enrich_relations if base else None
    )
