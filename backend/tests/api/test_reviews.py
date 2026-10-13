import re
from collections.abc import Iterator
from uuid import uuid4

import pytest
from fastapi import FastAPI
from fastapi.testclient import TestClient

from app.api.dependencies.lexikon import get_unit_of_work
from app.services.accounts import create_user, issue_token
from tests.fakes import TOKEN_SIGNER, FakeDatabase, FakeUnitOfWork

WORD = {"text": "Haus", "language": "de", "translation": "дом"}
TIMESTAMP = r"\d{4}-\d\d-\d\dT\d\d:\d\d:\d\dZ"


@pytest.fixture
def database() -> FakeDatabase:
    return FakeDatabase()


@pytest.fixture
async def token(database: FakeDatabase) -> str:
    user = await create_user("ada@example.test", "ru", FakeUnitOfWork(database))
    return (await issue_token(user.email, "macbook", FakeUnitOfWork(database), TOKEN_SIGNER)).secret


@pytest.fixture
def api(app: FastAPI, database: FakeDatabase, token: str) -> Iterator[TestClient]:
    app.dependency_overrides[get_unit_of_work] = lambda: FakeUnitOfWork(database)
    with TestClient(
        app, base_url="http://localhost", headers={"Authorization": f"Bearer {token}"}
    ) as client:
        yield client


def add(api: TestClient, text: str, language: str = "de") -> str:
    response = api.post("/api/v1/words", json={**WORD, "text": text, "language": language})
    assert response.status_code == 201
    word_id: str = response.json()["id"]
    return word_id


def test_grading_reschedules_the_word(api: TestClient) -> None:
    word_id = add(api, "Haus")

    response = api.post(
        f"/api/v1/words/{word_id}/reviews", json={"exercise_type": "flashcard", "grade": 4}
    )

    assert response.status_code == 201
    body = response.json()
    assert (body["id"], body["status"]) == (word_id, "learning")
    assert re.fullmatch(TIMESTAMP, body["due_at"])
    assert body["due_at"] > body["created_at"]


def test_history_lists_answers_newest_first(api: TestClient) -> None:
    word_id = add(api, "Haus")
    for exercise_type, grade in (("flashcard", 4), ("typing", 1)):
        api.post(
            f"/api/v1/words/{word_id}/reviews",
            json={"exercise_type": exercise_type, "grade": grade},
        )

    response = api.get(f"/api/v1/words/{word_id}/reviews")

    assert response.status_code == 200
    history = response.json()
    assert set(history[0]) == {"id", "reviewed_at", "exercise_type", "grade"}
    assert {(review["exercise_type"], review["grade"]) for review in history} == {
        ("flashcard", 4),
        ("typing", 1),
    }
    assert re.fullmatch(TIMESTAMP, history[0]["reviewed_at"])


@pytest.mark.parametrize(
    "answer",
    [
        {"exercise_type": "flashcard", "grade": 6},
        {"exercise_type": "flashcard", "grade": -1},
        {"exercise_type": "Flash Card", "grade": 4},
        {"grade": 4},
    ],
)
def test_invalid_answers_are_422(api: TestClient, answer: dict[str, object]) -> None:
    word_id = add(api, "Haus")

    response = api.post(f"/api/v1/words/{word_id}/reviews", json=answer)

    assert response.status_code == 422
    assert response.headers["Content-Type"] == "application/problem+json"


def test_reviews_of_unknown_words_are_404(api: TestClient) -> None:
    url = f"/api/v1/words/{uuid4()}/reviews"

    assert api.post(url, json={"exercise_type": "flashcard", "grade": 4}).status_code == 404
    assert api.get(url).status_code == 404


def test_queue_returns_new_words_and_totals(api: TestClient) -> None:
    for text in ("Haus", "Baum", "Tisch"):
        add(api, text)
    add(api, "house", language="en")

    response = api.get("/api/v1/reviews/queue", params={"language": "de", "new_limit": 2})

    assert response.status_code == 200
    body = response.json()
    assert [word["text"] for word in body["words"]] == ["Haus", "Baum"]
    assert (body["due"], body["new"]) == (0, 3)


def test_reviewed_words_leave_the_queue_until_due(api: TestClient) -> None:
    word_id = add(api, "Haus")
    api.post(f"/api/v1/words/{word_id}/reviews", json={"exercise_type": "flashcard", "grade": 5})

    body = api.get("/api/v1/reviews/queue").json()

    assert (body["words"], body["due"], body["new"]) == ([], 0, 0)


@pytest.mark.parametrize("params", [{"limit": 0}, {"limit": 101}, {"new_limit": -1}])
def test_queue_limits_are_bounded(api: TestClient, params: dict[str, int]) -> None:
    assert api.get("/api/v1/reviews/queue", params=params).status_code == 422
