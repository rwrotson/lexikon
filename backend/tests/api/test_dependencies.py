from unittest.mock import AsyncMock, MagicMock

import pytest
from fastapi import HTTPException

from app.api.dependencies.lexikon import (
    get_dictionary,
    get_password_hasher,
    get_translator,
    get_unit_of_work,
)
from app.api.dependencies.storage import (
    get_clickhouse,
    get_mongodb,
    get_postgres_raw,
    get_postgres_session,
    get_redis,
)
from app.config import Settings
from app.container import AppContainer
from app.infra.dictionary.stub import StubDictionaryProvider
from app.infra.storage.base import StorageHandle, StorageManager
from app.infra.storage.repositories import PostgresUnitOfWork
from app.infra.translation.stub import StubTranslationProvider
from tests.fakes import FakePasswordHasher, make_handle


async def test_unconfigured_storage_returns_503() -> None:
    with pytest.raises(HTTPException) as error:
        await get_redis(StorageManager())
    assert error.value.status_code == 503
    assert error.value.detail == "redis is not configured"


async def test_storage_dependencies_return_clients() -> None:
    manager = StorageManager()
    raw_pool, mongo_client, redis_client, clickhouse_client = object(), object(), object(), object()
    manager.handles = {
        "postgres_raw": make_handle(raw_pool),
        "mongodb": make_handle(mongo_client),
        "redis": make_handle(redis_client),
        "clickhouse": make_handle(clickhouse_client),
    }
    assert await get_postgres_raw(manager) is raw_pool
    assert await get_mongodb(manager) is mongo_client
    assert await get_redis(manager) is redis_client
    assert await get_clickhouse(manager) is clickhouse_client
    assert get_redis.__name__ == "get_redis"


async def test_unreachable_backend_returns_503() -> None:
    manager = StorageManager()
    manager.handles["clickhouse"] = StorageHandle(
        acquire=AsyncMock(side_effect=ConnectionError("down")),
        check=AsyncMock(),
        close=AsyncMock(),
    )
    with pytest.raises(HTTPException) as error:
        await get_clickhouse(manager)
    assert error.value.status_code == 503


async def test_orm_session_dependency() -> None:
    manager = StorageManager()
    session = object()
    factory = MagicMock()
    factory.return_value.__aenter__.return_value = session
    manager.handles["postgres_orm"] = make_handle(factory)
    dependency = get_postgres_session(manager)
    assert await anext(dependency) is session
    with pytest.raises(StopAsyncIteration):
        await anext(dependency)


async def test_unit_of_work_dependency_wraps_a_session() -> None:
    manager = StorageManager()
    factory = MagicMock()
    manager.handles["postgres_orm"] = make_handle(factory)
    dependency = get_unit_of_work(manager)
    assert isinstance(await anext(dependency), PostgresUnitOfWork)
    with pytest.raises(StopAsyncIteration):
        await anext(dependency)
    factory.return_value.__aexit__.assert_awaited_once()


def test_provider_dependencies_return_lifespan_providers() -> None:
    translator = StubTranslationProvider()
    dictionary = StubDictionaryProvider()
    passwords = FakePasswordHasher()
    container = AppContainer(
        settings=Settings(environment="test"),
        storage=StorageManager(),
        translator=translator,
        dictionary=dictionary,
        passwords=passwords,
    )
    assert get_translator(container) is translator
    assert get_dictionary(container) is dictionary
    assert get_password_hasher(container) is passwords
