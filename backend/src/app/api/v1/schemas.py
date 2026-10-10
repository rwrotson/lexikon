from datetime import UTC, datetime
from typing import Annotated

from pydantic import Field, PlainSerializer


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
