# Architecture

The source follows [Feature-Sliced Design](https://feature-sliced.design/) (FSD 2.1). Domain code depends on ports, and the composition root in `app` binds the ports to adapters, as in a clean architecture.

## Layers

A layer may import only the layers below it. Inside a layer, a slice cannot import another slice.

| Layer    | Location                  | Responsibility                                                                       | May import                          |
| -------- | ------------------------- | ------------------------------------------------------------------------------------ | ----------------------------------- |
| App      | `src/app/`                | Entry point, composition root, router, layouts, global styles                        | All layers                          |
| Pages    | `src/pages/<page>/`       | Route screens composed from widgets and features                                     | Widgets, features, entities, shared |
| Widgets  | `src/widgets/<widget>/`   | Self-contained UI blocks, for example a list with its actions                        | Features, entities, shared          |
| Features | `src/features/<feature>/` | User interactions: forms, mutations, toggles                                         | Entities, shared                    |
| Entities | `src/entities/<entity>/`  | Domain model, repository port, HTTP adapter, query options, entity UI                | Shared                              |
| Shared   | `src/shared/<segment>/`   | Infrastructure without business knowledge: API client, config, logger, UI kit, mocks | Shared                              |

Slices use the standard segments: `ui` (components and styles), `model` (types, state, hooks, query options), `api` (adapters for remote data), `lib` (helpers). Each slice exposes its public API through `index.ts`, and every other module imports from it, for example `@/entities/word`. The only other public entry point is an entity's test-only `testing.ts`.

`shared` has no slices. Each segment (`api`, `config`, `ui`, `mocks`, `mock-worker`, `testing`) and each `shared/lib/<name>` has its own `index.ts`.

## Enforcement

| Check                                      | Command          | What it enforces                                                                                                           |
| ------------------------------------------ | ---------------- | -------------------------------------------------------------------------------------------------------------------------- |
| `eslint-plugin-boundaries`                 | `pnpm lint`      | Layer direction, no cross-slice imports, imports only through `index.ts`, test helpers only from tests, packages per layer |
| `no-restricted-imports`                    | `pnpm lint`      | No deep imports such as `@/entities/word/model/word`                                                                       |
| `import-x`                                 | `pnpm lint`      | No cycles, no undeclared or transitive packages, import order                                                              |
| Steiger (`@feature-sliced/steiger-plugin`) | `pnpm lint:arch` | FSD conventions: public APIs, segment names, layer structure                                                               |
| Stylelint                                  | `pnpm lint:css`  | Design tokens for colors, spacing, radii, type, and z-index; camelCase class names                                         |

Package restrictions:

| Package                   | Allowed in                                  |
| ------------------------- | ------------------------------------------- |
| `@tanstack/react-router`  | `app`, `pages`                              |
| Router and Query devtools | `app` (development builds only)             |
| `msw`                     | `shared/mocks`, `shared/mock-worker`, tests |
| `zustand`                 | `model` segments                            |
| `@hey-api/*`              | `shared/api`                                |

## Ports and adapters

The word entity shows the pattern:

```
entities/word/
  model/word.ts                 Word, WordFilter, Grade, WordNotFoundError, DuplicateWordError, limits
  model/schema.ts               wordFieldSchemas (Zod) shared by the add and edit forms
  model/repository.ts           WordRepository port: words, the review queue, grading, history
  model/repository-context.ts   WordRepositoryProvider, useWordRepository()
  model/queries.ts              wordKeys, wordQueries (TanStack Query options, infinite list)
  api/http-word-repository.ts   createHttpWordRepository(client): the HTTP adapter
  lib/format.ts                 due dates, timestamps, context highlighting
  ui/                           WordCard, WordStatusBadge, ContextSentence, DictionaryEntryView
  testing.ts                    createFakeWordRepository(), makeWord(), describeWordRepositoryContract()
  index.ts                      public API
```

`entities/session` follows the same layout for `/auth/me` and for the log-in gateway's `/auth/login` and `/auth/logout`.

- Features and widgets read the port with `useWordRepository()` and never see HTTP types.
- The adapter is the only code that calls the generated SDK. It maps `404` to `WordNotFoundError`, `409` to `DuplicateWordError`, and DTOs to camelCase domain types.
- `app/composition/dependencies.ts` builds the API client and the repository. `AppProviders` puts them into context.
- Tests swap in the in-memory fake. `describeWordRepositoryContract()` runs the same behavior suite against the fake and against the HTTP adapter with MSW handlers, so the fake cannot drift from the real adapter.

## State

| Kind         | Tool                                    | Where                                                                                |
| ------------ | --------------------------------------- | ------------------------------------------------------------------------------------ |
| Server state | TanStack Query                          | Query options in `entities/*/model`, mutations in `features/*/model`                 |
| URL state    | TanStack Router (params, search params) | Route definitions in `app/router`                                                    |
| Client state | Zustand                                 | Stores in `model` segments, for example `features/toggle-theme/model/theme-store.ts` |
| Form state   | TanStack Form + Zod                     | Schemas in `model`, forms in `ui`                                                    |

A review session keeps its words in a `useReducer` state (`widgets/review-session/model/session.ts`), so refetched queries cannot reorder its cards. It takes due words first and at most ten new ones, whatever its size. The word list's self-check setting and the last exercise and session size are in persisted Zustand stores; a preset language, exercise, or selection of words is in the URL.

Do not copy server data into Zustand. Invalidate query keys after a mutation (`wordKeys.all`).

## API client

`openapi/openapi.json` is the contract. `pnpm api:generate` runs `@hey-api/openapi-ts` into `src/shared/api/generated/`, producing types, an SDK, and Zod schemas. The SDK validates responses at runtime. The generated code is committed, and CI fails when it is out of date: `pnpm api:check` generates into a temporary directory and compares, without touching the committed files.

`createApiClient()` in `shared/api` adds an `X-Request-ID` header to every request. It throws error responses as `ApiError`, which carries RFC 9457 problem details, and failed `fetch` calls as `NetworkError`. Response validation errors are rethrown unchanged. `getErrorMessage()` turns any of them into text for the user; never render `error.message` directly.

The contract is exported from `../backend` by `pnpm api:sync`; see the contract table in the repository's `docs/architecture.md`. MSW handlers in `shared/mocks` implement the whole contract. Requests send the session cookie of the page origin; the list's next-page cursor comes from the `X-Next-Cursor` response header.

## Errors and logging

- Invalid or missing runtime configuration (`/config.js`) stops startup and shows the message on the page.
- Route render errors show `RouteError` and are logged. Uncaught render errors go to the logger through `createRoot` options.
- Queries retry once, and only after transient failures (`isTransientError()`: no response, `408`, `429`, or `5xx`). Failed queries and mutations are logged by the query client caches; failures the UI explains (an account without access, duplicate or missing word, `401`) at `info`, others at `error`. Forms show mutation failures inline. Other actions report them with `useToast()` from `shared/ui`, whose `ToastProvider` is mounted in `AppProviders`.
- `shared/lib/logger` defines the `Logger` port, with console, JSON, and no-op implementations. To send logs to an error-tracking service, implement the port and wire it in `app/main.tsx`.
- Web Vitals are reported through the logger at `debug` level (`APP_LOG_LEVEL=debug` shows them).

## Adding code

Generate the structure with `pnpm gen` (plop), then fill it in. Each layer gets a starting point that passes `pnpm check`; the CI `generators` job verifies this:

| Layer      | Generated                                                                                               |
| ---------- | ------------------------------------------------------------------------------------------------------- |
| `entities` | Type, repository port with provider and hook, query keys and options, a card component, and their tests |
| `features` | A `useMutation` hook and a button that runs it and shows failures with `getErrorMessage()`              |
| `widgets`  | A component                                                                                             |
| `pages`    | A `<name>-page` component with its `h1`                                                                 |
| shared UI  | A component exported from `@/shared/ui`                                                                 |

1. Put domain types, the port, and query options in `entities/<name>/model`, and the adapter in `entities/<name>/api`. Add it to the composition root.
2. Put interactions in `features/<verb>-<noun>/` and composite blocks in `widgets/<name>/`.
3. Add the page in `pages/<name>/` and register the route in `app/router/router.tsx` with a `head` title. Use `lazyRouteComponent` for pages that are not needed on first load. To fetch in parallel with the page chunk, prefetch the entity's query options in the route `loader` and swallow errors, so the widget shows them. The router context is `AppDependencies`, so a loader reads `context.<name>Repository` without extra wiring.
4. Export only what other layers need from `index.ts`.
