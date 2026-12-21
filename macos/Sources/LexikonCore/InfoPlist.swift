import Foundation

/// Builds the app bundle's Info.plist, including one Services menu item per configured language.
///
/// macOS reads Services only from Info.plist, so the bundle must be rebuilt after the language list changes.
public enum InfoPlist {
    public static let bundleIdentifier = "dev.rwrotson.lexikon"
    public static let executableName = "Lexikon"
    public static let portName = "Lexikon"
    /// Objective-C selector prefix handled by the services provider (`addWord:userData:error:`).
    public static let serviceMessage = "addWord"

    /// Version and Sparkle settings baked into the bundle; the Makefile passes them from `VERSION` and the
    /// `sparkle-*.txt` files. Without a feed URL and public key the bundle has no Sparkle keys and the app
    /// does not start the updater.
    public struct Release: Equatable, Sendable {
        public var version: String
        public var feedURL: String?
        public var publicKey: String?

        public init(version: String = "0.0.0", feedURL: String? = nil, publicKey: String? = nil) {
            self.version = version
            self.feedURL = feedURL
            self.publicKey = publicKey
        }
    }

    public static func menuTitle(for language: Language) -> String {
        "Lex → \(language.name)"
    }

    public static func services(for languages: [Language]) -> [[String: Any]] {
        languages.map { language in
            [
                "NSMenuItem": ["default": menuTitle(for: language)],
                "NSMessage": serviceMessage,
                "NSPortName": portName,
                "NSSendTypes": ["public.utf8-plain-text", "NSStringPboardType"],
                "NSUserData": language.code,
                // An explicit context makes macOS enable the service without a trip to System Settings.
                "NSRequiredContext": [String: Any](),
            ]
        }
    }

    public static func dictionary(for config: AppConfig, release: Release = Release()) -> [String: Any] {
        var plist: [String: Any] = [
            "CFBundleDevelopmentRegion": "en",
            "CFBundleExecutable": executableName,
            "CFBundleIdentifier": bundleIdentifier,
            "CFBundleName": "Lexikon",
            "CFBundleDisplayName": "Lexikon",
            "CFBundlePackageType": "APPL",
            // Sparkle compares CFBundleVersion; it equals the short version, a dotted number it orders correctly.
            "CFBundleShortVersionString": release.version,
            "CFBundleVersion": release.version,
            "LSMinimumSystemVersion": "14.0",
            "LSUIElement": true,
            "NSPrincipalClass": "NSApplication",
            "NSAppleEventsUsageDescription":
                "Lexikon reads the current page URL from your browser to remember where a word came from.",
            "NSServices": services(for: config.uniqueLanguages),
        ]
        if let feedURL = release.feedURL, let publicKey = release.publicKey {
            plist["SUFeedURL"] = feedURL
            plist["SUPublicEDKey"] = publicKey
            plist["SUEnableAutomaticChecks"] = true
            plist["SUScheduledCheckInterval"] = 86400
        }
        return plist
    }

    public static func data(for config: AppConfig, release: Release = Release()) throws -> Data {
        try PropertyListSerialization.data(
            fromPropertyList: dictionary(for: config, release: release), format: .xml, options: 0)
    }
}
