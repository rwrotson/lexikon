from datetime import UTC, datetime, timedelta
from uuid import UUID

import pytest

from app.services.accounts import (
    MAX_PASSWORD_LENGTH,
    SESSION_LIFETIME,
    SESSION_PREFIX,
    TOKEN_PREFIX,
    InvalidCredentialsError,
    User,
    UserAlreadyExistsError,
    UserNotFoundError,
    authenticate,
    authenticate_session,
    create_user,
    hash_token,
    issue_token,
    list_users,
    log_in,
    log_out,
    set_password,
    verify_api_token,
)
from app.services.errors import InvalidInputError
from tests.fakes import TOKEN_SIGNER, FakeDatabase, FakePasswordHasher, FakeUnitOfWork

NOW = datetime(2026, 1, 1, tzinfo=UTC)
PASSWORD = "correct horse battery"


@pytest.fixture
def database() -> FakeDatabase:
    return FakeDatabase()


async def test_create_user_normalizes_email(database: FakeDatabase) -> None:
    user = await create_user("  Ada@Example.TEST ", "ru", FakeUnitOfWork(database), now=NOW)

    assert (user.email, user.native_language, user.created_at) == ("ada@example.test", "ru", NOW)
    assert await list_users(FakeUnitOfWork(database)) == [user]


@pytest.mark.parametrize("email", ["", "ada", "@example.test", "ada@"])
async def test_create_user_rejects_invalid_email(email: str) -> None:
    with pytest.raises(InvalidInputError):
        await create_user(email, "ru", FakeUnitOfWork())


async def test_create_user_rejects_taken_email(database: FakeDatabase) -> None:
    await create_user("ada@example.test", "ru", FakeUnitOfWork(database))

    with pytest.raises(UserAlreadyExistsError, match=r"ada@example\.test"):
        await create_user("ADA@example.test", "de", FakeUnitOfWork(database))


async def test_issued_token_stores_only_its_hash(database: FakeDatabase) -> None:
    user = await create_user("ada@example.test", "ru", FakeUnitOfWork(database))

    issued = await issue_token(
        "Ada@example.test", "macbook", FakeUnitOfWork(database), TOKEN_SIGNER, now=NOW
    )

    assert issued.secret.startswith(TOKEN_PREFIX)
    assert database.tokens == {hash_token(issued.secret): issued.token}
    assert (issued.token.user_id, issued.token.name, issued.token.created_at) == (
        user.id,
        "macbook",
        NOW,
    )


async def test_issue_token_requires_existing_user() -> None:
    with pytest.raises(UserNotFoundError, match=r"nobody@example\.test"):
        await issue_token("nobody@example.test", "macbook", FakeUnitOfWork(), TOKEN_SIGNER)


async def test_authenticate_returns_owner_and_throttles_last_use(database: FakeDatabase) -> None:
    user = await create_user("ada@example.test", "ru", FakeUnitOfWork(database))
    secret = (
        await issue_token(user.email, "macbook", FakeUnitOfWork(database), TOKEN_SIGNER)
    ).secret

    first = FakeUnitOfWork(database)
    assert await authenticate(secret, first, now=NOW) == user
    soon = FakeUnitOfWork(database)
    assert await authenticate(secret, soon, now=NOW + timedelta(seconds=30)) == user
    later = FakeUnitOfWork(database)
    assert await authenticate(secret, later, now=NOW + timedelta(minutes=1)) == user

    assert (first.commits, soon.commits, later.commits) == (1, 0, 1)
    token = database.tokens[hash_token(secret)]
    assert token.last_used_at == NOW + timedelta(minutes=1)


async def test_issued_token_verifies_without_storage(database: FakeDatabase) -> None:
    await create_user("ada@example.test", "ru", FakeUnitOfWork(database))

    issued = await issue_token(
        "ada@example.test", "macbook", FakeUnitOfWork(database), TOKEN_SIGNER
    )

    assert verify_api_token(issued.secret, TOKEN_SIGNER) == issued.token.id


@pytest.mark.parametrize(
    "secret",
    [
        "",
        "lx_legacy-random-token",
        f"{TOKEN_PREFIX}{UUID(int=1).hex}",
        f"{TOKEN_PREFIX}{UUID(int=1).hex}.forged",
        f"{TOKEN_PREFIX}{{{UUID(int=1)}}}.{TOKEN_SIGNER.sign(UUID(int=1))}",
        f"{UUID(int=1).hex}.{TOKEN_SIGNER.sign(UUID(int=1))}",
    ],
)
def test_verify_api_token_rejects_unsigned_or_altered_secrets(secret: str) -> None:
    assert verify_api_token(secret, TOKEN_SIGNER) is None


