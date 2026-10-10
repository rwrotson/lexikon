import Foundation
import NaturalLanguage

/// Selection and its surroundings captured from another application.
public struct CapturedWord: Equatable, Sendable {
    public var text: String
    public var language: String
    public var context: String?
    public var sourceApp: String?
    public var sourceURL: URL?

    public init(
        text: String,
        language: String,
        context: String? = nil,
        sourceApp: String? = nil,
        sourceURL: URL? = nil
    ) {
        self.text = text
        self.language = language
        self.context = context
        self.sourceApp = sourceApp
        self.sourceURL = sourceURL
    }

    /// Trims whitespace and surrounding punctuation such as quotes or a trailing period.
    public static func normalize(_ selection: String) -> String {
        let collapsed = selection.split(whereSeparator: \.isWhitespace).joined(separator: " ")
        return collapsed.trimmingCharacters(in: .punctuationCharacters.union(.symbols).union(.whitespaces))
    }
}

/// Word as sent to the API.
public struct WordDraft: Codable, Equatable, Sendable {
    public var text: String
    public var language: String
    public var translation: String
    public var context: String?
    public var sourceApp: String?
    public var sourceURL: URL?
    public var entry: DictionaryEntry?

    enum CodingKeys: String, CodingKey {
        case text, language, translation, context, entry
        case sourceApp = "source_app"
        case sourceURL = "source_url"
    }

    public init(
        text: String,
        language: String,
        translation: String,
        context: String? = nil,
        sourceApp: String? = nil,
        sourceURL: URL? = nil,
        entry: DictionaryEntry? = nil
    ) {
        self.text = text
        self.language = language
        self.translation = translation
        self.context = context
        self.sourceApp = sourceApp
        self.sourceURL = sourceURL
        self.entry = entry
    }
}

/// Word as stored by the API.
public struct SavedWord: Codable, Equatable, Sendable, Identifiable {
    public var id: String
    public var text: String
    public var language: String
    public var translation: String
    public var context: String?
    public var sourceApp: String?
    public var sourceURL: URL?
    public var entry: DictionaryEntry?
    public var createdAt: Date

    enum CodingKeys: String, CodingKey {
        case id, text, language, translation, context, entry
        case sourceApp = "source_app"
        case sourceURL = "source_url"
        case createdAt = "created_at"
    }

    public init(id: String, draft: WordDraft, createdAt: Date) {
        self.id = id
        text = draft.text
        language = draft.language
        translation = draft.translation
        context = draft.context
        sourceApp = draft.sourceApp
        sourceURL = draft.sourceURL
        entry = draft.entry
        self.createdAt = createdAt
    }
}

public enum SentenceExtractor {
    /// The sentence of `text` that contains `range`, or nil when the range lies outside the text.
    public static func sentence(in text: String, containing range: NSRange) -> String? {
        guard let target = Range(range, in: text) else { return nil }
        let tokenizer = NLTokenizer(unit: .sentence)
        tokenizer.string = text
        var result: String?
        tokenizer.enumerateTokens(in: text.startIndex..<text.endIndex) { sentence, _ in
            guard sentence.overlaps(target) || sentence.contains(target.lowerBound) else { return true }
            result = text[sentence].trimmingCharacters(in: .whitespacesAndNewlines)
            return false
        }
        return result
    }

    /// The sentence of `paragraph` that contains `selection`.
    ///
    /// `offset` is the selection's UTF-16 position as reported by Accessibility; it is used when the
    /// selection is found there, otherwise the first case-insensitive occurrence is used.
    public static func sentence(in paragraph: String, selection: String, offset: Int?) -> String? {
        let text = paragraph as NSString
        let length = (selection as NSString).length
        guard length > 0 else { return nil }
        if let offset, offset >= 0, offset + length <= text.length {
            let range = NSRange(location: offset, length: length)
            if text.substring(with: range) == selection {
                return sentence(in: paragraph, containing: range)
            }
        }
        let found = text.range(of: selection, options: .caseInsensitive)
        guard found.location != NSNotFound else { return nil }
        return sentence(in: paragraph, containing: found)
    }
}

public enum LanguageDetector {
    /// Most likely language of `text` among the given codes, with its probability.
    public static func detect(_ text: String, among codes: [String]) -> (code: String, confidence: Double)? {
        let recognizer = NLLanguageRecognizer()
        if !codes.isEmpty {
            recognizer.languageConstraints = codes.map(NLLanguage.init(rawValue:))
        }
        recognizer.processString(text)
        guard let best = recognizer.languageHypotheses(withMaximum: 1).first else { return nil }
        return (best.key.rawValue, best.value)
    }
}
