# Getting Started

## Requirements

- [mise](https://mise.jdx.dev/) installs the pinned Node.js, pnpm, and hook tools from `mise.toml`.
- Docker is needed only for the container image.

```bash
mise install
pnpm install       # also installs the Git hooks (lefthook)
pnpm dev           # http://localhost:5173 with the API mocked by MSW (demo@example.com / demo)
```

Activate mise in your shell (`eval "$(mise activate zsh)"` in `~/.zshrc`) so `pnpm` and `node` are on `PATH`. Git hooks don't need this: `scripts/hooks-env.sh` loads the mise tools for them. The hooks are configured in the repository-root `lefthook.yml`; web jobs see only staged files under `web/`.

To use a real backend, set `APP_ENABLE_MOCKS=false` in `.env`. The dev server proxies `/api` to `DEV_API_PROXY_TARGET`, which defaults to `http://localhost:8000` (`uv run poe serve` in `../backend`), and keeps the page's `Host` header, because the backend rejects cookie-authenticated writes whose `Origin` differs. Log in with a user that has a password (`uv run lexikon-admin set-password EMAIL`).

## Commands

| Command                                            | Purpose                                                                                          |
| -------------------------------------------------- | ------------------------------------------------------------------------------------------------ |
| `pnpm dev`                                         | Dev server with HMR                                                                              |
| `pnpm build`                                       | Type check and production bundle in `dist/`                                                      |
| `pnpm preview`                                     | Serve `dist/` locally                                                                            |
| `pnpm check`                                       | Format check, type check, ESLint, Stylelint, Steiger, API client check, unit tests with coverage |
| `pnpm fmt` / `pnpm fmt:check`                      | Prettier                                                                                         |
| `pnpm lint` / `pnpm lint:css` / `pnpm lint:arch`   | ESLint / Stylelint / Steiger                                                                     |
| `pnpm typecheck`                                   | CSS module types and `tsc -b`                                                                    |
| `pnpm test` / `pnpm test:fast` / `pnpm test:watch` | Vitest with coverage / without coverage / watch                                                  |
| `pnpm test:e2e`                                    | Playwright against the production build                                                          |
| `pnpm api:sync`                                    | Export the schema from `../backend` (needs `uv`) and regenerate the API client                   |
| `pnpm api:generate` / `pnpm api:check`             | Regenerate the API client / fail when it is stale                                                |
| `pnpm gen`                                         | Scaffold a slice or a shared UI component                                                        |
| `pnpm docs` / `pnpm docs:build`                    | Documentation site                                                                               |
| `pnpm deps:audit`                                  | Audit production dependencies                                                                    |
| `pnpm release`                                     | Bump the version, update `CHANGELOG.md`, and tag                                                 |
| `pnpm template:check`                              | List template names left in a new project                                                        |

## Commits and releases

Commit messages follow [Conventional Commits](https://www.conventionalcommits.org/), and the `commit-msg` hook checks them. `pnpm release` derives the next version from the commits, updates `CHANGELOG.md`, commits, and tags `vX.Y.Z`. Pushing the tag runs the release workflow.

## Origin

This project was copied from the React SPA template in `~/dev/templates`. The notes example was replaced by the `session` and `word` entities, the Lexikon features, widgets, and pages, and mocks of the Lexikon API. `pnpm template:check` lists template names left in tracked files.
