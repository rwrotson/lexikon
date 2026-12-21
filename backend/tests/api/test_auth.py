import re
from collections.abc import AsyncIterator, Iterator
from contextlib import asynccontextmanager
from dataclasses import replace
from datetime import UTC, datetime, timedelta

import pytest
from fastapi import FastAPI
from fastapi.testclient import TestClient

from app.api.dependencies import auth
from app.api.dependencies.auth import SESSION_COOKIE
from app.api.dependencies.lexikon import get_password_hasher, get_unit_of_work
from app.api.dependencies.storage import Storage
from app.config import Settings
from app.services.accounts import create_user, hash_token, issue_token, set_password
from tests.fakes import TOKEN_SIGNER, FakeDatabase, FakePasswordHasher, FakeUnitOfWork

PASSWORD = "correct horse battery"
CREDENTIALS = {"email": "Ada@example.test", "password": PASSWORD}
SAME_ORIGIN = {"Origin": "http://localhost"}
WORD = {"text": "Haus", "language": "de", "translation": "дом"}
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
    await set_password("ada@example.test", PASSWORD, FakePasswordHasher(), FakeUnitOfWork(database))
    return database


@pytest.fixture
def api(app: FastAPI, database: FakeDatabase) -> Iterator[TestClient]:
    app.dependency_overrides[get_unit_of_work] = lambda: FakeUnitOfWork(database)
    app.dependency_overrides[get_password_hasher] = FakePasswordHasher
    with TestClient(app, base_url="http://localhost") as client:
        yield client


def log_in(api: TestClient) -> str:
    response = api.post("/api/v1/auth/login", json=CREDENTIALS)
    assert response.status_code == 200
    return response.cookies[SESSION_COOKIE]


def test_login_sets_an_http_only_session_cookie(api: TestClient, database: FakeDatabase) -> None:
    response = api.post("/api/v1/auth/login", json=CREDENTIALS)

    assert response.status_code == 200
    body = response.json()
    assert set(body) == {"id", "email", "native_language", "created_at", "preferences"}
    assert body["preferences"] == DEFAULT_PREFERENCES
    assert (body["email"], body["native_language"]) == ("ada@example.test", "ru")
    assert re.fullmatch(r"\d{4}-\d\d-\d\dT\d\d:\d\d:\d\dZ", body["created_at"])
    cookie = response.headers["set-cookie"]
    assert cookie.startswith(f"{SESSION_COOKIE}=lxs_")
    for attribute in ("HttpOnly", "Max-Age=2592000", "Path=/api", "SameSite=lax"):
        assert attribute in cookie
    assert "Secure" not in cookie
    assert hash_token(response.cookies[SESSION_COOKIE]) in database.sessions


def test_cookie_is_secure_in_production(database: FakeDatabase) -> None:
    from app.main import create_app  # noqa: PLC0415 - needs settings different from the fixture

    app = create_app(Settings(environment="production", allowed_hosts=["localhost"]))
    app.dependency_overrides[get_unit_of_work] = lambda: FakeUnitOfWork(database)
    app.dependency_overrides[get_password_hasher] = FakePasswordHasher
    with TestClient(app, base_url="http://localhost") as client:
        response = client.post("/api/v1/auth/login", json=CREDENTIALS)

    assert "Secure" in response.headers["set-cookie"]


@pytest.mark.parametrize(
    "credentials",
    [
        {"email": "ada@example.test", "password": "wrong password"},
        {"email": "nobody@example.test", "password": PASSWORD},
    ],
)
def test_bad_credentials_are_a_401_problem(api: TestClient, credentials: dict[str, str]) -> None:
    response = api.post("/api/v1/auth/login", json=credentials)

    assert response.status_code == 401
    assert response.headers["content-type"] == "application/problem+json"
    assert response.json()["detail"] == "Invalid email or password"
    assert SESSION_COOKIE not in response.cookies


def test_empty_password_is_a_validation_problem(api: TestClient) -> None:
    response = api.post("/api/v1/auth/login", json={"email": "ada@example.test", "password": ""})

    assert response.status_code == 422


def test_session_cookie_authenticates_reads(api: TestClient) -> None:
    log_in(api)

    response = api.get("/api/v1/auth/me")

    assert response.status_code == 200
    assert response.json()["email"] == "ada@example.test"
    assert api.get("/api/v1/words").status_code == 200


@pytest.mark.asyncio
async def test_preferences_persist_for_only_the_current_account(
    api: TestClient, database: FakeDatabase
) -> None:
    other_user = await create_user("other@example.test", "ru", FakeUnitOfWork(database))
    log_in(api)

    updated = api.patch(
        PREFERENCES_PATH,
        json={"show_dictionary_sources": False, "theme": "dark", "default_word_language": "pt-BR"},
        headers=SAME_ORIGIN,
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
        headers=SAME_ORIGIN,
    )
    expected.update(default_word_language=None, show_review_context_before_answer=False)
    assert cleared.status_code == 200
    assert cleared.json()["preferences"] == expected
    assert api.patch(PREFERENCES_PATH, json={}, headers=SAME_ORIGIN).json() == cleared.json()
    assert api.get("/api/v1/auth/me").json() == cleared.json()
    assert api.post("/api/v1/auth/login", json=CREDENTIALS).json() == cleared.json()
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
    log_in(api)
    response = api.patch(PREFERENCES_PATH, json=changes, headers=SAME_ORIGIN)

    assert response.status_code == 422
    assert response.headers["content-type"] == "application/problem+json"
    assert api.get("/api/v1/auth/me").json()["preferences"] == DEFAULT_PREFERENCES


