from concurrent.futures import ThreadPoolExecutor
from typing import Any
from uuid import uuid4

import pytest
from argon2 import PasswordHasher
from fastapi.testclient import TestClient
from pydantic import SecretStr
from sqlalchemy.ext.asyncio import AsyncSession, create_async_engine

from app import main
from app.api.dependencies.lexikon import get_identity_verifier
from app.config import PostgresOrmSettings, Settings
from app.infra.security.passwords import Argon2PasswordHasher
from app.infra.storage.repositories import PostgresUnitOfWork
from app.main import create_app
from app.services.accounts import create_user, issue_token, set_password
from tests.fakes import TOKEN_SIGNER
from tests.realm import FakeRealm

pytestmark = pytest.mark.integration

PASSWORD = "correct horse battery"
FAST_HASHER = Argon2PasswordHasher(PasswordHasher(time_cost=1, memory_cost=8, parallelism=1))


@pytest.fixture
async def token(postgres_dsn: str) -> str:
    engine = create_async_engine(postgres_dsn)
    async with AsyncSession(engine) as session:
        user = await create_user(f"{uuid4()}@example.test", "ru", PostgresUnitOfWork(session))
        issued = await issue_token(
            user.email, "integration", PostgresUnitOfWork(session), TOKEN_SIGNER
        )
    await engine.dispose()
    return issued.secret


def test_words_persist_across_requests(postgres_dsn: str, token: str) -> None:
    settings = Settings(
        environment="test", postgres_orm=PostgresOrmSettings(dsn=SecretStr(postgres_dsn))
    )
    entry: dict[str, Any] = {
        "headword": "Gemütlichkeit",
        "lemma": None,
        "form_of": None,
        "lexemes": [
            {"part_of_speech": "Noun", "senses": [{"definition": "cosiness", "examples": []}]}
        ],
        "source_url": "https://en.wiktionary.org/wiki/Gem%C3%BCtlichkeit#German",
        "synonyms": ["Behaglichkeit"],
    }
    entry = {
        **entry,
        "etymology": "From gemütlich.",
        "pronunciations": [{"ipa": "[gemytlikait]", "region": None, "audio_url": None}],
        "grammar": {
            "gender": "feminine",
            "forms": [{"form": "Gemütlichkeiten", "tags": ["plural"]}],
        },
    }
    word = {
        "text": "Gemütlichkeit",
        "language": "de",
        "translation": "уют",
        "entry": entry,
        "notes": "cosy",
        "tags": ["b2"],
        "own_examples": ["Das ist Gemütlichkeit."],
    }
    with TestClient(
        create_app(settings),
        base_url="http://localhost",
        headers={"Authorization": f"Bearer {token}"},
    ) as client:
        assert client.get("/ready").json()["dependencies"] == {"postgres_orm": "ok"}
        created = client.post("/api/v1/words", json=word)
        assert created.status_code == 201
        body = created.json()
        assert {key: body["entry"][key] for key in ("etymology", "grammar", "synonyms")} == {
            key: entry[key] for key in ("etymology", "grammar", "synonyms")
        }
        assert body["entry"]["lexemes"][0]["senses"][0]["labels"] == []
        assert (body["notes"], body["tags"], body["own_examples"], body["entry_edited"]) == (
            "cosy",
            ["b2"],
            ["Das ist Gemütlichkeit."],
            False,
        )
        edited = client.patch(f"/api/v1/words/{body['id']}", json={"tags": ["b2", "x"]})
        assert edited.json()["tags"] == ["b2", "x"]
        assert client.get(f"/api/v1/words/{body['id']}").json() == edited.json()
        refreshed = client.post(f"/api/v1/words/{body['id']}/dictionary/refresh")
        assert refreshed.status_code == 200
        assert refreshed.json()["entry"]["etymology"] == entry["etymology"]
        assert refreshed.json()["tags"] == ["b2", "x"]
        assert (
            client.post("/api/v1/words", json={**word, "text": "gemütlichkeit"}).status_code == 409
        )

        listed = client.get("/api/v1/words")
        assert listed.status_code == 200
        assert listed.json() == [refreshed.json()]
        assert (
            client.get("/api/v1/words", headers={"Authorization": "Bearer lx_no"}).status_code
            == 401
        )


@pytest.fixture
async def email(postgres_dsn: str) -> str:
    engine = create_async_engine(postgres_dsn)
    async with AsyncSession(engine) as session:
        user = await create_user(f"{uuid4()}@example.test", "ru", PostgresUnitOfWork(session))
        await set_password(user.email, PASSWORD, FAST_HASHER, PostgresUnitOfWork(session))
    await engine.dispose()
    return user.email


