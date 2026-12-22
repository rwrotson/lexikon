from collections.abc import Iterator, Sequence
from contextlib import contextmanager
from dataclasses import asdict
from datetime import datetime, timedelta
from types import TracebackType
from typing import Any, Self
from uuid import UUID

from sqlalchemy import (
    ARRAY,
    ColumnElement,
    Text,
    and_,
    cast,
    collate,
    delete,
    func,
    literal,
    or_,
    select,
    true,
    tuple_,
    update,
)
from sqlalchemy.exc import IntegrityError, InterfaceError, OperationalError
from sqlalchemy.exc import TimeoutError as PoolTimeoutError
from sqlalchemy.ext.asyncio import AsyncSession, AsyncSessionTransaction

from app.core.metrics import observe_database_operation
from app.infra.storage.tables import (
    WORD_TEXT_UNIQUE_INDEX,
    ApiTokenRow,
    ReviewRow,
    UserRow,
    WebSessionRow,
    WordRow,
)
from app.services.accounts import (
    ApiToken,
    InterfacePreferences,
    PreferenceChanges,
    SessionOwner,
    TokenOwner,
    User,
    UserAlreadyExistsError,
    WebSession,
)
from app.services.dictionary import DictionaryEntry, entry_from_data
from app.services.errors import UnavailableError
from app.services.reviews import (
    DIFFICULT_MISSES,
    DIFFICULT_WINDOW,
    PASSING_GRADE,
    DictionaryOverview,
    LanguageOverview,
    QueueCounts,
    Review,
    TagCount,
)
from app.services.words import (
    MATURE_INTERVAL_DAYS,
    Schedule,
    Word,
    WordAlreadyExistsError,
    WordCursor,
    WordFilter,
    WordSort,
    WordStatus,
)

BACKEND = "postgres_orm"
USER_UNIQUE_CONSTRAINTS = frozenset({"users_email_key", "users_oidc_subject_key"})
# Language-neutral ICU order: ignores case and accents until the letters are equal.
TEXT_COLLATION = "und-x-icu"


def violated_constraint(error: IntegrityError) -> str | None:
    """Return the name of the constraint or unique index a PostgreSQL error reports."""
    diagnostics = getattr(error.orig, "diag", None)
    return getattr(diagnostics, "constraint_name", None)


@contextmanager
def reject_existing_user(name: str) -> Iterator[None]:
    """Translate a violated unique email or subject into a service error."""
    try:
        yield
    except IntegrityError as exc:
        if violated_constraint(exc) in USER_UNIQUE_CONSTRAINTS:
            raise UserAlreadyExistsError(name) from exc
        raise


def to_user(row: UserRow) -> User:
    """Map a user row to the service type."""
    return User(
        id=row.id,
        email=row.email,
        native_language=row.native_language,
        created_at=row.created_at,
        preferences=InterfacePreferences(
            show_dictionary_sources=row.show_dictionary_sources,
            theme=row.theme,
            default_word_language=row.default_word_language,
            show_review_context_before_answer=row.show_review_context_before_answer,
        ),
    )


def to_token(row: ApiTokenRow) -> ApiToken:
    """Map a token row to the service type."""
    return ApiToken(
        id=row.id,
        user_id=row.user_id,
        name=row.name,
        created_at=row.created_at,
        last_used_at=row.last_used_at,
    )


def to_session(row: WebSessionRow) -> WebSession:
    """Map a session row to the service type."""
    return WebSession(
        id=row.id,
        user_id=row.user_id,
        created_at=row.created_at,
        expires_at=row.expires_at,
        last_used_at=row.last_used_at,
    )


def entry_to_json(entry: DictionaryEntry | None) -> dict[str, Any] | None:
    """Serialize a dictionary entry for a JSONB column."""
    return asdict(entry) if entry is not None else None


def entry_from_json(data: dict[str, Any] | None) -> DictionaryEntry | None:
    """Read a dictionary entry stored by `entry_to_json`; fields added later default to empty."""
    return entry_from_data(data) if data is not None else None


