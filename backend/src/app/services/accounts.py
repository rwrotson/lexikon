import hashlib
import secrets
from dataclasses import dataclass
from datetime import UTC, datetime, timedelta
from typing import Literal, Protocol, TypedDict
from uuid import UUID, uuid4

from app.services.errors import ConflictError, InvalidInputError, NotFoundError, ServiceError
from app.services.unit_of_work import UnitOfWork

TOKEN_PREFIX = "lx_"  # noqa: S105 - public marker that identifies Lexikon tokens
SESSION_PREFIX = "lxs_"
DEFAULT_NATIVE_LANGUAGE = "ru"
# Limits last_used_at writes to one per token or session per interval.
TOKEN_TOUCH_INTERVAL = timedelta(minutes=1)
SESSION_LIFETIME = timedelta(days=30)
MIN_PASSWORD_LENGTH = 10
MAX_PASSWORD_LENGTH = 1024

type Theme = Literal["system", "light", "dark"]


@dataclass(frozen=True, slots=True)
class InterfacePreferences:
    """Control how the web interface presents words and reviews."""

    show_dictionary_sources: bool = True
    theme: Theme = "system"
    default_word_language: str | None = None
    show_review_context_before_answer: bool = True


class PreferenceChanges(TypedDict, total=False):
    """Describe only the preferences selected for an update."""

    show_dictionary_sources: bool
    theme: Theme
    default_word_language: str | None
    show_review_context_before_answer: bool


@dataclass(frozen=True, slots=True)
class User:
    """Own a dictionary of words and the API tokens that access it."""

    id: UUID
    email: str
    native_language: str
    created_at: datetime
    preferences: InterfacePreferences = InterfacePreferences()


@dataclass(frozen=True, slots=True)
class ApiToken:
    """Describe an API token without its secret."""

    id: UUID
    user_id: UUID
    name: str
    created_at: datetime
    last_used_at: datetime | None = None


@dataclass(frozen=True, slots=True)
class IssuedToken:
    """Return a new token together with the secret shown to the user once."""

    token: ApiToken
    secret: str


@dataclass(frozen=True, slots=True)
class TokenOwner:
    """Pair a stored token with the user it authenticates."""

    token: ApiToken
    user: User


@dataclass(frozen=True, slots=True)
class WebSession:
    """Describe a browser session without its secret."""

    id: UUID
    user_id: UUID
    created_at: datetime
    expires_at: datetime
    last_used_at: datetime | None = None


@dataclass(frozen=True, slots=True)
class IssuedSession:
    """Return a new session, its user, and the secret stored in the browser cookie."""

    session: WebSession
    user: User
    secret: str


@dataclass(frozen=True, slots=True)
class SessionOwner:
    """Pair a stored session with the user it authenticates."""

    session: WebSession
    user: User


class InvalidCredentialsError(ServiceError):
    """Reject a login without revealing whether the email or the password was wrong."""

    def __init__(self) -> None:
        super().__init__("Invalid email or password")


class UserAlreadyExistsError(ConflictError):
    """Identify an email address that already belongs to a user."""

    def __init__(self, email: str) -> None:
        self.email = email
        super().__init__(f"User {email} already exists")


class UserNotFoundError(NotFoundError):
    """Identify an email address without a user."""

    def __init__(self, email: str) -> None:
        self.email = email
        super().__init__(f"User {email} was not found")


class UserRepository(Protocol):
    """Store and look up users within a unit of work."""

    async def add(self, user: User, subject: str | None = None) -> None:
        """Stage a user; raise `UserAlreadyExistsError` when the email or subject is taken."""
        ...

    async def get_by_email(self, email: str) -> User | None:
        """Find a user by normalized email."""
        ...

    async def get_by_subject(self, subject: str) -> User | None:
        """Find the user linked to an identity provider's subject."""
        ...

    async def link_subject(self, user_id: UUID, subject: str) -> bool:
        """Link a user to a subject unless the user has one; raise when the subject is taken."""
        ...

    async def update_email(self, user_id: UUID, email: str) -> User | None:
        """Change a user's email; raise `UserAlreadyExistsError` when it is taken."""
        ...

    async def list_all(self) -> list[User]:
        """Return every user ordered by creation time."""
        ...

    async def update_preferences(self, user_id: UUID, changes: PreferenceChanges) -> User | None:
        """Update selected preferences and return the user, if found."""
        ...

    async def get_password_hash(self, user_id: UUID) -> str | None:
        """Return the user's password hash, or None when no password is set."""
        ...

    async def set_password_hash(self, user_id: UUID, password_hash: str) -> None:
        """Replace the user's password hash."""
        ...


