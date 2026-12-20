import asyncio

from wordfreq import zipf_frequency

from app.config import FrequencySettings
from app.infra.dictionary.languages import base_code
from app.services.dictionary import Frequency, Source

WORDFREQ_SOURCE = Source("wordfreq", "https://github.com/rspeer/wordfreq", "CC BY-SA 4.0")
# Lower Zipf bound of each band; Zipf 3 is one word per million, 6 one per thousand.
BANDS = (
    (6.0, "very_common"),
    (5.0, "common"),
    (4.0, "frequent"),
    (3.0, "uncommon"),
    (0.0, "rare"),
)


def band_for(zipf: float) -> str:
    """Name the frequency band of a Zipf value."""
    return next(name for bound, name in BANDS if zipf >= bound)


class WordfreqFrequency:
    """Word frequency from the offline wordfreq package."""

    def __init__(self, wordlist: str = "best") -> None:
        self._wordlist = wordlist

    @classmethod
    def from_settings(cls, settings: FrequencySettings) -> WordfreqFrequency:
        """Create a source with the configured word list."""
        return cls(settings.wordlist)

    async def frequency(self, word: str, language: str) -> Frequency | None:
        """Return the word's Zipf frequency; None when the language or word is unknown."""
        # The first call per language loads a word list from disk, so keep it off the event loop.
        zipf = await asyncio.to_thread(zipf_frequency, word, base_code(language), self._wordlist)
        return Frequency("wordfreq", band_for(zipf), zipf) if zipf > 0 else None

    async def close(self) -> None:
        """Release nothing; the word lists are in memory."""
