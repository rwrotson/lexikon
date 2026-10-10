import hashlib
import secrets
from dataclasses import dataclass
from datetime import UTC, datetime, timedelta
from typing import Protocol
from uuid import UUID, uuid4

from app.services.errors import ConflictError, InvalidInputError, NotFoundError
from app.services.unit_of_work import UnitOfWork

TOKEN_PREFIX = "lx_"  # noqa: S105 - public marker that identifies Lexikon tokens
# Limits last_used_at writes to one per token per interval.
TOKEN_TOUCH_INTERVAL = timedelta(minutes=1)


@dataclass(frozen=True, slots=True)
class User:
    """Own a dictionary of words and the API tokens that access it."""

    id: UUID
    email: str
    native_language: str
    created_at: datetime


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

    async def add(self, user: User) -> None:
        """Stage a user; raise `UserAlreadyExistsError` when the email is taken."""
        ...

    async def get_by_email(self, email: str) -> User | None:
        """Find a user by normalized email."""
        ...

    async def list_all(self) -> list[User]:
        """Return every user ordered by creation time."""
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


class AccountsUnitOfWork(UnitOfWork, Protocol):
    """Expose user and token repositories bound to one transaction."""

    @property
    def users(self) -> UserRepository:
        """Users in this transaction."""
        ...

    @property
    def tokens(self) -> ApiTokenRepository:
        """API tokens in this transaction."""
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


async def issue_token(
    email: str, name: str, unit_of_work: AccountsUnitOfWork, now: datetime | None = None
) -> IssuedToken:
    """Create a token for an existing user and return its secret once."""
    secret = TOKEN_PREFIX + secrets.token_urlsafe(32)
    normalized = normalize_email(email)
    async with unit_of_work:
        user = await unit_of_work.users.get_by_email(normalized)
        if user is None:
            raise UserNotFoundError(normalized)
        token = ApiToken(
            id=uuid4(), user_id=user.id, name=name, created_at=now or datetime.now(UTC)
        )
        await unit_of_work.tokens.add(token, hash_token(secret))
        await unit_of_work.commit()
    return IssuedToken(token=token, secret=secret)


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
