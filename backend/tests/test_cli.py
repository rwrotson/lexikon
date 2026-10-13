import getpass
import io
from unittest.mock import AsyncMock, MagicMock

import pytest

from app import cli
from app.infra.storage import repositories
from app.infra.storage.base import StorageUnavailableError
from app.services.accounts import TOKEN_PREFIX, UserAlreadyExistsError, hash_token
from app.services.errors import InvalidInputError
from tests.fakes import (
    TOKEN_SIGNER,
    FakeDatabase,
    FakePasswordHasher,
    FakeUnitOfWork,
    make_handle,
)


async def run(database: FakeDatabase, *argv: str) -> str:
    out = io.StringIO()
    args = cli.build_parser().parse_args(argv)
    await cli.run(args, FakeUnitOfWork(database), out, cli.Tools(signer=TOKEN_SIGNER))
    return out.getvalue()


async def test_commands_create_users_and_tokens() -> None:
    database = FakeDatabase()

    created = await run(database, "create-user", "Ada@Example.test", "--native-language", "de")
    issued = await run(database, "create-token", "ada@example.test", "--name", "macbook")
    listed = await run(database, "list-users")

    assert created.startswith("Created user ada@example.test (")
    secret = issued.splitlines()[-1]
    assert secret.startswith(TOKEN_PREFIX)
    assert "'macbook'" in issued
    assert database.tokens[hash_token(secret)].name == "macbook"
    assert listed.startswith("ada@example.test\tde\t")


async def test_set_password_stores_the_prompted_password() -> None:
    database = FakeDatabase()
    await run(database, "create-user", "ada@example.test")
    passwords = FakePasswordHasher()
    out = io.StringIO()

    args = cli.build_parser().parse_args(["set-password", "ada@example.test"])
    tools = cli.Tools(passwords=passwords, read_password=lambda: "correct horse")
    await cli.run(args, FakeUnitOfWork(database), out, tools)

    assert out.getvalue() == "Password set for ada@example.test\n"
    assert list(database.password_hashes.values()) == ["fake$correct horse"]


def test_prompt_password_asks_twice(monkeypatch: pytest.MonkeyPatch) -> None:
    answers = iter(["correct horse", "correct horse", "correct horse", "typo"])
    monkeypatch.setattr(getpass, "getpass", lambda _: next(answers))

    assert cli.prompt_password() == "correct horse"
    with pytest.raises(InvalidInputError, match="do not match"):
        cli.prompt_password()


def test_command_is_required() -> None:
    with pytest.raises(SystemExit):
        cli.build_parser().parse_args([])


def test_missing_database_setting_exits_with_hint(capsys: pytest.CaptureFixture[str]) -> None:
    assert cli.main(["list-users"]) == 2
    assert "APP_POSTGRES_ORM__DSN" in capsys.readouterr().err


@pytest.mark.parametrize(
    ("error", "status"),
    [(UserAlreadyExistsError("ada@example.test"), 1), (StorageUnavailableError("postgres_orm"), 2)],
)
def test_failures_are_reported_on_stderr(
    monkeypatch: pytest.MonkeyPatch,
    capsys: pytest.CaptureFixture[str],
    error: Exception,
    status: int,
) -> None:
    monkeypatch.setattr(cli, "execute", AsyncMock(side_effect=error))

    assert cli.main(["list-users"]) == status
    assert str(error) in capsys.readouterr().err


def test_main_runs_command_in_a_postgres_session(
    monkeypatch: pytest.MonkeyPatch,
    capsys: pytest.CaptureFixture[str],
    fake_backends: AsyncMock,
) -> None:
    monkeypatch.setenv("APP_POSTGRES_ORM__DSN", "postgresql+psycopg://localhost/test")
    sessions = MagicMock()
    close = AsyncMock()
    fake_backends.return_value = make_handle(sessions, close=close)
    database = FakeDatabase()
    monkeypatch.setattr(repositories, "PostgresUnitOfWork", lambda _: FakeUnitOfWork(database))

    assert cli.main(["create-user", "ada@example.test"]) == 0

    assert "Created user ada@example.test" in capsys.readouterr().out
    assert len(database.users) == 1
    sessions.return_value.__aexit__.assert_awaited_once()
    close.assert_awaited_once()


async def test_create_token_requires_a_signing_key() -> None:
    database = FakeDatabase()
    await run(database, "create-user", "ada@example.test")
    args = cli.build_parser().parse_args(["create-token", "ada@example.test"])

    with pytest.raises(cli.MissingSettingError, match="APP_TOKEN_SECRET"):
        await cli.run(args, FakeUnitOfWork(database), io.StringIO())

    assert database.tokens == {}


def test_missing_signing_key_exits_with_hint(
    monkeypatch: pytest.MonkeyPatch,
    capsys: pytest.CaptureFixture[str],
    fake_backends: AsyncMock,
) -> None:
    monkeypatch.setenv("APP_POSTGRES_ORM__DSN", "postgresql+psycopg://localhost/test")
    fake_backends.return_value = make_handle(MagicMock())
    monkeypatch.setattr(repositories, "PostgresUnitOfWork", lambda _: FakeUnitOfWork())

    assert cli.main(["create-token", "ada@example.test"]) == 2

    assert "APP_TOKEN_SECRET is not set" in capsys.readouterr().err
