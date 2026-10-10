import re
from collections.abc import Iterator
from datetime import UTC, datetime, timedelta, timezone
from uuid import UUID

import pytest
from fastapi import FastAPI
from fastapi.testclient import TestClient

from app.api.dependencies.lexikon import get_translator, get_unit_of_work
from app.api.v1.schemas import format_timestamp
from app.services.accounts import create_user, issue_token
from tests.fakes import FakeDatabase, FakeTranslator, FakeUnitOfWork

WORD = {
    "text": "serendipity",
    "language": "en",
    "translation": "счастливая случайность",
    "context": "It was pure serendipity.",
    "source_app": "Safari",
    "source_url": "https://example.test/article",
}


@pytest.fixture
def database() -> FakeDatabase:
    return FakeDatabase()


@pytest.fixture
async def token(database: FakeDatabase) -> str:
    user = await create_user("ada@example.test", "ru", FakeUnitOfWork(database))
    return (await issue_token(user.email, "macbook", FakeUnitOfWork(database))).secret


@pytest.fixture
def translator() -> FakeTranslator:
    return FakeTranslator("house")


@pytest.fixture
def api(
    app: FastAPI, database: FakeDatabase, translator: FakeTranslator, token: str
) -> Iterator[TestClient]:
    app.dependency_overrides[get_unit_of_work] = lambda: FakeUnitOfWork(database)
    app.dependency_overrides[get_translator] = lambda: translator
    with TestClient(
        app, base_url="http://localhost", headers={"Authorization": f"Bearer {token}"}
    ) as client:
        yield client


def test_create_word_returns_contract_shape(api: TestClient, database: FakeDatabase) -> None:
    response = api.post("/api/v1/words", json=WORD)

    assert response.status_code == 201
    body = response.json()
    assert set(body) == {*WORD, "id", "entry", "created_at"}
    assert body["entry"] is None
    assert {key: body[key] for key in WORD} == WORD
    assert UUID(body["id"]) in database.words
    assert re.fullmatch(r"\d{4}-\d\d-\d\dT\d\d:\d\d:\d\dZ", body["created_at"])


def test_optional_fields_may_be_omitted(api: TestClient) -> None:
    response = api.post(
        "/api/v1/words", json={"text": "Haus", "language": "de", "translation": "дом"}
    )

    assert response.status_code == 201
    assert response.json()["context"] is None


LEXEME = {"part_of_speech": "Noun", "senses": [{"definition": "house", "examples": ["Ein Haus."]}]}
ENTRY = {
    "headword": "Häuser",
    "lemma": "Haus",
    "form_of": "plural of Haus",
    "lexemes": [LEXEME],
    "source_url": "https://en.wiktionary.org/wiki/Haus#German",
    "synonyms": ["Gebäude"],
}


def test_word_keeps_dictionary_entry(api: TestClient, database: FakeDatabase) -> None:
    response = api.post(
        "/api/v1/words",
        json={"text": "Häuser", "language": "de", "translation": "дома", "entry": ENTRY},
    )

    assert response.status_code == 201
    assert response.json()["entry"] == ENTRY
    saved = database.words[UUID(response.json()["id"])]
    assert saved.entry is not None
    assert saved.entry.lemma == "Haus"
    assert api.get("/api/v1/words").json()[0]["entry"] == ENTRY


@pytest.mark.parametrize(
    "entry",
    [
        {**ENTRY, "lexemes": [{"part_of_speech": "", "senses": []}]},
        {**ENTRY, "headword": "x" * 201},
        {**ENTRY, "lexemes": [LEXEME] * 11},
    ],
)
def test_invalid_entry_is_422(api: TestClient, entry: dict[str, object]) -> None:
    response = api.post(
        "/api/v1/words",
        json={"text": "Haus", "language": "de", "translation": "дом", "entry": entry},
    )

    assert response.status_code == 422


def test_entry_without_synonyms_defaults_to_empty(api: TestClient) -> None:
    entry = {key: value for key, value in ENTRY.items() if key != "synonyms"}

    response = api.post(
        "/api/v1/words",
        json={"text": "Häuser", "language": "de", "translation": "дома", "entry": entry},
    )

    assert response.json()["entry"]["synonyms"] == []


def test_duplicate_word_is_409_problem(api: TestClient) -> None:
    api.post("/api/v1/words", json=WORD)

    response = api.post("/api/v1/words", json={**WORD, "text": "Serendipity"})

    assert response.status_code == 409
    assert response.headers["Content-Type"] == "application/problem+json"
    assert "Serendipity" in response.json()["detail"]


