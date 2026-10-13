---
name: check
description: Run the full local verification suite (format, types, lint, CSS, architecture, unit tests with coverage, optionally E2E, build, and docs) and report results. Use before handing work back or when asked to verify changes.
---

# Verify changes

Run these in order and stop at the first failure to fix it:

```bash
pnpm check              # fmt:check, typecheck, lint, lint:css, lint:arch, api:check, test (90% coverage)
pnpm test:e2e           # when routes, pages, index.html, or the build changed (needs `pnpm exec playwright install chromium`)
pnpm build              # when vite.config.ts, dependencies, or entry points changed
pnpm docs:build         # when docs/, typedoc.json, exported APIs, or the config schema changed
```

Rules:

- Fix causes, not symptoms. Do not lower thresholds, disable rules, relax boundaries, or add suppressions to pass. A necessary suppression needs `-- reason`.
- Formatting failures: run `pnpm fmt` and check the diff.
- Boundary errors (`boundaries/dependencies`, `no-restricted-imports`): move the code to the correct layer or import through the slice's `index.ts`. See `docs/architecture.md`.

Report a table of each command, whether it passed, failed, or was skipped, and why it was skipped. Then propose a one-line Conventional Commit message. Do not commit.
