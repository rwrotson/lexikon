# Getting Started

## Run locally

Install uv (it provides the Python version in `.python-version`) and Docker, then:

```bash
cp .env.example .env               # APP_POSTGRES_ORM__DSN points at localhost:5433
echo "APP_TOKEN_SECRET=$(python3 -c 'import secrets; print(secrets.token_urlsafe(32))')" >> .env
uv sync --all-extras --all-groups
uv run poe db-up                   # PostgreSQL in Docker; also creates lexikon_test
uv run poe migrate
uv run lexikon-admin create-user you@example.com --native-language ru
uv run lexikon-admin create-token you@example.com --name macbook   # prints the token once
uv run lexikon-admin set-password you@example.com                  # web interface login
uv run poe serve
```

The dev database listens on `127.0.0.1:5433` (`POSTGRES_PORT` in `.env`) with user, password, and database `lexikon`; its data lives in the `lexikon_postgres-data` volume. `uv run poe db-psql` opens a shell and `uv run poe db-down` stops it. Open <http://127.0.0.1:8000/docs> or try:

```bash
TOKEN=lx_...
curl http://127.0.0.1:8000/ready
curl -H "Authorization: Bearer $TOKEN" -H 'Content-Type: application/json' \
  -d '{"text":"serendipity","language":"en","translation":"счастливая случайность"}' \
  http://127.0.0.1:8000/api/v1/words
curl -H "Authorization: Bearer $TOKEN" 'http://127.0.0.1:8000/api/v1/words?limit=5'
```

`lexikon-admin list-users` lists accounts. Tokens are stored as SHA-256 hashes, so a lost token cannot be shown again; issue a new one. `create-token` needs `APP_TOKEN_SECRET`: each token carries an HMAC of its id, which lets the translation and dictionary routes verify it without the database. Changing the secret invalidates issued tokens for those routes.

The web interface signs in with the email and the password from `set-password` (at least 10 characters, stored as an Argon2id hash). `POST /api/v1/auth/login` sets the `lexikon_session` cookie (HttpOnly, SameSite=Lax, path `/api`, 30 days; `Secure` in production or with `APP_SESSION_COOKIE_SECURE=true`). Every route accepts either the cookie or a bearer token. Writes authenticated by the cookie must send an `Origin` header that matches `Host`, which browsers do; the web interface and the API therefore share one origin, with the dev server or the reverse proxy forwarding `/api`.

With `APP_KEYCLOAK__ISSUER` and `APP_KEYCLOAK__INTERNAL_URL` set, every route also accepts access tokens from Keycloak; see [login through Keycloak](deployment.md#login-through-keycloak).

```bash
curl -c cookies.txt -H 'Content-Type: application/json' \
  -d '{"email":"you@example.com","password":"..."}' http://127.0.0.1:8000/api/v1/auth/login
curl -b cookies.txt http://127.0.0.1:8000/api/v1/auth/me
```

The login and profile responses include the user's interface preferences. Use
`PATCH /api/v1/auth/me/preferences` to update selected preferences. Omitted
fields keep their current values. Set `default_word_language` to `null` to use
the last language chosen in the browser.

### Everything in Docker

```bash
docker compose -f compose.yml -f compose.dev.yml --profile postgres up -d --build --wait
docker compose -f compose.yml -f compose.dev.yml --profile postgres --profile migrate run --rm migrate
docker compose -f compose.yml -f compose.dev.yml --profile postgres --profile migrate run --rm migrate lexikon-admin list-users
```

The dev `api` and `migrate` services reach PostgreSQL as `postgres:5432` inside the Compose network; `compose.dev.yml` overrides the DSN from `.env`. The API is on `127.0.0.1:8000` with hot reload of `src/`.

### Translation suggestions

`POST /api/v1/translations/suggest` uses a local stub that returns `«text» [en→ru]`. Install the `deepl` extra and set `APP_DEEPL__API_KEY` to use DeepL; keys ending in `:fx` use the Free API. The web form suggests a translation into the user profile's native language. Provider failures return 502 with a problem detail that the clients show.

### Dictionary entries

`POST /api/v1/dictionary/lookup` with `{"text": "Häuser", "language": "de"}` returns the dictionary form, parts of speech, definitions and examples; 404 means the dictionary has no entry. Without configuration a local stub answers. Install the `wiktionary` extra and set `APP_WIKTIONARY__USER_AGENT` to a User-Agent with contact details (Wikimedia's API policy requires one) to use English Wiktionary's definition API. Definitions are in English. An inflected form such as `Häuser` returns the lemma's entry (`Haus`) with `lemma` and `form_of` set; only definitions that link grammatical terms to Wiktionary's glossary count as inflections, so "synonym of" does not. `synonyms` come from Datamuse (English, no key) or the Wiktionary page (other languages); a synonym failure leaves the list empty. The macOS and web forms save the entry with the word in `words.entry`.

## Quality checks

```bash
uv run poe check         # fmt-check, lint, lint-imports, typecheck, test
uv run poe test-fast     # tests without coverage
uv run --all-extras --group docs properdocs build --strict
uv run pre-commit install
```

Tests run in random order (pytest-randomly prints the seed; reproduce a failure with `uv run poe test-fast --randomly-seed=<seed>`). Integration tests need a migrated database. Against the dev container's test database:

```bash
export APP_POSTGRES_ORM__DSN=postgresql+psycopg://lexikon:lexikon@localhost:5433/lexikon_test
uv run poe migrate && uv run poe test-integration
```

 Without the variable they are skipped in a normal run and fail fast when selected explicitly.

## Add a route

Put transport-independent business rules, types, and use cases in `src/app/services/`. Create a thin router under `src/app/api/v1/` with Pydantic request and response models, then include it in the versioned router in `src/app/api/v1/__init__.py`. If the use case needs storage, define its port beside the use case and wire an infrastructure adapter through `src/app/api/dependencies/`. Raise a service error such as `NotFoundError` for expected failures; the error handlers turn it into a problem response. See the [architecture guide](architecture.md) for the import rules and request flow.

Protect a route with the `CurrentUser` dependency from `src/app/api/dependencies/auth.py`. It authenticates `Authorization: Bearer <token>` against the hashed API tokens or verifies an access token from Keycloak, and returns 401 with `WWW-Authenticate: Bearer` otherwise. Routes that must work without the database and expose no user data use `require_lookup_access`, which checks only the token's signature. A database that cannot be reached is reported as 503 by the unit of work.
