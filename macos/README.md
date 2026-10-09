# Lexikon for macOS

A menu bar app that adds `Lex → <Language>` items to the context menu of selected text in any app. Choosing one opens a panel with the word, a suggested translation you can edit, the sentence around the selection, and the source app or browser URL.

Requires macOS 14+ and Swift 6 (Command Line Tools are enough; Xcode is not required).

```bash
make test       # unit tests for LexikonCore; FILTER=<name> runs a subset
make install    # build, bundle, ad-hoc sign, copy to ~/Applications, refresh Services, launch
make run        # build and launch from .build without installing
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

- `languages` defines the context menu items. macOS reads Services only from the bundle's Info.plist, so run `make install` after changing this list. Other settings apply after **Reload Config** in the menu.
- `apiToken` (optional) is sent as a Bearer token to the backend.
- With `useStubs: true`, translations are placeholders like `«Haus» [de→ru]` and saved words are appended to `stub-words.jsonl` next to the config. Set it to `false` to use the backend API described in `docs/architecture.md`.

## Permissions and limits

- macOS shows Services in the root of the context menu only while few text services are enabled; with more, all of them move to the **Services** submenu. The default config has one language for this reason. To free room, turn other services off in System Settings → Keyboard → Keyboard Shortcuts → Services → Text, or hide them from the context menu only, keeping them in the app menu → Services:

  ```bash
  defaults export pbs ~/pbs-backup.plist   # restore later with: defaults import pbs ~/pbs-backup.plist
  defaults write pbs NSServicesStatus -dict-add '"com.apple.finder - Finder/Open - open"' \
    '{enabled_context_menu = 0; enabled_services_menu = 1; presentation_modes = {ContextMenu = 0; ServicesMenu = 1;};}'
  /System/Library/CoreServices/pbs -flush && /System/Library/CoreServices/pbs -update
  ```

  The key is `<NSBundleIdentifier> - <NSMenuItem default> - <NSMessage>` as printed by `/System/Library/CoreServices/pbs -dump`. Apps read the list at launch, so restart them afterwards.
- ⌥⌘L and the sentence around the selection require the Accessibility permission (menu → **Allow Accessibility…**). Ad-hoc signed rebuilds can invalidate it; remove and re-add Lexikon in System Settings → Privacy & Security → Accessibility.
- The page URL is read from Safari, Chrome, Arc, Brave, and Edge through Apple Events. macOS asks for Automation permission once per browser.
