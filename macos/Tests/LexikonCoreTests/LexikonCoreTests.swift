import Foundation
import Testing

@testable import LexikonCore

private func temporaryDirectory() -> URL {
    FileManager.default.temporaryDirectory.appending(path: "lexikon-tests-\(UUID().uuidString)")
}

@Suite struct ConfigTests {
    @Test func loadCreatesDefaultConfig() throws {
        let store = ConfigStore(directory: temporaryDirectory())
        let config = try store.load()
        #expect(config == .default)
        #expect(FileManager.default.fileExists(atPath: store.configURL.path(percentEncoded: false)))
    }

    @Test func missingKeysFallBackToDefaults() throws {
        let json = #"{"languages": [{"code": "es", "name": "Spanish"}], "useStubs": false}"#
        let config = try JSONDecoder().decode(AppConfig.self, from: Data(json.utf8))
        #expect(config.languages == [Language(code: "es", name: "Spanish")])
        #expect(config.useStubs == false)
        #expect(config.nativeLanguage == AppConfig.default.nativeLanguage)
    }

    @Test func suggestedLanguageDetectsConfiguredLanguage() {
        var config = AppConfig.default
        config.languages = [Language(code: "en", name: "English"), Language(code: "fr", name: "French")]
        #expect(config.suggestedLanguage(for: "Je ne sais pas ce que tu veux dire") == "fr")
    }

    @Test func suggestedLanguageFallsBackToFirstWhenUnsure() {
        #expect(AppConfig.default.suggestedLanguage(for: "42", minimumConfidence: 1.1) == "en")
    }

    @Test func suggestedLanguageWithoutLanguages() {
        var config = AppConfig.default
        config.languages = []
        #expect(config.suggestedLanguage(for: "Haus") == "en")
    }

    @Test func uniqueLanguagesDropRepeatedCodes() {
        var config = AppConfig.default
        config.languages = [Language(code: "en", name: "English"), Language(code: "en", name: "Again")]
        #expect(config.uniqueLanguages.map(\.name) == ["English"])
    }
}

@Suite struct InfoPlistTests {
    @Test func oneServicePerLanguage() throws {
        var config = AppConfig.default
        config.languages = [
            Language(code: "en", name: "English"),
            Language(code: "fr", name: "French"),
            Language(code: "de", name: "German"),
        ]
        let data = try InfoPlist.data(for: config)
        let plist = try #require(
            try PropertyListSerialization.propertyList(from: data, format: nil) as? [String: Any]
        )
        let services = try #require(plist["NSServices"] as? [[String: Any]])
        let titles = services.compactMap { ($0["NSMenuItem"] as? [String: String])?["default"] }
        #expect(titles == ["Lex → English", "Lex → French", "Lex → German"])
        #expect(services.map { $0["NSUserData"] as? String } == ["en", "fr", "de"])
        #expect(services.allSatisfy { $0["NSMessage"] as? String == InfoPlist.serviceMessage })
        #expect(plist["LSUIElement"] as? Bool == true)
        #expect(plist["CFBundleExecutable"] as? String == "Lexikon")
        #expect(plist["SUFeedURL"] == nil)
    }

    @Test func releaseSetsVersionAndSparkleKeys() throws {
        let release = InfoPlist.Release(
            version: "1.2.3", feedURL: "https://example.com/macos/appcast.xml", publicKey: "KEY=")
        let data = try InfoPlist.data(for: .default, release: release)
        let plist = try #require(
            try PropertyListSerialization.propertyList(from: data, format: nil) as? [String: Any]
        )
        #expect(plist["CFBundleShortVersionString"] as? String == "1.2.3")
        #expect(plist["CFBundleVersion"] as? String == "1.2.3")
        #expect(plist["SUFeedURL"] as? String == "https://example.com/macos/appcast.xml")
        #expect(plist["SUPublicEDKey"] as? String == "KEY=")
        #expect(plist["SUEnableAutomaticChecks"] as? Bool == true)
    }

    @Test func sparkleKeysNeedBothFeedAndKey() throws {
        let release = InfoPlist.Release(version: "1.0.0", feedURL: "https://example.com/a.xml", publicKey: nil)
        let plist = InfoPlist.dictionary(for: .default, release: release)
        #expect(plist["SUFeedURL"] == nil)
    }
}

@Suite struct TextTests {
    @Test(arguments: [
        ("  “Weltanschauung”, ", "Weltanschauung"),
        ("l'homme.", "l'homme"),
        ("take\n  off", "take off"),
    ])
    func normalizeTrimsPunctuationAndWhitespace(input: String, expected: String) {
        #expect(CapturedWord.normalize(input) == expected)
    }

