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

.PHONY: build test bundle install run uninstall clean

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
	-pkill -x $(APP_NAME)
	mkdir -p $(INSTALL_DIR)
	rm -rf $(INSTALL_DIR)/$(APP_NAME).app
	cp -R $(APP) $(INSTALL_DIR)/
	$(LSREGISTER) -f $(INSTALL_DIR)/$(APP_NAME).app
	$(PBS) -flush
	$(PBS) -update
	open $(INSTALL_DIR)/$(APP_NAME).app

run: bundle
	-pkill -x $(APP_NAME)
	open $(APP)

uninstall:
	-pkill -x $(APP_NAME)
	rm -rf $(INSTALL_DIR)/$(APP_NAME).app
	$(PBS) -flush
	$(PBS) -update

clean:
	rm -rf .build
