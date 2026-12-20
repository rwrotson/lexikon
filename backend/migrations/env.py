import asyncio
from logging.config import fileConfig

from alembic import context
from sqlalchemy import pool, text
from sqlalchemy.engine import Connection
from sqlalchemy.ext.asyncio import async_engine_from_config

from app.config import load_settings
from app.infra.storage.models import Base
from app.infra.storage.tables import UserRow  # noqa: F401 - registers every table

config = context.config
migration_dsn: str | None = config.attributes.get("migration_dsn")
if config.config_file_name is not None and migration_dsn is None:
    fileConfig(config.config_file_name)

target_metadata = Base.metadata


def get_url() -> str:
    """Return the configured async PostgreSQL DSN."""
    if migration_dsn is not None:
        return migration_dsn
    orm = load_settings().postgres_orm
    if orm is None:
        raise RuntimeError("APP_POSTGRES_ORM__DSN is required for Alembic")
    return (orm.migration_dsn or orm.dsn).get_secret_value()


def run_migrations_offline() -> None:
    """Generate SQL without connecting to PostgreSQL."""
    context.configure(url=get_url(), target_metadata=target_metadata, literal_binds=True)
    with context.begin_transaction():
        context.run_migrations()


def do_run_migrations(connection: Connection) -> None:
    """Run migrations on an active SQLAlchemy connection."""
    context.configure(connection=connection, target_metadata=target_metadata)
    with context.begin_transaction():
        context.run_migrations()


async def run_migrations_online() -> None:
    """Run migrations through an async engine."""
    configuration = config.get_section(config.config_ini_section, {})
    configuration["sqlalchemy.url"] = get_url()
    engine = async_engine_from_config(configuration, prefix="sqlalchemy.", poolclass=pool.NullPool)
    try:
        async with engine.begin() as connection:
            # Keep version checks and schema changes under the same database transaction lock.
            await connection.execute(text("SELECT pg_advisory_xact_lock(897713263540700247)"))
            await connection.run_sync(do_run_migrations)
    finally:
        await engine.dispose()


if context.is_offline_mode():
    run_migrations_offline()
else:
    asyncio.run(run_migrations_online())