    @Test func sentenceAroundSelection() {
        let text = "First sentence here. The quick fox jumps. Last one."
        let range = (text as NSString).range(of: "fox")
        #expect(SentenceExtractor.sentence(in: text, containing: range) == "The quick fox jumps.")
    }

    @Test func sentenceOutsideTextIsNil() {
        #expect(SentenceExtractor.sentence(in: "Short.", containing: NSRange(location: 50, length: 3)) == nil)
    }

    @Test func sentenceAtReportedOffset() {
        let paragraph = "The fox sleeps. Another fox runs away. "
        let offset = (paragraph as NSString).range(of: "fox", options: .backwards).location
        #expect(SentenceExtractor.sentence(in: paragraph, selection: "fox", offset: offset) == "Another fox runs away.")
    }

    @Test func sentenceFallsBackToFirstOccurrence() {
        let paragraph = "Zora Jones's first solo project ushers in a new era. It is loud."
        #expect(
            SentenceExtractor.sentence(in: paragraph, selection: "Ushers", offset: nil)
                == "Zora Jones's first solo project ushers in a new era."
        )
        #expect(SentenceExtractor.sentence(in: paragraph, selection: "loud", offset: 3) == "It is loud.")
    }

    @Test func selectionOutsideParagraphIsNil() {
        #expect(SentenceExtractor.sentence(in: "Nothing here.", selection: "fox", offset: 0) == nil)
        #expect(SentenceExtractor.sentence(in: "Nothing here.", selection: "", offset: nil) == nil)
    }

    @Test func detectsLanguageAmongConfigured() throws {
        let result = try #require(
            LanguageDetector.detect("Je ne sais pas ce que tu veux dire", among: ["en", "fr", "de"])
        )
        #expect(result.code == "fr")
    }
}

@Suite struct StubClientTests {
    @Test func savesAndListsMostRecentFirst() async throws {
        let client = StubLexikonClient(fileURL: temporaryDirectory().appending(path: "words.jsonl"))
        _ = try await client.save(WordDraft(text: "Haus", language: "de", translation: "дом"))
        let saved = try await client.save(
            WordDraft(
                text: "maison", language: "fr", translation: "дом",
                sourceApp: "Safari", sourceURL: URL(string: "https://example.com")
            )
        )
        let recent = try await client.recentWords(limit: 10)
        #expect(recent.map(\.text) == ["maison", "Haus"])
        #expect(recent.first == saved)
    }

    @Test func rejectsDuplicateInSameLanguage() async throws {
        let client = StubLexikonClient(fileURL: temporaryDirectory().appending(path: "words.jsonl"))
        _ = try await client.save(WordDraft(text: "Haus", language: "de", translation: "дом"))
        await #expect(throws: LexikonError.duplicate("haus")) {
            try await client.save(WordDraft(text: "haus", language: "de", translation: "дом"))
        }
        _ = try await client.save(WordDraft(text: "haus", language: "en", translation: "?"))
    }

    @Test func stubTranslationMarksLanguages() async throws {
        let translation = try await StubTranslationProvider(delay: .zero)
            .suggest(text: "Haus", from: "de", to: "ru", context: nil)
        #expect(translation == "«Haus» [de→ru]")
    }

    @Test func stubDictionaryMarksLanguage() async throws {
        let entry = try await StubDictionaryProvider(delay: .zero).lookup(text: "Haus", language: "de")
        #expect(entry?.lexemes.first?.senses.first?.definition == "«Haus» [de]")
    }

    @Test func stubKeepsEntryOfSavedWord() async throws {
        let client = StubLexikonClient(fileURL: temporaryDirectory().appending(path: "words.jsonl"))
        let entry = DictionaryEntry(headword: "Haus", lexemes: [Lexeme(partOfSpeech: "Noun", senses: [])])
        _ = try await client.save(WordDraft(text: "Haus", language: "de", translation: "дом", entry: entry))
        #expect(try await client.recentWords(limit: 1).first?.entry == entry)
    }
}

