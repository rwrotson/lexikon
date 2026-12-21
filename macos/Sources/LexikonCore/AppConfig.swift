import Foundation

/// A foreign language the user collects words in.
public struct Language: Codable, Hashable, Sendable, Identifiable {
    public var code: String
    public var name: String

    public var id: String { code }

    public init(code: String, name: String) {
        self.code = code
        self.name = name
    }
}

/// User settings stored as JSON in the application support directory.
public struct AppConfig: Codable, Equatable, Sendable {
    public var apiBaseURL: URL
    public var apiToken: String?
    public var webURL: URL
    public var nativeLanguage: String
    public var languages: [Language]
    public var useStubs: Bool
    /// Where the "Update" button leads when the server requires a newer app; `releasesURL` when unset.
    public var updateURL: URL?

    /// Release page opened when the server demands a newer app and no `updateURL` is configured.
    public static let releasesURL = URL(string: "https://github.com/rwrotson/lexikon/releases/tag/macos")!

    public static let `default` = AppConfig(
        apiBaseURL: URL(string: "http://127.0.0.1:8000")!,
        apiToken: nil,
        webURL: URL(string: "http://127.0.0.1:5173")!,
        nativeLanguage: "ru",
        languages: [Language(code: "en", name: "English")],
        useStubs: true
    )

    public init(
        apiBaseURL: URL,
        apiToken: String?,
        webURL: URL,
        nativeLanguage: String,
        languages: [Language],
        useStubs: Bool,
        updateURL: URL? = nil
    ) {
        self.apiBaseURL = apiBaseURL
        self.apiToken = apiToken
        self.webURL = webURL
        self.nativeLanguage = nativeLanguage
        self.languages = languages
        self.useStubs = useStubs
        self.updateURL = updateURL
    }

    // Missing keys fall back to defaults so older config files keep working.
    public init(from decoder: any Decoder) throws {
        let container = try decoder.container(keyedBy: CodingKeys.self)
        let fallback = AppConfig.default
        apiBaseURL = try container.decodeIfPresent(URL.self, forKey: .apiBaseURL) ?? fallback.apiBaseURL
        apiToken = try container.decodeIfPresent(String.self, forKey: .apiToken)
        webURL = try container.decodeIfPresent(URL.self, forKey: .webURL) ?? fallback.webURL
        nativeLanguage =
            try container.decodeIfPresent(String.self, forKey: .nativeLanguage) ?? fallback.nativeLanguage
        languages = try container.decodeIfPresent([Language].self, forKey: .languages) ?? fallback.languages
        useStubs = try container.decodeIfPresent(Bool.self, forKey: .useStubs) ?? fallback.useStubs
        updateURL = try container.decodeIfPresent(URL.self, forKey: .updateURL)
    }

    /// Destination of the update button.
    public var resolvedUpdateURL: URL { updateURL ?? Self.releasesURL }

    /// Configured languages without repeated codes, in file order.
    public var uniqueLanguages: [Language] {
        var seen = Set<String>()
        return languages.filter { seen.insert($0.code).inserted }
    }

    /// Configured language that `text` most likely belongs to, or the first configured one when unsure.
    public func suggestedLanguage(for text: String, minimumConfidence: Double = 0.5) -> String {
        let codes = uniqueLanguages.map(\.code)
        guard let first = codes.first else { return "en" }
        if let detected = LanguageDetector.detect(text, among: codes), detected.confidence >= minimumConfidence {
            return detected.code
        }
        return first
    }

    /// Display name for a language code, or the code itself when it is not configured.
    public func languageName(for code: String) -> String {
        languages.first { $0.code == code }?.name ?? code
    }
}

/// Reads and creates the config file and other per-user files.
public struct ConfigStore: Sendable {
    public let directory: URL

    public static let defaultDirectory = FileManager.default
        .urls(for: .applicationSupportDirectory, in: .userDomainMask)[0]
        .appending(path: "Lexikon", directoryHint: .isDirectory)

    public init(directory: URL = ConfigStore.defaultDirectory) {
        self.directory = directory
    }

    public var configURL: URL { directory.appending(path: "config.json") }
    public var stubWordsURL: URL { directory.appending(path: "stub-words.jsonl") }

    /// Loads the config, writing the default one first when the file does not exist.
    public func load() throws -> AppConfig {
        let fileManager = FileManager.default
        if !fileManager.fileExists(atPath: configURL.path(percentEncoded: false)) {
            try save(.default)
            return .default
        }
        return try JSONDecoder().decode(AppConfig.self, from: Data(contentsOf: configURL))
    }

    public func save(_ config: AppConfig) throws {
        try FileManager.default.createDirectory(at: directory, withIntermediateDirectories: true)
        let encoder = JSONEncoder()
        encoder.outputFormatting = [.prettyPrinted, .sortedKeys, .withoutEscapingSlashes]
        try encoder.encode(config).write(to: configURL, options: .atomic)
    }
}
