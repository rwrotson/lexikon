# AGENTS.md

This file provides guidance to Claude Code (claude.ai/code) when working with code in this repository.

Lexikon saves unfamiliar words in several foreign languages, with translations, from any macOS app through the context menu, and trains them in a web interface. Multi-user backend on a VPS. See `docs/architecture.md` for the components, the PostgreSQL decision, the draft schema, and the API contract. See `docs/releases.md` for deploys on every push to main and CalVer releases (`scripts/release.sh`, `cliff.toml`).

## Layout

- `backend/` — FastAPI service copied from `~/dev/templates/fastapi-template`. **`backend/AGENTS.md` is authoritative for all backend work** (layers enforced by import-linter, settings and `.env.example`, Alembic migrations, docstring rules, check workflow). The template's notes and greeting examples are still present; remove them as described in `backend/README.md` once real features exist.
- `macos/` — Swift package: `LexikonCore` (config, Info.plist generation, text utilities, API clients; unit-tested) and the `Lexikon` executable (SwiftUI menu bar, Services handler, capture panel, Accessibility and Apple Events helpers).
- `deploy/nginx/` — site config for the VPS nginx (deployed from another repository) and the local proxies of the root `compose.yml`; see its README.
- `web/` — React SPA copied from `~/dev/templates/react-template`: log-in, word list with search and filters, adding, editing and deleting words, flashcard reviews. **`web/AGENTS.md` is authoritative for all web work** (FSD layers enforced by ESLint and Steiger, ports and adapters, generated API client, checks).

## Commands

```bash
# everything in Docker (run from the repository root), behind nginx on http://localhost:8080
docker compose --profile dev up --build          # uvicorn and Vite with hot reload; also :8000 and :5173
docker compose --profile prod up --build -d      # production images, routing as on the VPS
docker compose --profile dev run --rm migrate lexikon-admin create-user EMAIL --native-language ru
docker compose --profile dev run --rm api lexikon-admin create-token EMAIL   # the local log-in page takes it
docker compose --profile dev down                # volumes stay

# web (run from web/; tools from mise.toml)
pnpm install --frozen-lockfile       # also installs the repository's Git hooks (root lefthook.yml)
pnpm dev                             # http://localhost:5173 on MSW mocks; any log-in succeeds
APP_ENABLE_MOCKS=false pnpm dev      # proxies /api to the backend on localhost:8000
pnpm check                           # fmt, types, ESLint, Stylelint, Steiger, api:check, tests with 90% coverage
pnpm test:e2e                        # Playwright against the production build on mocks
pnpm api:sync                        # after backend API changes: export its OpenAPI schema and regenerate the client

# backend (run from backend/)
uv sync --all-extras --all-groups
uv run poe serve
uv run poe db-up                     # PostgreSQL in Docker on 127.0.0.1:5433 (lexikon, lexikon_test)
uv run poe migrate
uv run lexikon-admin create-user EMAIL --native-language ru
uv run lexikon-admin create-token EMAIL --name macbook   # token printed once; for the macOS config and the local log-in page
uv run poe check                     # fmt-check, lint, import contracts, mypy, tests with 95% coverage
uv run pytest tests/api/test_app.py::test_name --no-cov
APP_POSTGRES_ORM__DSN=postgresql+psycopg://lexikon:lexikon@localhost:5433/lexikon_test uv run poe test-integration

# macOS app (run from macos/)
make test                            # or: make test FILTER=InfoPlistTests
make signing-identity                # once: self-signed certificate so Accessibility survives rebuilds
make release                         # zip + Sparkle appcast in macos/dist/ (EdDSA key from Keychain); see macos/README.md
make install                         # bundle, sign, install to ~/Applications, refresh Services
make run
make context-menu                    # keep Services items out of the "Services" submenu (global default)
```

`make test` adds framework search paths because Command Line Tools ship Swift Testing outside the default paths; plain `swift test` fails with "no such module 'Testing'" without Xcode.

## Cross-component behavior

