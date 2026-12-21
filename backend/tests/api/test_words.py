import base64
import re
from collections.abc import Iterator
from datetime import UTC, datetime, timedelta, timezone
from uuid import UUID, uuid4

import pytest
from fastapi import FastAPI
from fastapi.testclient import TestClient

from app.api.dependencies.lexikon import get_translator, get_unit_of_work
from app.api.v1.schemas import format_timestamp
from app.api.v1.words import CURSOR_LENGTH, NEXT_CURSOR_HEADER, decode_cursor, encode_cursor
from app.services.accounts import create_user, issue_token
from app.services.words import WordCursor
from tests.fakes import (
    TOKEN_SIGNER,
    FakeDatabase,
    FakeTranslator,
    FakeUnitOfWork,
    UnreachableUnitOfWork,
)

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
    return (await issue_token(user.email, "macbook", FakeUnitOfWork(database), TOKEN_SIGNER)).secret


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
    assert set(body) == {
        *WORD,
        "id",
        "entry",
        "entry_edited",
        "notes",
        "tags",
        "own_examples",
        "created_at",
        "updated_at",
        "status",
        "due_at",
        "interval_days",
        "next_intervals",
    }
    assert (body["entry"], body["status"]) == (None, "new")
    assert (body["entry_edited"], body["notes"], body["tags"]) == (False, None, [])
    assert body["own_examples"] == []
    assert {key: body[key] for key in WORD} == WORD
    assert UUID(body["id"]) in database.words
    for key in ("created_at", "updated_at", "due_at"):
        assert re.fullmatch(r"\d{4}-\d\d-\d\dT\d\d:\d\d:\d\dZ", body[key])


def test_optional_fields_may_be_omitted(api: TestClient) -> None:
    response = api.post(
        "/api/v1/words", json={"text": "Haus", "language": "de", "translation": "дом"}
    )

    assert response.status_code == 201
    assert response.json()["context"] is None


