from collections.abc import Collection
from dataclasses import dataclass
from datetime import UTC, datetime
from typing import Protocol
from uuid import uuid4

from app.services.accounts import (
    DEFAULT_NATIVE_LANGUAGE,
    AccountsUnitOfWork,
    User,
    UserAlreadyExistsError,
    normalize_email,
)
from app.services.errors import InvalidInputError, ServiceError, UnavailableError

ACCESS_ROLE = "access"
# Each retry follows a parallel request that has just created or linked the same account.
SIGN_IN_ATTEMPTS = 3


@dataclass(frozen=True, slots=True)
class Identity:
    """Describe a person as the identity provider vouches for them."""

    subject: str
    email: str | None = None
    email_verified: bool = False
    roles: Collection[str] = ()

    @property
    def verified_email(self) -> str | None:
        """Return the normalized email if the provider has verified it."""
        if not self.email_verified or self.email is None:
            return None
        try:
            return normalize_email(self.email)
        except InvalidInputError:
            return None


class InvalidAccessTokenError(ServiceError):
    """Reject an access token without telling the client which check failed."""

    def __init__(self) -> None:
        super().__init__("Invalid or expired access token")


class IdentityUnavailableError(UnavailableError):
    """The keys that verify access tokens cannot be fetched."""

    def __init__(self) -> None:
        super().__init__("The login service is unavailable, try again later")


class AccessNotGrantedError(ServiceError):
    """The person is signed in but has no access to Lexikon."""

    def __init__(self) -> None:
        super().__init__("Access to Lexikon has not been granted to this account")


class EmailNotVerifiedError(ServiceError):
    """A first login needs a verified email to find or create the account."""

    def __init__(self) -> None:
        super().__init__("Verify your email address before the first login")


class EmailTakenError(ServiceError):
    """The email belongs to an account that is linked to somebody else's login."""

    def __init__(self) -> None:
        super().__init__("This email address belongs to an account with another login")


class IdentityVerifier(Protocol):
    """Verify access tokens issued by the identity provider."""

    async def verify(self, token: str) -> Identity:
        """Return the token's identity; raise `InvalidAccessTokenError` for any other token."""
        ...


async def authorize(token: str, verifier: IdentityVerifier) -> Identity:
    """Verify an access token and require the role that grants access, without using storage."""
    identity = await verifier.verify(token)
    if ACCESS_ROLE not in identity.roles:
        raise AccessNotGrantedError
    return identity


async def sign_in(
    identity: Identity, unit_of_work: AccountsUnitOfWork, now: datetime | None = None
) -> User:
    """Return the identity's account; the first login links it by verified email or creates it."""
    for _ in range(SIGN_IN_ATTEMPTS):
        try:
            user = await _find_link_or_create(identity, unit_of_work, now or datetime.now(UTC))
        except UserAlreadyExistsError:
            continue
        if user is not None:
            return user
    raise EmailTakenError


async def _find_link_or_create(
    identity: Identity, unit_of_work: AccountsUnitOfWork, now: datetime
) -> User | None:
    """Return the account, or None when its email is linked to another subject."""
    email = identity.verified_email
    async with unit_of_work:
        users = unit_of_work.users
        user = await users.get_by_subject(identity.subject)
        if user is not None and email in (None, user.email):
            return user
        if email is None:
            raise EmailNotVerifiedError
        owner = await users.get_by_email(email)
        if user is not None:
            # Follow a changed email, but never take one that another account uses.
            if owner is not None:
                return user
            user = await users.update_email(user.id, email)
        elif owner is None:
            user = User(
                id=uuid4(),
                email=email,
                native_language=DEFAULT_NATIVE_LANGUAGE,
                created_at=now,
            )
            await users.add(user, identity.subject)
        elif await users.link_subject(owner.id, identity.subject):
            user = owner
        else:
            return None
        await unit_of_work.commit()
    return user
