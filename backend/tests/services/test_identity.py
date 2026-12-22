from dataclasses import replace
from datetime import UTC, datetime

import pytest

from app.services.accounts import User, UserAlreadyExistsError, create_user, issue_token
from app.services.identity import EmailNotVerifiedError, EmailTakenError, Identity, sign_in
from tests.fakes import TOKEN_SIGNER, FakeDatabase, FakeUnitOfWork

NOW = datetime(2026, 1, 1, tzinfo=UTC)
ADA = Identity("subject-1", "Ada@Example.test", email_verified=True)


@pytest.fixture
def database() -> FakeDatabase:
    return FakeDatabase()


async def test_first_login_creates_a_user_once(database: FakeDatabase) -> None:
    user = await sign_in(ADA, FakeUnitOfWork(database), NOW)

    assert (user.email, user.native_language, user.created_at) == ("ada@example.test", "ru", NOW)
    unit_of_work = FakeUnitOfWork(database)
    assert await sign_in(ADA, unit_of_work) == user
    assert (list(database.users.values()), unit_of_work.commits) == ([user], 0)


async def test_first_login_links_an_existing_user_ignoring_case(database: FakeDatabase) -> None:
    existing = await create_user("ada@example.test", "de", FakeUnitOfWork(database))

    assert await sign_in(ADA, FakeUnitOfWork(database)) == existing
    assert database.subjects == {existing.id: "subject-1"}


@pytest.mark.parametrize("email", ["ada@example.test", "new@example.test", None, "no-domain"])
async def test_first_login_needs_a_verified_email(
    database: FakeDatabase, email: str | None
) -> None:
    await create_user("ada@example.test", "ru", FakeUnitOfWork(database))
    identity = Identity("subject-1", email, email_verified=email == "no-domain")

    with pytest.raises(EmailNotVerifiedError):
        await sign_in(identity, FakeUnitOfWork(database))
    assert (len(database.users), database.subjects) == (1, {})


async def test_email_of_a_linked_user_is_not_taken_over(database: FakeDatabase) -> None:
    user = await sign_in(ADA, FakeUnitOfWork(database))

    with pytest.raises(EmailTakenError):
        await sign_in(replace(ADA, subject="subject-2"), FakeUnitOfWork(database))
    assert database.subjects == {user.id: "subject-1"}


async def test_changed_email_keeps_the_account_and_frees_the_old_one(
    database: FakeDatabase,
) -> None:
    user = await sign_in(ADA, FakeUnitOfWork(database))

    renamed = await sign_in(replace(ADA, email="Lovelace@example.test"), FakeUnitOfWork(database))
    assert renamed == replace(user, email="lovelace@example.test")
    other = await sign_in(replace(ADA, subject="subject-2"), FakeUnitOfWork(database))
    assert other.id != user.id


async def test_changed_email_never_takes_an_address_in_use(database: FakeDatabase) -> None:
    user = await sign_in(ADA, FakeUnitOfWork(database))
    owner = await create_user("grace@example.test", "ru", FakeUnitOfWork(database))
    changed = replace(ADA, email="grace@example.test")

    assert await sign_in(changed, FakeUnitOfWork(database)) == user
    assert database.users[owner.id] == owner
    assert owner.id not in database.subjects


@pytest.mark.parametrize("email", [None, "other@example.test"])
async def test_linked_user_needs_no_verified_email(
    database: FakeDatabase, email: str | None
) -> None:
    user = await sign_in(ADA, FakeUnitOfWork(database))

    assert await sign_in(Identity("subject-1", email), FakeUnitOfWork(database)) == user


async def test_parallel_creation_is_retried(
    database: FakeDatabase, monkeypatch: pytest.MonkeyPatch
) -> None:
    unit_of_work = FakeUnitOfWork(database)
    winner: list[User] = []

    async def lose(_: object, user: User, subject: str | None = None) -> None:
        monkeypatch.undo()
        winner.append(await sign_in(ADA, FakeUnitOfWork(database)))
        raise UserAlreadyExistsError(user.email)

    monkeypatch.setattr("tests.fakes.FakeUsers.add", lose)

    assert await sign_in(ADA, unit_of_work) == winner[0]
    assert len(database.users) == 1


async def test_user_without_a_password_can_get_an_api_token(database: FakeDatabase) -> None:
    user = await sign_in(ADA, FakeUnitOfWork(database))

    issued = await issue_token(user.email, "macbook", FakeUnitOfWork(database), TOKEN_SIGNER)

    assert issued.token.user_id == user.id
