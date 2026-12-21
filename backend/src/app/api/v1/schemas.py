from dataclasses import asdict
from datetime import UTC, datetime
from typing import Annotated

from pydantic import BaseModel, Field, PlainSerializer

from app.services import dictionary


def format_timestamp(value: datetime) -> str:
    """Format a timestamp as UTC ISO 8601 with whole seconds, as Swift's `.iso8601` expects."""
    return value.astimezone(UTC).replace(microsecond=0).isoformat().replace("+00:00", "Z")


LanguageCode = Annotated[
    str,
    Field(
        pattern=r"^[a-z]{2,3}(-[A-Za-z0-9]{2,8})?$",
        max_length=16,
        description="BCP 47 language tag such as `en` or `pt-BR`",
        examples=["en"],
    ),
]
Timestamp = Annotated[datetime, PlainSerializer(format_timestamp, return_type=str)]


Text = Annotated[str, Field(min_length=1, max_length=200)]
TextList = Annotated[list[Text], Field(max_length=30)]


class Example(BaseModel):
    """A sentence using the word, with its translation and source when known."""

    text: str = Field(min_length=1, max_length=2000)
    translation: str | None = Field(default=None, max_length=2000)
    source: str | None = Field(default=None, max_length=200)


class Sense(BaseModel):
    """One meaning of a word with usage examples."""

    definition: str = Field(min_length=1, max_length=2000)
    examples: list[Annotated[str, Field(max_length=2000)]] = Field(default=[], max_length=10)
    labels: list[Text] = Field(default=[], max_length=20)
    synonyms: TextList = []
    antonyms: TextList = []
    translated_examples: list[Example] = Field(default=[], max_length=10)


class Lexeme(BaseModel):
    """Meanings of a word as one part of speech."""

    part_of_speech: str = Field(min_length=1, max_length=100)
    senses: list[Sense] = Field(max_length=20)


class Pronunciation(BaseModel):
    """IPA transcription and recording of one pronunciation, with its region."""

    ipa: str | None = Field(default=None, max_length=200)
    region: str | None = Field(default=None, max_length=100)
    audio_url: str | None = Field(default=None, max_length=2048)


class Form(BaseModel):
    """An inflected form and its grammatical tags."""

    form: Text
    tags: list[Text] = Field(default=[], max_length=20)


class Grammar(BaseModel):
    """Gender and inflected forms of a word."""

    gender: str | None = Field(default=None, max_length=100)
    forms: list[Form] = Field(default=[], max_length=50)


class Frequency(BaseModel):
    """How common a word is: a readable band and a Zipf value."""

    source: str = Field(min_length=1, max_length=100)
    band: str | None = Field(default=None, max_length=100)
    zipf: float | None = Field(default=None, ge=0, le=10)


class Source(BaseModel):
    """Origin of entry data with its license."""

    name: str = Field(min_length=1, max_length=100)
    url: str | None = Field(default=None, max_length=2048)
    license: str | None = Field(default=None, max_length=100)


class DictionaryEntry(BaseModel):
    """Dictionary form, parts of speech, meanings, pronunciation and related words."""

    headword: str = Field(min_length=1, max_length=200)
    lemma: str | None = Field(default=None, max_length=200)
    form_of: str | None = Field(default=None, max_length=1000)
    lexemes: list[Lexeme] = Field(max_length=10)
    source_url: str | None = Field(default=None, max_length=2048)
    synonyms: TextList = []
    antonyms: TextList = []
    derived: TextList = []
    collocations: TextList = []
    related: TextList = []
    pronunciations: list[Pronunciation] = Field(default=[], max_length=10)
    etymology: str | None = Field(default=None, max_length=5000)
    grammar: Grammar | None = None
    examples: list[Example] = Field(default=[], max_length=10)
    frequency: Frequency | None = None
    sources: list[Source] = Field(default=[], max_length=10)
    monolingual_lexemes: list[Lexeme] = Field(default=[], max_length=10)

    @classmethod
    def from_entry(cls, entry: dictionary.DictionaryEntry) -> DictionaryEntry:
        """Map a service entry to its wire form."""
        return cls.model_validate(asdict(entry))

    def to_entry(self) -> dictionary.DictionaryEntry:
        """Map the wire form to a service entry."""
        return dictionary.entry_from_data(self.model_dump())
