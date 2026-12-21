import AppKit
import LexikonCore

/// Config, API clients and recently saved words shared by the menu and the capture panel.
@MainActor
final class AppModel: ObservableObject {
    @Published private(set) var config = AppConfig.default
    @Published private(set) var recent: [SavedWord] = []
    @Published private(set) var lastError: String?

    let store = ConfigStore()
    let updater = UpdaterController()
    private(set) var client: any LexikonClient
    private(set) var translator: any TranslationProvider
    private(set) var dictionary: any DictionaryProvider
    private lazy var capture = CaptureController(model: self)

    init() {
        let clients = ClientFactory.make(config: .default, store: store)
        (client, translator, dictionary) = (clients.client, clients.translator, clients.dictionary)
    }

    func reload() {
        do {
            config = try store.load()
            let clients = ClientFactory.make(config: config, store: store)
            (client, translator, dictionary) = (clients.client, clients.translator, clients.dictionary)
            lastError = nil
        } catch {
            lastError = "Config: \(error.localizedDescription)"
        }
        Task { await refreshRecent() }
    }

    func refreshRecent() async {
        do {
            recent = try await client.recentWords(limit: 10)
        } catch {
            lastError = error.localizedDescription
        }
    }

    func openConfig() {
        _ = try? store.load()
        NSWorkspace.shared.open(store.configURL)
    }

    func didSave(_ word: SavedWord) {
        recent.insert(word, at: 0)
        recent = Array(recent.prefix(10))
    }

    /// Handles the global shortcut: reads the selection of the frontmost app and opens the panel.
    func captureSelection() {
        Task {
            guard AccessibilityContext.isTrusted else {
                AccessibilityContext.requestTrust()
                return
            }
            reload()
            guard
                let selection = await SelectionCapture.readSelection(),
                let captured = SelectionCapture.capture(text: selection, language: nil, config: config)
            else {
                NSSound.beep()
                return
            }
            present(captured)
        }
    }

    func reportHotKeyFailure(_ error: HotKeyError) {
        lastError = "⌥⌘L is used by another app (status \(error.status))."
    }

    func present(_ captured: CapturedWord) {
        capture.present(captured)
    }
}