def to_word(row: WordRow) -> Word:
    """Map a word row to the service type."""
    return Word(
        id=row.id,
        user_id=row.user_id,
        text=row.text,
        language=row.language,
        translation=row.translation,
        native_language=row.native_language,
        context=row.context,
        source_app=row.source_app,
        source_url=row.source_url,
        created_at=row.created_at,
        updated_at=row.updated_at,
        schedule=Schedule(
            due_at=row.due_at,
            interval_days=row.interval_days,
            ease=row.ease,
            repetitions=row.repetitions,
        ),
        entry=entry_from_json(row.entry),
        entry_edited=row.entry_edited,
        notes=row.notes,
        tags=tuple(row.tags),
        own_examples=tuple(row.own_examples),
    )


def like_pattern(text: str) -> str:
    """Build an ILIKE pattern that matches the text literally anywhere in a value."""
    escaped = text.replace("\\", "\\\\").replace("%", "\\%").replace("_", "\\_")
    return f"%{escaped}%"


def status_condition(status: WordStatus) -> ColumnElement[bool]:
    """Express `app.services.words.word_status` as a SQL condition."""
    match status:
        case "new":
            return WordRow.interval_days == 0
        case "learning":
            return and_(WordRow.interval_days > 0, WordRow.interval_days < MATURE_INTERVAL_DAYS)
        case "mature":
            return WordRow.interval_days >= MATURE_INTERVAL_DAYS


def difficult_condition() -> ColumnElement[bool]:
    """Express `app.services.reviews.is_difficult` as a SQL condition on a word."""
    recent = (
        select(ReviewRow.grade)
        .where(ReviewRow.word_id == WordRow.id)
        .order_by(ReviewRow.reviewed_at.desc(), ReviewRow.id.desc())
        .limit(DIFFICULT_WINDOW)
        .correlate(WordRow)
        .subquery()
    )
    misses = select(func.count()).select_from(recent).where(recent.c.grade < PASSING_GRADE)
    return misses.scalar_subquery() >= DIFFICULT_MISSES


def due_condition(now: datetime) -> ColumnElement[bool]:
    """Match reviewed words due by `now`."""
    return and_(WordRow.interval_days > 0, WordRow.due_at <= now)


def sort_expression(sort: WordSort) -> ColumnElement[Any]:
    """Express `app.services.words.sort_key` as a SQL expression."""
    match sort:
        case "created":
            return WordRow.created_at.expression
        case "text":
            return collate(WordRow.text, TEXT_COLLATION)
        case "due":
            return WordRow.due_at.expression
        case "difficulty":
            return WordRow.ease.expression


def filter_condition(word_filter: WordFilter) -> ColumnElement[bool]:
    """Combine the filter's fields; an empty filter matches every word."""
    conditions: list[ColumnElement[bool]] = []
    if word_filter.query:
        pattern = like_pattern(word_filter.query)
        conditions.append(
            or_(
                WordRow.text.ilike(pattern, escape="\\"),
                WordRow.translation.ilike(pattern, escape="\\"),
            )
        )
    if word_filter.language:
        conditions.append(WordRow.language == word_filter.language)
    if word_filter.status:
        conditions.append(status_condition(word_filter.status))
    if word_filter.tag:
        tag = func.unnest(WordRow.tags).column_valued("tag")
        conditions.append(func.lower(word_filter.tag).in_(select(func.lower(tag))))
    if word_filter.difficult:
        conditions.append(difficult_condition())
    if word_filter.ids:
        conditions.append(WordRow.id.in_(word_filter.ids))
    return and_(true(), *conditions)


