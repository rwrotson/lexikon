from unittest.mock import AsyncMock, MagicMock, Mock
from uuid import uuid4

import httpx2
import pytest
from alembic import command
from alembic.config import Config
from fastapi import FastAPI
from fastapi.testclient import TestClient
from pydantic import SecretStr

from app import main
from app.config import DeepLSettings, PostgresOrmSettings, Settings, WiktionarySettings
from app.infra.storage.base import StorageManager
from app.main import create_app


def test_live(client: TestClient) -> None:
    assert client.get("/live").json() == {"status": "ok", "version": "dev", "git_sha": "unknown"}


def test_live_reports_build_identifier(settings: Settings) -> None:
    settings.version = "2026.12.1"
    settings.git_sha = "abc1234def"
    with TestClient(create_app(settings), base_url="http://localhost") as client:
        assert client.get("/live").json() == {
            "status": "ok",
            "version": "2026.12.1",
            "git_sha": "abc1234def",
        }


def test_startup_migrates_with_its_own_dsn(
    settings: Settings, fake_backends: AsyncMock, monkeypatch: pytest.MonkeyPatch
) -> None:
    migration_dsn = "postgresql+psycopg://migrator@localhost/lexikon"
    settings.postgres_orm = PostgresOrmSettings(
        dsn=SecretStr("postgresql+psycopg://runtime@localhost/lexikon"),
        migration_dsn=SecretStr(migration_dsn),
    )
    migration = Mock()
    monkeypatch.setattr(command, "upgrade", migration)

    with TestClient(create_app(settings), base_url="http://localhost") as client:
        assert client.get("/live").status_code == 200

    migration.assert_called_once()
    config, target = migration.call_args.args
    assert isinstance(config, Config)
    assert config.attributes["migration_dsn"] == migration_dsn
    assert target == "head"
    fake_backends.assert_awaited_once_with(settings.postgres_orm)


def test_external_clients_use_explicit_proxy(
    settings: Settings, monkeypatch: pytest.MonkeyPatch
) -> None:
    proxy = "http://forward-proxy.test:3128"
    settings.external_api_proxy_url = SecretStr(proxy)
    settings.deepl = DeepLSettings(api_key=SecretStr("test-key"))
    settings.wiktionary = WiktionarySettings(user_agent="Lexikon")
    transport = Mock(wraps=httpx2.AsyncHTTPTransport)
    monkeypatch.setattr(httpx2, "AsyncHTTPTransport", transport)
    monkeypatch.setenv("NO_PROXY", "*")

    with TestClient(create_app(settings), base_url="http://localhost") as client:
        assert client.get("/live").status_code == 200

    assert [call.kwargs["proxy"] for call in transport.call_args_list] == [proxy] * 5


def test_ready_without_backends(client: TestClient) -> None:
    assert client.get("/ready").json() == {"status": "ok", "dependencies": {}}


@pytest.mark.parametrize(
    "expected",
    [
        'route="/items/{name}"',
        "app_http_request_duration_seconds_bucket",
        "app_http_requests_in_progress",
        "app_database_operations_total",
    ],
)
def test_metrics_expose_http_and_database_series(
    app: FastAPI, client: TestClient, expected: str
) -> None:
    @app.get("/items/{name}")
    async def item(name: str) -> str:
        return name

    client.get("/items/Ada")

    metrics = client.get("/metrics")

    assert metrics.status_code == 200
    assert expected in metrics.text


@pytest.mark.parametrize(
    ("header", "value"),
    [
        ("X-Content-Type-Options", "nosniff"),
        ("X-Frame-Options", "DENY"),
        ("Referrer-Policy", "no-referrer"),
    ],
)
def test_security_headers(client: TestClient, header: str, value: str) -> None:
    assert client.get("/live").headers[header] == value


def test_valid_request_id_is_echoed(client: TestClient) -> None:
    request_id = str(uuid4())
    response = client.get("/live", headers={"X-Request-ID": request_id})
    assert response.headers["X-Request-ID"] == request_id


def test_invalid_request_id_is_replaced(client: TestClient) -> None:
    response = client.get("/live", headers={"X-Request-ID": "invalid"})
    assert response.headers["X-Request-ID"] != "invalid"


def test_trusted_hosts() -> None:
    settings = Settings(environment="test", allowed_hosts=["example.test"])
    with TestClient(create_app(settings)) as client:
        assert client.get("/live").status_code == 400
        assert client.get("/live", headers={"Host": "example.test"}).status_code == 200
        assert client.get("/live", headers={"Host": "127.0.0.1"}).status_code == 200


def test_cors_preflight_allows_configured_origin_and_headers() -> None:
    settings = Settings(environment="test", cors_origins=["https://app.example"])
    with TestClient(create_app(settings), base_url="http://localhost") as client:
        response = client.options(
            "/live",
            headers={
                "Origin": "https://app.example",
                "Access-Control-Request-Method": "GET",
                "Access-Control-Request-Headers": "Authorization",
            },
        )
    assert response.status_code == 200
    assert response.headers["Access-Control-Allow-Origin"] == "https://app.example"
    assert "authorization" in response.headers["Access-Control-Allow-Headers"].lower()


def test_docs_follow_environment(client: TestClient) -> None:
    assert client.get("/docs").status_code == 200
    operations = {
        operation["operationId"]
        for path in client.get("/openapi.json").json()["paths"].values()
        for operation in path.values()
    }
    assert {"health-live", "health-ready"} <= operations

    with TestClient(
        create_app(Settings(environment="production")), base_url="http://localhost"
    ) as production:
        assert production.get("/docs").status_code == 404
        assert production.get("/openapi.json").status_code == 404


def test_failed_startup_still_shuts_down_tracing(monkeypatch: pytest.MonkeyPatch) -> None:
    provider = MagicMock()
    monkeypatch.setattr(main, "configure_tracing", lambda *_args: provider)
    monkeypatch.setattr(
        StorageManager, "open", AsyncMock(side_effect=RuntimeError("storage failed"))
    )
    application = create_app(Settings(environment="test"))

    with pytest.raises(RuntimeError, match="storage failed"), TestClient(application):
        pass

    provider.shutdown.assert_called_once_with()