def test_verify_api_token_accepts_the_issued_form() -> None:
    token_id = UUID(int=1)

    secret = f"{TOKEN_PREFIX}{token_id.hex}.{TOKEN_SIGNER.sign(token_id)}"

    assert verify_api_token(secret, TOKEN_SIGNER) == token_id


@pytest.mark.parametrize("secret", ["", "not-a-lexikon-token", f"{TOKEN_PREFIX}unknown"])
async def test_authenticate_rejects_unknown_secrets(secret: str) -> None:
    assert await authenticate(secret, FakeUnitOfWork()) is None


async def test_set_password_stores_only_a_hash(database: FakeDatabase) -> None:
    user = await create_user("ada@example.test", "ru", FakeUnitOfWork(database))
    passwords = FakePasswordHasher()

    await set_password("ADA@example.test", PASSWORD, passwords, FakeUnitOfWork(database))

    assert database.password_hashes == {user.id: passwords.hash(PASSWORD)}


@pytest.mark.parametrize("password", ["short", "x" * (MAX_PASSWORD_LENGTH + 1)])
async def test_set_password_rejects_bad_length(database: FakeDatabase, password: str) -> None:
    await create_user("ada@example.test", "ru", FakeUnitOfWork(database))

    with pytest.raises(InvalidInputError, match="Password must be"):
        await set_password("ada@example.test", password, FakePasswordHasher(), FakeUnitOfWork())


async def test_set_password_requires_existing_user() -> None:
    with pytest.raises(UserNotFoundError):
        await set_password("nobody@example.test", PASSWORD, FakePasswordHasher(), FakeUnitOfWork())


async def with_password(database: FakeDatabase) -> User:
    user = await create_user("ada@example.test", "ru", FakeUnitOfWork(database))
    await set_password(user.email, PASSWORD, FakePasswordHasher(), FakeUnitOfWork(database))
    return user


async def test_log_in_starts_a_session(database: FakeDatabase) -> None:
    user = await with_password(database)

    issued = await log_in(
        " Ada@example.test", PASSWORD, FakePasswordHasher(), FakeUnitOfWork(database), now=NOW
    )

    assert issued.secret.startswith(SESSION_PREFIX)
    assert issued.user == user
    assert database.sessions == {hash_token(issued.secret): issued.session}
    assert (issued.session.user_id, issued.session.created_at) == (user.id, NOW)
    assert issued.session.expires_at == NOW + SESSION_LIFETIME


@pytest.mark.parametrize(
    ("email", "password"),
    [
        ("ada@example.test", "wrong password"),
        ("nobody@example.test", PASSWORD),
        ("not an email", PASSWORD),
    ],
)
async def test_log_in_rejects_bad_credentials_alike(
    database: FakeDatabase, email: str, password: str
) -> None:
    await with_password(database)

    with pytest.raises(InvalidCredentialsError, match="Invalid email or password"):
        await log_in(email, password, FakePasswordHasher(), FakeUnitOfWork(database))
    assert database.sessions == {}


async def test_log_in_without_password_hashes_anyway(database: FakeDatabase) -> None:
    await create_user("ada@example.test", "ru", FakeUnitOfWork(database))
    passwords = FakePasswordHasher()

    with pytest.raises(InvalidCredentialsError):
        await log_in("ada@example.test", PASSWORD, passwords, FakeUnitOfWork(database))
    assert passwords.hashed == [PASSWORD]


async def test_session_authenticates_until_it_expires(database: FakeDatabase) -> None:
    user = await with_password(database)
    issued = await log_in(
        user.email, PASSWORD, FakePasswordHasher(), FakeUnitOfWork(database), now=NOW
    )

    first = FakeUnitOfWork(database)
    assert await authenticate_session(issued.secret, first, now=NOW) == user
    soon = FakeUnitOfWork(database)
    assert await authenticate_session(issued.secret, soon, now=NOW + timedelta(seconds=30)) == user
    assert (first.commits, soon.commits) == (1, 0)
    assert database.sessions[hash_token(issued.secret)].last_used_at == NOW

    expired = NOW + SESSION_LIFETIME
    assert await authenticate_session(issued.secret, FakeUnitOfWork(database), now=expired) is None


@pytest.mark.parametrize("secret", ["", f"{TOKEN_PREFIX}token", f"{SESSION_PREFIX}unknown"])
async def test_authenticate_session_rejects_unknown_secrets(secret: str) -> None:
    assert await authenticate_session(secret, FakeUnitOfWork()) is None


async def test_log_out_ends_the_session(database: FakeDatabase) -> None:
    user = await with_password(database)
    issued = await log_in(user.email, PASSWORD, FakePasswordHasher(), FakeUnitOfWork(database))

    await log_out(issued.secret, FakeUnitOfWork(database))
    await log_out(issued.secret, FakeUnitOfWork(database))

    assert database.sessions == {}
    assert await authenticate_session(issued.secret, FakeUnitOfWork(database)) is None
