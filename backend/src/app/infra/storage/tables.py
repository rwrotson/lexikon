from datetime import datetime
from typing import Any
from uuid import UUID

from sqlalchemy import (
    ARRAY,
    Boolean,
    DateTime,
    Float,
    ForeignKey,
    Index,
    Integer,
    SmallInteger,
    String,
    Text,
    false,
    text,
    true,
)
from sqlalchemy.dialects.postgresql import JSONB
from sqlalchemy.orm import Mapped, mapped_column

from app.infra.storage.models import Base
from app.services.accounts import Theme

LANGUAGE_LENGTH = 16
WORD_TEXT_UNIQUE_INDEX = "uq_words_user_language_text"


class UserRow(Base):
    """Map users, each owning a dictionary and API tokens."""

    __tablename__ = "users"

    id: Mapped[UUID] = mapped_column(primary_key=True)
    email: Mapped[str] = mapped_column(String(320), unique=True)
    native_language: Mapped[str] = mapped_column(String(LANGUAGE_LENGTH))
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True))
    # Unused since the password login was removed; never loaded. A later migration drops it.
    password_hash: Mapped[str | None] = mapped_column(String(255), deferred=True)
    oidc_subject: Mapped[str | None] = mapped_column(String(255), unique=True)
    show_dictionary_sources: Mapped[bool] = mapped_column(Boolean, server_default=true())
    theme: Mapped[Theme] = mapped_column(String(6), server_default="system")
    default_word_language: Mapped[str | None] = mapped_column(String(LANGUAGE_LENGTH))
    show_review_context_before_answer: Mapped[bool] = mapped_column(Boolean, server_default=true())


class ApiTokenRow(Base):
    """Map API tokens stored as SHA-256 hashes."""

    __tablename__ = "api_tokens"

    id: Mapped[UUID] = mapped_column(primary_key=True)
    user_id: Mapped[UUID] = mapped_column(ForeignKey("users.id", ondelete="CASCADE"), index=True)
    token_hash: Mapped[str] = mapped_column(String(64), unique=True)
    name: Mapped[str] = mapped_column(String(100))
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True))
    last_used_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))


class WebSessionRow(Base):
    """Unused since the password login was removed; a later migration drops the table."""

    __tablename__ = "web_sessions"

    id: Mapped[UUID] = mapped_column(primary_key=True)
    user_id: Mapped[UUID] = mapped_column(ForeignKey("users.id", ondelete="CASCADE"), index=True)
    token_hash: Mapped[str] = mapped_column(String(64), unique=True)
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True))
    expires_at: Mapped[datetime] = mapped_column(DateTime(timezone=True))
    last_used_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))


EMPTY_ARRAY = text("'{}'::text[]")


class WordRow(Base):
    """Map saved words with their SM-2 review schedule."""

    __tablename__ = "words"
    __table_args__ = (
        Index(WORD_TEXT_UNIQUE_INDEX, "user_id", "language", text("lower(text)"), unique=True),
        Index("ix_words_user_id_due_at", "user_id", "due_at"),
        Index("ix_words_user_id_created_at", "user_id", "created_at"),
    )

    id: Mapped[UUID] = mapped_column(primary_key=True)
    user_id: Mapped[UUID] = mapped_column(ForeignKey("users.id", ondelete="CASCADE"))
    language: Mapped[str] = mapped_column(String(LANGUAGE_LENGTH))
    text: Mapped[str] = mapped_column(String(200))
    translation: Mapped[str] = mapped_column(String(500))
    native_language: Mapped[str] = mapped_column(String(LANGUAGE_LENGTH))
    context: Mapped[str | None] = mapped_column(Text)
    source_app: Mapped[str | None] = mapped_column(String(200))
    source_url: Mapped[str | None] = mapped_column(String(2048))
    entry: Mapped[dict[str, Any] | None] = mapped_column(JSONB)
    entry_edited: Mapped[bool] = mapped_column(Boolean, default=False, server_default=false())
    notes: Mapped[str | None] = mapped_column(Text)
    tags: Mapped[list[str]] = mapped_column(ARRAY(Text), default=list, server_default=EMPTY_ARRAY)
    own_examples: Mapped[list[str]] = mapped_column(
        ARRAY(Text), default=list, server_default=EMPTY_ARRAY
    )
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True))
    updated_at: Mapped[datetime] = mapped_column(DateTime(timezone=True))
    due_at: Mapped[datetime] = mapped_column(DateTime(timezone=True))
    interval_days: Mapped[int] = mapped_column(Integer)
    ease: Mapped[float] = mapped_column(Float)
    repetitions: Mapped[int] = mapped_column(Integer)


class ReviewRow(Base):
    """Map one graded exercise answer for a word."""

    __tablename__ = "reviews"

    id: Mapped[UUID] = mapped_column(primary_key=True)
    word_id: Mapped[UUID] = mapped_column(ForeignKey("words.id", ondelete="CASCADE"), index=True)
    reviewed_at: Mapped[datetime] = mapped_column(DateTime(timezone=True))
    exercise_type: Mapped[str] = mapped_column(String(32))
    grade: Mapped[int] = mapped_column(SmallInteger)
    # The assigned interval and the schedule it replaced; null for reviews stored before 0006.
    interval_days: Mapped[int | None] = mapped_column(Integer)
    previous_due_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))
    previous_interval_days: Mapped[int | None] = mapped_column(Integer)
    previous_ease: Mapped[float | None] = mapped_column(Float)
    previous_repetitions: Mapped[int | None] = mapped_column(Integer)
