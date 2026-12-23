import re
from collections.abc import Iterator

import pytest
from fastapi import FastAPI
from fastapi.testclient import TestClient

from app.api.dependencies.lexikon import get_unit_of_work
from app.services.accounts import create_user, issue_token
from tests.fakes import TOKEN_SIGNER, FakeDatabase, FakeUnitOfWork

LOOKUPS = [
    ("/api/v1/dictionary/lookup", {"text": "Haus", "language": "de"}),
    (
        "/api/v1/translations/suggest",
        {"text": "Haus", "source_language": "de", "target_language": "ru"},
    ),
]
PREFERENCES_PATH = "/api/v1/auth/me/preferences"
DEFAULT_PREFERENCES = {
    "show_dictionary_sources": True,
    "theme": "system",
    "default_word_language": None,
    "show_review_context_before_answer": True,
}


@pytest.fixture
async def database() -> FakeDatabase:
    database = FakeDatabase()
    await create_user("ada@example.test", "ru", FakeUnitOfWork(database))
    return database


@pytest.fixture
async def token(database: FakeDatabase) -> str:
    return (
        await issue_token("ada@example.test", "macbook", FakeUnitOfWork(database), TOKEN_SIGNER)
    ).secret


@pytest.fixture
def anonymous(app: FastAPI, database: FakeDatabase) -> Iterator[TestClient]:
    app.dependency_overrides[get_unit_of_work] = lambda: FakeUnitOfWork(database)
    with TestClient(app, base_url="http://localhost") as client:
        yield client


@pytest.fixture
def api(anonymous: TestClient, token: str) -> TestClient:
    anonymous.headers["Authorization"] = f"Bearer {token}"
    return anonymous


def test_token_identifies_the_user(api: TestClient) -> None:
    response = api.get("/api/v1/auth/me")

    assert response.status_code == 200
    body = response.json()
    assert set(body) == {"id", "email", "native_language", "created_at", "preferences"}
    assert body["preferences"] == DEFAULT_PREFERENCES
    assert (body["email"], body["native_language"]) == ("ada@example.test", "ru")
    assert re.fullmatch(r"\d{4}-\d\d-\d\dT\d\d:\d\d:\d\dZ", body["created_at"])


def test_missing_credentials_are_rejected(anonymous: TestClient) -> None:
    assert anonymous.get("/api/v1/auth/me").status_code == 401
    assert anonymous.patch(PREFERENCES_PATH, json={}).status_code == 401


@pytest.mark.parametrize("path", ["login", "logout"])
def test_password_login_is_gone(anonymous: TestClient, path: str) -> None:
    credentials = {"email": "ada@example.test", "password": "correct horse battery"}

    response = anonymous.post(f"/api/v1/auth/{path}", json=credentials)

    assert response.status_code == 404
    assert "set-cookie" not in response.headers


def test_cookies_of_password_sessions_are_ignored(anonymous: TestClient) -> None:
    anonymous.headers.update({"Cookie": "lexikon_session=lxs_old", "Origin": "http://localhost"})

    assert anonymous.get("/api/v1/auth/me").json()["detail"] == "Missing bearer token"
    for path, payload in LOOKUPS:
        response = anonymous.post(path, json=payload)
        assert (response.status_code, response.json()["detail"]) == (401, "Missing bearer token")


@pytest.mark.asyncio
async def test_preferences_persist_for_only_the_current_account(
    api: TestClient, database: FakeDatabase
) -> None:
    other_user = await create_user("other@example.test", "ru", FakeUnitOfWork(database))

    updated = api.patch(
        PREFERENCES_PATH,
        json={"show_dictionary_sources": False, "theme": "dark", "default_word_language": "pt-BR"},
    )
    expected = {
        **DEFAULT_PREFERENCES,
        "show_dictionary_sources": False,
        "theme": "dark",
        "default_word_language": "pt-BR",
    }
    assert updated.status_code == 200
    assert updated.json()["preferences"] == expected

    cleared = api.patch(
        PREFERENCES_PATH,
        json={"default_word_language": None, "show_review_context_before_answer": False},
    )
    expected.update(default_word_language=None, show_review_context_before_answer=False)
    assert cleared.status_code == 200
    assert cleared.json()["preferences"] == expected
    assert api.patch(PREFERENCES_PATH, json={}).json() == cleared.json()
    assert api.get("/api/v1/auth/me").json() == cleared.json()
    assert database.users[other_user.id] == other_user


@pytest.mark.parametrize(
    "changes",
    [
        {"show_dictionary_sources": None},
        {"show_review_context_before_answer": "false"},
        {"theme": "blue"},
        {"default_word_language": "Portuguese"},
        {"user_id": "some-other-user"},
    ],
)
def test_invalid_preferences_are_a_validation_problem(
    api: TestClient, changes: dict[str, object]
) -> None:
    response = api.patch(PREFERENCES_PATH, json=changes)

    assert response.status_code == 422
    assert response.headers["content-type"] == "application/problem+json"
    assert api.get("/api/v1/auth/me").json()["preferences"] == DEFAULT_PREFERENCES