@Suite struct WireFormatTests {
    @Test func draftUsesSnakeCaseKeys() throws {
        let draft = WordDraft(
            text: "Haus", language: "de", translation: "дом",
            sourceApp: "Safari", sourceURL: URL(string: "https://example.com")
        )
        let object = try #require(
            try JSONSerialization.jsonObject(with: JSONEncoder().encode(draft)) as? [String: Any]
        )
        #expect(object["source_app"] as? String == "Safari")
        #expect(object["source_url"] as? String == "https://example.com")
    }

    @Test func entryDecodesFromBackendJSON() throws {
        let json = Data("""
        {"headword": "Häuser", "lemma": "Haus", "form_of": "plural of Haus",
         "lexemes": [{"part_of_speech": "Noun",
                      "senses": [{"definition": "house", "examples": ["Ein Haus."]}]}],
         "source_url": "https://en.wiktionary.org/wiki/Haus#German"}
        """.utf8)
        let entry = try JSONDecoder().decode(DictionaryEntry.self, from: json)
        #expect(entry.lemma == "Haus")
        #expect(entry.formOf == "plural of Haus")
        #expect(entry.lexemes == [Lexeme(partOfSpeech: "Noun", senses: [Sense(definition: "house", examples: ["Ein Haus."])])])
        #expect(entry.sourceURL == URL(string: "https://en.wiktionary.org/wiki/Haus#German"))
    }

    @Test func entrySynonymsDecodeAndDefaultToEmpty() throws {
        let withSynonyms = Data(#"{"headword": "Haus", "lexemes": [], "synonyms": ["Heim", "Zuhause"]}"#.utf8)
        let without = Data(#"{"headword": "Haus", "lexemes": []}"#.utf8)
        #expect(try JSONDecoder().decode(DictionaryEntry.self, from: withSynonyms).synonyms == ["Heim", "Zuhause"])
        #expect(try JSONDecoder().decode(DictionaryEntry.self, from: without).synonyms == [])
    }

    @Test func draftEncodesEntryWithSnakeCaseKeys() throws {
        let entry = DictionaryEntry(
            headword: "Häuser", lemma: "Haus", formOf: "plural of Haus",
            lexemes: [Lexeme(partOfSpeech: "Noun", senses: [Sense(definition: "house")])]
        )
        let draft = WordDraft(text: "Häuser", language: "de", translation: "дома", entry: entry)
        let object = try #require(
            try JSONSerialization.jsonObject(with: JSONEncoder().encode(draft)) as? [String: Any]
        )
        let encoded = try #require(object["entry"] as? [String: Any])
        #expect(encoded["form_of"] as? String == "plural of Haus")
        let lexeme = try #require((encoded["lexemes"] as? [[String: Any]])?.first)
        #expect(lexeme["part_of_speech"] as? String == "Noun")
    }

    @Test func draftPreservesDictionaryEnrichment() throws {
        let data = Data("""
        {"headword":"hot","lexemes":[{"part_of_speech":"Adj","senses":[
          {"definition":"high temperature","antonyms":["cold"],"labels":["figuratively"],
           "translated_examples":[{"text":"It is hot.","translation":"Жарко."}]}
        ]}],"antonyms":["cold"],"related":["heat"],"collocations":["hot water"],
        "derived":["hotness"],"pronunciations":[{"ipa":"hɒt","audio_url":"https://example.com/hot.ogg"}],
        "etymology":"Old English","grammar":{"forms":[{"form":"hotter","tags":["comparative"]}]},
        "examples":[{"text":"It is hot.","source":"Tatoeba"}],"frequency":{"source":"wordfreq","zipf":5.1},
        "sources":[{"name":"Wiktionary","license":"CC BY-SA 4.0"}],"monolingual_lexemes":[]}
        """.utf8)
        let entry = try JSONDecoder().decode(DictionaryEntry.self, from: data)
        let draft = WordDraft(text: "hot", language: "en", translation: "горячий", entry: entry)
        let encoder = JSONEncoder()
        encoder.keyEncodingStrategy = .convertToSnakeCase
        let object = try #require(
            try JSONSerialization.jsonObject(with: encoder.encode(draft)) as? [String: Any]
        )
        let encoded = try #require(object["entry"] as? [String: Any])
        let original = try #require(try JSONSerialization.jsonObject(with: data) as? [String: Any])

        func contains(_ expected: Any, in value: Any) -> Bool {
            if let expected = expected as? [String: Any], let value = value as? [String: Any] {
                return expected.allSatisfy { key, item in
                    value[key].map { contains(item, in: $0) } ?? false
                }
            }
            if let expected = expected as? [Any], let value = value as? [Any] {
                return expected.count == value.count && zip(expected, value).allSatisfy { contains($0, in: $1) }
            }
            return (expected as? NSObject) == (value as? NSObject)
        }

        #expect(contains(original, in: encoded))
    }

    @Test func savedWordWithoutEntryStillDecodes() throws {
        let json = Data("""
        {"id": "1", "text": "Haus", "language": "de", "translation": "дом",
         "created_at": "2026-01-01T12:04:05Z"}
        """.utf8)
        let decoder = JSONDecoder()
        decoder.dateDecodingStrategy = .iso8601
        #expect(try decoder.decode(SavedWord.self, from: json).entry == nil)
    }
}

@Suite struct SourceAppTests {
    private let own: Int32 = 100
    private let books = AppIdentity(processID: 200, name: "Books")
    private let chrome = AppIdentity(processID: 300, name: "Google Chrome")
    private var lexikon: AppIdentity { AppIdentity(processID: own, name: "Lexikon") }