LEXEME = {
    "part_of_speech": "Noun",
    "senses": [
        {
            "definition": "house",
            "examples": ["Ein Haus."],
            "labels": ["rare"],
            "synonyms": ["Gebäude"],
            "antonyms": ["Freifläche"],
            "translated_examples": [{"text": "Das Haus.", "translation": "Дом.", "source": None}],
        }
    ],
}
ENTRY = {
    "headword": "Häuser",
    "lemma": "Haus",
    "form_of": "plural of Haus",
    "lexemes": [LEXEME],
    "source_url": "https://en.wiktionary.org/wiki/Haus#German",
    "synonyms": ["Gebäude"],
    "antonyms": ["Freifläche"],
    "derived": ["Hausbau"],
    "collocations": ["zu Hause"],
    "related": ["hausen"],
    "pronunciations": [{"ipa": "[haʊ̯s]", "region": "Germany", "audio_url": "https://a.test/h.mp3"}],
    "etymology": "From Middle High German hūs.",
    "grammar": {"gender": "neuter", "forms": [{"form": "Häuser", "tags": ["plural"]}]},
    "examples": [{"text": "Haus!", "translation": "Дом!", "source": "Tatoeba, felix63"}],
    "frequency": {"source": "wordfreq", "band": "common", "zipf": 5.4},
    "sources": [{"name": "Tatoeba", "url": "https://tatoeba.org", "license": "CC BY 2.0 FR"}],
    "monolingual_lexemes": [],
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


def test_entry_without_optional_fields_defaults_to_empty(api: TestClient) -> None:
    entry = {"headword": "Häuser", "lexemes": [{"part_of_speech": "Noun", "senses": []}]}

    response = api.post(
        "/api/v1/words",
        json={"text": "Häuser", "language": "de", "translation": "дома", "entry": entry},
    )

    assert response.json()["entry"] == {
        **entry,
        **{key: [] for key in ("synonyms", "antonyms", "derived", "collocations", "related")},
        **{key: [] for key in ("pronunciations", "examples", "sources", "monolingual_lexemes")},
        **dict.fromkeys(("lemma", "form_of", "source_url", "etymology", "grammar")),
        "frequency": None,
    }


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
    secret = (
        await issue_token(other.email, "laptop", FakeUnitOfWork(database), TOKEN_SIGNER)
    ).secret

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


def test_saving_without_the_database_is_a_503_problem(app: FastAPI, api: TestClient) -> None:
    app.dependency_overrides[get_unit_of_work] = UnreachableUnitOfWork

    response = api.post("/api/v1/words", json=WORD)

    assert response.status_code == 503
    assert response.headers["Content-Type"] == "application/problem+json"
    assert response.json()["detail"] == "Database is unavailable, try again later"


def test_suggest_works_without_the_database(app: FastAPI, api: TestClient) -> None:
    app.dependency_overrides[get_unit_of_work] = UnreachableUnitOfWork

    response = api.post(
        "/api/v1/translations/suggest",
        json={"text": "Haus", "source_language": "de", "target_language": "en"},
    )

    assert response.json() == {"translation": "house"}


def test_suggest_rejects_tokens_without_a_signature(api: TestClient) -> None:
    api.headers["Authorization"] = "Bearer lx_legacy-random-token"

    response = api.post(
        "/api/v1/translations/suggest",
        json={"text": "Haus", "source_language": "de", "target_language": "en"},
    )

    assert response.status_code == 401
    assert response.headers["WWW-Authenticate"] == "Bearer"
    assert "lexikon-admin create-token" in response.json()["detail"]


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

    assert {
        "auth-login",
        "auth-logout",
        "auth-me",
        "words-create",
        "words-list_words",
        "words-read",
        "words-edit",
        "words-remove",
        "reviews-queue",
        "reviews-create",
        "reviews-history",
        "reviews-undo",
        "overview-read",
        "words-add_tags",
        "words-remove_many",
        "words-match_texts",
        "translations-suggest",
    } <= operations
    assert schema["components"]["securitySchemes"]["HTTPBearer"]["scheme"] == "bearer"


def test_timestamps_are_utc_whole_seconds() -> None:
    moscow = timezone(timedelta(hours=3))
    value = datetime(2026, 1, 1, 15, 4, 5, 999_999, tzinfo=moscow)

    assert format_timestamp(value) == "2026-01-01T12:04:05Z"
    assert format_timestamp(datetime(2026, 1, 1, tzinfo=UTC)) == "2026-01-01T00:00:00Z"


def add(api: TestClient, text: str, **fields: object) -> dict[str, object]:
    response = api.post("/api/v1/words", json={**WORD, "text": text, **fields})
    assert response.status_code == 201
    body: dict[str, object] = response.json()
    return body


def texts(api: TestClient, **params: str | list[str]) -> list[object]:
    response = api.get("/api/v1/words", params=params)
    assert response.status_code == 200
    return [word["text"] for word in response.json()]


def test_list_filters_by_text_language_and_status(api: TestClient) -> None:
    add(api, "Haus", language="de", translation="дом")
    add(api, "house", translation="дом")
    add(api, "tree", translation="дерево")

    assert texts(api, q="ДОМ") == ["house", "Haus"]
    assert texts(api, q="ДОМ", language="de") == ["Haus"]
    assert texts(api, status="new") == ["tree", "house", "Haus"]
    assert texts(api, status="mature") == []


@pytest.mark.parametrize("params", [{"status": "known"}, {"language": "German"}])
def test_invalid_filters_are_422(api: TestClient, params: dict[str, str]) -> None:
    assert api.get("/api/v1/words", params=params).status_code == 422


def test_list_pages_with_the_next_cursor_header(api: TestClient) -> None:
    for text in ("one", "two", "three"):
        add(api, text)

    first = api.get("/api/v1/words", params={"limit": 2})
    cursor = first.headers[NEXT_CURSOR_HEADER]
    second = api.get("/api/v1/words", params={"limit": 2, "cursor": cursor})

    assert [word["text"] for word in first.json()] == ["three", "two"]
    assert [word["text"] for word in second.json()] == ["one"]
    assert NEXT_CURSOR_HEADER not in second.headers


@pytest.mark.parametrize("cursor", ["not base64!", "bm90IGEgY3Vyc29y", "eA", "dGV4dHx4"])
def test_invalid_cursor_is_422_problem(api: TestClient, cursor: str) -> None:
    response = api.get("/api/v1/words", params={"cursor": cursor})

    assert response.status_code == 422
    assert response.json()["detail"] == "Invalid cursor"


MOMENT = datetime(2026, 1, 1, 12, 0, 0, 123456, tzinfo=UTC)


@pytest.mark.parametrize(
    "cursor",
    [
        WordCursor(MOMENT, uuid4()),
        WordCursor("a|b", uuid4(), "text"),
        WordCursor("\U00020000" * 200, uuid4(), "text"),
        WordCursor(MOMENT, uuid4(), "due"),
        WordCursor(1.7000000000000002, uuid4(), "difficulty"),
    ],
)
def test_cursor_round_trips(cursor: WordCursor) -> None:
    encoded = encode_cursor(cursor)

    assert decode_cursor(encoded) == cursor
    assert len(encoded) <= CURSOR_LENGTH


def test_cursors_issued_before_sorting_still_work(api: TestClient) -> None:
    created = [add(api, text) for text in ("one", "two")]
    word_id = UUID(str(created[1]["id"]))
    raw = f"{MOMENT.isoformat()}|{word_id}".encode()
    issued = base64.urlsafe_b64encode(raw).decode().rstrip("=")

    assert decode_cursor(issued) == WordCursor(MOMENT, word_id)
    assert texts(api, cursor=issued) == []


@pytest.mark.parametrize("sort", ["created", "text", "due", "difficulty"])
def test_sorted_lists_page_with_their_own_cursor(api: TestClient, sort: str) -> None:
    for text in ("cherry", "Banana", "apple"):
        add(api, text)
    everything = texts(api, sort=sort)

    first = api.get("/api/v1/words", params={"limit": 2, "sort": sort})
    cursor = first.headers[NEXT_CURSOR_HEADER]

    assert [word["text"] for word in first.json()] == everything[:2]
    assert texts(api, sort=sort, cursor=cursor) == everything[2:]
    if sort == "text":
        assert everything == ["apple", "Banana", "cherry"]
    other = "text" if sort != "text" else "created"
    mismatch = api.get("/api/v1/words", params={"sort": other, "cursor": cursor})
    assert mismatch.status_code == 422
    assert "another sort" in mismatch.json()["detail"]


def test_list_filters_by_tag_and_repeated_id(api: TestClient) -> None:
    one, two, _ = (add(api, text, tags=[text]) for text in ("one", "two", "three"))

    assert texts(api, tag=" ONE ") == ["one"]
    assert texts(api, tag=" ") == ["three", "two", "one"]
    assert texts(api, id=[str(one["id"]), str(two["id"])]) == ["two", "one"]
    too_many = [str(uuid4()) for _ in range(51)]
    assert api.get("/api/v1/words", params={"id": too_many}).status_code == 422


def test_bulk_tags_change_every_word_or_none(api: TestClient) -> None:
    full = add(api, "full", tags=[f"t{i}" for i in range(20)])
    tagged = add(api, "tagged", tags=["Home"])
    plain = add(api, "plain")
    url = "/api/v1/words/bulk/tags"

    ids = [tagged["id"], plain["id"], plain["id"]]
    assert api.post(url, json={"ids": ids, "tags": ["home", "new"]}).status_code == 204
    changed = {word["text"]: word["tags"] for word in api.get("/api/v1/words").json()}
    assert (changed["tagged"], changed["plain"]) == (["Home", "new"], ["home", "new"])

    limit = api.post(url, json={"ids": [plain["id"], full["id"]], "tags": ["extra"]})
    assert limit.status_code == 422
    assert "full" in limit.json()["detail"]
    missing = api.post(url, json={"ids": [plain["id"], str(uuid4())], "tags": ["extra"]})
    assert missing.status_code == 404
    assert texts(api, tag="extra") == []


def test_bulk_delete_removes_every_word_or_none(api: TestClient) -> None:
    ids = [add(api, text)["id"] for text in ("one", "two", "three")]
    url = "/api/v1/words/bulk/delete"

    assert api.post(url, json={"ids": [ids[0], str(uuid4())]}).status_code == 404
    assert len(texts(api)) == 3
    assert api.post(url, json={"ids": ids[:2]}).status_code == 204
    assert texts(api) == ["three"]


@pytest.mark.parametrize(
    ("path", "body"),
    [
        ("bulk/tags", {"ids": [], "tags": ["x"]}),
        ("bulk/tags", {"ids": [str(uuid4())], "tags": []}),
        ("bulk/tags", {"ids": [str(uuid4())], "tags": [" "]}),
        ("bulk/tags", {"ids": [str(uuid4()) for _ in range(101)], "tags": ["x"]}),
        ("bulk/delete", {"ids": [str(uuid4()) for _ in range(101)]}),
        ("match", {"language": "German", "texts": ["x"]}),
        ("match", {"language": "de", "texts": ["x"] * 101}),
    ],
)
def test_bulk_requests_are_bounded(api: TestClient, path: str, body: dict[str, object]) -> None:
    assert api.post(f"/api/v1/words/{path}", json=body).status_code == 422


def test_match_returns_saved_texts_ignoring_case(api: TestClient) -> None:
    created = add(api, "zu Hause", language="de")
    add(api, "Baum", language="nl")

    response = api.post(
        "/api/v1/words/match", json={"language": "de", "texts": ["ZU  hause", "Baum", " "]}
    )

    assert response.status_code == 200
    assert response.json() == [{"text": "ZU  hause", "id": created["id"]}]


async def test_bulk_routes_and_match_reject_other_users_words(
    api: TestClient, database: FakeDatabase
) -> None:
    created = add(api, "Haus")
    other = await create_user("bob@example.test", "de", FakeUnitOfWork(database))
    issued = await issue_token(other.email, "laptop", FakeUnitOfWork(database), TOKEN_SIGNER)
    mine = dict(api.headers)
    api.headers["Authorization"] = f"Bearer {issued.secret}"
    own = add(api, "Baum")
    ids = [own["id"], created["id"]]

    tagged = api.post("/api/v1/words/bulk/tags", json={"ids": ids, "tags": ["x"]})
    deleted = api.post("/api/v1/words/bulk/delete", json={"ids": ids})
    matched = api.post("/api/v1/words/match", json={"language": "en", "texts": ["Haus"]})

    assert (tagged.status_code, deleted.status_code, matched.json()) == (404, 404, [])
    assert texts(api, id=[str(item) for item in ids]) == ["Baum"]
    assert api.get(f"/api/v1/words/{own['id']}").json() == own
    api.headers["Authorization"] = mine["authorization"]
    assert api.get(f"/api/v1/words/{created['id']}").json() == created


def test_read_returns_one_word(api: TestClient) -> None:
    created = add(api, "Haus", language="de")

    response = api.get(f"/api/v1/words/{created['id']}")

    assert response.status_code == 200
    assert response.json() == created


async def test_other_users_words_are_404(api: TestClient, database: FakeDatabase) -> None:
    created = add(api, "Haus")
    other = await create_user("bob@example.test", "de", FakeUnitOfWork(database))
    secret = (
        await issue_token(other.email, "laptop", FakeUnitOfWork(database), TOKEN_SIGNER)
    ).secret
    headers = {"Authorization": f"Bearer {secret}"}
    url = f"/api/v1/words/{created['id']}"

    assert api.get(url, headers=headers).status_code == 404
    assert api.patch(url, json={"translation": "x"}, headers=headers).status_code == 404
    assert api.delete(url, headers=headers).status_code == 404
    assert api.get(url).status_code == 200


def test_patch_changes_only_sent_fields(api: TestClient) -> None:
    created = add(api, "Haus", language="de")

    response = api.patch(
        f"/api/v1/words/{created['id']}",
        json={"translation": "здание", "context": None, "entry": ENTRY},
    )

    assert response.status_code == 200
    body = response.json()
    assert (body["text"], body["translation"], body["context"]) == ("Haus", "здание", None)
    assert (body["source_url"], body["entry"]) == (WORD["source_url"], ENTRY)
    assert body["created_at"] == created["created_at"]
    assert api.get(f"/api/v1/words/{created['id']}").json() == body


def test_patch_can_clear_the_entry(api: TestClient) -> None:
    created = add(api, "Häuser", entry=ENTRY)

    response = api.patch(f"/api/v1/words/{created['id']}", json={"entry": None})

    assert response.json()["entry"] is None


@pytest.mark.parametrize(
    "change", [{"text": None}, {"translation": None}, {"text": ""}, {"translation": " "}]
)
def test_patch_rejects_missing_required_values(api: TestClient, change: dict[str, object]) -> None:
    created = add(api, "Haus")

    response = api.patch(f"/api/v1/words/{created['id']}", json=change)

    assert response.status_code == 422
    assert response.headers["Content-Type"] == "application/problem+json"


def test_patch_to_an_existing_text_is_409(api: TestClient) -> None:
    add(api, "Haus")
    created = add(api, "Baum")

    response = api.patch(f"/api/v1/words/{created['id']}", json={"text": "HAUS"})

    assert response.status_code == 409


def test_delete_removes_the_word(api: TestClient, database: FakeDatabase) -> None:
    created = add(api, "Haus")
    url = f"/api/v1/words/{created['id']}"

    response = api.delete(url)

    assert response.status_code == 204
    assert database.words == {}
    assert api.delete(url).status_code == 404
    assert api.get(url).status_code == 404


def test_create_keeps_user_fields(api: TestClient) -> None:
    created = add(
        api,
        "Haus",
        notes=" Haus = house ",
        tags=["A1", "a1", " travel "],
        own_examples=["Mein Haus."],
    )

    assert created["notes"] == "Haus = house"
    assert created["tags"] == ["A1", "travel"]
    assert created["own_examples"] == ["Mein Haus."]
    assert api.get(f"/api/v1/words/{created['id']}").json() == created


def test_patch_user_fields_and_entry_edit_flag(api: TestClient) -> None:
    created = add(api, "Haus", entry=ENTRY)
    url = f"/api/v1/words/{created['id']}"

    body = api.patch(url, json={"notes": "n", "tags": ["x"], "own_examples": ["e"]}).json()
    assert (body["notes"], body["tags"], body["own_examples"]) == ("n", ["x"], ["e"])
    assert body["entry_edited"] is False

    body = api.patch(url, json={"entry": {**ENTRY, "etymology": "mine"}}).json()
    assert (body["entry_edited"], body["entry"]["etymology"]) == (True, "mine")

    body = api.patch(url, json={"entry_edited": False, "notes": None}).json()
    assert (body["entry_edited"], body["notes"], body["tags"]) == (False, None, ["x"])


@pytest.mark.parametrize(
    "change",
    [
        {"tags": None},
        {"own_examples": None},
        {"entry_edited": None},
        {"tags": [""]},
        {"tags": ["x"] * 21},
    ],
)
def test_patch_rejects_invalid_user_fields(api: TestClient, change: dict[str, object]) -> None:
    created = add(api, "Haus")

    assert api.patch(f"/api/v1/words/{created['id']}", json=change).status_code == 422


def test_refresh_dictionary_keeps_saved_fields_and_enrichment(api: TestClient) -> None:
    created = api.post(
        "/api/v1/words",
        json={
            **WORD,
            "notes": "Mine",
            "entry": {
                "headword": WORD["text"],
                "lexemes": [],
                "related": ["serendipitous"],
                "pronunciations": [{"ipa": "/ipa/"}],
            },
        },
    ).json()
    path = f"/api/v1/words/{created['id']}"
    response = api.post(f"{path}/dictionary/refresh")

    assert response.status_code == 200
    updated = response.json()
    assert updated["entry"]["lexemes"]
    assert updated["entry"]["related"] == ["serendipitous"]
    assert updated["entry"]["pronunciations"][0]["ipa"] == "/ipa/"
    assert not updated["entry_edited"]
    assert {key: updated[key] for key in ("notes", "translation", "due_at", "status")} == {
        key: created[key] for key in ("notes", "translation", "due_at", "status")
    }
    assert api.get(path).json() == updated


def test_refresh_dictionary_for_a_word_without_an_entry(api: TestClient) -> None:
    created = api.post("/api/v1/words", json=WORD).json()
    response = api.post(f"/api/v1/words/{created['id']}/dictionary/refresh")

    assert response.status_code == 200
    assert response.json()["entry"]["headword"] == WORD["text"]


def test_refresh_dictionary_rejects_manually_edited_entries(api: TestClient) -> None:
    created = api.post("/api/v1/words", json=WORD).json()
    path = f"/api/v1/words/{created['id']}"
    manual = {"headword": "manual", "lexemes": []}
    edited = api.patch(path, json={"entry": manual}).json()

    response = api.post(f"{path}/dictionary/refresh")

    assert response.status_code == 409
    assert api.get(path).json() == edited