def test_preferences_require_authentication_and_same_origin(api: TestClient) -> None:
    assert api.patch(PREFERENCES_PATH, json={}).status_code == 401
    log_in(api)
    assert api.patch(PREFERENCES_PATH, json={}).status_code == 403
    assert (
        api.patch(
            PREFERENCES_PATH, json={}, headers={"Origin": "https://other.example"}
        ).status_code
        == 403
    )


@pytest.fixture
async def token(database: FakeDatabase) -> str:
    return (
        await issue_token("ada@example.test", "macbook", FakeUnitOfWork(database), TOKEN_SIGNER)
    ).secret


def test_bearer_token_also_identifies_the_user(api: TestClient, token: str) -> None:
    response = api.get("/api/v1/auth/me", headers={"Authorization": f"Bearer {token}"})

    assert response.status_code == 200
    assert response.json()["email"] == "ada@example.test"


def test_cookie_writes_require_the_same_origin(api: TestClient) -> None:
    log_in(api)

    missing = api.post("/api/v1/words", json=WORD)
    foreign = api.post("/api/v1/words", json=WORD, headers={"Origin": "https://evil.example"})
    same = api.post("/api/v1/words", json=WORD, headers=SAME_ORIGIN)

    assert (missing.status_code, foreign.status_code, same.status_code) == (403, 403, 201)
    assert missing.json()["detail"] == "Cross-origin request rejected"


@pytest.mark.parametrize(("path", "payload"), LOOKUPS)
def test_lookups_authenticate_same_origin_sessions(
    api: TestClient,
    database: FakeDatabase,
    monkeypatch: pytest.MonkeyPatch,
    path: str,
    payload: dict[str, str],
) -> None:
    secret_hash = hash_token(log_in(api))
    opened = 0

    @asynccontextmanager
    async def open_fake_unit_of_work(_storage: Storage) -> AsyncIterator[FakeUnitOfWork]:
        nonlocal opened
        opened += 1
        yield FakeUnitOfWork(database)

    monkeypatch.setattr(auth, "open_unit_of_work", open_fake_unit_of_work)

    missing = api.post(path, json=payload)
    foreign = api.post(path, json=payload, headers={"Origin": "https://evil.example"})
    assert (missing.status_code, foreign.status_code, opened) == (403, 403, 0)
    assert missing.json()["detail"] == "Cross-origin request rejected"

    assert api.post(path, json=payload, headers=SAME_ORIGIN).status_code == 200
    database.sessions[secret_hash] = replace(
        database.sessions[secret_hash], expires_at=datetime.now(UTC) - timedelta(seconds=1)
    )
    expired = api.post(path, json=payload, headers=SAME_ORIGIN)
    assert expired.status_code == 401
    assert expired.json()["detail"] == "Session expired"


def test_lookup_requires_postgres_for_a_session(api: TestClient) -> None:
    log_in(api)
    path, payload = LOOKUPS[0]
    response = api.post(path, json=payload, headers=SAME_ORIGIN)

    assert response.status_code == 503
    assert response.json()["detail"] == "postgres_orm is not configured"


def test_unknown_session_is_rejected(api: TestClient) -> None:
    api.cookies.set(SESSION_COOKIE, "lxs_unknown", domain="localhost.local", path="/api")

    response = api.get("/api/v1/auth/me")

    assert response.status_code == 401
    assert response.json()["detail"] == "Session expired"


def test_missing_credentials_are_rejected(api: TestClient) -> None:
    assert api.get("/api/v1/auth/me").status_code == 401


def test_logout_ends_the_session_and_clears_the_cookie(
    api: TestClient, database: FakeDatabase
) -> None:
    secret = log_in(api)

    response = api.post("/api/v1/auth/logout", headers=SAME_ORIGIN)

    assert response.status_code == 204
    assert 'lexikon_session=""' in response.headers["set-cookie"]
    assert "Max-Age=0" in response.headers["set-cookie"]
    assert hash_token(secret) not in database.sessions
    assert api.get("/api/v1/auth/me").status_code == 401


def test_logout_from_another_origin_is_rejected(api: TestClient, database: FakeDatabase) -> None:
    secret = log_in(api)

    response = api.post("/api/v1/auth/logout", headers={"Origin": "https://evil.example"})

    assert response.status_code == 403
    assert hash_token(secret) in database.sessions


def test_logout_without_a_session_still_clears_the_cookie(api: TestClient) -> None:
    response = api.post("/api/v1/auth/logout")

    assert response.status_code == 204
    assert "Max-Age=0" in response.headers["set-cookie"]
