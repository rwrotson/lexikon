# Lexikon for macOS

A menu bar app that adds `Lex → <Language>` items to the context menu of selected text in any app. Choosing one opens a panel with the word, a suggested translation you can edit, a dictionary entry (lemma, parts of speech, English definitions from Wiktionary, saved with the word), the sentence around the selection, and the source app or browser URL.

Requires macOS 14+ and Swift 6 (Command Line Tools are enough; Xcode is not required).

```bash
make test       # unit tests for LexikonCore; FILTER=<name> runs a subset
make install    # build, bundle, ad-hoc sign, copy to ~/Applications, refresh Services, launch
make release    # zip and Sparkle appcast in dist/ (see Updates and releases)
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

## Updates and releases (Sparkle)

The app updates itself with [Sparkle 2](https://sparkle-project.org): menu **Check for Updates…**, the capture panel's **Update…** button (shown on `426 Upgrade Required`), and a daily background check. Sparkle is linked into the `Lexikon` target only; `make bundle` copies `Sparkle.framework` to `Contents/Frameworks` and signs it inside out (XPC services, `Autoupdate`, `Updater.app`, framework, app) with the same identity. The updater starts only when the bundle has `SUFeedURL` and `SUPublicEDKey`; otherwise (a bare checkout) the menu item is hidden and the panel button opens `updateURL` from `config.json`.

**Version.** `VERSION` is the only source. `make bundle` writes it to both `CFBundleShortVersionString` (sent to the server as `X-Lexikon-Client`, compared with `APP_MIN_MACOS_CLIENT`) and `CFBundleVersion` (what Sparkle compares). Keep it a dotted number that only grows (`0.1.0`, `0.2.0`, `1.0.0`); the app's version is independent of the server's CalVer.

**Feed and key.** Two committed one-line files next to the Makefile feed the build (both can be overridden as `FEED_URL=` and `PUBLIC_KEY=` make variables):

- `sparkle-feed-url.txt`: `https://github.com/rwrotson/lexikon/releases/download/macos/appcast.xml`. Archive URLs in the appcast are built from its directory, so the zips live in the same GitHub release (tag `macos`, never "Latest").
- `sparkle-public-key.txt`: the EdDSA public key. It is not secret.

### One-time: EdDSA key

```bash
make build                                   # fetches Sparkle's tools into .build/artifacts/sparkle/Sparkle/bin
.build/artifacts/sparkle/Sparkle/bin/generate_keys          # creates the key pair in the login Keychain, prints the public key
.build/artifacts/sparkle/Sparkle/bin/generate_keys -x ~/lexikon-sparkle.key   # backup of the private key
```

The key is already generated and its public half is in `sparkle-public-key.txt`. The backup lives outside the repository; never commit it. Restore on another Mac with `generate_keys -f <file>`. Losing the private key means every installed copy rejects later updates: users would have to install a new build by hand. `generate_appcast` reads the key from the Keychain by itself.

### Release

1. Bump `VERSION`.
2. Optional release notes: write `dist/Lexikon-<version>.html` (or `.md`) before the next step; `generate_appcast` embeds it.
3. `make release`: builds, bundles, signs with `Lexikon Local Signing` (it refuses to run without that identity, since an ad-hoc build would not match the installed app), zips to `dist/Lexikon-<version>.zip`, and runs `generate_appcast` to sign the zip and rewrite `dist/appcast.xml`. `dist/` is gitignored and may keep older archives, so the appcast lists them all.
4. `make publish`: creates the `macos` GitHub release if missing, uploads the zip, then `appcast.xml` (needs `gh`). `make release` first downloads the current appcast so earlier versions stay listed.
5. Commit `VERSION`. When the server should reject older clients, raise `APP_MIN_MACOS_CLIENT` afterwards.

The Services menu (`Lex → <Language>`) is generated from the `languages` of the config on the build machine, so a release carries the maintainer's languages; the other user cannot change them without rebuilding.

### Distribution without a Developer ID

Without a paid Apple Developer account the app is signed with the self-signed `Lexikon Local Signing` certificate. What that means for another user (based on Sparkle's sources, version 2.11, and Apple's documented Gatekeeper behaviour; points marked "unverified" were not tested on a second Mac):

- **First install is blocked by Gatekeeper.** A browser-downloaded zip carries the `com.apple.quarantine` attribute; a self-signed app is neither notarized nor Developer ID signed, so macOS refuses it ("cannot be verified", sometimes "is damaged"). On macOS 15 and later the Control-click → Open bypass is gone: the user tries to open it once, then goes to System Settings → Privacy & Security → **Open Anyway**. Alternatively `xattr -dr com.apple.quarantine /Applications/Lexikon.app` before the first launch (files copied with `scp` get no quarantine attribute at all). Unverified on current macOS builds.
- **Updates through Sparkle are not quarantined.** Sparkle downloads the archive in its own process (not through a browser, so no quarantine from the download), and the installer additionally removes `com.apple.quarantine` from the new bundle (`SUFileManager releaseItemFromQuarantineAtRootURL` in `SUPlainInstaller`). So Gatekeeper's first-run prompt should appear only for the very first install, not for updates. Unverified end to end.
- **Sparkle's trust checks.** Sparkle accepts an update if either the EdDSA signature of the archive matches `SUPublicEDKey` of the installed app, or the update is Apple-code-signed to match the old app; it also rejects an update whose app code signature is corrupt, or one that is unsigned while the installed app is signed (ad-hoc counts as signed). With EdDSA in place the self-signed certificate is not needed for the check, but keep signing every release with the same certificate anyway: the next point depends on it.
- **Accessibility (TCC) survives updates only with the same certificate.** The permission is keyed to the designated requirement `identifier "dev.rwrotson.lexikon" and certificate leaf = H"<hash>"`. The other user does not need the certificate installed; only the maintainer's builds must keep using the same one. An ad-hoc or differently signed update makes the permission silently stop applying until it is removed and re-added in System Settings → Privacy & Security → Accessibility. Automation (Apple Events) grants are tied to the code requirement as well.
- **Backup the certificate.** `make signing-identity` creates it in the login Keychain only; export it (Keychain Access → Export, .p12) and keep it safe. A new certificate means a new leaf hash: users re-grant Accessibility once, and Gatekeeper's one-time allow is per binary, so it is asked again only for fresh downloads.

**Proper distribution** needs the Apple Developer Program (paid): a `Developer ID Application` certificate; signing with the hardened runtime (`codesign --options runtime`, already applied to Sparkle's nested code by `make bundle`, to be added for the app itself) and an entitlements file for the app (`com.apple.security.automation.apple-events` for the browser URL reads; verify whether anything else is needed, such as `disable-library-validation` if a differently signed Sparkle is loaded); `xcrun notarytool submit Lexikon-<version>.zip --keychain-profile <profile> --wait`; `xcrun stapler staple Lexikon.app` and re-zip the stapled app. Then Gatekeeper opens the app without prompts. Switching from the self-signed certificate to Developer ID: the EdDSA key stays the same, so Sparkle accepts the first Developer ID build through the EdDSA check (it only needs one of the two checks to pass, see `SUUpdateValidator` in Sparkle), but the designated requirement changes, so users must re-grant Accessibility and Automation once. The Developer ID fallback in Sparkle (matching Team ID) only applies from the second Developer ID release on.
