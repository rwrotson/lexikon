import Foundation

/// Suggests a default translation for a captured word.
public protocol TranslationProvider: Sendable {
    func suggest(text: String, from source: String, to target: String, context: String?) async throws -> String
}

/// Stores words in the user's dictionary.
public protocol LexikonClient: Sendable {
    func save(_ draft: WordDraft) async throws -> SavedWord
    func recentWords(limit: Int) async throws -> [SavedWord]
}

public enum LexikonError: LocalizedError, Equatable {
    case duplicate(String)
    case http(status: Int, detail: String?)
    case invalidResponse
    /// The server requires a newer app (HTTP 426); `message` is shown to the user.
    case upgradeRequired(message: String, minVersion: String?)

    public var errorDescription: String? {
        switch self {
        case let .duplicate(text): "“\(text)” is already in this dictionary."
        case let .http(status, detail): detail ?? "Server returned HTTP \(status)."
        case .invalidResponse: "Server returned an unexpected response."
        case let .upgradeRequired(message, _): message
        }
    }
}

/// Returns a marked placeholder instead of a real translation.
public struct StubTranslationProvider: TranslationProvider {
    public var delay: Duration

    public init(delay: Duration = .milliseconds(300)) {
        self.delay = delay
    }

    public func suggest(text: String, from source: String, to target: String, context: String?) async throws -> String {
        try await Task.sleep(for: delay)
        return "«\(text)» [\(source)→\(target)]"
    }
}

/// Appends words to a local JSON Lines file instead of calling the API.
public actor StubLexikonClient: LexikonClient {
    private let fileURL: URL

    public init(fileURL: URL) {
        self.fileURL = fileURL
    }

    public func save(_ draft: WordDraft) async throws -> SavedWord {
        let existing = try readAll()
        if existing.contains(where: { $0.language == draft.language && $0.text.lowercased() == draft.text.lowercased() }) {
            throw LexikonError.duplicate(draft.text)
        }
        // Whole seconds, so the returned word equals the ISO 8601 copy read back later.
        let createdAt = Date(timeIntervalSince1970: Date.now.timeIntervalSince1970.rounded(.down))
        let word = SavedWord(id: UUID().uuidString, draft: draft, createdAt: createdAt)
        var line = try Self.encoder().encode(word)
        line.append(0x0A)
        try FileManager.default.createDirectory(
            at: fileURL.deletingLastPathComponent(), withIntermediateDirectories: true
        )
        if FileManager.default.fileExists(atPath: fileURL.path(percentEncoded: false)) {
            let handle = try FileHandle(forWritingTo: fileURL)
            defer { try? handle.close() }
            try handle.seekToEnd()
            try handle.write(contentsOf: line)
        } else {
            try line.write(to: fileURL)
        }
        return word
    }

    public func recentWords(limit: Int) async throws -> [SavedWord] {
        Array(try readAll().suffix(limit).reversed())
    }

    private func readAll() throws -> [SavedWord] {
        guard let data = try? Data(contentsOf: fileURL) else { return [] }
        let decoder = Self.decoder()
        return try data.split(separator: 0x0A).map { try decoder.decode(SavedWord.self, from: Data($0)) }
    }

    private static func encoder() -> JSONEncoder {
        let encoder = JSONEncoder()
        encoder.dateEncodingStrategy = .iso8601
        encoder.outputFormatting = [.sortedKeys, .withoutEscapingSlashes]
        return encoder
    }

    private static func decoder() -> JSONDecoder {
        let decoder = JSONDecoder()
        decoder.dateDecodingStrategy = .iso8601
        return decoder
    }
}

/// Talks to the Lexikon backend; see docs/architecture.md for the API contract.
public struct HTTPLexikonClient: LexikonClient, TranslationProvider, DictionaryProvider {
    public let baseURL: URL
    public let token: String?
    public let session: URLSession
    /// Sent as `X-Lexikon-Client`; the header is omitted when nil (unbundled builds).
    public let clientVersion: String?

    public static let clientVersionHeader = "X-Lexikon-Client"

    /// `CFBundleShortVersionString` of the running app.
    public static var bundleVersion: String? {
        Bundle.main.infoDictionary?["CFBundleShortVersionString"] as? String
    }

    public init(
        baseURL: URL, token: String?, session: URLSession = .shared,
        clientVersion: String? = HTTPLexikonClient.bundleVersion
    ) {
        self.baseURL = baseURL
        self.token = token
        self.session = session
        self.clientVersion = clientVersion
    }

