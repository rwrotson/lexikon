from collections.abc import Iterator

import pytest
from fastapi import FastAPI
from fastapi.testclient import TestClient

from app.api.dependencies.lexikon import get_dictionary, get_unit_of_work
from app.config import Settings
from app.main import create_app
from app.services.accounts import create_user, issue_token
from tests.fakes import (
    TOKEN_SIGNER,
    FakeDatabase,
    FakeDictionary,
    FakeUnitOfWork,
    UnreachableUnitOfWork,
)

LOOKUP = {"text": "Haus", "language": "de"}


@pytest.fixture
def database() -> FakeDatabase:
    return FakeDatabase()


@pytest.fixture
async def token(database: FakeDatabase) -> str:
    user = await create_user("ada@example.test", "ru", FakeUnitOfWork(database))
    return (await issue_token(user.email, "macbook", FakeUnitOfWork(database), TOKEN_SIGNER)).secret


@pytest.fixture
def dictionary() -> FakeDictionary:
    return FakeDictionary()


@pytest.fixture
def api(
    app: FastAPI, database: FakeDatabase, dictionary: FakeDictionary, token: str
) -> Iterator[TestClient]:
    app.dependency_overrides[get_unit_of_work] = lambda: FakeUnitOfWork(database)
    app.dependency_overrides[get_dictionary] = lambda: dictionary
    with TestClient(
        app, base_url="http://localhost", headers={"Authorization": f"Bearer {token}"}
    ) as client:
        yield client


def test_lookup_returns_entry(api: TestClient, dictionary: FakeDictionary) -> None:
    response = api.post("/api/v1/dictionary/lookup", json=LOOKUP)

    assert response.status_code == 200
    assert response.json() == {
        "headword": "Haus",
        "lemma": "Haus",
        "form_of": None,
        "lexemes": [
            {
                "part_of_speech": "Noun",
                "senses": [
                    {
                        "definition": "a building",
                        "examples": ["Das Haus ist alt."],
                        "labels": [],
                        "synonyms": [],
                        "antonyms": [],
                        "translated_examples": [],
                    }
                ],
            }
        ],
        "source_url": None,
        "synonyms": [],
        "antonyms": [],
        "derived": [],
        "collocations": [],
        "related": [],
        "pronunciations": [],
        "etymology": None,
        "grammar": None,
        "examples": [],
        "frequency": None,
        "sources": [],
        "monolingual_lexemes": [],
    }
    assert dictionary.requests == [("Haus", "de")]


def test_lookup_passes_native_language(api: TestClient, dictionary: FakeDictionary) -> None:
    api.post("/api/v1/dictionary/lookup", json={**LOOKUP, "native_language": "ru"})

    assert dictionary.native_languages == ["ru"]


def test_missing_entry_is_404_problem(api: TestClient, dictionary: FakeDictionary) -> None:
    dictionary.missing = True

    response = api.post("/api/v1/dictionary/lookup", json=LOOKUP)

    assert response.status_code == 404
    assert response.headers["Content-Type"] == "application/problem+json"
    assert response.json()["detail"] == "No dictionary entry for “Haus”"


def test_provider_failure_is_502(api: TestClient, dictionary: FakeDictionary) -> None:
    dictionary.fail = True

    response = api.post("/api/v1/dictionary/lookup", json=LOOKUP)

    assert response.status_code == 502
    assert response.json()["detail"] == "Dictionary provider is unavailable"


@pytest.mark.parametrize("change", [{"language": "German"}, {"text": ""}, {"text": "x" * 201}])
def test_invalid_lookup_is_422(api: TestClient, change: dict[str, str]) -> None:
    response = api.post("/api/v1/dictionary/lookup", json={**LOOKUP, **change})

    assert response.status_code == 422


def test_blank_text_is_422(api: TestClient) -> None:
    response = api.post("/api/v1/dictionary/lookup", json={**LOOKUP, "text": "   "})

    assert response.status_code == 422
    assert response.json()["detail"] == "Text to look up must not be blank"


def test_lookup_requires_token(api: TestClient) -> None:
    api.headers.pop("Authorization")

    assert api.post("/api/v1/dictionary/lookup", json=LOOKUP).status_code == 401


def test_default_dictionary_is_the_stub(app: FastAPI, database: FakeDatabase, token: str) -> None:
    app.dependency_overrides[get_unit_of_work] = lambda: FakeUnitOfWork(database)
    with TestClient(app, base_url="http://localhost") as client:
        response = client.post(
            "/api/v1/dictionary/lookup",
            json=LOOKUP,
            headers={"Authorization": f"Bearer {token}"},
        )

    assert response.status_code == 200
    assert response.json()["lexemes"][0]["senses"][0]["definition"] == "«Haus» [de]"


def test_openapi_documents_lookup(client: TestClient) -> None:
    schema = client.get("/openapi.json").json()
    operation = schema["paths"]["/api/v1/dictionary/lookup"]["post"]

    assert operation["operationId"] == "dictionary-lookup"
    assert {"401", "403", "404", "502"} <= set(operation["responses"])
    assert {next(iter(requirement)) for requirement in operation["security"]} == {
        "APIKeyCookie",
        "HTTPBearer",
    }


def test_lookup_works_without_the_database(app: FastAPI, api: TestClient) -> None:
    app.dependency_overrides[get_unit_of_work] = UnreachableUnitOfWork

    response = api.post("/api/v1/dictionary/lookup", json=LOOKUP)

    assert response.status_code == 200
    assert response.json()["headword"] == "Haus"


def test_lookup_without_a_signing_key_is_503(token: str) -> None:
    app = create_app(Settings(environment="test", readiness_cache_ttl=0))
    with TestClient(app, base_url="http://localhost") as client:
        response = client.post(
            "/api/v1/dictionary/lookup", json=LOOKUP, headers={"Authorization": f"Bearer {token}"}
        )

    assert response.status_code == 503
    assert response.json()["detail"] == "APP_TOKEN_SECRET is not configured"


def test_lookup_requires_a_token(api: TestClient) -> None:
    api.headers.pop("Authorization")

    response = api.post("/api/v1/dictionary/lookup", json=LOOKUP)

    assert response.status_code == 401
