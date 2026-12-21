# Lexikon architecture

Lexikon collects unfamiliar words in several foreign languages, with translations, from any macOS application and trains them later with exercises in a web interface. Several users share one backend on a VPS.

```text
macOS app (macos/)  ──HTTPS + Bearer token──▶  backend (backend/)  ◀──session cookie──  web interface (web/)
  Services menu item "Lex → <Language>"          FastAPI + PostgreSQL
  capture panel: word, translation, context      translation provider (DeepL / Google / LLM)
  dictionary entry                               dictionary provider (kaikki.org, Wiktionary, Tatoeba, wordfreq)
```

## Components

- `backend/` — FastAPI service created from `fastapi-template`. It owns users, API tokens, words, review scheduling, and translation suggestions. Its own `AGENTS.md` describes layers and checks.
- `macos/` — menu bar app. Each configured language registers a Services item, so the item appears in the context menu of selected text in any app. The capture panel shows the word, a suggested translation the user can edit, a dictionary entry, the sentence around the selection, and the source app or browser URL.
- `web/` — React SPA created from `react-template`: log-in, the word list with search and filters, adding words with translation suggestions and dictionary entries, editing and deleting words, and flashcard reviews through the review queue. It is served from the API's origin, because cookie-authenticated writes must come from the same origin. Its own `AGENTS.md` describes layers and checks.

## Database: PostgreSQL

The data is relational: users → words → reviews, with a uniqueness rule per user and language, transactional saves, and a "due today" query over the review schedule. The template already provides the `postgres-orm` extra (async SQLAlchemy, Alembic, unit of work, readiness probe, integration tests in CI), so no new storage adapter is needed. `pg_trgm` and `unaccent` cover fuzzy dictionary search across languages, and JSONB can hold optional per-language fields.

Alternatives considered: SQLite needs a new storage backend in the template, a writable volume in the read-only container, and limits the deployment to one writer process. MongoDB is supported by the template but has no migrations or unit of work there, needs a replica set for transactions, and fits the relational data less well. Redis and ClickHouse are not suited to primary storage.

### Draft schema

- `users(id, email, native_language, created_at, password_hash)` — `native_language` fills `words.native_language`, since the client does not send it. `password_hash` (Argon2id, nullable) is set with `lexikon-admin set-password` for the web interface.
- `api_tokens(id, user_id, token_hash, name, created_at, last_used_at)` — the macOS app authenticates with one of these.
- `web_sessions(id, user_id, token_hash, created_at, expires_at, last_used_at)` — browser sessions behind the `lexikon_session` cookie; they expire 30 days after login.
- `words(id, user_id, language, text, translation, native_language, context, source_app, source_url, entry, entry_edited, notes, tags, own_examples, created_at, updated_at, due_at, interval_days, ease, repetitions)`, unique on `(user_id, language, lower(text))`, index on `(user_id, due_at)`. `entry` is the JSONB dictionary entry shown at capture time.
- `reviews(id, word_id, reviewed_at, exercise_type, grade)`.

The scheduling columns follow SM-2 and can be replaced by FSRS later. `services/reviews.py` grades answers from 0 to 5 (below 3 counts as forgotten; clients map their buttons, for example again 1, hard 3, good 4, easy 5). A passing grade advances the interval 1 → 6 days → previous interval × ease; a failing one restarts the repetitions with a one-day interval. Every review sets an interval of at least one day, so `interval_days = 0` marks a word that was never reviewed. `exercise_type` is a lowercase identifier such as `flashcard` or `cloze`.

## API contract used by the macOS app

The macOS app sends `Authorization: Bearer <token>`; the web interface uses the session cookie from `/auth/login`. Both clients use the same routes. The translation and dictionary routes authenticate browser sessions against PostgreSQL and require a matching Origin on cookie requests. For Bearer requests they verify the token signature against `APP_TOKEN_SECRET` (`lx_<token id>.<HMAC>`) without PostgreSQL, so the capture panel's lookups keep working during a database outage. JSON keys are snake_case; errors are RFC 9457 problem details, and the app shows their `detail`.