- The `Lex → <Language>` context menu items are `NSServices` entries in the bundle's Info.plist. `make bundle` generates that plist by running the built binary with `--emit-info-plist`, which reads the user's `~/Library/Application Support/Lexikon/config.json` (`InfoPlist` in `LexikonCore`). Changing `languages` requires `make install`; the language code reaches `ServiceProvider.addWord(_:userData:error:)` through `NSUserData`.
- Two entry points share `SelectionCapture`: the Services items (language from `NSUserData`) and the global ⌥⌘L shortcut (`HotKey`, Carbon `RegisterEventHotKey`; selection via Accessibility or a simulated ⌘C; language guessed by `AppConfig.suggestedLanguage`). Both open the same capture panel. Apps like Apple Books show no Services in their selection menu, so the shortcut is the only path there.
- The backend implements the macOS contract: `/api/v1/words` (the web interface also reads, edits and deletes `/api/v1/words/{id}` and trains with `/api/v1/reviews/queue` and `/api/v1/words/{id}/reviews`, and uses `/api/v1/overview`, `/api/v1/words/bulk/*` and `/api/v1/words/match`), `/api/v1/translations/suggest` and `/api/v1/dictionary/lookup` (Wiktionary, English definitions; the entry is saved with the word), all behind `Authorization: Bearer <token>` from `lexikon-admin create-token`. Tokens are HMAC-signed with the backend's `APP_TOKEN_SECRET`; Bearer requests to suggest and lookup verify only the signature and never touch the database, so they work while PostgreSQL is down, while Save returns `503` and the panel stays open with the error. Tokens issued before signing (or under another secret) get `401` on suggest and lookup and must be reissued. `created_at` is whole-second UTC with `Z`, because Swift's `.iso8601` decoder rejects fractional seconds.
- `HTTPLexikonClient` sends `X-Lexikon-Client: <CFBundleShortVersionString>` on every request. With `APP_MIN_MACOS_CLIENT` set, the backend (`ClientVersionMiddleware`) answers older or unparseable versions with `426` problem details (`detail`, `min_version`); the capture panel shows the message and an Update button (`CaptureViewModel.onUpdate`, opening `AppConfig.resolvedUpdateURL`). Requests without the header and health routes are exempt.
- The web interface logs in through uye-gate (`/auth/login`, `/auth/logout`), which sends the backend a Keycloak access token. Locally a page that takes an API token stands in for it (`web/dev/token-login.html`): the token stays in the `lexikon_local_token` cookie, and the Vite dev proxy or `deploy/nginx/local*.conf` turns it into the bearer header. The backend itself knows no passwords and no cookies. The gateway's cookie belongs to one origin, so the SPA and the API share it: a reverse proxy routes `/api`. The add-word form uses the session for translation suggestions and dictionary lookups, and saves the fetched entry with the word. `web/openapi/openapi.json` is exported from the backend by `pnpm api:sync`; `pnpm api:check` fails when the generated client is stale.
- The root `compose.yml` shares the project name `lexikon` with `backend/compose.yml`, so it uses the same `lexikon_postgres-data` volume (and replaces the backend's postgres container while it runs). Its dev `api` publishes `127.0.0.1:${APP_PORT:-8000}`, which clashes with a host `uv run poe serve`. The prod backend image is built with `UV_SYNC_EXTRAS=--extra postgres-orm --extra deepl --extra wiktionary --extra lexicon`; without extras it has no SQLAlchemy or alembic.
- nginx (`deploy/nginx/lexikon-locations.conf`) must forward `Host $http_host` with the port, or the Origin check fails on non-default ports, and must keep every `proxy_set_header` at server level: one inside a location drops the inherited ones, and TrustedHost answers `Invalid host header`. On the VPS, `backend/compose.proxy.yml` and `web/compose.proxy.yml` put the services on the external `proxy` network as `lexikon-api` and `lexikon-web`.
- The macOS app updates itself with Sparkle 2. Version comes from `macos/VERSION` (also `CFBundleVersion`; the server's `426` check reads `CFBundleShortVersionString`). `make release` writes `macos/dist/appcast.xml` and `Lexikon-<version>.zip`; `make publish` uploads them to the GitHub release tagged `macos` (not Latest; the CalVer tooling only looks at `v*` tags), and the feed URL points there. `macos/sparkle-feed-url.txt` and `sparkle-public-key.txt` are committed build inputs; the EdDSA private key stays in the maintainer's Keychain. Releases must be signed with the same `Lexikon Local Signing` certificate, or Accessibility has to be granted again.
- Git hooks live in the root `lefthook.yml` (installed by `pnpm install` in `web/`): web jobs run with `root: web/`; gitleaks, the large-file check and commitlint apply to every commit.
- `config.useStubs` selects `StubLexikonClient`/`StubTranslationProvider` (local `stub-words.jsonl`) or `HTTPLexikonClient` via `ClientFactory`. When adding backend routes, keep them aligned with the contract table in `docs/architecture.md` and with `HTTPLexikonClient`. Wire keys are snake_case through explicit `CodingKeys`.

## Accessibility: selection, sentence, source app

- TCC keys the Accessibility permission to the code signature's designated requirement. Ad-hoc signatures change with every build, so the permission silently stopped applying after each `make install`. `make bundle` signs with the `Lexikon Local Signing` certificate from `make signing-identity` when it exists (untrusted is fine for codesign), and the requirement stays `identifier … and certificate leaf = H"…"`.
- Text fields expose `AXValue` + `AXSelectedTextRange`. Web pages do not (Chrome's `AXWebArea` value is empty), so the sentence comes from text markers: `AXSelectedTextMarkerRange` → `AXParagraphTextMarkerRangeForTextMarker` → `AXStringForTextMarkerRange`, split by `SentenceExtractor` because Chrome's `AXSentenceTextMarkerRangeForTextMarker` cuts sentences short. Chrome also ends the paragraph range at every link, so adjacent ranges are joined (`AXNext`/`AXPreviousTextMarkerForTextMarker`) until a line break.
- Chromium builds its tree only after `AXEnhancedUserInterface = true` on the app element (`AXManualAccessibility` is Electron-only and Chrome rejects it). The set call returns kAXErrorNotImplemented but takes effect, and the tree appears asynchronously, so the app sets it at launch and whenever a browser activates.
- After a Services request Lexikon is frontmost (it is activated), while the menu bar stays with the source app; `SourceAppResolver` therefore tries the focused element's process, the frontmost app, then the menu bar owner, never Lexikon itself. Context is read from the source app's own focused element, not the system-wide one.
- Debug logs: `log stream --level debug --predicate 'subsystem == "dev.rwrotson.lexikon"'`.

## macOS Services: where `Lex → …` appears

The app cannot choose between the root of the context menu and the Services submenu; macOS decides. Findings from getting it into the root:

- AppKit inserts Services into context menus in Safari, Chrome and Cocoa apps. When more than about four services apply to the selection, it groups all of them into a **Services** submenu. The threshold is the undocumented global default `NSServicesMinimumItemCountForContextSubmenu`; `make context-menu` sets it to 999.
- Per-service visibility lives in `NSServicesStatus` in the `pbs` domain, keyed `<NSBundleIdentifier> - <NSMenuItem default> - <NSMessage>` as printed by `/System/Library/CoreServices/pbs -dump` (old-style plist; drop the `NSUUID = {length …}` lines before `plutil -convert json`). Each entry needs **booleans** for `enabled_context_menu`, `enabled_services_menu` and `presentation_modes.{ContextMenu,ServicesMenu}`. `defaults write pbs NSServicesStatus -dict-add …` stores strings, and macOS ignored them. Keys contain dots, so `plutil -replace` key paths break; use `defaults export pbs f.plist` → Python `plistlib` → `defaults import pbs f.plist`, then `pbs -flush && pbs -update`, and check with `plutil -p ~/Library/Preferences/pbs.plist`.
- Only write entries for services that are already enabled: an entry with `enabled_services_menu = true` turns on a service that is off by default.
- Back up first with `defaults export pbs …`. Apps read these settings at launch, so changes need ⌘Q and a relaunch.
- Apps with their own selection menu (Apple Books) show no Services at all; ⌥⌘L is the only path there.
- An agent cannot see menus. Verify registration with `pbs -dump` and the stored values with `plutil -p`, then ask the user for a screenshot.

## Workflow

- Follow the change workflow in `backend/AGENTS.md` across the whole repository: do not create commits; after a completed, checked piece of work, propose a one-line Conventional Commit message and wait.
- The template's CI lives in `backend/.github/` and is inactive there. Moving it to the repository root requires `working-directory: backend` and path filters.
