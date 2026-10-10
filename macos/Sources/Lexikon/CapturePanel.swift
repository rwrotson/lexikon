import AppKit
import LexikonCore
import SwiftUI

/// Owns the floating panel where a captured word is reviewed before saving.
@MainActor
final class CaptureController {
    private unowned let model: AppModel
    private var panel: NSPanel?

    init(model: AppModel) {
        self.model = model
    }

    func present(_ captured: CapturedWord) {
        panel?.close()
        let viewModel = CaptureViewModel(captured: captured, model: model) { [weak self] in
            self?.panel?.close()
            self?.panel = nil
        }
        let panel = NSPanel(
            contentRect: NSRect(x: 0, y: 0, width: 440, height: 520),
            styleMask: [.titled, .closable, .fullSizeContentView],
            backing: .buffered,
            defer: false
        )
        panel.title = "Add to Lexikon"
        // Stays above other apps' windows until closed, while they remain clickable.
        panel.level = .floating
        panel.hidesOnDeactivate = false  // NSPanel hides when Lexikon loses focus by default.
        panel.collectionBehavior = [.canJoinAllSpaces, .fullScreenAuxiliary]  // Also over full-screen apps such as Books.
        panel.isReleasedWhenClosed = false
        panel.contentView = NSHostingView(rootView: CaptureView(viewModel: viewModel))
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
    @Published private(set) var entry: DictionaryEntry?
    @Published private(set) var isLookingUp = false
    /// Why there is no entry; shown quietly because saving works without one.
    @Published private(set) var entryNote: String?
    @Published private(set) var isSaving = false
    @Published private(set) var error: String?

    let sourceApp: String?
    let sourceURL: URL?
    let languages: [Language]
    private let model: AppModel
    private let close: () -> Void
    private var suggested = ""
    private var translationTask: Task<Void, Never>?
    private var entryTask: Task<Void, Never>?

    init(captured: CapturedWord, model: AppModel, close: @escaping () -> Void) {
        text = captured.text
        language = captured.language
        context = captured.context ?? ""
        sourceApp = captured.sourceApp
        sourceURL = captured.sourceURL
        self.model = model
        self.close = close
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
                self.error = "Translation: \(error.localizedDescription)"
            }
        }
    }

    /// Fetches the dictionary entry for the current word and language.
    func requestEntry() {
        entryTask?.cancel()
        entry = nil
        entryNote = nil
        isLookingUp = true
        let (text, language) = (text.trimmingCharacters(in: .whitespacesAndNewlines), language)
        let dictionary = model.dictionary
        entryTask = Task {
            do {
                let result = try await dictionary.lookup(text: text, language: language)
                guard !Task.isCancelled else { return }
                entry = result
                entryNote = result == nil ? "No dictionary entry." : nil
            } catch is CancellationError {
                return
            } catch {
                guard !Task.isCancelled else { return }
                entryNote = "Dictionary: \(error.localizedDescription)"
            }
            isLookingUp = false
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
                self.error = error.localizedDescription
            }
        }
    }

    func cancel() {
        translationTask?.cancel()
        entryTask?.cancel()
        close()
    }
}

struct CaptureView: View {
    @ObservedObject var viewModel: CaptureViewModel

    var body: some View {
        Form {
            TextField("Word", text: $viewModel.text)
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
            DictionarySection(
                entry: viewModel.entry, isLookingUp: viewModel.isLookingUp, note: viewModel.entryNote
            )
            TextField("Context", text: $viewModel.context, axis: .vertical)
                .lineLimit(2...4)
            if let app = viewModel.sourceApp {
                LabeledContent("Source", value: viewModel.sourceURL?.absoluteString ?? app)
                    .lineLimit(1)
                    .truncationMode(.middle)
            }
            if let error = viewModel.error {
                Text(error).foregroundStyle(.red)
            }
            HStack {
                Spacer()
                Button("Cancel", role: .cancel) { viewModel.cancel() }
                    .keyboardShortcut(.cancelAction)
                Button("Save") { viewModel.save() }
                    .keyboardShortcut(.defaultAction)
                    .disabled(viewModel.isSaving || viewModel.text.isEmpty || viewModel.translation.isEmpty)
            }
        }
        .formStyle(.grouped)
        .frame(width: 440)
    }
}

/// Dictionary form, parts of speech and meanings of the captured word.
struct DictionarySection: View {
    let entry: DictionaryEntry?
    let isLookingUp: Bool
    let note: String?

    var body: some View {
        LabeledContent("Dictionary") {
            if let entry {
                EntryView(entry: entry)
            } else if isLookingUp {
                ProgressView().controlSize(.small)
            } else if let note {
                Text(note).font(.caption).foregroundStyle(.secondary)
            }
        }
    }
}

private struct EntryView: View {
    let entry: DictionaryEntry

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
            }
            .frame(maxHeight: 180)
            .fixedSize(horizontal: false, vertical: true)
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