    public func save(_ draft: WordDraft) async throws -> SavedWord {
        do {
            return try await send("api/v1/words", method: "POST", body: draft)
        } catch LexikonError.http(status: 409, _) {
            throw LexikonError.duplicate(draft.text)
        }
    }

    public func recentWords(limit: Int) async throws -> [SavedWord] {
        try await send("api/v1/words", query: [URLQueryItem(name: "limit", value: String(limit))])
    }

    public func suggest(text: String, from source: String, to target: String, context: String?) async throws -> String {
        let request = SuggestRequest(text: text, sourceLanguage: source, targetLanguage: target, context: context)
        let response: SuggestResponse = try await send("api/v1/translations/suggest", method: "POST", body: request)
        return response.translation
    }

    public func lookup(text: String, language: String, nativeLanguage: String? = nil) async throws -> DictionaryEntry? {
        do {
            return try await send(
                "api/v1/dictionary/lookup", method: "POST",
                body: LookupRequest(text: text, language: language, nativeLanguage: nativeLanguage)
            )
        } catch LexikonError.http(status: 404, _) {
            return nil
        }
    }

    private struct LookupRequest: Encodable {
        let text: String
        let language: String
        let nativeLanguage: String?
    }

    // Encoded with snake_case keys by `send`.
    private struct SuggestRequest: Encodable {
        let text: String
        let sourceLanguage: String
        let targetLanguage: String
        let context: String?
    }

    private struct SuggestResponse: Decodable {
        let translation: String
    }

    private struct Problem: Decodable {
        let detail: String?
        let minVersion: String?

        enum CodingKeys: String, CodingKey {
            case detail
            case minVersion = "min_version"
        }
    }

    private struct Empty: Encodable {}

    private func send<Response: Decodable>(
        _ path: String, method: String = "GET", query: [URLQueryItem] = []
    ) async throws -> Response {
        try await send(path, method: method, query: query, body: Empty?.none)
    }

    private func send<Body: Encodable, Response: Decodable>(
        _ path: String, method: String, query: [URLQueryItem] = [], body: Body?
    ) async throws -> Response {
        var url = baseURL.appending(path: path)
        if !query.isEmpty { url.append(queryItems: query) }
        var request = URLRequest(url: url)
        request.httpMethod = method
        request.setValue("application/json", forHTTPHeaderField: "Accept")
        if let clientVersion { request.setValue(clientVersion, forHTTPHeaderField: Self.clientVersionHeader) }
        if let token { request.setValue("Bearer \(token)", forHTTPHeaderField: "Authorization") }
        if let body {
            let encoder = JSONEncoder()
            encoder.keyEncodingStrategy = .convertToSnakeCase
            request.httpBody = try encoder.encode(body)
            request.setValue("application/json", forHTTPHeaderField: "Content-Type")
        }

        let (data, response) = try await session.data(for: request)
        guard let http = response as? HTTPURLResponse else { throw LexikonError.invalidResponse }
        guard (200..<300).contains(http.statusCode) else {
            let problem = try? JSONDecoder().decode(Problem.self, from: data)
            let detail = problem?.detail
            if http.statusCode == 426 {
                throw LexikonError.upgradeRequired(
                    message: detail ?? "This version of Lexikon is outdated. Please update.",
                    minVersion: problem?.minVersion
                )
            }
            throw LexikonError.http(status: http.statusCode, detail: detail)
        }
        let decoder = JSONDecoder()
        decoder.dateDecodingStrategy = .iso8601
        do {
            return try decoder.decode(Response.self, from: data)
        } catch {
            throw LexikonError.invalidResponse
        }
    }
}

/// Word storage, translation and dictionary used by the app.
public struct Clients: Sendable {
    public var client: any LexikonClient
    public var translator: any TranslationProvider
    public var dictionary: any DictionaryProvider
}

public enum ClientFactory {
    /// Stub or HTTP implementations depending on `config.useStubs`.
    public static func make(config: AppConfig, store: ConfigStore) -> Clients {
        if config.useStubs {
            return Clients(
                client: StubLexikonClient(fileURL: store.stubWordsURL),
                translator: StubTranslationProvider(),
                dictionary: StubDictionaryProvider()
            )
        }
        let http = HTTPLexikonClient(baseURL: config.apiBaseURL, token: config.apiToken)
        return Clients(client: http, translator: http, dictionary: http)
    }
}
