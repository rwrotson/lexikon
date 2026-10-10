/// A running application as seen when a selection is captured.
public struct AppIdentity: Equatable, Sendable {
    public var processID: Int32
    public var name: String?

    public init(processID: Int32, name: String?) {
        self.processID = processID
        self.name = name
    }
}

public enum SourceAppResolver {
    /// The app a selection came from: the owner of the focused element, the frontmost app, or the menu bar owner.
    ///
    /// Lexikon itself is never the source. Once activated, as when a Services request arrives or its panel
    /// opens, it is reported as frontmost, while the menu bar stays with the previous app because Lexikon
    /// is an accessory app.
    public static func resolve(
        focused: AppIdentity?, frontmost: AppIdentity?, menuBarOwner: AppIdentity?, ownProcessID: Int32
    ) -> AppIdentity? {
        [focused, frontmost, menuBarOwner].compactMap { $0 }.first { $0.processID != ownProcessID }
    }
}