def word_values(word: Word) -> dict[str, Any]:
    """Return the columns of a word row that edits and reviews change."""
    return {
        "text": word.text,
        "translation": word.translation,
        "context": word.context,
        "source_url": word.source_url,
        "entry": entry_to_json(word.entry),
        "entry_edited": word.entry_edited,
        "notes": word.notes,
        "tags": list(word.tags),
        "own_examples": list(word.own_examples),
        "updated_at": word.updated_at,
        "due_at": word.schedule.due_at,
        "interval_days": word.schedule.interval_days,
        "ease": word.schedule.ease,
        "repetitions": word.schedule.repetitions,
    }


class PostgresUserRepository:
    """Persist users through a request-scoped session."""

    def __init__(self, session: AsyncSession) -> None:
        self._session = session

    async def add(self, user: User, subject: str | None = None) -> None:
        """Flush a new user, translating a taken email or subject into a service error."""
        row = UserRow(
            id=user.id,
            email=user.email,
            native_language=user.native_language,
            created_at=user.created_at,
            show_dictionary_sources=user.preferences.show_dictionary_sources,
            theme=user.preferences.theme,
            default_word_language=user.preferences.default_word_language,
            show_review_context_before_answer=user.preferences.show_review_context_before_answer,
            oidc_subject=subject,
        )
        async with observe_database_operation(BACKEND, "users.insert"):
            self._session.add(row)
            with reject_existing_user(user.email):
                await self._session.flush()

    async def get_by_email(self, email: str) -> User | None:
        """Read a user by email."""
        async with observe_database_operation(BACKEND, "users.get_by_email"):
            row = await self._session.scalar(select(UserRow).where(UserRow.email == email))
        return to_user(row) if row is not None else None

    async def get_by_subject(self, subject: str) -> User | None:
        """Read a user by the identity provider's subject."""
        async with observe_database_operation(BACKEND, "users.get_by_subject"):
            row = await self._session.scalar(select(UserRow).where(UserRow.oidc_subject == subject))
        return to_user(row) if row is not None else None

    async def link_subject(self, user_id: UUID, subject: str) -> bool:
        """Set the subject of a user without one; of parallel calls only one succeeds."""
        statement = (
            update(UserRow)
            .where(UserRow.id == user_id, UserRow.oidc_subject.is_(None))
            .values(oidc_subject=subject)
            .returning(UserRow.id)
        )
        async with observe_database_operation(BACKEND, "users.link_subject"):
            with reject_existing_user(subject):
                return await self._session.scalar(statement) is not None

    async def update_email(self, user_id: UUID, email: str) -> User | None:
        """Change the email and return the resulting user."""
        statement = (
            update(UserRow)
            .where(UserRow.id == user_id)
            .values(email=email)
            .returning(UserRow)
            .execution_options(populate_existing=True)
        )
        async with observe_database_operation(BACKEND, "users.update_email"):
            with reject_existing_user(email):
                row = await self._session.scalar(statement)
        return to_user(row) if row is not None else None

    async def list_all(self) -> list[User]:
        """Read every user, oldest first."""
        async with observe_database_operation(BACKEND, "users.list"):
            rows = await self._session.scalars(select(UserRow).order_by(UserRow.created_at))
        return [to_user(row) for row in rows]

    async def update_preferences(self, user_id: UUID, changes: PreferenceChanges) -> User | None:
        """Update only supplied columns and return the resulting user."""
        statement = (
            update(UserRow)
            .where(UserRow.id == user_id)
            .values(**changes)
            .returning(UserRow)
            .execution_options(populate_existing=True)
        )
        async with observe_database_operation(BACKEND, "users.update_preferences"):
            row = await self._session.scalar(statement)
        return to_user(row) if row is not None else None

    async def get_password_hash(self, user_id: UUID) -> str | None:
        """Read a user's password hash."""
        query = select(UserRow.password_hash).where(UserRow.id == user_id)
        async with observe_database_operation(BACKEND, "users.get_password_hash"):
            return await self._session.scalar(query)

    async def set_password_hash(self, user_id: UUID, password_hash: str) -> None:
        """Replace a user's password hash."""
        statement = update(UserRow).where(UserRow.id == user_id).values(password_hash=password_hash)
        async with observe_database_operation(BACKEND, "users.set_password_hash"):
            await self._session.execute(statement)


