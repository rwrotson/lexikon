APP_NAME := Lexikon
APP := .build/$(APP_NAME).app
INSTALL_DIR := $(HOME)/Applications
# Command Line Tools ship Swift Testing outside the default search paths; Xcode does not need these flags.
CLT_DEV := /Library/Developer/CommandLineTools/Library/Developer
TEST_FLAGS := $(if $(wildcard $(CLT_DEV)/Frameworks/Testing.framework),\
	-Xswiftc -F -Xswiftc $(CLT_DEV)/Frameworks -Xlinker -F -Xlinker $(CLT_DEV)/Frameworks \
	-Xlinker -rpath -Xlinker $(CLT_DEV)/Frameworks -Xlinker -rpath -Xlinker $(CLT_DEV)/usr/lib)
PBS := /System/Library/CoreServices/pbs
LSREGISTER := /System/Library/Frameworks/CoreServices.framework/Frameworks/LaunchServices.framework/Support/lsregister

.PHONY: build test bundle install run uninstall clean stop context-menu context-menu-reset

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
	codesign --force --sign - $(APP)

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
