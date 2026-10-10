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
    /// The app a selection came from: the owner of the focused element, then the frontmost app.
    ///
    /// Lexikon itself is never the source. It can still be reported as frontmost after its panel
    /// activated it, and `NSWorkspace.frontmostApplication` may lag behind activations.
    public static func resolve(focused: AppIdentity?, frontmost: AppIdentity?, ownProcessID: Int32) -> AppIdentity? {
        [focused, frontmost].compactMap { $0 }.first { $0.processID != ownProcessID }
    }
}