class PostgresApiTokenRepository:
    """Persist API token hashes through a request-scoped session."""

    def __init__(self, session: AsyncSession) -> None:
        self._session = session

    async def add(self, token: ApiToken, token_hash: str) -> None:
        """Flush a new token."""
        row = ApiTokenRow(
            id=token.id,
            user_id=token.user_id,
            token_hash=token_hash,
            name=token.name,
            created_at=token.created_at,
            last_used_at=token.last_used_at,
        )
        async with observe_database_operation(BACKEND, "api_tokens.insert"):
            self._session.add(row)
            await self._session.flush()

    async def find_owner(self, token_hash: str) -> TokenOwner | None:
        """Read a token and its user in one query."""
        query = (
            select(ApiTokenRow, UserRow)
            .join(UserRow, UserRow.id == ApiTokenRow.user_id)
            .where(ApiTokenRow.token_hash == token_hash)
        )
        async with observe_database_operation(BACKEND, "api_tokens.find_owner"):
            result = (await self._session.execute(query)).one_or_none()
        if result is None:
            return None
        return TokenOwner(token=to_token(result.ApiTokenRow), user=to_user(result.UserRow))

    async def mark_used(self, token_id: UUID, used_at: datetime) -> None:
        """Update a token's last use."""
        statement = (
            update(ApiTokenRow).where(ApiTokenRow.id == token_id).values(last_used_at=used_at)
        )
        async with observe_database_operation(BACKEND, "api_tokens.mark_used"):
            await self._session.execute(statement)


class PostgresSessionRepository:
    """Persist browser session hashes through a request-scoped session."""

    def __init__(self, session: AsyncSession) -> None:
        self._session = session

    async def add(self, session: WebSession, token_hash: str) -> None:
        """Flush a new session."""
        row = WebSessionRow(
            id=session.id,
            user_id=session.user_id,
            token_hash=token_hash,
            created_at=session.created_at,
            expires_at=session.expires_at,
            last_used_at=session.last_used_at,
        )
        async with observe_database_operation(BACKEND, "web_sessions.insert"):
            self._session.add(row)
            await self._session.flush()

    async def find_owner(self, token_hash: str) -> SessionOwner | None:
        """Read a session and its user in one query."""
        query = (
            select(WebSessionRow, UserRow)
            .join(UserRow, UserRow.id == WebSessionRow.user_id)
            .where(WebSessionRow.token_hash == token_hash)
        )
        async with observe_database_operation(BACKEND, "web_sessions.find_owner"):
            result = (await self._session.execute(query)).one_or_none()
        if result is None:
            return None
        return SessionOwner(session=to_session(result.WebSessionRow), user=to_user(result.UserRow))

    async def mark_used(self, session_id: UUID, used_at: datetime) -> None:
        """Update a session's last use."""
        statement = (
            update(WebSessionRow).where(WebSessionRow.id == session_id).values(last_used_at=used_at)
        )
        async with observe_database_operation(BACKEND, "web_sessions.mark_used"):
            await self._session.execute(statement)

    async def delete(self, token_hash: str) -> None:
        """Delete the session with this hash."""
        statement = delete(WebSessionRow).where(WebSessionRow.token_hash == token_hash)
        async with observe_database_operation(BACKEND, "web_sessions.delete"):
            await self._session.execute(statement)