class ApiTokenRepository(Protocol):
    """Store API token hashes within a unit of work."""

    async def add(self, token: ApiToken, token_hash: str) -> None:
        """Stage a token under its secret's hash."""
        ...

    async def find_owner(self, token_hash: str) -> TokenOwner | None:
        """Find the token with this hash and its user."""
        ...

    async def mark_used(self, token_id: UUID, used_at: datetime) -> None:
        """Record when a token last authenticated a request."""
        ...


class SessionRepository(Protocol):
    """Store browser session hashes within a unit of work."""

    async def add(self, session: WebSession, token_hash: str) -> None:
        """Stage a session under its secret's hash."""
        ...

    async def find_owner(self, token_hash: str) -> SessionOwner | None:
        """Find the session with this hash and its user."""
        ...

    async def mark_used(self, session_id: UUID, used_at: datetime) -> None:
        """Record when a session last authenticated a request."""
        ...

    async def delete(self, token_hash: str) -> None:
        """Remove the session with this hash, if any."""
        ...


class PasswordHasher(Protocol):
    """Hash and verify passwords with a slow, salted algorithm."""

    def hash(self, password: str) -> str:
        """Return a self-describing hash of the password."""
        ...

    def verify(self, password_hash: str, password: str) -> bool:
        """Return whether the password matches the hash."""
        ...


class TokenSigner(Protocol):
    """Sign API token identifiers so that tokens can be verified without storage."""

    def sign(self, token_id: UUID) -> str:
        """Return the URL-safe signature that follows the identifier in a token secret."""
        ...

    def verify(self, token_id: UUID, signature: str) -> bool:
        """Return whether the signature was made for the identifier with this signer's key."""
        ...


class AccountsUnitOfWork(UnitOfWork, Protocol):
    """Expose user, token and session repositories bound to one transaction."""

    @property
    def users(self) -> UserRepository:
        """Users in this transaction."""
        ...

    @property
    def tokens(self) -> ApiTokenRepository:
        """API tokens in this transaction."""
        ...

    @property
    def sessions(self) -> SessionRepository:
        """Browser sessions in this transaction."""
        ...


def normalize_email(email: str) -> str:
    """Trim and lowercase an email address, rejecting values without a local part and domain."""
    normalized = email.strip().lower()
    local, _, domain = normalized.partition("@")
    if not local or not domain:
        raise InvalidInputError(f"Invalid email address: {email!r}")
    return normalized


def hash_token(secret: str) -> str:
    """Hash a token secret for storage and lookup."""
    return hashlib.sha256(secret.encode()).hexdigest()


async def create_user(
    email: str, native_language: str, unit_of_work: AccountsUnitOfWork, now: datetime | None = None
) -> User:
    """Create and commit a user with a unique email address."""
    user = User(
        id=uuid4(),
        email=normalize_email(email),
        native_language=native_language,
        created_at=now or datetime.now(UTC),
    )
    async with unit_of_work:
        if await unit_of_work.users.get_by_email(user.email) is not None:
            raise UserAlreadyExistsError(user.email)
        await unit_of_work.users.add(user)
        await unit_of_work.commit()
    return user


async def list_users(unit_of_work: AccountsUnitOfWork) -> list[User]:
    """Return every user."""
    async with unit_of_work:
        return await unit_of_work.users.list_all()


async def save_preferences(
    user: User, changes: PreferenceChanges, unit_of_work: AccountsUnitOfWork
) -> User:
    """Commit a partial update to the authenticated user's interface preferences."""
    if not changes:
        return user
    async with unit_of_work:
        updated = await unit_of_work.users.update_preferences(user.id, changes)
        if updated is None:
            raise UserNotFoundError(user.email)
        await unit_of_work.commit()
    return updated


async def issue_token(
    email: str,
    name: str,
    unit_of_work: AccountsUnitOfWork,
    signer: TokenSigner,
    now: datetime | None = None,
) -> IssuedToken:
    """Create a signed token for an existing user and return its secret once."""
    normalized = normalize_email(email)
    async with unit_of_work:
        user = await unit_of_work.users.get_by_email(normalized)
        if user is None:
            raise UserNotFoundError(normalized)
        token = ApiToken(
            id=uuid4(), user_id=user.id, name=name, created_at=now or datetime.now(UTC)
        )
        secret = f"{TOKEN_PREFIX}{token.id.hex}.{signer.sign(token.id)}"
        await unit_of_work.tokens.add(token, hash_token(secret))
        await unit_of_work.commit()
    return IssuedToken(token=token, secret=secret)


