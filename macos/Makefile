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

.PHONY: build test bundle install run uninstall clean stop context-menu context-menu-reset signing-identity

build:
	swift build -c release

test:
	swift test $(TEST_FLAGS) $(if $(FILTER),--filter $(FILTER))

# Info.plist, including the Services menu items, is generated from the user's config.json.
bundle: build
	rm -rf $(APP)
	mkdir -p $(APP)/Contents/MacOS
	cp "$$(swift build -c release --show-bin-path)/$(APP_NAME)" $(APP)/Contents/MacOS/
	$(APP)/Contents/MacOS/$(APP_NAME) --emit-info-plist > $(APP)/Contents/Info.plist
	@if security find-identity -p codesigning | grep -q '"$(SIGN_IDENTITY)"'; then \
		codesign --force --sign "$(SIGN_IDENTITY)" $(APP); \
	else \
		echo "Signing ad hoc; run 'make signing-identity' once to keep Accessibility across rebuilds."; \
		codesign --force --sign - $(APP); \
	fi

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