class PostgresWordRepository:
    """Persist words through a request-scoped session."""

    def __init__(self, session: AsyncSession) -> None:
        self._session = session

    async def add(self, word: Word) -> None:
        """Flush a new word, translating a duplicate into a service error."""
        row = WordRow(
            id=word.id,
            user_id=word.user_id,
            language=word.language,
            text=word.text,
            translation=word.translation,
            native_language=word.native_language,
            context=word.context,
            source_app=word.source_app,
            source_url=word.source_url,
            entry=entry_to_json(word.entry),
            entry_edited=word.entry_edited,
            notes=word.notes,
            tags=list(word.tags),
            own_examples=list(word.own_examples),
            created_at=word.created_at,
            updated_at=word.updated_at,
            due_at=word.schedule.due_at,
            interval_days=word.schedule.interval_days,
            ease=word.schedule.ease,
            repetitions=word.schedule.repetitions,
        )
        async with observe_database_operation(BACKEND, "words.insert"):
            self._session.add(row)
            try:
                await self._session.flush()
            except IntegrityError as exc:
                if violated_constraint(exc) == WORD_TEXT_UNIQUE_INDEX:
                    raise WordAlreadyExistsError(word.text, word.language) from exc
                raise

    async def get(self, user_id: UUID, word_id: UUID, *, for_update: bool = False) -> Word | None:
        """Read one of a user's words."""
        query = select(WordRow).where(WordRow.user_id == user_id, WordRow.id == word_id)
        if for_update:
            query = query.with_for_update().execution_options(populate_existing=True)
        async with observe_database_operation(BACKEND, "words.get"):
            row = await self._session.scalar(query)
        return to_word(row) if row is not None else None

    async def get_many(self, user_id: UUID, word_ids: Sequence[UUID]) -> list[Word]:
        """Lock and read a user's words in id order, so concurrent calls cannot deadlock."""
        query = (
            select(WordRow)
            .where(WordRow.user_id == user_id, WordRow.id.in_(word_ids))
            .order_by(WordRow.id)
            .with_for_update()
            .execution_options(populate_existing=True)
        )
        async with observe_database_operation(BACKEND, "words.get_many"):
            rows = await self._session.scalars(query)
        return [to_word(row) for row in rows]

    async def match(self, user_id: UUID, language: str, texts: Sequence[str]) -> dict[str, UUID]:
        """Join the texts to the user's words through the case-insensitive unique index."""
        requested = (
            func.unnest(cast(list(texts), ARRAY(Text))).table_valued("text").render_derived()
        )
        query = select(requested.c.text.label("requested"), WordRow.id).join_from(
            requested,
            WordRow,
            and_(
                WordRow.user_id == user_id,
                WordRow.language == language,
                func.lower(WordRow.text) == func.lower(requested.c.text),
            ),
        )
        async with observe_database_operation(BACKEND, "words.match"):
            result = await self._session.execute(query)
        return {row.requested: row.id for row in result}

    async def search(
        self, user_id: UUID, word_filter: WordFilter, limit: int, after: WordCursor | None
    ) -> list[Word]:
        """Read a user's matching words in the sort order, using the cursor as a keyset."""
        query = select(WordRow).where(WordRow.user_id == user_id, filter_condition(word_filter))
        key = sort_expression(word_filter.sort)
        newest_first = word_filter.sort == "created"
        if after is not None:
            position = tuple_(key, WordRow.id)
            cursor = tuple_(literal(after.key, key.type), literal(after.id))
            query = query.where(position < cursor if newest_first else position > cursor)
        order = (key.desc(), WordRow.id.desc()) if newest_first else (key, WordRow.id)
        query = query.order_by(*order).limit(limit)
        async with observe_database_operation(BACKEND, "words.search"):
            rows = await self._session.scalars(query)
        return [to_word(row) for row in rows]

    async def update(self, word: Word) -> None:
        """Write a word's editable and schedule columns, translating a duplicate into an error."""
        statement = (
            update(WordRow)
            .where(WordRow.user_id == word.user_id, WordRow.id == word.id)
            .values(**word_values(word))
        )
        async with observe_database_operation(BACKEND, "words.update"):
            try:
                await self._session.execute(statement)
            except IntegrityError as exc:
                if violated_constraint(exc) == WORD_TEXT_UNIQUE_INDEX:
                    raise WordAlreadyExistsError(word.text, word.language) from exc
                raise

    async def delete(self, user_id: UUID, word_id: UUID) -> bool:
        """Delete a word; the foreign key cascades to its reviews."""
        statement = (
            delete(WordRow)
            .where(WordRow.user_id == user_id, WordRow.id == word_id)
            .returning(WordRow.id)
        )
        async with observe_database_operation(BACKEND, "words.delete"):
            deleted = await self._session.scalar(statement)
        return deleted is not None

    async def delete_many(self, user_id: UUID, word_ids: Sequence[UUID]) -> None:
        """Delete words in one statement; the foreign key cascades to their reviews."""
        statement = delete(WordRow).where(WordRow.user_id == user_id, WordRow.id.in_(word_ids))
        async with observe_database_operation(BACKEND, "words.delete_many"):
            await self._session.execute(statement)


