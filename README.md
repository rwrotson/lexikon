# lex

Save unfamiliar words in several foreign languages, with translations, from any macOS app through the context menu, then train them with exercises in a web interface.

## Quick start (macOS app)

```bash
make -C macos install        # build and install Lexikon to ~/Applications
make -C macos context-menu   # show Lex items at the top of the context menu, then ⌘Q and reopen your apps
```

Select a word in any app, then right-click → `Lex → English`, or press ⌥⌘L, which also works in apps without Services such as Apple Books. Settings, permissions and limits: [macos/README.md](macos/README.md).

## Repository

- `macos/` — menu bar app with `Lex → <Language>` context menu items; see [macos/README.md](macos/README.md)
- `backend/` — FastAPI + PostgreSQL API; see [backend/README.md](backend/README.md)
- [docs/architecture.md](docs/architecture.md) — components, database choice, API contract
