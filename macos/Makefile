APP_NAME := Lexikon
APP := .build/$(APP_NAME).app
INSTALL_DIR := $(HOME)/Applications
# Command Line Tools ship Swift Testing outside the default search paths; Xcode does not need these flags.
CLT_DEV := /Library/Developer/CommandLineTools/Library/Developer
TEST_FLAGS := $(if $(wildcard $(CLT_DEV)/Frameworks/Testing.framework),\
	-Xswiftc -F -Xswiftc $(CLT_DEV)/Frameworks -Xlinker -F -Xlinker $(CLT_DEV)/Frameworks \
	-Xlinker -rpath -Xlinker $(CLT_DEV)/Frameworks -Xlinker -rpath -Xlinker $(CLT_DEV)/usr/lib)
PBS := /System/Library/CoreServices/pbs
# A stable identity keeps the Accessibility permission across rebuilds; ad-hoc signatures change every build.
SIGN_IDENTITY ?= Lexikon Local Signing
LSREGISTER := /System/Library/Frameworks/CoreServices.framework/Frameworks/LaunchServices.framework/Support/lsregister

# Single version source; also CFBundleVersion, which Sparkle compares (dotted numbers order correctly).
VERSION := $(shell cat VERSION)
# Sparkle needs both; without them the bundle has no updater and "Check for Updates…" is hidden.
# The public key is not secret and is committed; the private key lives only in the maintainer's Keychain.
FEED_URL ?= $(shell cat sparkle-feed-url.txt 2>/dev/null)
PUBLIC_KEY ?= $(shell cat sparkle-public-key.txt 2>/dev/null)
DOWNLOAD_URL_PREFIX ?= $(dir $(FEED_URL))
SPARKLE_BIN := .build/artifacts/sparkle/Sparkle/bin
DIST := dist
FRAMEWORK := $(APP)/Contents/Frameworks/Sparkle.framework

.PHONY: build test bundle install run uninstall clean stop context-menu context-menu-reset signing-identity release publish

build:
	swift build -c release

test:
	swift test $(TEST_FLAGS) $(if $(FILTER),--filter $(FILTER))

