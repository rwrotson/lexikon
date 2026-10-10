import AppKit
import LexikonCore

/// Builds a `CapturedWord` from selected text for both the Services items and the hotkey.
@MainActor
enum SelectionCapture {
    /// Returns nil when the selection contains no word; a nil `language` is guessed from the text.
    static func capture(text selection: String, language: String?, config: AppConfig) -> CapturedWord? {
        let text = CapturedWord.normalize(selection)
        guard !text.isEmpty else { return nil }
        let source = sourceApplication()
        return CapturedWord(
            text: text,
            language: language ?? config.suggestedLanguage(for: text),
            context: source.flatMap { AccessibilityContext.sentence(around: selection, in: $0) },
            sourceApp: source?.localizedName,
            sourceURL: source.flatMap(BrowserURL.current(of:))
        )
    }

    /// App that owns the selection; see `SourceAppResolver` for the order of candidates.
    private static func sourceApplication() -> NSRunningApplication? {
        let workspace = NSWorkspace.shared
        let identity = { (app: NSRunningApplication) in
            AppIdentity(processID: app.processIdentifier, name: app.localizedName)
        }
        let resolved = SourceAppResolver.resolve(
            focused: AccessibilityContext.focusedProcessID().map { AppIdentity(processID: $0, name: nil) },
            frontmost: workspace.frontmostApplication.map(identity),
            menuBarOwner: workspace.menuBarOwningApplication.map(identity),
            ownProcessID: ProcessInfo.processInfo.processIdentifier
        )
        return resolved.flatMap { NSRunningApplication(processIdentifier: $0.processID) }
    }

    /// Selection of the frontmost app via Accessibility, falling back to a simulated ⌘C.
    static func readSelection() async -> String? {
        if let text = AccessibilityContext.selectedText(), !text.isEmpty { return text }
        return await SelectionCopier.copySelection()
    }
}
