# shared layer

Infrastructure without business knowledge. It has segments instead of slices, and each segment has its own `index.ts`.

| Segment        | Contents                                                                                                                                             |
| -------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------- |
| `api/`         | `createApiClient()`, `ApiError`, and the generated SDK, types, and Zod schemas (`generated/`, never edited by hand)                                  |
| `config/`      | The runtime config schema and `readAppConfig()`. Document each new key with `.describe()` and in `.env.example`                                      |
| `lib/<name>/`  | Framework helpers: `logger` (the `Logger` port), `react` (`createRequiredContext`), `keyboard` (`useShortcuts()`), `web-vitals`                      |
| `ui/`          | The design-system components: CSS Modules over Base UI primitives, tokens only, accessible names required. Includes `ToastProvider` and `useToast()` |
| `mocks/`       | MSW handlers and in-memory data implementing `openapi/openapi.json` (shared by dev, tests, and E2E)                                                  |
| `mock-worker/` | Browser-only MSW startup, loaded lazily when `APP_ENABLE_MOCKS=true`                                                                                 |
| `testing/`     | Test setup, the MSW server, and query client helpers. Only tests may import it                                                                       |

- Shared code must not import any higher layer or name business concepts, except `mocks`, which mirrors the API contract.
- When the API contract changes: edit `openapi/openapi.json`, run `pnpm api:generate`, update the entity adapters and `mocks/handlers.ts`, then run `pnpm check`.
