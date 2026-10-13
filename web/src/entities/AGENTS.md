# entities layer

Business entities: domain types, a repository port, its adapters, query options, and presentational UI.

- `model/`: domain types and errors, the `<Entity>Repository` port, its context provider and hook, and query keys and options.
- `api/`: the HTTP adapter (`createHttp<Entity>Repository(client)`). It is the only code that calls the generated SDK. It maps API errors to domain errors and DTOs to domain types.
- `ui/`: presentational components without side effects. Actions come in through props (slots).
- `testing.ts`: an in-memory fake and a `describe<Entity>RepositoryContract()` suite. Run the contract against the fake and against the HTTP adapter with MSW. Production code must not import `testing.ts`.
- May import only shared. Use `@x` cross-imports between entities only when unavoidable, and document them.
