import AppKit
import LexikonCore

/// Handles the `Lex → <Language>` items that Info.plist registers in the Services menu.
@MainActor
final class ServiceProvider: NSObject {
    private let model: AppModel

    init(model: AppModel) {
        self.model = model
    }

    /// Receives the selection; `userData` is the language code from the item's `NSUserData`.
    @objc(addWord:userData:error:)
    func addWord(
        _ pasteboard: NSPasteboard,
        userData: String?,
        error: AutoreleasingUnsafeMutablePointer<NSString?>
    ) {
        guard let selection = pasteboard.string(forType: .string) else {
            error.pointee = "Lexikon received no text." as NSString
            return
        }
        let text = CapturedWord.normalize(selection)
        guard !text.isEmpty else {
            error.pointee = "The selection contains no word." as NSString
            return
        }

        // A menu bar app is not activated by a service call, so the source app is still frontmost.
        let source = NSWorkspace.shared.frontmostApplication
        model.reload()
        model.present(
            CapturedWord(
                text: text,
                language: userData ?? model.config.uniqueLanguages.first?.code ?? "en",
                context: AccessibilityContext.sentenceAroundSelection(),
                sourceApp: source?.localizedName,
                sourceURL: source.flatMap(BrowserURL.current(of:))
            )
        )
    }
}
