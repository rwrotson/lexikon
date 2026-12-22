from collections.abc import Iterator
from typing import Literal

from pydantic import BaseModel, Field, SecretStr
from pydantic.fields import FieldInfo
from pydantic_settings import BaseSettings, SettingsConfigDict

URL_PATTERN = r"^https?://[^\s/?#]+(/[^\s/?#]+)*$"


class PostgresRawSettings(BaseModel):
    """psycopg connection pool for hand-written SQL."""

    dsn: SecretStr = Field(description="libpq DSN, for example postgresql://user:pass@host/db")
    min_size: int = Field(default=0, ge=0, description="Connections kept open when idle")
    max_size: int = Field(default=10, ge=1, description="Maximum pool size")
    connect_timeout: float = Field(
        default=5.0, gt=0, description="Seconds to wait for a connection"
    )


class PostgresOrmSettings(BaseModel):
    """SQLAlchemy async engine used by the ORM adapters and Alembic."""

    dsn: SecretStr = Field(description="SQLAlchemy URL, for example postgresql+psycopg://...")
    migration_dsn: SecretStr | None = Field(
        default=None,
        min_length=1,
        description="Separate SQLAlchemy URL for Alembic; enables migrations at startup",
    )
    pool_size: int = Field(default=5, ge=1, description="Persistent connections in the pool")
    max_overflow: int = Field(default=10, ge=0, description="Extra connections above pool_size")
    pool_timeout: float = Field(default=10.0, gt=0, description="Seconds to wait for a pooled one")
    connect_timeout: int = Field(
        default=2, gt=0, description="Seconds to establish a connection, per resolved address"
    )


class ClickHouseSettings(BaseModel):
    """ClickHouse HTTP client; the connection is opened on first use."""

    host: str = Field(description="Server hostname")
    port: int = Field(default=8123, description="HTTP(S) port")
    username: str = Field(default="default", description="User name")
    password: SecretStr = Field(default=SecretStr(""), description="Password")
    database: str = Field(default="default", description="Default database")
    secure: bool = Field(default=False, description="Use HTTPS")
    connect_timeout: float = Field(default=5.0, gt=0, description="Seconds to connect")


class MongoDBSettings(BaseModel):
    """PyMongo async client."""

    dsn: SecretStr = Field(description="MongoDB connection string")
    max_pool_size: int = Field(default=100, ge=1, description="Maximum connections per server")
    server_selection_timeout: float = Field(
        default=5.0, gt=0, description="Seconds to find an available server"
    )


class RedisSettings(BaseModel):
    """redis.asyncio client with a connection pool."""

    dsn: SecretStr = Field(description="Redis URL, for example redis://host:6379/0")
    max_connections: int | None = Field(default=None, ge=1, description="Pool limit; unbounded")
    socket_timeout: float = Field(default=5.0, gt=0, description="Seconds per command")
    socket_connect_timeout: float = Field(default=5.0, gt=0, description="Seconds to connect")


class KeycloakSettings(BaseModel):
    """Keycloak realm whose access tokens authenticate requests, next to Lexikon's API tokens."""

    issuer: str = Field(
        pattern=URL_PATTERN, description="Public realm URL, equal to the `iss` claim"
    )
    internal_url: str = Field(
        pattern=URL_PATTERN, description="Realm URL on the container network, for the signing keys"
    )
    audience: str = Field(
        default="lexikon-api", min_length=1, description="Required member of the `aud` claim"
    )
    client_id: str = Field(
        default="lexikon", min_length=1, description="Client that must have obtained the token"
    )
    timeout: float = Field(default=3.0, gt=0, description="Seconds to fetch the signing keys")


class DeepLSettings(BaseModel):
    """DeepL API used for translation suggestions instead of the built-in stub."""

    api_key: SecretStr = Field(description="DeepL authentication key; keys ending in :fx use Free")
    base_url: str | None = Field(
        default=None, description="API URL; chosen from the key type when unset"
    )
    timeout: float = Field(default=10.0, gt=0, description="Seconds per translation request")


class WiktionarySettings(BaseModel):
    """Wiktionary REST API used for dictionary entries instead of the built-in stub."""

    user_agent: str = Field(
        min_length=1,
        description="User-Agent with contact details, required by Wikimedia's API policy",
    )
    base_url: str = Field(
        default="https://en.wiktionary.org", description="Wiktionary with the definition API"
    )
    timeout: float = Field(default=10.0, gt=0, description="Seconds per dictionary request")


class KaikkiSettings(BaseModel):
    """kaikki.org extracts of English Wiktionary: pronunciation, etymology, forms, relations."""

    enabled: bool = Field(default=True, description="Use kaikki.org when Wiktionary is configured")
    user_agent: str | None = Field(
        default=None,
        min_length=1,
        description="User-Agent with contact details; the Wiktionary one when unset",
    )
    base_url: str = Field(default="https://kaikki.org", description="Server with the word files")
    timeout: float = Field(default=10.0, gt=0, description="Seconds per request")
    cache_ttl: float = Field(default=3600.0, ge=0, description="Seconds to keep parsed words")


class TatoebaSettings(BaseModel):
    """Tatoeba sentence search: example sentences with translations."""

    enabled: bool = Field(default=True, description="Use Tatoeba when Wiktionary is configured")
    user_agent: str | None = Field(
        default=None,
        min_length=1,
        description="User-Agent with contact details; the Wiktionary one when unset",
    )
    base_url: str = Field(default="https://api.tatoeba.org", description="Tatoeba API server")
    timeout: float = Field(default=10.0, gt=0, description="Seconds per request")
    cache_ttl: float = Field(default=3600.0, ge=0, description="Seconds to keep found sentences")


