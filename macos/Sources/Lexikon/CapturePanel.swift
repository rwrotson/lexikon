import AppKit
import LexikonCore
import SwiftUI

/// Owns the floating panel where a captured word is reviewed before saving.
@MainActor
final class CaptureController {
    private static let sizeKey = "CapturePanelSize"
    private static let defaultSize = NSSize(width: 520, height: 720)

    private unowned let model: AppModel
    private var panel: NSPanel?

    init(model: AppModel) {
        self.model = model
    }

    func present(_ captured: CapturedWord) {
        panel?.close()
        let viewModel = CaptureViewModel(captured: captured, model: model) { [weak self] in
            if let size = self?.panel?.frame.size {
                UserDefaults.standard.set(NSStringFromSize(size), forKey: Self.sizeKey)
            }
            self?.panel?.close()
            self?.panel = nil
        }
        let size = UserDefaults.standard.string(forKey: Self.sizeKey).map(NSSizeFromString) ?? Self.defaultSize
        let panel = NSPanel(
            contentRect: NSRect(origin: .zero, size: size),
            styleMask: [.titled, .closable, .resizable, .fullSizeContentView],
            backing: .buffered,
            defer: false
        )
        panel.title = "Add to Lexikon"
        // Stays above other apps' windows until closed, while they remain clickable.
        panel.level = .floating
        panel.hidesOnDeactivate = false  // NSPanel hides when Lexikon loses focus by default.
        panel.collectionBehavior = [.canJoinAllSpaces, .fullScreenAuxiliary]  // Also over full-screen apps such as Books.
        panel.isReleasedWhenClosed = false
        panel.minSize = NSSize(width: 440, height: 480)
        let hostingView = NSHostingView(rootView: CaptureView(viewModel: viewModel))
        hostingView.sizingOptions = []  // The user resizes the panel; SwiftUI does not dictate its size.
        panel.contentView = hostingView
        panel.setContentSize(size)
        panel.center()
        self.panel = panel
        NSApp.activate()
        panel.makeKeyAndOrderFront(nil)
        viewModel.requestTranslation()
        viewModel.requestEntry()
    }
}

@MainActor
final class CaptureViewModel: ObservableObject {
    @Published var text: String
    @Published var language: String
    @Published var translation = ""
    @Published var context: String
    @Published private(set) var isTranslating = false
    @Published private(set) var translationError: String?
    @Published private(set) var entry: DictionaryEntry?
    @Published private(set) var isLookingUp = false
    /// Why there is no entry; shown quietly because saving works without one.
    @Published private(set) var entryNote: String?
    @Published private(set) var entryFailed = false
    @Published private(set) var isSaving = false
    @Published private(set) var error: String?
    /// Set when the server rejected this app version (HTTP 426); the panel then offers an update.
    @Published private(set) var upgradeMessage: String?

    let sourceApp: String?
    let sourceURL: URL?
    let languages: [Language]
    private let model: AppModel
    private let close: () -> Void
    /// Starts the update flow: Sparkle's check when configured, otherwise the release page.
    var onUpdate: () -> Void
    private var suggested = ""
    private var translationTask: Task<Void, Never>?
    private var entryTask: Task<Void, Never>?
    private var editTask: Task<Void, Never>?
    private var wordEdited = false
    /// The lemma the panel put into the word field, so that change is not treated as an edit.
    private var appliedLemma: String?

    init(captured: CapturedWord, model: AppModel, close: @escaping () -> Void) {
        text = captured.text
        language = captured.language
        context = captured.context ?? ""
        sourceApp = captured.sourceApp
        sourceURL = captured.sourceURL
        self.model = model
        self.close = close
        onUpdate = { [model] in
            if model.updater.isConfigured {
                model.updater.checkForUpdates()
            } else {
                NSWorkspace.shared.open(model.config.resolvedUpdateURL)
            }
        }
        var languages = model.config.uniqueLanguages
        if !languages.contains(where: { $0.code == captured.language }) {
            languages.append(Language(code: captured.language, name: captured.language))
        }
        self.languages = languages
    }

    /// A hint when the text looks like another configured language.
    var languageHint: String? {
        let codes = languages.map(\.code)
        guard
            let detected = LanguageDetector.detect(text, among: codes),
            detected.code != language,
            detected.confidence > 0.7
        else { return nil }
        return "Looks like \(model.config.languageName(for: detected.code))"
    }

