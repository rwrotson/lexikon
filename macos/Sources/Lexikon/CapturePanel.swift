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
            contentRect: NSRect(x: 0, y: 0, width: 440, height: 320),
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
    }
}

@MainActor
final class CaptureViewModel: ObservableObject {
    @Published var text: String
    @Published var language: String
    @Published var translation = ""
    @Published var context: String
    @Published private(set) var isTranslating = false
    @Published private(set) var isSaving = false
    @Published private(set) var error: String?

    let sourceApp: String?
    let sourceURL: URL?
    let languages: [Language]
    private let model: AppModel
    private let close: () -> Void
    private var suggested = ""
    private var translationTask: Task<Void, Never>?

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

    func save() {
        let draft = WordDraft(
            text: text.trimmingCharacters(in: .whitespacesAndNewlines),
            language: language,
            translation: translation.trimmingCharacters(in: .whitespacesAndNewlines),
            context: context.isEmpty ? nil : context,
            sourceApp: sourceApp,
            sourceURL: sourceURL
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
            .onChange(of: viewModel.language) { viewModel.requestTranslation() }
            if let hint = viewModel.languageHint {
                Text(hint).font(.caption).foregroundStyle(.orange)
            }
            HStack {
                TextField("Translation", text: $viewModel.translation)
                if viewModel.isTranslating { ProgressView().controlSize(.small) }
            }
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