    private func resolve(_ focused: AppIdentity?, _ frontmost: AppIdentity?, _ menuBar: AppIdentity?) -> AppIdentity? {
        SourceAppResolver.resolve(focused: focused, frontmost: frontmost, menuBarOwner: menuBar, ownProcessID: own)
    }

    @Test func focusedElementOwnerWins() {
        #expect(resolve(books, chrome, chrome) == books)
    }

    @Test func frontmostComesBeforeMenuBarOwner() {
        #expect(resolve(nil, chrome, books) == chrome)
    }

    @Test func menuBarOwnerCoversActivatedLexikon() {
        #expect(resolve(nil, lexikon, chrome) == chrome)
    }

    @Test func lexikonIsNeverTheSource() {
        #expect(resolve(lexikon, lexikon, lexikon) == nil)
        #expect(resolve(nil, nil, nil) == nil)
    }
}

private final class StubURLProtocol: URLProtocol, @unchecked Sendable {
    nonisolated(unsafe) static var handler: (@Sendable (URLRequest) -> (Int, Data))?

    override class func canInit(with request: URLRequest) -> Bool { true }
    override class func canonicalRequest(for request: URLRequest) -> URLRequest { request }

    override func startLoading() {
        let (status, data) = Self.handler?(request) ?? (500, Data())
        let response = HTTPURLResponse(url: request.url!, statusCode: status, httpVersion: nil, headerFields: nil)!
        client?.urlProtocol(self, didReceive: response, cacheStoragePolicy: .notAllowed)
        client?.urlProtocol(self, didLoad: data)
        client?.urlProtocolDidFinishLoading(self)
    }

    override func stopLoading() {}
}

@Suite(.serialized) struct ClientVersionTests {
    private func client(version: String?) -> HTTPLexikonClient {
        let configuration = URLSessionConfiguration.ephemeral
        configuration.protocolClasses = [StubURLProtocol.self]
        return HTTPLexikonClient(
            baseURL: URL(string: "http://localhost")!, token: "t",
            session: URLSession(configuration: configuration), clientVersion: version
        )
    }

    @Test func sendsVersionHeaderOnEveryRequest() async throws {
        let seen = LockedBox<[String?]>([])
        StubURLProtocol.handler = { request in
            seen.update { $0.append(request.value(forHTTPHeaderField: "X-Lexikon-Client")) }
            let isSuggest = request.url?.path.hasSuffix("suggest") == true
            return (200, Data((isSuggest ? #"{"translation":"x"}"# : "[]").utf8))
        }
        let http = client(version: "1.2.0")
        _ = try await http.recentWords(limit: 1) as [SavedWord]
        _ = try await http.suggest(text: "a", from: "en", to: "ru", context: nil)
        #expect(seen.value == ["1.2.0", "1.2.0"])
    }

    @Test func omitsHeaderWithoutVersion() async throws {
        let seen = LockedBox<[String?]>([])
        StubURLProtocol.handler = { request in
            seen.update { $0.append(request.value(forHTTPHeaderField: "X-Lexikon-Client")) }
            return (200, Data("[]".utf8))
        }
        _ = try await client(version: nil).recentWords(limit: 1)
        #expect(seen.value == [nil])
    }

    @Test func parsesUpgradeRequired() async {
        StubURLProtocol.handler = { _ in
            let body = #"{"title":"Upgrade Required","status":426,"detail":"Lexikon for macOS 1.2.0 is outdated. Update to 1.3.0 or later.","min_version":"1.3.0"}"#
            return (426, Data(body.utf8))
        }
        await #expect(
            throws: LexikonError.upgradeRequired(
                message: "Lexikon for macOS 1.2.0 is outdated. Update to 1.3.0 or later.", minVersion: "1.3.0"
            )
        ) {
            try await client(version: "1.2.0").recentWords(limit: 1)
        }
    }

    @Test func upgradeRequiredWithoutBodyHasFallbackMessage() async {
        StubURLProtocol.handler = { _ in (426, Data()) }
        await #expect(throws: LexikonError.upgradeRequired(message: "This version of Lexikon is outdated. Please update.", minVersion: nil)) {
            try await client(version: "1.2.0").recentWords(limit: 1)
        }
    }

    @Test func updateURLFallsBackToReleasesPage() {
        var config = AppConfig.default
        #expect(config.resolvedUpdateURL == AppConfig.releasesURL)
        config.updateURL = URL(string: "https://example.com/get")
        #expect(config.resolvedUpdateURL.absoluteString == "https://example.com/get")
    }
}

private final class LockedBox<Value>: @unchecked Sendable {
    private let lock = NSLock()
    private var stored: Value

    init(_ value: Value) { stored = value }

    var value: Value { lock.withLock { stored } }

    func update(_ change: (inout Value) -> Void) { lock.withLock { change(&stored) } }
}
