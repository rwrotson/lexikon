# Lexikon for macOS

A menu bar app that adds `Lex → <Language>` items to the context menu of selected text in any app. Choosing one opens a panel with the word, a suggested translation you can edit, a dictionary entry (lemma, parts of speech, English definitions from Wiktionary, saved with the word), the sentence around the selection, and the source app or browser URL.

Requires macOS 14+ and Swift 6 (Command Line Tools are enough; Xcode is not required).

```bash
make test       # unit tests for LexikonCore; FILTER=<name> runs a subset
make install    # build, bundle, ad-hoc sign, copy to ~/Applications, refresh Services, launch
make run        # build and launch from .build without installing
make context-menu        # keep Lex items in the root of the context menu (see below)
make context-menu-reset  # restore the system default
make uninstall
```

## Global shortcut ⌥⌘L

Some apps, such as Apple Books, draw their own selection menu without Services. Select text in any app and press ⌥⌘L: Lexikon reads the selection through Accessibility, or by sending ⌘C and restoring the clipboard afterwards, and opens the same panel. The language is guessed from the text among the configured ones; change it in the panel's picker. The shortcut requires the Accessibility permission; the first press without it shows the system prompt.

## Configuration

`~/Library/Application Support/Lexikon/config.json` is created with defaults on first launch:

```json
{
  "apiBaseURL": "http://127.0.0.1:8000",
  "languages": [{"code": "en", "name": "English"}],
  "nativeLanguage": "ru",
  "useStubs": true,
  "webURL": "http://127.0.0.1:5173"
}
```

- `languages` defines the context menu items, one `Lex → <Language>` per entry. macOS reads Services only from the bundle's Info.plist, so run `make install` after changing this list. Other settings apply after **Reload Config** in the menu.
- `apiToken` (optional) is sent as a Bearer token to the backend.
- With `useStubs: true`, translations and dictionary entries are placeholders like `«Haus» [de→ru]` and saved words are appended to `stub-words.jsonl` next to the config. Set it to `false` to use the backend API described in `docs/architecture.md`.

## Context menu: Lex at the top level

macOS adds `Lex → <Language>` to the context menu of selected text. When more than about four such services apply, it hides all of them in a **Services** submenu. To keep them at the top level:

1. Run `make context-menu`. It sets a system-wide preference so that services are never grouped into a submenu.
2. Optional: hide services you never use from the context menu in System Settings → Keyboard → Keyboard Shortcuts → Services → Text. Fewer items keeps the menu short.
3. Quit and reopen the apps (⌘Q); they read the setting at launch. Log out and in if an app still shows the submenu.

`make context-menu-reset` restores the default grouping. Apps that draw their own selection menu, such as Apple Books, show no Services at all; use ⌥⌘L there.

## Permissions

- ⌥⌘L and the sentence around the selection require the Accessibility permission (menu → **Allow Accessibility…**). Ad-hoc signed rebuilds can invalidate it; remove and re-add Lexikon in System Settings → Privacy & Security → Accessibility.
- The page URL is read from Safari, Chrome, Arc, Brave, and Edge through Apple Events. macOS asks for Automation permission once per browser.
