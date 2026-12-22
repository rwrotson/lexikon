import argparse
import asyncio
import getpass
import sys
from collections.abc import Callable, Sequence
from dataclasses import dataclass, field
from typing import TextIO

from app.config import load_settings
from app.infra.security.passwords import Argon2PasswordHasher
from app.infra.security.tokens import create_token_signer
from app.infra.storage.base import (
    POSTGRES_ORM,
    StorageManager,
    StorageNotConfiguredError,
    StorageUnavailableError,
)
from app.services.accounts import (
    DEFAULT_NATIVE_LANGUAGE,
    AccountsUnitOfWork,
    PasswordHasher,
    TokenSigner,
    create_user,
    issue_token,
    list_users,
    set_password,
)
from app.services.errors import InvalidInputError, ServiceError


class MissingSettingError(Exception):
    """A command needs a setting that is not configured."""


def build_parser() -> argparse.ArgumentParser:
    """Describe the administration commands."""
    parser = argparse.ArgumentParser(prog="lexikon-admin", description="Manage Lexikon users.")
    commands = parser.add_subparsers(dest="command", required=True)

    user = commands.add_parser("create-user", help="create a user")
    user.add_argument("email")
    user.add_argument(
        "--native-language", default=DEFAULT_NATIVE_LANGUAGE, help="language translations target"
    )

    token = commands.add_parser("create-token", help="issue an API token and print it once")
    token.add_argument("email")
    token.add_argument("--name", default="default", help="label such as the device name")

    password = commands.add_parser("set-password", help="set the web interface password")
    password.add_argument("email")

    commands.add_parser("list-users", help="list users")
    return parser


def prompt_password() -> str:
    """Ask for a new password twice without echoing it."""
    password = getpass.getpass("New password: ")
    if getpass.getpass("Repeat password: ") != password:
        raise InvalidInputError("Passwords do not match")
    return password


@dataclass(frozen=True, slots=True)
class Tools:
    """Collaborators that commands need besides the unit of work."""

    passwords: PasswordHasher = field(default_factory=Argon2PasswordHasher)
    read_password: Callable[[], str] = prompt_password
    signer: TokenSigner | None = None


async def run(
    args: argparse.Namespace,
    unit_of_work: AccountsUnitOfWork,
    out: TextIO,
    tools: Tools | None = None,
) -> None:
    """Execute one parsed command."""
    tools = tools or Tools()
    match args.command:
        case "create-user":
            user = await create_user(args.email, args.native_language, unit_of_work)
            out.write(f"Created user {user.email} ({user.id})\n")
        case "create-token":
            if tools.signer is None:
                raise MissingSettingError("APP_TOKEN_SECRET is not set; see .env.example")
            issued = await issue_token(args.email, args.name, unit_of_work, tools.signer)
            out.write(f"Token '{issued.token.name}' for {args.email} (shown only once):\n")
            out.write(f"{issued.secret}\n")
        case "set-password":
            await set_password(args.email, tools.read_password(), tools.passwords, unit_of_work)
            out.write(f"Password set for {args.email}\n")
        case _:
            for user in await list_users(unit_of_work):
                created = user.created_at.date().isoformat()
                out.write(f"{user.email}\t{user.native_language}\t{created}\n")


async def execute(args: argparse.Namespace, out: TextIO) -> None:
    """Open PostgreSQL from the application settings and run a command."""
    settings = load_settings()
    storage = StorageManager()
    try:
        await storage.open(settings)
        sessions = await storage.get(POSTGRES_ORM)
        # Imported after open() has verified that the postgres-orm extra is installed.
        from app.infra.storage.repositories import PostgresUnitOfWork  # noqa: PLC0415

        async with sessions() as session:
            tools = Tools(signer=create_token_signer(settings.token_secret))
            await run(args, PostgresUnitOfWork(session), out, tools)
    finally:
        await storage.close()


def main(argv: Sequence[str] | None = None) -> int:
    """Run `lexikon-admin` and return its exit status."""
    args = build_parser().parse_args(argv)
    try:
        asyncio.run(execute(args, sys.stdout))
    except StorageNotConfiguredError:
        sys.stderr.write("APP_POSTGRES_ORM__DSN is not set; see .env.example\n")
        return 2
    except (StorageUnavailableError, MissingSettingError) as exc:
        sys.stderr.write(f"{exc}\n")
        return 2
    except ServiceError as exc:
        sys.stderr.write(f"{exc}\n")
        return 1
    return 0
