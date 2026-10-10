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
