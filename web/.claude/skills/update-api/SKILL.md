---
name: update-api
description: Change or extend the backend API contract (openapi/openapi.json), regenerate the typed client, and update adapters, mocks, and tests. Use when an endpoint, request, or response shape changes or a new endpoint is needed.
---

# Update the API contract

1. Edit `openapi/openapi.json`, or replace it with the backend's exported schema (`pnpm api:sync` exports it from `../backend`). Keep the `operationId` names stable; they become the SDK function names.
2. Regenerate the client. Never edit `src/shared/api/generated/` by hand:
   ```bash
   pnpm api:generate
   ```
3. Update the entity adapter in `src/entities/<entity>/api/`. Map DTOs to domain types and API errors (`isApiError(error, 404)`) to domain errors. Extend the port in `model/repository.ts` and the fake in `testing.ts` when the behavior changes.
4. Update `src/shared/mocks/handlers.ts` and `lexikon-db.ts` (or the entity's mock data) so MSW implements the new contract.
5. Extend the port contract suite (`describe<Entity>RepositoryContract`) for the new behavior. It runs against the fake and against the HTTP adapter with MSW.
6. Run `pnpm check`; it includes `pnpm api:check`. Run `pnpm test:e2e` too when user flows change.
7. Report the checks you ran and propose a one-line Conventional Commit message (`feat(api): ...`). Do not commit.