def test_browser_session_edits_and_deletes_words(
    postgres_dsn: str, email: str, monkeypatch: pytest.MonkeyPatch
) -> None:
    monkeypatch.setattr(main, "Argon2PasswordHasher", lambda: FAST_HASHER)
    settings = Settings(
        environment="test", postgres_orm=PostgresOrmSettings(dsn=SecretStr(postgres_dsn))
    )
    with TestClient(
        create_app(settings), base_url="http://localhost", headers={"Origin": "http://localhost"}
    ) as client:
        login = client.post("/api/v1/auth/login", json={"email": email, "password": PASSWORD})
        assert login.status_code == 200
        assert client.get("/api/v1/auth/me").json()["email"] == email

        translation = client.post(
            "/api/v1/translations/suggest",
            json={
                "text": "Haus",
                "source_language": "de",
                "target_language": login.json()["native_language"],
                "context": "Das Haus ist alt.",
            },
        )
        assert translation.status_code == 200
        lookup = client.post("/api/v1/dictionary/lookup", json={"text": "Haus", "language": "de"})
        assert lookup.status_code == 200
        entry = lookup.json()
        created = client.post(
            "/api/v1/words",
            json={
                "text": "Haus",
                "language": "de",
                "translation": translation.json()["translation"],
                "entry": entry,
            },
        )
        assert created.status_code == 201
        saved = client.get(f"/api/v1/words/{created.json()['id']}")
        assert saved.status_code == 200
        assert saved.json()["entry"] == entry

        for text in ("Baum", "Hausaufgabe"):
            word = {"text": text, "language": "de", "translation": f"{text} (ru)"}
            assert client.post("/api/v1/words", json=word).status_code == 201
        page = client.get("/api/v1/words", params={"q": "haus", "limit": 1})
        cursor = page.headers["X-Next-Cursor"]
        rest = client.get("/api/v1/words", params={"q": "haus", "cursor": cursor})
        assert [w["text"] for w in [*page.json(), *rest.json()]] == ["Hausaufgabe", "Haus"]

        url = f"/api/v1/words/{rest.json()[0]['id']}"
        queue = client.get("/api/v1/reviews/queue", params={"language": "de"}).json()
        assert (queue["due"], queue["new"], len(queue["words"])) == (0, 3, 3)
        graded = client.post(f"{url}/reviews", json={"exercise_type": "flashcard", "grade": 4})
        assert (graded.status_code, graded.json()["status"]) == (201, "learning")
        assert [r["grade"] for r in client.get(f"{url}/reviews").json()] == [4]
        assert client.get("/api/v1/reviews/queue").json()["new"] == 2
        edited = client.patch(url, json={"translation": "дом", "context": "Das Haus ist alt."})
        assert (edited.status_code, edited.json()["translation"]) == (200, "дом")
        assert client.patch(url, json={"text": "BAUM"}).status_code == 409
        assert client.delete(url).status_code == 204
        assert client.get(url).status_code == 404

        assert client.post("/api/v1/auth/logout").status_code == 204
        assert client.get("/api/v1/auth/me").status_code == 401


def test_undo_sorting_and_bulk_routes(postgres_dsn: str, token: str) -> None:
    settings = Settings(
        environment="test", postgres_orm=PostgresOrmSettings(dsn=SecretStr(postgres_dsn))
    )
    with TestClient(
        create_app(settings),
        base_url="http://localhost",
        headers={"Authorization": f"Bearer {token}"},
    ) as client:
        words = {
            text: client.post(
                "/api/v1/words", json={"text": text, "language": "de", "translation": "x"}
            ).json()
            for text in ("Haus", "Baum", "Übung")
        }
        first = client.get("/api/v1/words", params={"sort": "text", "limit": 2})
        cursor = first.headers["X-Next-Cursor"]
        last = client.get("/api/v1/words", params={"sort": "text", "cursor": cursor})
        assert [w["text"] for w in [*first.json(), *last.json()]] == ["Baum", "Haus", "Übung"]

        reviews = f"/api/v1/words/{words['Haus']['id']}/reviews"
        graded = client.post(reviews, json={"exercise_type": "typing", "grade": 4})
        overview = client.get("/api/v1/overview").json()
        assert (overview["languages"][0]["due_next_day"], overview["difficult"]) == (1, 0)
        undone = client.delete(f"{reviews}/{graded.headers['X-Review-Id']}")
        assert (undone.status_code, undone.json()) == (200, words["Haus"])

        ids = [words["Baum"]["id"], words["Übung"]["id"]]
        tagged = client.post("/api/v1/words/bulk/tags", json={"ids": ids, "tags": ["school"]})
        assert tagged.status_code == 204
        assert len(client.get("/api/v1/words", params={"tag": "School"}).json()) == 2
        matched = client.post(
            "/api/v1/words/match", json={"language": "de", "texts": ["ÜBUNG", "Tisch"]}
        )
        assert matched.json() == [{"text": "ÜBUNG", "id": ids[1]}]
        assert client.post("/api/v1/words/bulk/delete", json={"ids": ids}).status_code == 204
        assert client.get("/api/v1/words").json() == [words["Haus"]]


@pytest.mark.parametrize("existing", [False, True], ids=["new", "existing"])
def test_parallel_first_logins_share_one_user(
    postgres_dsn: str, email: str, *, existing: bool
) -> None:
    realm = FakeRealm()
    subject = str(uuid4())
    address = email if existing else f"{uuid4()}@example.test"
    headers = {
        "Authorization": f"Bearer {realm.token(sub=subject, email=address.upper())}",
    }
    settings = Settings(
        environment="test", postgres_orm=PostgresOrmSettings(dsn=SecretStr(postgres_dsn))
    )
    app = create_app(settings)
    verifier = realm.verifier()
    app.dependency_overrides[get_identity_verifier] = lambda: verifier
    with (
        TestClient(app, base_url="http://localhost", headers=headers) as client,
        ThreadPoolExecutor(12) as pool,
    ):
        responses = list(pool.map(lambda _: client.get("/api/v1/auth/me"), range(24)))

    assert {response.status_code for response in responses} == {200}
    assert {response.json()["email"] for response in responses} == {address}
    assert len({response.json()["id"] for response in responses}) == 1