| Method and path | Request | Response |
| --- | --- | --- |
| `POST /api/v1/auth/login` | `{email, password}` | `200 User` and the `lexikon_session` cookie; `401` for wrong credentials |
| `POST /api/v1/auth/logout` | — | `204`, session deleted and cookie cleared |
| `GET /api/v1/auth/me` | — | `200 User` |
| any `/api/v1` route, header `X-Lexikon-Client: <app version>` | — | `426` problem details with `min_version` when older than `APP_MIN_MACOS_CLIENT` |
| `POST /api/v1/translations/suggest` | `{text, source_language, target_language, context?}` | `200 {translation}` |
| `POST /api/v1/dictionary/lookup` | `{text, language, native_language?}` | `200 DictionaryEntry`; `404` when the dictionary has no entry |
| `POST /api/v1/words` | `{text, language, translation, context?, source_app?, source_url?, entry?, notes?, tags?, own_examples?}` | `201 Word`; `409` when the word already exists in that language |
| `GET /api/v1/words?limit=&q=&language=&status=&cursor=` | — | `200 [Word]`, newest first; `X-Next-Cursor` header when another page exists |
| `GET /api/v1/words/{id}` | — | `200 Word`; `404` for a missing word or another user's word |
| `PATCH /api/v1/words/{id}` | any of `{text, translation, context, source_url, entry, entry_edited, notes, tags, own_examples}`; `null` clears the optional ones (`notes`, `entry`); sending `entry` sets `entry_edited` to true unless the request says otherwise | `200 Word`; `404`; `409` when the new text duplicates another word |
| `DELETE /api/v1/words/{id}` | — | `204`, the word and its reviews are deleted; `404` |
| `GET /api/v1/reviews/queue?language=&limit=&new_limit=` | — | `200 {words: [Word], due, new}`: due words, most overdue first, then up to `new_limit` never-reviewed words, oldest first; `due` and `new` are the totals waiting |
| `POST /api/v1/words/{id}/reviews` | `{exercise_type, grade}` | `201 Word` with the new schedule; `404` |
| `GET /api/v1/words/{id}/reviews` | — | `200 [{id, reviewed_at, exercise_type, grade}]`, newest first; `404` |

