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


class Sense(BaseModel):
    """One meaning of a word with usage examples."""

    definition: str = Field(min_length=1, max_length=2000)
    examples: list[Annotated[str, Field(max_length=2000)]] = Field(default=[], max_length=10)


class Lexeme(BaseModel):
    """Meanings of a word as one part of speech."""

    part_of_speech: str = Field(min_length=1, max_length=100)
    senses: list[Sense] = Field(max_length=20)


class DictionaryEntry(BaseModel):
    """Dictionary form, parts of speech, meanings and synonyms of a word."""

    headword: str = Field(min_length=1, max_length=200)
    lemma: str | None = Field(default=None, max_length=200)
    form_of: str | None = Field(default=None, max_length=1000)
    lexemes: list[Lexeme] = Field(max_length=10)
    source_url: str | None = Field(default=None, max_length=2048)
    synonyms: list[Annotated[str, Field(min_length=1, max_length=200)]] = Field(
        default=[], max_length=30
    )

    @classmethod
    def from_entry(cls, entry: dictionary.DictionaryEntry) -> DictionaryEntry:
        """Map a service entry to its wire form."""
        return cls(
            headword=entry.headword,
            lemma=entry.lemma,
            form_of=entry.form_of,
            lexemes=[
                Lexeme(
                    part_of_speech=lexeme.part_of_speech,
                    senses=[
                        Sense(definition=sense.definition, examples=list(sense.examples))
                        for sense in lexeme.senses
                    ],
                )
                for lexeme in entry.lexemes
            ],
            source_url=entry.source_url,
            synonyms=list(entry.synonyms),
        )

    def to_entry(self) -> dictionary.DictionaryEntry:
        """Map the wire form to a service entry."""
        return dictionary.DictionaryEntry(
            headword=self.headword,
            lemma=self.lemma,
            form_of=self.form_of,
            lexemes=tuple(
                dictionary.Lexeme(
                    lexeme.part_of_speech,
                    tuple(
                        dictionary.Sense(sense.definition, tuple(sense.examples))
                        for sense in lexeme.senses
                    ),
                )
                for lexeme in self.lexemes
            ),
            source_url=self.source_url,
            synonyms=tuple(self.synonyms),
        )
