import Foundation

/// One meaning of a word with usage examples.
public struct Sense: Codable, Equatable, Sendable {
    public var definition: String
    public var examples: [String]

    public init(definition: String, examples: [String] = []) {
        self.definition = definition
        self.examples = examples
    }
}

/// Meanings of a word as one part of speech.
public struct Lexeme: Codable, Equatable, Sendable {
    public var partOfSpeech: String
    public var senses: [Sense]

    enum CodingKeys: String, CodingKey {
        case senses
        case partOfSpeech = "part_of_speech"
    }

    public init(partOfSpeech: String, senses: [Sense]) {
        self.partOfSpeech = partOfSpeech
        self.senses = senses
    }
}

/// Dictionary form, parts of speech, meanings and synonyms of a word; for an inflected form it describes the lemma.
public struct DictionaryEntry: Codable, Equatable, Sendable {
    public var headword: String
    public var lemma: String?
    public var formOf: String?
    public var lexemes: [Lexeme]
    public var sourceURL: URL?
    public var synonyms: [String]

    enum CodingKeys: String, CodingKey {
        case headword, lemma, lexemes, synonyms
        case formOf = "form_of"
        case sourceURL = "source_url"
    }

    public init(
        headword: String,
        lemma: String? = nil,
        formOf: String? = nil,
        lexemes: [Lexeme],
        sourceURL: URL? = nil,
        synonyms: [String] = []
    ) {
        self.headword = headword
        self.lemma = lemma
        self.formOf = formOf
        self.lexemes = lexemes
        self.sourceURL = sourceURL
        self.synonyms = synonyms
    }

    /// Entries saved before synonyms existed have no `synonyms` key.
    public init(from decoder: any Decoder) throws {
        let container = try decoder.container(keyedBy: CodingKeys.self)
        headword = try container.decode(String.self, forKey: .headword)
        lemma = try container.decodeIfPresent(String.self, forKey: .lemma)
        formOf = try container.decodeIfPresent(String.self, forKey: .formOf)
        lexemes = try container.decode([Lexeme].self, forKey: .lexemes)
        sourceURL = try container.decodeIfPresent(URL.self, forKey: .sourceURL)
        synonyms = try container.decodeIfPresent([String].self, forKey: .synonyms) ?? []
    }
}

/// Looks up a captured word in a dictionary.
public protocol DictionaryProvider: Sendable {
    /// The entry for the word, or nil when the dictionary has none.
    func lookup(text: String, language: String) async throws -> DictionaryEntry?
}

/// Returns a marked placeholder entry instead of a real one.
public struct StubDictionaryProvider: DictionaryProvider {
    public var delay: Duration

    public init(delay: Duration = .milliseconds(300)) {
        self.delay = delay
    }

    public func lookup(text: String, language: String) async throws -> DictionaryEntry? {
        try await Task.sleep(for: delay)
        let sense = Sense(definition: "«\(text)» [\(language)]", examples: ["An example with «\(text)»."])
        return DictionaryEntry(
            headword: text,
            lexemes: [Lexeme(partOfSpeech: "Stub", senses: [sense])],
            synonyms: ["«\(text)» synonym 1", "«\(text)» synonym 2"]
        )
    }
}