`DictionaryEntry` is `{headword, lemma?, form_of?, lexemes: [{part_of_speech, senses: [{definition, examples, labels, synonyms, antonyms, translated_examples: [Example]}]}], source_url?, synonyms, antonyms, derived, related, collocations, pronunciations: [{ipa?, region?, audio_url?}], etymology?, grammar?: {gender?, forms: [{form, tags}]}, examples: [Example], frequency?: {source, band?, zipf?}, sources: [{name, url?, license?}], monolingual_lexemes}` with `Example = {text, translation?, source?}`. Every field except `headword` and `lexemes` is optional on input and empty when missing, so entries stored earlier still read. For an inflected form such as `Häuser` it describes the lemma (`Haus`), `form_of` names the form, and both clients can save the lemma as the word. Sources, each optional and skipped when it fails (with Wiktionary configured, kaikki.org, Tatoeba and wordfreq are on by default and reuse its User-Agent; `APP_KAIKKI__ENABLED=false`, `APP_TATOEBA__ENABLED=false` and `APP_FREQUENCY__ENABLED=false` opt out, and without the `lexicon` extra the provider falls back to plain Wiktionary with a warning): kaikki.org per-word JSONL (`/dictionary/<Language>/meaning/<H>/<Ha>/<Word>.jsonl`, Wiktextract of English Wiktionary, CC BY-SA 4.0) supplies definitions, labels, IPA and audio, etymology, forms, gender, synonyms, antonyms, derived terms and translated examples; the Wiktionary REST definitions are the English fallback when kaikki.org has no page; Tatoeba (CC BY 2.0 FR) supplies up to three `examples` translated into `native_language`; wordfreq supplies `frequency` (`zipf`, `band` one of `very_common`, `common`, `frequent`, `uncommon`, `rare`). Each used source is listed in `sources` with its license. `monolingual_lexemes` stays empty until the offline import exists. Missing synonyms, antonyms, related terms and collocations can come from the full Wiktionary article. For empty synonym or antonym lists it can follow an explicit thesaurus reference, and English synonyms can also come from Datamuse. The web form suggests a translation into the language from the user profile and saves the dictionary entry with the word. Definitions come from English Wiktionary, so they are in English. `Word` is the request plus `entry_edited` (the user edited the entry, so a refresh from the dictionary must keep it), `notes` (text), `tags` (up to 20 unique strings) and `own_examples` (up to 20 strings), all empty by default, and `id`, `created_at`, `updated_at`, `due_at` (ISO 8601 UTC with whole seconds, for example `2026-01-01T12:04:05Z`, because Swift's `.iso8601` decoder rejects fractions) and `status`: `new` before the first review, `mature` once the review interval reaches 21 days, `learning` in between. `POST /api/v1/words/{id}/dictionary/refresh` refreshes a saved word’s dictionary entry on demand, returning the word or `409` when the entry was edited by hand or the lookup target changed during refresh. The list filters `q` (case-insensitive substring of the text or the translation), `language` and `status` combine; pass the previous response's `X-Next-Cursor` as `cursor` to get the next page. The client is `HTTPLexikonClient` in `macos/Sources/LexikonCore/Clients.swift`.

`User` is `{id, email, native_language, created_at, preferences}`. `PATCH /api/v1/auth/me/preferences` updates the authenticated user's interface settings and returns the full user. Omitted values keep their current setting. `show_dictionary_sources` and `show_review_context_before_answer` default to true, `theme` is `system`, `light`, or `dark` and defaults to `system`, and `default_word_language` accepts a language code or `null` to use the browser's last language (the default).

Other statuses: `426 Upgrade Required` when `APP_MIN_MACOS_CLIENT` is set and the request's `X-Lexikon-Client` header (the macOS app's `CFBundleShortVersionString`, sent on every request) is lower, or not a dotted number (problem details with a readable `detail` such as `Lexikon for macOS 1.2.0 is outdated. Update to 1.3.0 or later.` and `min_version`; the capture panel shows the message with an Update button; requests without the header, such as the web interface, and `/live`, `/ready` and `/metrics` are never checked), `401` without a valid token or session, `403` for a cookie-authenticated write whose `Origin` does not match the API's host, `422` for invalid input (language codes look like `en` or `pt-BR`), `502` when the translation or dictionary provider fails, and `503` when PostgreSQL is not configured or reachable (detail `Database is unavailable, try again later`; the capture panel keeps its window open and shows it on Save) or, for Bearer requests to the translation and dictionary routes, when `APP_TOKEN_SECRET` is not set. `limit` is 1–200 and defaults to 20; an unreadable `cursor` is a `422`. Translation suggestions and dictionary entries come from local stubs unless DeepL and Wiktionary are configured.

## Local development

PostgreSQL runs in Docker on `127.0.0.1:5433`; the app runs on the host with `uv run poe serve`, or in Docker as well. The root `compose.yml` runs the whole stack behind nginx on `http://localhost:8080`: `--profile dev` with hot reload of uvicorn and Vite, `--profile prod` with the production images.

## Deployment

On the VPS, an nginx deployed from another repository terminates TLS and routes `/api/` to the backend and everything else to the web image over the shared Docker network `proxy`. Its site config lives in `deploy/nginx/` (see the README there). The backend and the web image join that network with their `compose.proxy.yml` overrides. The macOS app's updates (`appcast.xml` and zip archives built by `make release` in `macos/`) are not served by it: they live in the GitHub release tagged `macos`, which Sparkle inside the app reads. Users and API tokens are created with `lexikon-admin`; the macOS app takes the token as `apiToken` in its `config.json` with `useStubs: false`. See `backend/docs/getting_started.md`.

Every push to `main` deploys to production; tagged CalVer releases add a versioned image tag and a GitHub Release. See `docs/releases.md`.
