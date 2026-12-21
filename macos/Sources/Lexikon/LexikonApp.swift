import AppKit
import Carbon.HIToolbox
import LexikonCore
import SwiftUI

@main
enum EntryPoint {
    @MainActor
    static func main() {
        let arguments = CommandLine.arguments
        if arguments.contains("--emit-info-plist") {
            emitInfoPlist()
        } else {
            LexikonApp.main()
        }
    }

    /// The value after `name` in the command line, nil when absent or empty.
    private static func option(_ name: String) -> String? {
        let arguments = CommandLine.arguments
        guard let index = arguments.firstIndex(of: name), index + 1 < arguments.count else { return nil }
        let value = arguments[index + 1].trimmingCharacters(in: .whitespacesAndNewlines)
        return value.isEmpty ? nil : value
    }

    /// Prints the bundle Info.plist built from the user's config; used by the Makefile.
    @MainActor
    private static func emitInfoPlist() {
        do {
            let config = try ConfigStore().load()
            let release = InfoPlist.Release(
                version: option("--version") ?? "0.0.0",
                feedURL: option("--feed-url"),
                publicKey: option("--public-key")
            )
            FileHandle.standardOutput.write(try InfoPlist.data(for: config, release: release))
        } catch {
            FileHandle.standardError.write(Data("Cannot build Info.plist: \(error)\n".utf8))
            exit(1)
        }
    }
}

struct LexikonApp: App {
    @NSApplicationDelegateAdaptor(AppDelegate.self) private var appDelegate

    var body: some Scene {
        MenuBarExtra("Lexikon", systemImage: "character.book.closed") {
            MenuContent(model: appDelegate.model)
        }
    }
}

@MainActor
final class AppDelegate: NSObject, NSApplicationDelegate {
    let model = AppModel()
    private var serviceProvider: ServiceProvider?
    private var hotKey: HotKey?
    private var activationObserver: NSObjectProtocol?

    func applicationDidFinishLaunching(_ notification: Notification) {
        enableWebAccessibility()
        let provider = ServiceProvider(model: model)
        serviceProvider = provider
        NSApp.servicesProvider = provider
        NSUpdateDynamicServices()
        model.reload()
        do {
            hotKey = try HotKey(keyCode: kVK_ANSI_L, modifiers: cmdKey | optionKey) { [model] in
                model.captureSelection()
            }
        } catch {
            model.reportHotKeyFailure(error)
        }
    }

    /// Lets browsers build page Accessibility before the first capture, so the sentence can be read.
    private func enableWebAccessibility() {
        NSWorkspace.shared.runningApplications.forEach(AccessibilityContext.enableWebAccessibility(for:))
        activationObserver = NSWorkspace.shared.notificationCenter.addObserver(
            forName: NSWorkspace.didActivateApplicationNotification, object: nil, queue: .main
        ) { notification in
            guard let app = notification.userInfo?[NSWorkspace.applicationUserInfoKey] as? NSRunningApplication
            else { return }
            MainActor.assumeIsolated { AccessibilityContext.enableWebAccessibility(for: app) }
        }
    }
}

struct MenuContent: View {
    @ObservedObject var model: AppModel

    var body: some View {
        if let error = model.lastError {
            Text("⚠︎ \(error)")
            Divider()
        }
        if model.recent.isEmpty {
            Text("No words yet")
        } else {
            Text("Recent words")
            ForEach(model.recent) { word in
                Text("\(word.text) — \(word.translation) (\(word.language))")
            }
        }
        Divider()
        Text("Add selection: ⌥⌘L")
        Button("Open Exercises") { NSWorkspace.shared.open(model.config.webURL) }
        Button("Edit Config…") { model.openConfig() }
        Button("Reload Config") { model.reload() }
        if model.updater.isConfigured {
            Button("Check for Updates…") { model.updater.checkForUpdates() }
                .disabled(!model.updater.canCheckForUpdates)
        }
        if !AccessibilityContext.isTrusted {
            Button("Allow Accessibility (needed for ⌥⌘L)…") { AccessibilityContext.requestTrust() }
        }
        Divider()
        Text(model.config.useStubs ? "Mode: stubs" : "API: \(model.config.apiBaseURL.absoluteString)")
        Button("Quit Lexikon") { NSApp.terminate(nil) }
            .keyboardShortcut("q")
    }
}
