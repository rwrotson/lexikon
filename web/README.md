# Lexikon web

Web interface of Lexikon: log in, browse and search the words saved from the macOS app, add, edit, and delete them, and review them with flashcards, typing, cloze, or listening (Again, Hard, Good, Easy; keys Space, Enter, 1–4, and U to undo). It runs on the backend in `../backend` and was created from the React SPA template in `~/dev/templates` (Feature-Sliced Design with ports and adapters, strict TypeScript, generated API types, and architecture checks).

The add-word form suggests a translation into the language from your profile and looks up a dictionary entry. When it finds a base form, it fills it in and keeps the entry for that form. The translation remains editable. The backend uses DeepL and Wiktionary when configured, and Datamuse supplies English synonyms. The saved word includes the dictionary entry.

## Stack

| Area              | Tools                                                                                                                         |
| ----------------- | ----------------------------------------------------------------------------------------------------------------------------- |
| Runtime and build | React 19 with React Compiler, Vite 8, TypeScript 6 (strict), pnpm 12, Node 24 LTS via mise                                    |
| Routing and data  | TanStack Router (code-based, typed), TanStack Query, TanStack Form + Zod, Zustand                                             |
| API               | OpenAPI → `@hey-api/openapi-ts` (types, SDK, Zod response validation), MSW mocks                                              |
| UI                | CSS Modules with design tokens, Base UI headless primitives, light and dark themes                                            |
| Quality           | ESLint (typescript-eslint strict, React, jsx-a11y, import-x, FSD boundaries), Steiger, Stylelint, Prettier                    |
| Tests             | Vitest + Testing Library + MSW (90% coverage), Playwright + axe                                                               |
| Delivery          | Multi-stage Docker image on unprivileged nginx with runtime config and a strict CSP; GitHub Actions; GHCR; VitePress on Pages |
| Workflow          | lefthook, commitlint, Dependabot, AGENTS.md and Claude Code settings, hooks, and skills                                       |

## Quick start

```bash
mise install          # Node, pnpm, actionlint, gitleaks from mise.toml
pnpm install          # dependencies and Git hooks
pnpm dev              # http://localhost:5173, API mocked by MSW; any log-in succeeds
pnpm check            # everything CI checks except E2E, build, and scans
```

The MSW mocks implement the whole of `openapi/openapi.json` with demo words in German, French, and English. To use the real backend, start it (`uv run poe serve` in `../backend`), give a user a password with `uv run lexikon-admin set-password EMAIL`, and run `APP_ENABLE_MOCKS=false pnpm dev`. The dev server then answers `/auth/login` with a page that takes the password, in place of the log-in gateway of production. After backend API changes, run `pnpm api:sync`. To run everything in Docker behind nginx, use `docker compose --profile dev up --build` in the repository root. The production image serves no API; see [deployment](docs/deployment.md#api).

## Layout

```
src/
  app/        entry point, composition root, router, layouts, tokens
  pages/      route screens
  widgets/    composite UI blocks
  features/   user interactions (forms, mutations, toggles)
  entities/   domain types, repository ports, HTTP adapters, query options
  shared/     API client, config, logger, UI kit, mocks, test helpers
openapi/      API contract used for code generation
e2e/          Playwright specs
docker/       nginx templates and the runtime config entrypoint
docs/         VitePress documentation
```

Each layer imports only from the layers below it, and only through the slice's `index.ts`. ESLint and Steiger enforce this. See [docs/architecture.md](docs/architecture.md).

## Configuration

Runtime settings are the `APP_*` environment variables declared in the config schema, delivered to the browser as `/config.js`; other variables are not published. The same image therefore runs in every environment. The container refuses to start with an invalid `APP_API_BASE_URL`, and the app shows an error instead of starting with defaults when `/config.js` does not load. See [.env.example](.env.example) and the generated configuration page (`pnpm docs`).

| Variable           | Default                             | Purpose                                       |
| ------------------ | ----------------------------------- | --------------------------------------------- |
| `APP_API_BASE_URL` | page origin                         | Backend API origin, no path                   |
| `APP_LOG_LEVEL`    | `info`                              | Browser log level                             |
| `APP_LOG_FORMAT`   | `console`                           | `console` or `json`                           |
| `APP_ENABLE_MOCKS` | `false` (`true` in dev and preview) | Serve the API from MSW                        |
| `APP_VERSION`      | `dev`                               | Version in the footer; build arg of the image |
| `APP_GIT_SHA`      | `unknown`                           | Commit in the footer; build arg of the image  |

## Documentation

- [Getting Started](docs/getting-started.md): commands, commits, and adapting the template
- [Architecture](docs/architecture.md): layers, ports, state, the API client, and errors
- [Testing](docs/testing.md): unit, component, and E2E conventions
- [Deployment](docs/deployment.md): the image, compose, and releases
- [AGENTS.md](AGENTS.md): rules for coding agents (Claude Code reads it through `CLAUDE.md`)

## License

[MIT](LICENSE)
