---
name: add-slice
description: Add a Feature-Sliced Design slice (entity, feature, widget, or page) or a shared UI component with the correct structure, public API, tests, and wiring. Use when asked to add a new screen, user action, UI block, domain entity, or design-system component.
---

# Add a slice

1. Pick the layer. Read `src/<layer>/AGENTS.md`.
   - A domain noun with data → `entities/<noun>`
   - A user action → `features/<verb>-<noun>`
   - A block combining entities and features → `widgets/<name>`
   - A route screen → `pages/<name>`
   - A generic, business-free component → `shared/ui/<name>`
2. Scaffold it. Do not create the files by hand:
   ```bash
   pnpm gen slice <layer> <name>   # layer-specific segments, public API, and tests
   pnpm gen shared-ui <name>
   ```
3. Implement the slice:
   - Entity: domain types and errors in `model/`, the `<Entity>Repository` port with a context provider and hook, and query keys and options. Put the HTTP adapter in `api/` using `@/shared/api`. Put a fake and a contract suite in `testing.ts`, and run the contract against both adapters. Wire the adapter in `src/app/composition/` (`AppDependencies`, `createDependencies`, `AppProviders`).
   - Feature: a Zod schema and a mutation hook in `model/` that invalidates the entity's keys, and the UI in `ui/` using `@/shared/ui`.
   - Page: compose widgets and features, and register the route in `src/app/router/router.tsx`, lazily unless it is needed on first load, with `head: title('<Page>')` and a `loader` that prefetches the page's queries (see `wordRoute`).
4. Export only what other layers need from `index.ts`. Import other slices only through their `index.ts`.
5. Style with CSS Modules and tokens from `src/app/styles/tokens.css`. Give interactive elements accessible names.
6. Write tests next to the code. Query by role, use fakes for ports, and use MSW only for HTTP adapters.
7. Run `pnpm check`. Run `pnpm test:e2e` too for new pages or routes. Fix the causes of failures; never suppress them.
8. Report the checks you ran and propose a one-line Conventional Commit message. Do not commit.