def to_previous_schedule(row: ReviewRow) -> Schedule | None:
    """Read the schedule a review replaced; older reviews have none."""
    if (
        row.previous_due_at is None
        or row.previous_interval_days is None
        or row.previous_ease is None
        or row.previous_repetitions is None
    ):
        return None
    return Schedule(
        due_at=row.previous_due_at,
        interval_days=row.previous_interval_days,
        ease=row.previous_ease,
        repetitions=row.previous_repetitions,
    )


def to_review(row: ReviewRow) -> Review:
    """Map a review row to the service type."""
    return Review(
        id=row.id,
        word_id=row.word_id,
        reviewed_at=row.reviewed_at,
        exercise_type=row.exercise_type,
        grade=row.grade,
        interval_days=row.interval_days,
        previous=to_previous_schedule(row),
    )


def queue_scope(user_id: UUID, language: str | None) -> ColumnElement[bool]:
    """Select a user's words, optionally in one language."""
    condition = WordRow.user_id == user_id
    return and_(condition, WordRow.language == language) if language else condition


class PostgresReviewRepository:
    """Persist reviews and select words for review through a request-scoped session."""

    def __init__(self, session: AsyncSession) -> None:
        self._session = session

    async def add(self, review: Review) -> None:
        """Flush a new review."""
        previous = review.previous
        row = ReviewRow(
            id=review.id,
            word_id=review.word_id,
            reviewed_at=review.reviewed_at,
            exercise_type=review.exercise_type,
            grade=review.grade,
            interval_days=review.interval_days,
            previous_due_at=previous.due_at if previous else None,
            previous_interval_days=previous.interval_days if previous else None,
            previous_ease=previous.ease if previous else None,
            previous_repetitions=previous.repetitions if previous else None,
        )
        async with observe_database_operation(BACKEND, "reviews.insert"):
            self._session.add(row)
            await self._session.flush()

    async def for_word(self, word_id: UUID) -> list[Review]:
        """Read a word's reviews, newest first."""
        query = (
            select(ReviewRow)
            .where(ReviewRow.word_id == word_id)
            .order_by(ReviewRow.reviewed_at.desc(), ReviewRow.id.desc())
        )
        async with observe_database_operation(BACKEND, "reviews.for_word"):
            rows = await self._session.scalars(query)
        return [to_review(row) for row in rows]

    async def delete(self, review_id: UUID) -> None:
        """Delete a review."""
        statement = delete(ReviewRow).where(ReviewRow.id == review_id)
        async with observe_database_operation(BACKEND, "reviews.delete"):
            await self._session.execute(statement)

    async def due(
        self, user_id: UUID, language: str | None, now: datetime, limit: int
    ) -> list[Word]:
        """Read reviewed words due by `now`, most overdue first."""
        query = (
            select(WordRow)
            .where(queue_scope(user_id, language), due_condition(now))
            .order_by(WordRow.due_at, WordRow.id)
            .limit(limit)
        )
        async with observe_database_operation(BACKEND, "reviews.due"):
            rows = await self._session.scalars(query)
        return [to_word(row) for row in rows]

    async def new(self, user_id: UUID, language: str | None, limit: int) -> list[Word]:
        """Read never-reviewed words, oldest first."""
        query = (
            select(WordRow)
            .where(queue_scope(user_id, language), WordRow.interval_days == 0)
            .order_by(WordRow.created_at, WordRow.id)
            .limit(limit)
        )
        async with observe_database_operation(BACKEND, "reviews.new"):
            rows = await self._session.scalars(query)
        return [to_word(row) for row in rows]

    async def counts(self, user_id: UUID, language: str | None, now: datetime) -> QueueCounts:
        """Count due and never-reviewed words in one query."""
        query = select(
            func.count().filter(due_condition(now)),
            func.count().filter(status_condition("new")),
        ).where(queue_scope(user_id, language))
        async with observe_database_operation(BACKEND, "reviews.counts"):
            result = (await self._session.execute(query)).one()
        return QueueCounts(due=result[0], new=result[1])

    async def overview(self, user_id: UUID, now: datetime) -> DictionaryOverview:
        """Count words by language and tag, and the difficult ones."""
        next_day = and_(due_condition(now + timedelta(days=1)), WordRow.due_at > now)
        languages = (
            select(
                WordRow.language,
                func.count(),
                func.count().filter(due_condition(now)),
                func.count().filter(status_condition("new")),
                func.count().filter(status_condition("learning")),
                func.count().filter(status_condition("mature")),
                func.count().filter(next_day),
            )
            .where(WordRow.user_id == user_id)
            .group_by(WordRow.language)
        )
        unnested = func.unnest(WordRow.tags).table_valued("tag").render_derived()
        tag = unnested.c.tag
        # Spellings that differ only in case count as one tag, as within a word.
        tags = (
            select(func.min(collate(tag, "C")), func.count())
            .select_from(WordRow)
            .join(unnested, true())
            .where(WordRow.user_id == user_id)
            .group_by(func.lower(tag))
        )
        difficult = select(func.count()).where(WordRow.user_id == user_id, difficult_condition())
        async with observe_database_operation(BACKEND, "reviews.overview"):
            language_rows = (await self._session.execute(languages)).all()
            tag_rows = (await self._session.execute(tags)).all()
            difficult_count = await self._session.scalar(difficult)
        return DictionaryOverview(
            languages=[LanguageOverview(*row) for row in language_rows],
            tags=[TagCount(*row) for row in tag_rows],
            difficult=difficult_count or 0,
        )