# Info.plist, including the Services menu items, is generated from the user's config.json.
bundle: build
	rm -rf $(APP)
	mkdir -p $(APP)/Contents/MacOS
	cp "$$(swift build -c release --show-bin-path)/$(APP_NAME)" $(APP)/Contents/MacOS/
	mkdir -p $(APP)/Contents/Frameworks
	ditto "$$(swift build -c release --show-bin-path)/Sparkle.framework" $(FRAMEWORK)
	@# The binary links Sparkle, so the framework must be in place before it can emit the Info.plist.
	$(APP)/Contents/MacOS/$(APP_NAME) --emit-info-plist --version "$(VERSION)" \
		--feed-url "$(FEED_URL)" --public-key "$(PUBLIC_KEY)" > $(APP)/Contents/Info.plist
	@# Inside out, with the same identity as the app: nested code first, then the framework, then the app.
	@id="-"; \
	if security find-identity -p codesigning | grep -q '"$(SIGN_IDENTITY)"'; then id="$(SIGN_IDENTITY)"; \
	else echo "Signing ad hoc; run 'make signing-identity' once to keep Accessibility across rebuilds."; fi; \
	set -e; v=$(FRAMEWORK)/Versions/B; \
	for nested in $$v/XPCServices/*.xpc $$v/Autoupdate $$v/Updater.app; do \
		if [ -e "$$nested" ]; then codesign --force --options runtime --sign "$$id" "$$nested"; fi; \
	done; \
	codesign --force --options runtime --sign "$$id" $(FRAMEWORK); \
	codesign --force --sign "$$id" $(APP)
	codesign --verify --deep --strict $(APP)

# Zip + appcast in dist/ (gitignored). Needs the real signing identity and the EdDSA key in the Keychain
# (see README). Put optional release notes in dist/Lexikon-<version>.html (or .md) before running.
release: bundle
	@security find-identity -p codesigning | grep -q '"$(SIGN_IDENTITY)"' || \
		{ echo "Release builds need the '$(SIGN_IDENTITY)' identity (make signing-identity)."; exit 1; }
	@test -n "$(FEED_URL)" -a -n "$(PUBLIC_KEY)" || \
		{ echo "Set sparkle-feed-url.txt and sparkle-public-key.txt (see README)."; exit 1; }
	mkdir -p $(DIST)
	ditto -c -k --sequesterRsrc --keepParent $(APP) $(DIST)/$(APP_NAME)-$(VERSION).zip
	-gh release download macos -p appcast.xml -D $(DIST) --clobber
	$(SPARKLE_BIN)/generate_appcast --download-url-prefix "$(DOWNLOAD_URL_PREFIX)" $(DIST)
	@echo "Next: make publish (uploads the archive, then appcast.xml, to the 'macos' GitHub release)."

# One GitHub release tagged `macos` holds every archive and appcast.xml; --latest=false keeps the repository's
# "Latest" release for the CalVer server releases. Archive first, appcast last, so the feed never points at a missing file.
publish:
	@test -f $(DIST)/$(APP_NAME)-$(VERSION).zip -a -f $(DIST)/appcast.xml || { echo "Run make release first."; exit 1; }
	gh release view macos >/dev/null 2>&1 || gh release create macos --title "Lexikon for macOS" \
		--notes "Lexikon macOS app archives and the Sparkle appcast. Updates are fetched by the app itself." \
		--latest=false --target main
	gh release upload macos $(DIST)/$(APP_NAME)-$(VERSION).zip --clobber
	gh release upload macos $(DIST)/appcast.xml --clobber

install: bundle
	$(MAKE) stop
	mkdir -p $(INSTALL_DIR)
	rm -rf $(INSTALL_DIR)/$(APP_NAME).app
	cp -R $(APP) $(INSTALL_DIR)/
	$(LSREGISTER) -f $(INSTALL_DIR)/$(APP_NAME).app
	$(PBS) -flush
	$(PBS) -update
	open $(INSTALL_DIR)/$(APP_NAME).app

run: bundle
	$(MAKE) stop
	open $(APP)

uninstall:
	$(MAKE) stop
	rm -rf $(INSTALL_DIR)/$(APP_NAME).app
	$(PBS) -flush
	$(PBS) -update

# Creates a self-signed code signing certificate in the login keychain. codesign does not need it to be
# trusted; TCC keys the permission to the certificate, which stays the same across builds.
signing-identity:
	@if security find-identity -p codesigning | grep -q '"$(SIGN_IDENTITY)"'; then \
		echo "'$(SIGN_IDENTITY)' already exists."; \
	else \
		dir=$$(mktemp -d) && \
		/usr/bin/openssl req -x509 -newkey rsa:2048 -nodes -days 3650 -subj "/CN=$(SIGN_IDENTITY)" \
			-keyout $$dir/key.pem -out $$dir/cert.pem \
			-addext "keyUsage=critical,digitalSignature" -addext "extendedKeyUsage=critical,codeSigning" && \
		/usr/bin/openssl pkcs12 -export -inkey $$dir/key.pem -in $$dir/cert.pem \
			-out $$dir/identity.p12 -passout pass:lexikon && \
		security import $$dir/identity.p12 -k login.keychain-db -P lexikon -T /usr/bin/codesign && \
		rm -rf $$dir && \
		echo "Created '$(SIGN_IDENTITY)'. Run 'make install', then enable Lexikon in Accessibility once more."; \
	fi

# Undocumented AppKit default: below this many services, context menus show them without a submenu.
context-menu:
	defaults write -g NSServicesMinimumItemCountForContextSubmenu -int 999
	@echo "Quit and reopen apps (⌘Q) to see Lex items at the top of the context menu."

context-menu-reset:
	-defaults delete -g NSServicesMinimumItemCountForContextSubmenu
	@echo "Quit and reopen apps (⌘Q) to apply."

# Waits for the old instance to exit; relaunching too early fails with LaunchServices error -600.
stop:
	-pkill -x $(APP_NAME)
	while pgrep -x $(APP_NAME) >/dev/null; do sleep 0.2; done

clean:
	rm -rf .build
