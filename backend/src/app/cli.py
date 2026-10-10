import argparse
import asyncio
import sys
from collections.abc import Sequence
from typing import TextIO

from app.config import load_settings
from app.infra.storage.base import (
    POSTGRES_ORM,
    StorageManager,
    StorageNotConfiguredError,
    StorageUnavailableError,
)
from app.services.accounts import AccountsUnitOfWork, create_user, issue_token, list_users
from app.services.errors import ServiceError


def build_parser() -> argparse.ArgumentParser:
    """Describe the administration commands."""
    parser = argparse.ArgumentParser(prog="lexikon-admin", description="Manage Lexikon users.")
    commands = parser.add_subparsers(dest="command", required=True)

    user = commands.add_parser("create-user", help="create a user")
    user.add_argument("email")
    user.add_argument("--native-language", default="ru", help="language translations target")

    token = commands.add_parser("create-token", help="issue an API token and print it once")
    token.add_argument("email")
    token.add_argument("--name", default="default", help="label such as the device name")

    commands.add_parser("list-users", help="list users")
    return parser


async def run(args: argparse.Namespace, unit_of_work: AccountsUnitOfWork, out: TextIO) -> None:
    """Execute one parsed command."""
    match args.command:
        case "create-user":
            user = await create_user(args.email, args.native_language, unit_of_work)
            out.write(f"Created user {user.email} ({user.id})\n")
        case "create-token":
            issued = await issue_token(args.email, args.name, unit_of_work)
            out.write(f"Token '{issued.token.name}' for {args.email} (shown only once):\n")
            out.write(f"{issued.secret}\n")
        case _:
            for user in await list_users(unit_of_work):
                created = user.created_at.date().isoformat()
                out.write(f"{user.email}\t{user.native_language}\t{created}\n")


async def execute(args: argparse.Namespace, out: TextIO) -> None:
    """Open PostgreSQL from the application settings and run a command."""
    storage = StorageManager()
    try:
        await storage.open(load_settings())
        sessions = await storage.get(POSTGRES_ORM)
        # Imported after open() has verified that the postgres-orm extra is installed.
        from app.infra.storage.repositories import PostgresUnitOfWork  # noqa: PLC0415

        async with sessions() as session:
            await run(args, PostgresUnitOfWork(session), out)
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
    except StorageUnavailableError as exc:
        sys.stderr.write(f"{exc}\n")
        return 2
    except ServiceError as exc:
        sys.stderr.write(f"{exc}\n")
        return 1
    return 0
