# Getting Started

## Run locally

Install uv (it provides the Python version in `.python-version`), then:

```bash
cp .env.example .env
uv sync --all-extras --all-groups
uv run poe serve
```

Open <http://127.0.0.1:8000/docs> or try:

```bash
curl http://127.0.0.1:8000/live
curl http://127.0.0.1:8000/ready
```

## Quality checks

```bash
uv run poe check         # fmt-check, lint, lint-imports, typecheck, test
uv run poe test-fast     # tests without coverage
uv run --all-extras --group docs properdocs build --strict
uv run pre-commit install
```

Tests run in random order (pytest-randomly prints the seed; reproduce a failure with `uv run poe test-fast --randomly-seed=<seed>`). Integration tests need a migrated database. Run them with `APP_POSTGRES_ORM__DSN=... uv run poe test-integration`. Without the variable they are skipped in a normal run and fail fast when selected explicitly.

## Add a route

Put transport-independent business rules, types, and use cases in `src/app/services/`. Create a thin router under `src/app/api/v1/` with Pydantic request and response models, then include it in the versioned router in `src/app/api/v1/__init__.py`. If the use case needs storage, define its port beside the use case and wire an infrastructure adapter through `src/app/api/dependencies/`. Raise a service error such as `NotFoundError` for expected failures; the error handlers turn it into a problem response. See the [architecture guide](architecture.md) for the import rules and request flow.

Protect a route with the `CurrentUser` dependency from `src/app/api/dependencies/auth.py`. It authenticates `Authorization: Bearer <token>` against the hashed API tokens and returns 401 with `WWW-Authenticate: Bearer` otherwise.
