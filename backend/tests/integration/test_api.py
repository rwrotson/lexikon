from uuid import uuid4

import pytest
from fastapi.testclient import TestClient
from pydantic import SecretStr
from sqlalchemy.ext.asyncio import AsyncSession, create_async_engine

from app.config import PostgresOrmSettings, Settings
from app.infra.storage.repositories import PostgresUnitOfWork
from app.main import create_app
from app.services.accounts import create_user, issue_token

pytestmark = pytest.mark.integration


@pytest.fixture
async def token(postgres_dsn: str) -> str:
    engine = create_async_engine(postgres_dsn)
    async with AsyncSession(engine) as session:
        user = await create_user(f"{uuid4()}@example.test", "ru", PostgresUnitOfWork(session))
        issued = await issue_token(user.email, "integration", PostgresUnitOfWork(session))
    await engine.dispose()
    return issued.secret


def test_words_persist_across_requests(postgres_dsn: str, token: str) -> None:
    settings = Settings(
        environment="test", postgres_orm=PostgresOrmSettings(dsn=SecretStr(postgres_dsn))
    )
    entry = {
        "headword": "Gemütlichkeit",
        "lemma": None,
        "form_of": None,
        "lexemes": [
            {"part_of_speech": "Noun", "senses": [{"definition": "cosiness", "examples": []}]}
        ],
        "source_url": "https://en.wiktionary.org/wiki/Gem%C3%BCtlichkeit#German",
        "synonyms": ["Behaglichkeit"],
    }
    word = {"text": "Gemütlichkeit", "language": "de", "translation": "уют", "entry": entry}
    with TestClient(
        create_app(settings),
        base_url="http://localhost",
        headers={"Authorization": f"Bearer {token}"},
    ) as client:
        assert client.get("/ready").json()["dependencies"] == {"postgres_orm": "ok"}
        created = client.post("/api/v1/words", json=word)
        assert created.status_code == 201
        assert created.json()["entry"] == entry
        assert (
            client.post("/api/v1/words", json={**word, "text": "gemütlichkeit"}).status_code == 409
        )

        listed = client.get("/api/v1/words")
        assert listed.status_code == 200
        assert listed.json() == [created.json()]
        assert (
            client.get("/api/v1/words", headers={"Authorization": "Bearer lx_no"}).status_code
            == 401
        )
