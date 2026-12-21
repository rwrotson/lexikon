import pytest
from fastapi.testclient import TestClient

from app.config import Settings
from app.core.client_version import is_older, parse_version
from app.main import create_app

HEADER = "X-Lexikon-Client"


def make_client(minimum: str) -> TestClient:
    return TestClient(
        create_app(Settings(environment="test", readiness_cache_ttl=0, min_macos_client=minimum)),
        base_url="http://localhost",
    )


def test_disabled_accepts_any_client() -> None:
    with make_client("") as client:
        assert client.get("/live", headers={HEADER: "0.0.1"}).status_code == 200
        assert client.get("/api/v1/words", headers={HEADER: "junk"}).status_code != 426


def test_missing_header_is_not_checked() -> None:
    with make_client("1.3.0") as client:
        assert client.get("/api/v1/words").status_code != 426


def test_older_client_gets_upgrade_required() -> None:
    with make_client("1.3.0") as client:
        response = client.get("/api/v1/words", headers={HEADER: "1.2.0"})
    assert response.status_code == 426
    assert response.headers["Content-Type"] == "application/problem+json"
    problem = response.json()
    assert problem["detail"] == "Lexikon for macOS 1.2.0 is outdated. Update to 1.3.0 or later."
    assert problem["min_version"] == "1.3.0"
    assert problem["request_id"] == response.headers["X-Request-ID"]


@pytest.mark.parametrize("version", ["1.3.0", "1.3", "1.3.1", "1.10.0", "2"])
def test_equal_or_newer_client_passes(version: str) -> None:
    with make_client("1.3.0") as client:
        assert client.get("/api/v1/words", headers={HEADER: version}).status_code != 426


@pytest.mark.parametrize("version", ["garbage", "1.x", "", "1.3.0-beta"])
def test_unparseable_version_counts_as_outdated(version: str) -> None:
    with make_client("1.3.0") as client:
        assert client.get("/api/v1/words", headers={HEADER: version}).status_code == 426


def test_health_is_exempt() -> None:
    with make_client("1.3.0") as client:
        assert client.get("/live", headers={HEADER: "0.1"}).status_code == 200


def test_versions_compare_numerically() -> None:
    assert parse_version("1.10.0") == (1, 10, 0)
    assert not is_older((1, 10, 0), (1, 9, 2))
    assert is_older((1, 9, 2), (1, 10, 0))
    assert not is_older((1, 3), (1, 3, 0))
