import Foundation

/// One meaning of a word with usage examples.
public struct Sense: Codable, Equatable, Sendable {
    public var definition: String
    public var examples: [String]
    public var labels: [String]
    public var synonyms: [String]
    public var antonyms: [String]
    public var translatedExamples: [DictionaryExample]

    enum CodingKeys: String, CodingKey {
        case definition, examples, labels, synonyms, antonyms
        case translatedExamples = "translated_examples"
    }

    public init(definition: String, examples: [String] = []) {
        self.definition = definition
        self.examples = examples
        labels = []
        synonyms = []
        antonyms = []
        translatedExamples = []
    }

    public init(from decoder: any Decoder) throws {
        let container = try decoder.container(keyedBy: CodingKeys.self)
        definition = try container.decode(String.self, forKey: .definition)
        examples = try container.decodeIfPresent([String].self, forKey: .examples) ?? []
        labels = try container.decodeIfPresent([String].self, forKey: .labels) ?? []
        synonyms = try container.decodeIfPresent([String].self, forKey: .synonyms) ?? []
        antonyms = try container.decodeIfPresent([String].self, forKey: .antonyms) ?? []
        translatedExamples = try container.decodeIfPresent([DictionaryExample].self, forKey: .translatedExamples) ?? []
    }
}

/// A usage example with its available translation and attribution.
public struct DictionaryExample: Codable, Equatable, Sendable {
    public var text: String
    public var translation: String?
    public var source: String?
}

/// A transcription or recording and its regional label.
public struct DictionaryPronunciation: Codable, Equatable, Sendable {
    public var ipa: String?
    public var region: String?
    public var audioURL: URL?

    enum CodingKeys: String, CodingKey {
        case ipa, region
        case audioURL = "audio_url"
    }
}

/// Grammatical gender and a list of inflections.
public struct DictionaryGrammar: Codable, Equatable, Sendable {
    public var gender: String?
    public var forms: [Form]?

    /// One written form with its grammatical labels.
    public struct Form: Codable, Equatable, Sendable {
        public var form: String
        public var tags: [String]?
    }
}

/// Frequency supplied by a corpus.
public struct DictionaryFrequency: Codable, Equatable, Sendable {
    public var source: String
    public var band: String?
    public var zipf: Double?
}

/// Attribution for dictionary data.
public struct DictionarySource: Codable, Equatable, Sendable {
    public var name: String
    public var url: URL?
    public var license: String?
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
    public var antonyms: [String]
    public var derived: [String]
    public var related: [String]
    public var collocations: [String]
    public var pronunciations: [DictionaryPronunciation]
    public var etymology: String?
    public var grammar: DictionaryGrammar?
    public var examples: [DictionaryExample]
    public var frequency: DictionaryFrequency?
    public var sources: [DictionarySource]
    public var monolingualLexemes: [Lexeme]

    enum CodingKeys: String, CodingKey {
        case headword, lemma, lexemes, synonyms, antonyms, derived, related, collocations
        case pronunciations, etymology, grammar, examples, frequency, sources
        case monolingualLexemes = "monolingual_lexemes"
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
        antonyms = []
        derived = []
        related = []
        collocations = []
        pronunciations = []
        examples = []
        sources = []
        monolingualLexemes = []
    }

    /// Treats enrichment missing from older entries as empty.
    public init(from decoder: any Decoder) throws {
        let container = try decoder.container(keyedBy: CodingKeys.self)
        headword = try container.decode(String.self, forKey: .headword)
        lemma = try container.decodeIfPresent(String.self, forKey: .lemma)
        formOf = try container.decodeIfPresent(String.self, forKey: .formOf)
        lexemes = try container.decode([Lexeme].self, forKey: .lexemes)
        sourceURL = try container.decodeIfPresent(URL.self, forKey: .sourceURL)
        synonyms = try container.decodeIfPresent([String].self, forKey: .synonyms) ?? []
        antonyms = try container.decodeIfPresent([String].self, forKey: .antonyms) ?? []
        derived = try container.decodeIfPresent([String].self, forKey: .derived) ?? []
        related = try container.decodeIfPresent([String].self, forKey: .related) ?? []
        collocations = try container.decodeIfPresent([String].self, forKey: .collocations) ?? []
        pronunciations = try container.decodeIfPresent([DictionaryPronunciation].self, forKey: .pronunciations) ?? []
        etymology = try container.decodeIfPresent(String.self, forKey: .etymology)
        grammar = try container.decodeIfPresent(DictionaryGrammar.self, forKey: .grammar)
        examples = try container.decodeIfPresent([DictionaryExample].self, forKey: .examples) ?? []
        frequency = try container.decodeIfPresent(DictionaryFrequency.self, forKey: .frequency)
        sources = try container.decodeIfPresent([DictionarySource].self, forKey: .sources) ?? []
        monolingualLexemes = try container.decodeIfPresent([Lexeme].self, forKey: .monolingualLexemes) ?? []
    }
}

/// Looks up a captured word in a dictionary.
public protocol DictionaryProvider: Sendable {
    /// The entry for the word, or nil when the dictionary has none.
    func lookup(text: String, language: String, nativeLanguage: String?) async throws -> DictionaryEntry?
}

/// Returns a marked placeholder entry instead of a real one.
public struct StubDictionaryProvider: DictionaryProvider {
    public var delay: Duration

    public init(delay: Duration = .milliseconds(300)) {
        self.delay = delay
    }

    public func lookup(text: String, language: String, nativeLanguage: String? = nil) async throws -> DictionaryEntry? {
        try await Task.sleep(for: delay)
        let sense = Sense(definition: "«\(text)» [\(language)]", examples: ["An example with «\(text)»."])
        return DictionaryEntry(
            headword: text,
            lexemes: [Lexeme(partOfSpeech: "Stub", senses: [sense])],
            synonyms: ["«\(text)» synonym 1", "«\(text)» synonym 2"]
        )
    }
}
