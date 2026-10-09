import AppKit
import LexikonCore

/// Builds a `CapturedWord` from selected text for both the Services items and the hotkey.
@MainActor
enum SelectionCapture {
    /// Returns nil when the selection contains no word; a nil `language` is guessed from the text.
    static func capture(text selection: String, language: String?, config: AppConfig) -> CapturedWord? {
        let text = CapturedWord.normalize(selection)
        guard !text.isEmpty else { return nil }
        // Neither a service call nor the hotkey activates Lexikon, so the source app is still frontmost.
        let source = NSWorkspace.shared.frontmostApplication
        return CapturedWord(
            text: text,
            language: language ?? config.suggestedLanguage(for: text),
            context: AccessibilityContext.sentenceAroundSelection(),
            sourceApp: source?.localizedName,
            sourceURL: source.flatMap(BrowserURL.current(of:))
        )
    }

    /// Selection of the frontmost app via Accessibility, falling back to a simulated ⌘C.
    static func readSelection() async -> String? {
        if let text = AccessibilityContext.selectedText(), !text.isEmpty { return text }
        return await SelectionCopier.copySelection()
    }
}
