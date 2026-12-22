# Repository guide

This directory is the Lexikon backend, created from a FastAPI service template. The distribution is `lexikon-backend`, the import package is `app`, and Python 3.14+ is required.

## Commands

Use uv for dependencies and commands:

```bash
uv sync --all-extras --all-groups
uv run poe serve
uv run poe check          # fmt-check, lint, lint-imports, typecheck, test
uv run --all-extras --group docs properdocs build --strict
```

Local PostgreSQL: `uv run poe db-up` (Docker, `127.0.0.1:5433`, databases `lexikon` and `lexikon_test`), `db-down`, `db-psql`. Users, tokens and web passwords: `uv run lexikon-admin create-user|create-token|set-password|list-users`.

Individual tasks: `fmt`, `fmt-check`, `lint`, `lint-imports`, `typecheck`, `test`, `test-fast` (no coverage), `test-integration`, `migrate`, `docs`, `audit`. CI runs formatting, lint, import-linter contracts, strict MyPy (including migrations), pytest with 95% coverage, tests against the lowest allowed direct dependencies, a migrated PostgreSQL integration test with `alembic check`, package/docs/container builds, dependency audit, and an image vulnerability scan (CRITICAL/HIGH with an available fix).

## Dependencies

- Put runtime imports in project dependencies, optional backend drivers in the matching extra, development tools in `dev`, and documentation tools in `docs`.
- Change dependencies through uv and update `pyproject.toml` and `uv.lock` together. Verify the lock with `uv sync --locked --all-extras --all-groups`.
- Raise a direct dependency's lower bound when code needs a newer API. Verify new or upgraded dependencies against their declared lower bounds and the lowest-direct-dependencies CI job; the locked environment alone does not check them.
- Use the project environment for tools. Do not install packages manually into `.venv` or treat local installations as declared dependencies.

## Application structure

- `src/app/main.py` defines the `create_app()` factory (run with `uvicorn app.main:create_app --factory`) and owns lifespan startup and shutdown. Lifespan yields the `AppContainer` as request state.
- `src/app/api/health.py` provides `/live` and dependency-aware `/ready`.
- `src/app/services/` contains use cases, transport-independent types, errors (`NotFoundError`, `ConflictError`, `InvalidInputError`, `UnavailableError` for an unreachable backend → 503), and ports; it never imports FastAPI, settings, database drivers, or HTTP clients. `accounts.py` (users, signed and hashed API tokens: `issue_token` through the `TokenSigner` port, storage-free `verify_api_token`, `authenticate`, web passwords through the `PasswordHasher` port, and browser sessions: `log_in`, `authenticate_session`, `log_out`), `identity.py` (Keycloak logins: `authorize` checks an access token and the role `access` without storage, `sign_in` finds, links or creates the user), `words.py` (capture, keyset-paginated search, sort orders, edits with `WordChanges` where `UNSET` keeps a field, deletion, all-or-nothing bulk changes, matching saved texts), `reviews.py` (SM-2 `next_schedule`, `next_intervals`, graded answers and undo, difficult words, review queue, dictionary overview), `translation.py`, and `dictionary.py` each define a narrow unit-of-work or provider port.
- `src/app/api/dependencies/auth.py` provides `CurrentUser`: a Bearer API token (`lx_…`), a Keycloak access token when `APP_KEYCLOAK__*` is set, or the `lexikon_session` cookie from `POST /api/v1/auth/login`, 401 otherwise. API tokens must never depend on Keycloak. An unverified email must never link or create a user. Cookie-authenticated writes must carry an `Origin` matching `Host` (`require_same_origin`, 403 otherwise), so keep every new route behind `CurrentUser` and the web interface on the API's origin. `require_lookup_access` accepts a same-origin browser session or a Bearer token whose signature verifies against `APP_TOKEN_SECRET`. It closes the session's database connection before calling the external provider. The Bearer path works without the database, and a deleted token still verifies, so use this dependency only for translation and dictionary lookups. `lexikon.py` provides the request-scoped unit of work, shared by auth and the route, the translator, and the dictionary.
- `src/app/api/v1/` contains versioned routers and wire schemas (`words.py`, `translations.py`, `dictionary.py`; timestamps are serialized as whole-second UTC with `Z` for the Swift client), aggregated in `api/v1/__init__.py`. Keep routes thin; raise service errors instead of catching them, because `src/app/api/errors.py` renders them as RFC 9457 problem details. `src/app/api/dependencies/` wires adapters.
- `src/app/config/` contains Pydantic Settings, `APP_*` environment loading, and defaults in code. Storage settings are nested models (`APP_REDIS__DSN`) with `SecretStr` secrets. `create_app()` owns one settings instance and lifespan binds it through a FastAPI dependency provider. Every setting must appear in `.env.example`; a test enforces it, and the docs configuration page is generated from `Settings`.
- `src/app/core/` contains logging, request middleware (request IDs, access log, unhandled errors), problem details, metrics, and optional tracing.
- `src/app/infra/storage/` contains optional async clients, readiness checks, and adapters for service ports. Backends are registered as `BackendSpec` entries in `base.py`; HTTP code gets clients with `require(SPEC)` or `acquire(storage, SPEC)`. `tables.py` holds the ORM tables and `repositories.py` the PostgreSQL unit of work, which maps unique violations to service errors by constraint name and connection failures to `UnavailableError`. `src/app/infra/translation/` holds the stub (default) and DeepL providers, `src/app/infra/dictionary/` the stub (default), the Wiktionary provider, and optional enrichment sources (`kaikki.py`, `tatoeba.py`, `frequency.py` from the `lexicon` extra) that `combined.py` merges, each failure-tolerant; both are created in lifespan. `src/app/infra/security/` holds the Argon2id `PasswordHasher`, the HMAC-SHA256 `TokenSigner` and `KeycloakVerifier`, the `IdentityVerifier` with cached signing keys. No storage service is required by default. A configured backend requires its matching project extra.
- `src/app/cli.py` is the `lexikon-admin` console script; nothing else imports it.
- `migrations/` is the optional Alembic environment for the `postgres-orm` extra.
- `tests/` mirrors the layers (`services/`, `api/`, `infra/`, `core/`, `config/`). Shared fakes live in `tests/fakes.py`, a fake Keycloak realm in `tests/realm.py`, and shared fixtures in `tests/conftest.py`. Use `fake_backends` to stub storage clients. Behaviour that every port adapter must share belongs in `tests/contracts/`. Run it against the fake in unit tests and against the real backend in `tests/integration/`; contract subclasses provide a `unit_of_work_factory` fixture whose instances share storage. Integration tests skip without `APP_POSTGRES_ORM__DSN` and fail when selected with `-m integration`.