# Failures to reach the server, as opposed to errors in a statement.
CONNECTION_ERRORS = (OperationalError, InterfaceError, PoolTimeoutError)


class PostgresUnitOfWork:
    """Commit changes explicitly and roll back uncommitted changes on exit."""

    def __init__(self, session: AsyncSession) -> None:
        self._session = session
        self._transaction: AsyncSessionTransaction | None = None
        self.users = PostgresUserRepository(session)
        self.tokens = PostgresApiTokenRepository(session)
        self.sessions = PostgresSessionRepository(session)
        self.words = PostgresWordRepository(session)
        self.reviews = PostgresReviewRepository(session)

    async def __aenter__(self) -> Self:
        self._transaction = await self._session.begin()
        return self

    async def __aexit__(
        self,
        exc_type: type[BaseException] | None,
        exc: BaseException | None,
        traceback: TracebackType | None,
    ) -> None:
        unreachable = isinstance(exc, CONNECTION_ERRORS)
        # Also true after a failed flush, when the transaction is no longer active but still open.
        if self._session.in_transaction():
            try:
                await self._session.rollback()
            except CONNECTION_ERRORS:
                if not unreachable:
                    raise
        if unreachable:
            raise UnavailableError("Database is unavailable, try again later") from exc

    async def commit(self) -> None:
        """Commit the active transaction and record its metrics."""
        if self._transaction is None:
            raise RuntimeError("Transaction is not active")
        async with observe_database_operation(BACKEND, "commit"):
            await self._transaction.commit()
