from collections.abc import AsyncIterator

import pytest
from sqlalchemy.ext.asyncio import AsyncSession, create_async_engine

from app.infra.storage.repositories import PostgresUnitOfWork
from tests.contracts.unit_of_work import (
    LexikonUnitOfWork,
    LexikonUnitOfWorkContract,
    UnitOfWorkFactory,
)

pytestmark = pytest.mark.integration


class TestPostgresUnitOfWork(LexikonUnitOfWorkContract):
    @pytest.fixture
    async def unit_of_work_factory(self, postgres_dsn: str) -> AsyncIterator[UnitOfWorkFactory]:
        engine = create_async_engine(postgres_dsn)
        sessions: list[AsyncSession] = []

        def factory() -> LexikonUnitOfWork:
            sessions.append(AsyncSession(engine, expire_on_commit=False))
            return PostgresUnitOfWork(sessions[-1])

        yield factory
        for session in sessions:
            await session.close()
        await engine.dispose()
