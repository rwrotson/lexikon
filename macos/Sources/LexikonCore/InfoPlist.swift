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
    public static let version = "0.1.0"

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

    public static func dictionary(for config: AppConfig) -> [String: Any] {
        [
            "CFBundleDevelopmentRegion": "en",
            "CFBundleExecutable": executableName,
            "CFBundleIdentifier": bundleIdentifier,
            "CFBundleName": "Lexikon",
            "CFBundleDisplayName": "Lexikon",
            "CFBundlePackageType": "APPL",
            "CFBundleShortVersionString": version,
            "CFBundleVersion": version,
            "LSMinimumSystemVersion": "14.0",
            "LSUIElement": true,
            "NSPrincipalClass": "NSApplication",
            "NSAppleEventsUsageDescription":
                "Lexikon reads the current page URL from your browser to remember where a word came from.",
            "NSServices": services(for: config.uniqueLanguages),
        ]
    }

    public static func data(for config: AppConfig) throws -> Data {
        try PropertyListSerialization.data(fromPropertyList: dictionary(for: config), format: .xml, options: 0)
    }
}
