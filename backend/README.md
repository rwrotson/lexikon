# Lexikon backend

API for Lexikon: users, API tokens, saved words, translation suggestions, and dictionary lookups. Created from a typed FastAPI service template; PostgreSQL (the `postgres-orm` extra) stores the data.

## What is included

- FastAPI app factory, Pydantic Settings, JSON logs with request and trace IDs, Prometheus metrics, optional OpenTelemetry traces
- `/api/v1` routes, `/live` (status plus the build `version` and `git_sha`) and dependency-aware `/ready`, RFC 9457 problem details for errors, OpenAPI at `/docs` outside production
- Strict MyPy, Ruff, import-linter layer contracts, pytest with a 95% coverage gate and random test order, a lowest-dependency test job, uv, poethepoet, pre-commit
- Multi-stage Docker image with cached dependency layers, hot reload Compose with optional database profiles, VPS Compose with log rotation and a migration service
- Images on GHCR, ProperDocs reference on GitHub Pages

## Quick start

Requires [uv](https://docs.astral.sh/uv/); it installs the Python version from `.python-version`.

```bash
cp .env.example .env                 # then set APP_TOKEN_SECRET, see .env.example
uv sync --all-extras --all-groups
uv run poe db-up                     # PostgreSQL in Docker on 127.0.0.1:5433
uv run poe migrate
uv run lexikon-admin create-user you@example.com --native-language ru
uv run lexikon-admin create-token you@example.com --name macbook
uv run lexikon-admin set-password you@example.com   # web interface login
uv run poe serve
```

The token is printed once; put it into the macOS app's `config.json` as `apiToken`. See [getting started](docs/getting_started.md) for curl examples, the all-Docker setup, DeepL and Wiktionary. Lexikon needs the `postgres-orm` extra; `deepl` and `wiktionary` are optional, and the remaining storage extras come from the template.

```bash
uv run poe check        # format check, lint, import contracts, type check, tests
uv run poe fmt          # rewrite formatting
uv run poe docs         # serve the docs locally (ProperDocs)
uv run pre-commit install
```

## Architecture

HTTP routes call use cases in `app.services`; infrastructure implements service ports and is wired through HTTP dependencies. Import contracts enforce these boundaries. See [architecture](docs/architecture.md).

## Docker

For hot reload, optionally with local databases:

```bash
cp .env.example .env
docker compose -f compose.yml -f compose.dev.yml up --build
docker compose -f compose.yml -f compose.dev.yml --profile postgres up --build
```

The main-branch deployment workflow signs and publishes `ghcr.io/rwrotson/lexikon-backend` with the PostgreSQL ORM, DeepL, and Wiktionary extras. For manual Compose deployments, set `IMAGE_REF` to a published commit SHA tag and add the production settings to `.env`. The service binds to `127.0.0.1:8000` on the host. Put your reverse proxy in front of that address and **block `/metrics`** from public access. See the [deployment guide](docs/deployment.md).

## Configuration

`app.config.Settings` defines defaults in code and reads `APP_*` environment variables and `.env`. Storage settings are nested with `__`, for example `APP_POSTGRES_ORM__DSN`; a backend is enabled when its DSN (or ClickHouse host) is set. Secrets are `SecretStr` values and are masked in logs and reprs. CORS defaults to no browser origins and trusted hosts default to localhost; add your external hostname to `APP_ALLOWED_HOSTS`. OpenAPI docs are disabled when `APP_ENVIRONMENT=production` unless `APP_DOCS_ENABLED=true`. See [.env.example](.env.example) and the generated configuration page in the documentation site.

Set `APP_POSTGRES_ORM__MIGRATION_DSN` to apply Alembic migrations during startup through a separate role. The service uses `APP_POSTGRES_ORM__DSN` for its queries and readiness checks. Set `APP_KEYCLOAK__ISSUER` and `APP_KEYCLOAK__INTERNAL_URL` to accept logins through Keycloak and uye-gate beside passwords and API tokens; see [deployment](docs/deployment.md#login-through-keycloak). Set `APP_EXTERNAL_API_PROXY_URL` to route DeepL, Wiktionary, and Datamuse requests through an HTTP forward proxy. Provider requests fail through their normal error handling if the configured proxy is unavailable.

## Use as a template

1. Select **Use this template** on GitHub and clone your new repository.
2. Change the distribution name in `pyproject.toml` and `DISTRIBUTION` in `src/app/main.py`, the project title in README and `properdocs.yml`, `APP_NAME`, and the GitHub URLs. Rename the `app` package only if your project needs a unique import name, and then update `module-name`, imports, import-linter, coverage, MyPy, and documentation generation together.
3. Choose storage extras, add your own API routers and models, and configure secrets in `.env` or your deployment secret store. Keep `.env` untracked.
4. Update the image names and deployment workflow for your repository.

## Project layout

```text
src/app/services/       use cases, service types, errors, and ports for external services
src/app/api/            HTTP routes, schemas, error handlers, auth and dependency wiring
src/app/infra/storage/  optional clients, tables, and PostgreSQL repositories
src/app/infra/translation/  stub and DeepL translation providers
src/app/infra/security/ Argon2id password hashing, API token signatures, Keycloak access tokens
src/app/cli.py          lexikon-admin: users, API tokens and web passwords
src/app/config/         Pydantic Settings with environment overrides and code defaults
src/app/core/           logs, middleware, problem details, metrics, tracing
migrations/             optional PostgreSQL ORM Alembic environment
compose.yml             production VPS service and migration job
compose.dev.yml         development override with hot reload and database profiles
```