def is_api_token(secret: str) -> bool:
    """Tell Lexikon's own API tokens from access tokens of the identity provider."""
    return secret.startswith(TOKEN_PREFIX)


def verify_api_token(secret: str, signer: TokenSigner) -> UUID | None:
    """Return the identifier of a token whose signature is valid, without consulting storage."""
    if not secret.startswith(TOKEN_PREFIX):
        return None
    identifier, _, signature = secret.removeprefix(TOKEN_PREFIX).partition(".")
    try:
        token_id = UUID(hex=identifier)
    except ValueError:
        return None
    # UUID() also accepts braces, dashes and a urn prefix; only the issued form is valid.
    if identifier != token_id.hex or not signer.verify(token_id, signature):
        return None
    return token_id


async def authenticate(
    secret: str, unit_of_work: AccountsUnitOfWork, now: datetime | None = None
) -> User | None:
    """Return the user a token secret belongs to, recording its use."""
    if not secret.startswith(TOKEN_PREFIX):
        return None
    now = now or datetime.now(UTC)
    async with unit_of_work:
        owner = await unit_of_work.tokens.find_owner(hash_token(secret))
        if owner is None:
            return None
        last_used = owner.token.last_used_at
        if last_used is None or now - last_used >= TOKEN_TOUCH_INTERVAL:
            await unit_of_work.tokens.mark_used(owner.token.id, now)
            await unit_of_work.commit()
    return owner.user


def validate_password(password: str) -> None:
    """Reject passwords that are too short to resist guessing or too long to hash cheaply."""
    if not MIN_PASSWORD_LENGTH <= len(password) <= MAX_PASSWORD_LENGTH:
        raise InvalidInputError(
            f"Password must be {MIN_PASSWORD_LENGTH} to {MAX_PASSWORD_LENGTH} characters long"
        )


async def set_password(
    email: str, password: str, hasher: PasswordHasher, unit_of_work: AccountsUnitOfWork
) -> None:
    """Set or replace the password a user signs in to the web interface with."""
    validate_password(password)
    normalized = normalize_email(email)
    async with unit_of_work:
        user = await unit_of_work.users.get_by_email(normalized)
        if user is None:
            raise UserNotFoundError(normalized)
        await unit_of_work.users.set_password_hash(user.id, hasher.hash(password))
        await unit_of_work.commit()


async def log_in(
    email: str,
    password: str,
    hasher: PasswordHasher,
    unit_of_work: AccountsUnitOfWork,
    now: datetime | None = None,
) -> IssuedSession:
    """Check a user's password and start a browser session."""
    now = now or datetime.now(UTC)
    try:
        normalized = normalize_email(email)
    except InvalidInputError as exc:
        raise InvalidCredentialsError from exc
    async with unit_of_work:
        user = await unit_of_work.users.get_by_email(normalized)
        password_hash = await unit_of_work.users.get_password_hash(user.id) if user else None
        if user is None or password_hash is None:
            # Hash anyway so that a missing user takes as long as a wrong password.
            hasher.hash(password)
            raise InvalidCredentialsError
        if not hasher.verify(password_hash, password):
            raise InvalidCredentialsError
        secret = SESSION_PREFIX + secrets.token_urlsafe(32)
        session = WebSession(
            id=uuid4(), user_id=user.id, created_at=now, expires_at=now + SESSION_LIFETIME
        )
        await unit_of_work.sessions.add(session, hash_token(secret))
        await unit_of_work.commit()
    return IssuedSession(session=session, user=user, secret=secret)


async def authenticate_session(
    secret: str, unit_of_work: AccountsUnitOfWork, now: datetime | None = None
) -> User | None:
    """Return the user an unexpired session secret belongs to, recording its use."""
    if not secret.startswith(SESSION_PREFIX):
        return None
    now = now or datetime.now(UTC)
    async with unit_of_work:
        owner = await unit_of_work.sessions.find_owner(hash_token(secret))
        if owner is None or owner.session.expires_at <= now:
            return None
        last_used = owner.session.last_used_at
        if last_used is None or now - last_used >= TOKEN_TOUCH_INTERVAL:
            await unit_of_work.sessions.mark_used(owner.session.id, now)
            await unit_of_work.commit()
    return owner.user


async def log_out(secret: str, unit_of_work: AccountsUnitOfWork) -> None:
    """End the browser session with this secret; unknown secrets are ignored."""
    async with unit_of_work:
        await unit_of_work.sessions.delete(hash_token(secret))
        await unit_of_work.commit()