Follow the import direction in `docs/architecture.md`: HTTP → services ← infrastructure, with infrastructure implementing ports defined in services. import-linter contracts in `pyproject.toml` enforce it. Use absolute `app.` imports and complete type annotations. Storage clients are initialized during lifespan, exposed to HTTP code through dependency providers, and closed at shutdown. A backend outage should affect `/ready`, not `/live` or process startup. Keep the default application usable without credentials or an external service.

## Change workflow

- Inspect `git status` before editing. Preserve existing uncommitted changes and limit edits to the requested task.
- Do not create Git commits. After completing and checking a meaningful, independently committable part of the work, pause and give the user a one-line Conventional Commit message in chat. Resume only after the user responds.
- Run `uv run poe check` after application code changes. After documentation source or public docstring changes, also run `uv run --all-extras --group docs properdocs build --strict`.
- Do not lower coverage thresholds, disable checks, or add lint and type suppressions solely to pass CI. Explain necessary suppressions at the affected line.
- Use non-rewriting checks for verification; run formatters or `--fix` only when intentionally editing files. Pre-commit's Ruff hooks rewrite files.
- Add an Alembic revision for every ORM schema change. Verify it against a migrated PostgreSQL database with `alembic check` and the integration tests.
- Report which checks ran, which were skipped, and why. When no PostgreSQL DSN is configured, report integration tests as skipped rather than as full integration verification; `test-fast` is not the full CI suite.
- For endpoint changes, test status codes, response schemas, problem details, and behavior when an optional backend is absent.
- Keep mutable settings and storage state scoped to the application lifespan or request. Tests must pass in random order without depending on process-wide state.
- Edit `Settings` field descriptions and source docstrings, then rebuild the docs with ProperDocs; do not edit generated configuration or API reference pages.

## Deployment and releases

The production image uses one Uvicorn worker, trusts proxy headers from `FORWARDED_ALLOW_IPS`, and logs to stdout. `compose.yml` binds the app to localhost on the VPS, rotates container logs, and has a `migrate` profile service; an external reverse proxy must block public access to `/metrics`. `compose.dev.yml` adds a hot reload development stage and optional database profiles. Versioning is CalVer (`YYYY.MM.N`, tag `vYYYY.MM.N`) at the repository root, shared with the web interface; `pyproject.toml` keeps `version` `0.0.0` and there is no per-component changelog. The VPS update is manual.

The user's `.env` and secrets stay untracked. Update README, `.env.example`, and the docs when changing public settings, endpoints, storage extras, or deployment instructions.

## Documentation and comments

- Write documentation, docstrings, and comments in English. Keep them brief and factual; describe each entity's purpose and relevant behavior without lecturing or editorial commentary.
- Do not write module docstrings. Package docstrings in `__init__.py` are allowed. Describe package behavior and any module-level nuance in README, AGENTS.md, or the docs when it needs explanation.
- Give every public class, function, and method a docstring, preferably one line. Describe its overall purpose without repeating its name, signature, types, or obvious implementation. Test functions are identified by their names and do not need docstrings.
- Add docstrings to protected and private objects only when they explain important behavior that the code does not make clear.
- Keep inline comments only for non-obvious behavior, constraints, or decisions. Put a short comment on the relevant line when it fits; otherwise put it immediately above. Keep required tool directives such as `noqa`.
- Prefer clearer names and more precise types over comments that explain the code.