@pytest.mark.parametrize(
    "change",
    [{"language": "English"}, {"text": ""}, {"translation": "x" * 501}, {"text": "  "}],
)
def test_invalid_word_is_422_problem(api: TestClient, change: dict[str, str]) -> None:
    response = api.post("/api/v1/words", json={**WORD, **change})

    assert response.status_code == 422
    assert response.headers["Content-Type"] == "application/problem+json"


def test_list_returns_newest_first_with_limit(api: TestClient) -> None:
    for text in ("one", "two", "three"):
        api.post("/api/v1/words", json={**WORD, "text": text})

    response = api.get("/api/v1/words", params={"limit": 2})

    assert response.status_code == 200
    assert [word["text"] for word in response.json()] == ["three", "two"]


@pytest.mark.parametrize("limit", [0, 201])
def test_list_limit_is_bounded(api: TestClient, limit: int) -> None:
    assert api.get("/api/v1/words", params={"limit": limit}).status_code == 422


async def test_users_see_only_their_words(api: TestClient, database: FakeDatabase) -> None:
    api.post("/api/v1/words", json=WORD)
    other = await create_user("bob@example.test", "de", FakeUnitOfWork(database))
    secret = (await issue_token(other.email, "laptop", FakeUnitOfWork(database))).secret

    response = api.get("/api/v1/words", headers={"Authorization": f"Bearer {secret}"})

    assert response.json() == []


@pytest.mark.parametrize(
    ("authorization", "detail"),
    [
        (None, "Missing bearer token"),
        ("Basic YWRhOnNlY3JldA==", "Missing bearer token"),
        ("Bearer lx_unknown", "Invalid API token"),
    ],
)
def test_requests_without_valid_token_are_401(
    api: TestClient, authorization: str | None, detail: str
) -> None:
    api.headers.pop("Authorization")
    headers = {"Authorization": authorization} if authorization else {}

    response = api.get("/api/v1/words", headers=headers)

    assert response.status_code == 401
    assert response.headers["WWW-Authenticate"] == "Bearer"
    assert response.json()["detail"] == detail


def test_words_need_postgres(client: TestClient) -> None:
    response = client.get("/api/v1/words", headers={"Authorization": "Bearer lx_token"})

    assert response.status_code == 503
    assert response.json()["detail"] == "postgres_orm is not configured"


def test_suggest_returns_translation(api: TestClient, translator: FakeTranslator) -> None:
    response = api.post(
        "/api/v1/translations/suggest",
        json={"text": "Haus", "source_language": "de", "target_language": "en"},
    )

    assert response.status_code == 200
    assert response.json() == {"translation": "house"}
    assert translator.requests[0].source_language == "de"


def test_suggest_provider_failure_is_502(api: TestClient, translator: FakeTranslator) -> None:
    translator.fail = True

    response = api.post(
        "/api/v1/translations/suggest",
        json={"text": "Haus", "source_language": "de", "target_language": "en"},
    )

    assert response.status_code == 502
    assert response.json()["detail"] == "Translation provider is unavailable"


def test_suggest_requires_token(api: TestClient) -> None:
    api.headers.pop("Authorization")

    response = api.post(
        "/api/v1/translations/suggest",
        json={"text": "Haus", "source_language": "de", "target_language": "en"},
    )

    assert response.status_code == 401


def test_default_translator_is_the_stub(app: FastAPI, database: FakeDatabase, token: str) -> None:
    app.dependency_overrides[get_unit_of_work] = lambda: FakeUnitOfWork(database)
    with TestClient(app, base_url="http://localhost") as client:
        response = client.post(
            "/api/v1/translations/suggest",
            json={"text": "Haus", "source_language": "de", "target_language": "ru"},
            headers={"Authorization": f"Bearer {token}"},
        )

    assert response.json() == {"translation": "«Haus» [de→ru]"}


def test_openapi_documents_routes_and_bearer_auth(client: TestClient) -> None:
    schema = client.get("/openapi.json").json()
    operations = {
        operation["operationId"] for path in schema["paths"].values() for operation in path.values()
    }

    assert {"words-create", "words-list_recent", "translations-suggest"} <= operations
    assert schema["components"]["securitySchemes"]["HTTPBearer"]["scheme"] == "bearer"


def test_timestamps_are_utc_whole_seconds() -> None:
    moscow = timezone(timedelta(hours=3))
    value = datetime(2026, 1, 1, 15, 4, 5, 999_999, tzinfo=moscow)

    assert format_timestamp(value) == "2026-01-01T12:04:05Z"
    assert format_timestamp(datetime(2026, 1, 1, tzinfo=UTC)) == "2026-01-01T00:00:00Z"
