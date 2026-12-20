import asyncio

from app.config import PostgresOrmSettings


async def migrate_on_startup(settings: PostgresOrmSettings | None) -> None:
    """Upgrade the schema before serving requests when a migration DSN is configured."""
    if settings is not None and settings.migration_dsn is not None:
        await asyncio.to_thread(_upgrade, settings.migration_dsn.get_secret_value())


def _upgrade(dsn: str) -> None:
    # Alembic is only installed with the postgres-orm extra.
    from alembic import command  # noqa: PLC0415
    from alembic.config import Config  # noqa: PLC0415

    config = Config("alembic.ini", attributes={"migration_dsn": dsn})
    command.upgrade(config, "head")
