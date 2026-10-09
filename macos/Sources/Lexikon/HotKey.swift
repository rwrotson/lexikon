import Carbon.HIToolbox

/// System-wide keyboard shortcut registered through Carbon; needs no permission and does not activate the app.
@MainActor
final class HotKey {
    private var hotKeyRef: EventHotKeyRef?
    private var handlerRef: EventHandlerRef?
    private let action: @MainActor () -> Void

    /// Registers the shortcut; throws the Carbon status when another app already owns it.
    init(keyCode: Int, modifiers: Int, action: @escaping @MainActor () -> Void) throws(HotKeyError) {
        self.action = action
        var eventType = EventTypeSpec(eventClass: OSType(kEventClassKeyboard), eventKind: UInt32(kEventHotKeyPressed))
        let handlerStatus = InstallEventHandler(
            GetApplicationEventTarget(),
            { _, _, userData in
                guard let userData else { return OSStatus(eventNotHandledErr) }
                let hotKey = Unmanaged<HotKey>.fromOpaque(userData).takeUnretainedValue()
                // Carbon delivers application events on the main thread.
                MainActor.assumeIsolated { hotKey.action() }
                return noErr
            },
            1,
            &eventType,
            Unmanaged.passUnretained(self).toOpaque(),
            &handlerRef
        )
        guard handlerStatus == noErr else { throw HotKeyError(status: handlerStatus) }

        let id = EventHotKeyID(signature: OSType(0x4C_45_58_4B), id: 1)  // "LEXK"
        let status = RegisterEventHotKey(
            UInt32(keyCode), UInt32(modifiers), id, GetApplicationEventTarget(), 0, &hotKeyRef
        )
        guard status == noErr else {
            RemoveEventHandler(handlerRef)
            throw HotKeyError(status: status)
        }
    }

    isolated deinit {
        if let hotKeyRef { UnregisterEventHotKey(hotKeyRef) }
        if let handlerRef { RemoveEventHandler(handlerRef) }
    }
}

struct HotKeyError: Error {
    let status: OSStatus
}