    /// Fetches a default translation unless the user has already typed their own.
    func requestTranslation() {
        guard translation.isEmpty || translation == suggested else { return }
        translationTask?.cancel()
        isTranslating = true
        translationError = nil
        let (text, language, context) = (text, language, context)
        let native = model.config.nativeLanguage
        let translator = model.translator
        translationTask = Task {
            defer { isTranslating = false }
            do {
                let result = try await translator.suggest(
                    text: text, from: language, to: native, context: context.isEmpty ? nil : context
                )
                guard !Task.isCancelled else { return }
                suggested = result
                translation = result
            } catch is CancellationError {
            } catch {
                guard !Task.isCancelled else { return }
                translationError = report(error)
            }
        }
    }

    /// Fetches the dictionary entry for the current word and language.
    func requestEntry() {
        entryTask?.cancel()
        entry = nil
        entryNote = nil
        entryFailed = false
        isLookingUp = true
        let (text, language) = (text.trimmingCharacters(in: .whitespacesAndNewlines), language)
        let dictionary = model.dictionary
        let nativeLanguage = model.config.nativeLanguage
        entryTask = Task {
            do {
                let result = try await dictionary.lookup(text: text, language: language, nativeLanguage: nativeLanguage)
                guard !Task.isCancelled else { return }
                entry = result
                entryNote = result == nil ? "No dictionary entry." : nil
                if let lemma = result?.lemma { applyLemma(lemma) }
            } catch is CancellationError {
                return
            } catch {
                guard !Task.isCancelled else { return }
                entryNote = report(error)
                entryFailed = true
            }
            isLookingUp = false
        }
    }

    /// Remembers an upgrade demand for the panel and returns the text to show for any error.
    private func report(_ error: any Error) -> String {
        if case let LexikonError.upgradeRequired(message, _) = error { upgradeMessage = message }
        return error.localizedDescription
    }

    /// Saves the dictionary form ("quotation" for "quotations") unless the user has edited the word.
    private func applyLemma(_ lemma: String) {
        guard !wordEdited, lemma != text else { return }
        appliedLemma = lemma
        text = lemma
        requestTranslation()
    }

    /// Refreshes the translation and the entry shortly after the user stops typing.
    func textChanged() {
        if let appliedLemma, text == appliedLemma {
            self.appliedLemma = nil
            return
        }
        appliedLemma = nil
        wordEdited = true
        editTask?.cancel()
        editTask = Task {
            try? await Task.sleep(for: .milliseconds(600))
            guard !Task.isCancelled, !text.trimmingCharacters(in: .whitespaces).isEmpty else { return }
            requestTranslation()
            requestEntry()
        }
    }

    func save() {
        let draft = WordDraft(
            text: text.trimmingCharacters(in: .whitespacesAndNewlines),
            language: language,
            translation: translation.trimmingCharacters(in: .whitespacesAndNewlines),
            context: context.isEmpty ? nil : context,
            sourceApp: sourceApp,
            sourceURL: sourceURL,
            entry: entry
        )
        isSaving = true
        error = nil
        let client = model.client
        Task {
            defer { isSaving = false }
            do {
                model.didSave(try await client.save(draft))
                close()
            } catch {
                self.error = report(error)
            }
        }
    }

    func cancel() {
        translationTask?.cancel()
        entryTask?.cancel()
        editTask?.cancel()
        close()
    }
}

struct CaptureView: View {
    @ObservedObject var viewModel: CaptureViewModel

    var body: some View {
        VStack(spacing: 0) {
            form
            Divider()
            // Outside the scrolling form, so the buttons stay visible with a long dictionary entry.
            HStack {
                Spacer()
                Button("Cancel", role: .cancel) { viewModel.cancel() }
                    .keyboardShortcut(.cancelAction)
                Button("Save") { viewModel.save() }
                    .keyboardShortcut(.defaultAction)
                    .disabled(viewModel.isSaving || viewModel.text.isEmpty || viewModel.translation.isEmpty)
            }
            .padding(12)
        }
        .frame(minWidth: 440, maxWidth: .infinity, minHeight: 480, maxHeight: .infinity)
    }

