# Lexikon for macOS

A menu bar app that adds `Lex → <Language>` items to the context menu of selected text in any app. Choosing one opens a panel with the word, a suggested translation you can edit, the sentence around the selection, and the source app or browser URL.

Requires macOS 14+ and Swift 6 (Command Line Tools are enough; Xcode is not required).

```bash
make test       # unit tests for LexikonCore; FILTER=<name> runs a subset
make install    # build, bundle, ad-hoc sign, copy to ~/Applications, refresh Services, launch
make run        # build and launch from .build without installing
make uninstall
```

## Configuration

`~/Library/Application Support/Lexikon/config.json` is created with defaults on first launch:

```json
{
  "apiBaseURL": "http://127.0.0.1:8000",
  "languages": [{"code": "en", "name": "English"}, {"code": "fr", "name": "French"}, {"code": "de", "name": "German"}],
  "nativeLanguage": "ru",
  "useStubs": true,
  "webURL": "http://127.0.0.1:5173"
}
```

- `languages` defines the context menu items. macOS reads Services only from the bundle's Info.plist, so run `make install` after changing this list. Other settings apply after **Reload Config** in the menu.
- `apiToken` (optional) is sent as a Bearer token to the backend.
- With `useStubs: true`, translations are placeholders like `«Haus» [de→ru]` and saved words are appended to `stub-words.jsonl` next to the config. Set it to `false` to use the backend API described in `docs/architecture.md`.

## Permissions and limits

- macOS shows Services directly in the context menu when there are only a few. With more, they move to the **Services** submenu. You can toggle them in System Settings → Keyboard → Keyboard Shortcuts → Services → Text.
- The sentence around the selection requires the Accessibility permission (menu → **Allow Accessibility…**). Ad-hoc signed rebuilds can invalidate it; remove and re-add Lexikon in System Settings → Privacy & Security → Accessibility.
- The page URL is read from Safari, Chrome, Arc, Brave, and Edge through Apple Events. macOS asks for Automation permission once per browser.
