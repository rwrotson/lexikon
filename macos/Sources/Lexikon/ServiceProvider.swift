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
        model.reload()
        guard let captured = SelectionCapture.capture(text: selection, language: userData, config: model.config) else {
            error.pointee = "The selection contains no word." as NSString
            return
        }
        model.present(captured)
    }
}