class FrequencySettings(BaseModel):
    """Offline word frequencies from the wordfreq package (extra `lexicon`)."""

    enabled: bool = Field(
        default=True, description="Add word frequencies when Wiktionary is configured"
    )
    wordlist: Literal["small", "large", "best"] = Field(
        default="best", description="wordfreq list: `small` is lighter, `large` covers more words"
    )


class Settings(BaseSettings):
    """Load application and optional storage settings from the environment."""

    model_config = SettingsConfigDict(
        env_prefix="APP_", env_file=".env", env_nested_delimiter="__", extra="ignore"
    )

    name: str = Field(default="Lexikon", description="OpenAPI title and telemetry service name")
    version: str = Field(default="dev", description="Product version reported by /live")
    git_sha: str = Field(default="unknown", description="Source commit reported by /live")
    environment: Literal["development", "production", "test"] = Field(
        default="development", description="Deployment environment"
    )
    log_level: Literal["DEBUG", "INFO", "WARNING", "ERROR", "CRITICAL"] = Field(
        default="INFO", description="Root log level"
    )
    log_format: Literal["json", "console"] | None = Field(
        default=None, description="Log renderer; console in development and json otherwise"
    )
    docs_enabled: bool | None = Field(
        default=None, description="Serve /docs and /openapi.json; disabled in production"
    )
    cors_origins: list[str] = Field(
        default_factory=list, description="Browser origins allowed by CORS; empty disables CORS"
    )
    cors_allow_credentials: bool = Field(
        default=False, description="Allow cookies and credentials in CORS requests"
    )
    cors_allow_headers: list[str] = Field(
        default_factory=lambda: ["Authorization", "Content-Type", "X-Request-ID"],
        description="Request headers allowed by CORS",
    )
    session_cookie_secure: bool | None = Field(
        default=None,
        description="Send the web session cookie only over HTTPS; default is on in production",
    )
    token_secret: SecretStr | None = Field(
        default=None,
        min_length=32,
        description=(
            "Key that signs API tokens, so translation and dictionary lookups verify them"
            " without the database; changing it invalidates issued tokens for lookups"
        ),
    )
    min_macos_client: str = Field(
        default="",
        pattern=r"^(\d+(\.\d+)*)?$",
        description=(
            "Lowest macOS app version (dotted numbers) accepted from X-Lexikon-Client;"
            " older clients get 426; empty disables the check"
        ),
    )
    allowed_hosts: list[str] = Field(
        default_factory=lambda: ["localhost", "127.0.0.1"],
        description="Accepted Host headers; localhost is always allowed for probes",
    )
    otlp_endpoint: str | None = Field(
        default=None, description="OTLP/HTTP traces endpoint; tracing is off when unset"
    )
    external_api_proxy_url: SecretStr | None = Field(
        default=None,
        min_length=1,
        description="Forward proxy URL for DeepL, Wiktionary, kaikki.org, Tatoeba and Datamuse",
    )
    readiness_timeout: float = Field(
        default=2.0, gt=0, description="Seconds allowed for each storage readiness probe"
    )
    readiness_cache_ttl: float = Field(
        default=5.0, ge=0, description="Seconds to reuse the last readiness result"
    )
    postgres_raw: PostgresRawSettings | None = None
    postgres_orm: PostgresOrmSettings | None = None
    clickhouse: ClickHouseSettings | None = None
    mongodb: MongoDBSettings | None = None
    redis: RedisSettings | None = None
    keycloak: KeycloakSettings | None = None
    deepl: DeepLSettings | None = None
    wiktionary: WiktionarySettings | None = None
    kaikki: KaikkiSettings = Field(default_factory=KaikkiSettings)
    tatoeba: TatoebaSettings = Field(default_factory=TatoebaSettings)
    frequency: FrequencySettings = Field(default_factory=FrequencySettings)

    @property
    def resolved_log_format(self) -> Literal["json", "console"]:
        """Select the explicit log format or the environment default."""
        if self.log_format is not None:
            return self.log_format
        return "console" if self.environment == "development" else "json"

    @property
    def resolved_session_cookie_secure(self) -> bool:
        """Select the explicit cookie setting or the environment default."""
        if self.session_cookie_secure is not None:
            return self.session_cookie_secure
        return self.environment == "production"

    @property
    def resolved_docs_enabled(self) -> bool:
        """Select the explicit docs setting or the environment default."""
        if self.docs_enabled is not None:
            return self.docs_enabled
        return self.environment != "production"


def nested_model(field: FieldInfo) -> type[BaseModel] | None:
    """Return the settings model of an optional nested section, if the field is one."""
    for candidate in getattr(field.annotation, "__args__", (field.annotation,)):
        if isinstance(candidate, type) and issubclass(candidate, BaseModel):
            return candidate
    return None


def env_fields(
    model: type[BaseModel] = Settings, prefix: str = "APP_"
) -> Iterator[tuple[str, FieldInfo]]:
    """Yield every leaf setting with its environment variable name."""
    for name, field in model.model_fields.items():
        variable = f"{prefix}{name.upper()}"
        section = nested_model(field)
        if section is None:
            yield variable, field
        else:
            yield from env_fields(section, f"{variable}__")


def load_settings() -> Settings:
    """Load environment and .env settings for one application instance."""
    return Settings()
