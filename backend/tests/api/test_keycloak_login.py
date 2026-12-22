from collections.abc import Iterator

import pytest
from fastapi import FastAPI
from fastapi.testclient import TestClient

from app.api.dependencies.lexikon import (
    get_identity_verifier,
    get_password_hasher,
    get_unit_of_work,
)
from app.config import Settings
from app.main import create_app
from app.services.accounts import create_user, issue_token, set_password
from tests.fakes import TOKEN_SIGNER, FakeDatabase, FakePasswordHasher, FakeUnitOfWork
from tests.realm import SETTINGS, FakeRealm

PASSWORD = "correct horse battery"
WORD = {"text": "Haus", "language": "de", "translation": "дом"}
LOOKUP = {"text": "Haus", "language": "de"}
ME = "/api/v1/auth/me"


def bearer(token: str) -> dict[str, str]:
    return {"Authorization": f"Bearer {token}"}


@pytest.fixture
def realm() -> FakeRealm:
    return FakeRealm()


@pytest.fixture
async def database() -> FakeDatabase:
    database = FakeDatabase()
    await create_user("ada@example.test", "ru", FakeUnitOfWork(database))
    await set_password("ada@example.test", PASSWORD, FakePasswordHasher(), FakeUnitOfWork(database))
    return database


@pytest.fixture
async def api_token(database: FakeDatabase) -> str:
    unit_of_work = FakeUnitOfWork(database)
    return (await issue_token("ada@example.test", "macbook", unit_of_work, TOKEN_SIGNER)).secret


@pytest.fixture
def api(app: FastAPI, database: FakeDatabase, realm: FakeRealm) -> Iterator[TestClient]:
    verifier = realm.verifier()
    app.dependency_overrides[get_unit_of_work] = lambda: FakeUnitOfWork(database)
    app.dependency_overrides[get_password_hasher] = FakePasswordHasher
    app.dependency_overrides[get_identity_verifier] = lambda: verifier
    with TestClient(app, base_url="http://localhost") as client:
        yield client


def test_existing_user_keeps_their_words(api: TestClient, realm: FakeRealm, api_token: str) -> None:
    saved = api.post("/api/v1/words", json=WORD, headers=bearer(api_token)).json()

    words = api.get("/api/v1/words", headers=bearer(realm.token()))

    assert (words.status_code, words.json()) == (200, [saved])
    assert api.get(ME, headers=bearer(realm.token())).json()["email"] == "ada@example.test"


@pytest.mark.parametrize("roles", [None, [], ["admin"]])
def test_login_without_the_role_is_refused_everywhere(
    api: TestClient, realm: FakeRealm, database: FakeDatabase, roles: list[str] | None
) -> None:
    headers = bearer(realm.token(sub="stranger", email="new@example.test", roles=roles))

    for response in (
        api.get(ME, headers=headers),
        api.get("/api/v1/words", headers=headers),
        api.post("/api/v1/dictionary/lookup", json=LOOKUP, headers=headers),
    ):
        assert response.status_code == 403
        assert response.headers["content-type"] == "application/problem+json"
        assert response.json()["type"] == "urn:lexikon:access-not-granted"
    assert (len(database.users), database.subjects) == (1, {})


def test_token_without_the_role_is_not_rescued_by_an_old_session(
    api: TestClient, realm: FakeRealm
) -> None:
    api.post("/api/v1/auth/login", json={"email": "ada@example.test", "password": PASSWORD})
    assert api.get(ME).status_code == 200

    assert api.get(ME, headers=bearer(realm.token(roles=None))).status_code == 403


def test_account_problems_have_their_own_types(
    api: TestClient, realm: FakeRealm, database: FakeDatabase
) -> None:
    unverified = api.get(ME, headers=bearer(realm.token(email_verified=False)))
    assert unverified.status_code == 403
    assert unverified.json()["type"] == "urn:lexikon:email-not-verified"
    assert database.subjects == {}

    assert api.get(ME, headers=bearer(realm.token())).status_code == 200
    taken = api.get(ME, headers=bearer(realm.token(sub="subject-2")))
    assert taken.status_code == 403
    assert taken.json()["type"] == "urn:lexikon:email-taken"


def test_invalid_token_is_a_401_problem(api: TestClient, realm: FakeRealm) -> None:
    for path in (ME, "/api/v1/words"):
        response = api.get(path, headers=bearer(realm.token(aud="other")))
        assert response.status_code == 401
        assert response.headers["www-authenticate"] == 'Bearer error="invalid_token"'
        assert response.json()["type"] == "about:blank"
    lookup = api.post(
        "/api/v1/dictionary/lookup", json=LOOKUP, headers=bearer(realm.token(azp="other"))
    )
    assert lookup.status_code == 401


def test_lookups_accept_a_token_without_the_database(api: TestClient, realm: FakeRealm) -> None:
    response = api.post("/api/v1/dictionary/lookup", json=LOOKUP, headers=bearer(realm.token()))

    assert response.status_code == 200


def test_keycloak_outage_leaves_other_logins_alone(
    api: TestClient, realm: FakeRealm, api_token: str
) -> None:
    realm.down = True

    response = api.get(ME, headers=bearer(realm.token()))
    assert (response.status_code, response.headers["retry-after"]) == (503, "5")
    assert response.json()["type"] == "urn:lexikon:identity-unavailable"

    asked = len(realm.requests)
    assert api.post("/api/v1/words", json=WORD, headers=bearer(api_token)).status_code == 201
    lookup = api.post("/api/v1/dictionary/lookup", json=LOOKUP, headers=bearer(api_token))
    assert lookup.status_code == 200
    login = {"email": "ada@example.test", "password": PASSWORD}
    assert api.post("/api/v1/auth/login", json=login).status_code == 200
    assert api.get(ME).status_code == 200
    assert api.get("/live").status_code == 200
    assert len(realm.requests) == asked


def test_access_tokens_are_refused_without_configuration(
    app: FastAPI, database: FakeDatabase, realm: FakeRealm
) -> None:
    app.dependency_overrides[get_unit_of_work] = lambda: FakeUnitOfWork(database)
    with TestClient(app, base_url="http://localhost") as client:
        response = client.get(ME, headers=bearer(realm.token()))
        lookup = client.post(
            "/api/v1/dictionary/lookup", json=LOOKUP, headers=bearer(realm.token())
        )

    assert (response.status_code, response.json()["detail"]) == (401, "Invalid API token")
    assert lookup.status_code == 401
    assert database.subjects == {}


def test_configured_realm_is_used(realm: FakeRealm) -> None:
    app = create_app(Settings(environment="test", keycloak=SETTINGS))
    with TestClient(app, base_url="http://localhost") as client:
        # The signature check comes first, so an unsupported token needs no key.
        response = client.post(
            "/api/v1/dictionary/lookup",
            json=LOOKUP,
            headers=bearer(realm.token(algorithm="RS512")),
        )

    assert response.status_code == 401
    assert response.json()["detail"] == "Invalid or expired access token"