    private var form: some View {
        Form {
            TextField("Word", text: $viewModel.text)
                .onChange(of: viewModel.text) { viewModel.textChanged() }
            Picker("Language", selection: $viewModel.language) {
                ForEach(viewModel.languages) { Text($0.name).tag($0.code) }
            }
            .onChange(of: viewModel.language) {
                viewModel.requestTranslation()
                viewModel.requestEntry()
            }
            if let hint = viewModel.languageHint {
                Text(hint).font(.caption).foregroundStyle(.orange)
            }
            HStack {
                TextField("Translation", text: $viewModel.translation)
                if viewModel.isTranslating { ProgressView().controlSize(.small) }
            }
            if let error = viewModel.translationError {
                RetryNote(message: "Translation: \(error)") { viewModel.requestTranslation() }
            }
            DictionarySection(
                entry: viewModel.entry,
                isLookingUp: viewModel.isLookingUp,
                note: viewModel.entryNote,
                retry: viewModel.entryFailed ? { viewModel.requestEntry() } : nil
            )
            if let synonyms = viewModel.entry?.synonyms, !synonyms.isEmpty {
                Section("Synonyms") {
                    Text(synonyms.joined(separator: ", "))
                        .textSelection(.enabled)
                        .frame(maxWidth: .infinity, alignment: .leading)
                }
            }
            TextField("Context", text: $viewModel.context, axis: .vertical)
                .lineLimit(2...6)
            if let app = viewModel.sourceApp {
                LabeledContent("Source", value: viewModel.sourceURL?.absoluteString ?? app)
                    .lineLimit(1)
                    .truncationMode(.middle)
            }
            if let upgrade = viewModel.upgradeMessage {
                HStack {
                    Text(upgrade).foregroundStyle(.red)
                    Spacer()
                    Button("Update…") { viewModel.onUpdate() }
                }
            } else if let error = viewModel.error {
                Text(error).foregroundStyle(.red)
            }
        }
        .formStyle(.grouped)
    }
}

/// Dictionary form, parts of speech and meanings of the captured word.
struct DictionarySection: View {
    let entry: DictionaryEntry?
    let isLookingUp: Bool
    let note: String?
    let retry: (() -> Void)?

    var body: some View {
        Section("Dictionary") {
            if let entry {
                EntryView(entry: entry)
            } else if isLookingUp {
                ProgressView().controlSize(.small)
            } else if let note {
                if let retry {
                    RetryNote(message: "Dictionary: \(note)", retry: retry)
                } else {
                    Text(note).font(.caption).foregroundStyle(.secondary)
                }
            }
        }
    }
}

/// A failed request's message with a button to send it again.
private struct RetryNote: View {
    let message: String
    let retry: () -> Void

    var body: some View {
        HStack {
            Text(message).font(.caption).foregroundStyle(.secondary)
            Spacer()
            Button("Retry", action: retry).controlSize(.small)
        }
    }
}

private struct EntryView: View {
    private static let maxHeight: CGFloat = 320

    let entry: DictionaryEntry
    @State private var contentHeight: CGFloat = 0

    var body: some View {
        VStack(alignment: .leading, spacing: 6) {
            if let formOf = entry.formOf {
                Text(formOf).font(.callout).italic().foregroundStyle(.secondary)
            }
            ScrollView {
                VStack(alignment: .leading, spacing: 8) {
                    ForEach(Array(entry.lexemes.enumerated()), id: \.offset) { _, lexeme in
                        VStack(alignment: .leading, spacing: 4) {
                            Text(lexeme.partOfSpeech).font(.caption.weight(.semibold)).foregroundStyle(.secondary)
                            ForEach(Array(lexeme.senses.enumerated()), id: \.offset) { index, sense in
                                SenseView(number: index + 1, sense: sense)
                            }
                        }
                    }
                }
                .frame(maxWidth: .infinity, alignment: .leading)
                .textSelection(.enabled)
                .onGeometryChange(for: CGFloat.self) { $0.size.height } action: { contentHeight = $0 }
            }
            // A ScrollView has no height of its own; size it to the content up to the cap.
            .frame(height: min(contentHeight, Self.maxHeight))
            if let url = entry.sourceURL {
                Link("Wiktionary", destination: url).font(.caption)
            }
        }
    }
}

private struct SenseView: View {
    let number: Int
    let sense: Sense

    var body: some View {
        HStack(alignment: .firstTextBaseline, spacing: 4) {
            Text("\(number).").monospacedDigit().foregroundStyle(.secondary)
            VStack(alignment: .leading, spacing: 2) {
                Text(sense.definition)
                ForEach(sense.examples, id: \.self) { example in
                    Text(example).font(.caption).italic().foregroundStyle(.secondary)
                }
            }
        }
    }
}
