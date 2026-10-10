import pytest

from app.services.dictionary import look_up_word
from app.services.errors import InvalidInputError, NotFoundError
from tests.fakes import FakeDictionary


async def test_lookup_collapses_whitespace() -> None:
    dictionary = FakeDictionary()

    entry = await look_up_word("  ice \n cream ", "en", dictionary)

    assert entry.headword == "ice cream"
    assert dictionary.requests == [("ice cream", "en")]


async def test_blank_text_is_invalid() -> None:
    with pytest.raises(InvalidInputError):
        await look_up_word(" \t", "en", FakeDictionary())


async def test_missing_entry_is_not_found() -> None:
    with pytest.raises(NotFoundError, match="Haus"):
        await look_up_word("Haus", "de", FakeDictionary(missing=True))
