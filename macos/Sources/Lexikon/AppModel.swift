import AppKit
import LexikonCore

/// Config, API clients and recently saved words shared by the menu and the capture panel.
@MainActor
final class AppModel: ObservableObject {
    @Published private(set) var config = AppConfig.default
    @Published private(set) var recent: [SavedWord] = []
    @Published private(set) var lastError: String?

    let store = ConfigStore()
    private(set) var client: any LexikonClient
    private(set) var translator: any TranslationProvider
    private lazy var capture = CaptureController(model: self)

    init() {
        (client, translator) = ClientFactory.make(config: .default, store: store)
    }

    func reload() {
        do {
            config = try store.load()
            (client, translator) = ClientFactory.make(config: config, store: store)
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

    func present(_ captured: CapturedWord) {
        capture.present(captured)
    }
}
