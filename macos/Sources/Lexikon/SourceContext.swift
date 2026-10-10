import AppKit
import ApplicationServices
import Carbon.HIToolbox
import LexikonCore

/// Reads the sentence around the selection in the focused element of another app.
///
/// Requires the Accessibility permission. Ad-hoc signed rebuilds may need the permission granted again.
enum AccessibilityContext {
    static var isTrusted: Bool { AXIsProcessTrusted() }

    static func requestTrust() {
        let options = ["AXTrustedCheckOptionPrompt": true] as CFDictionary
        _ = AXIsProcessTrustedWithOptions(options)
    }

    /// Selected text of the focused element in the frontmost app.
    static func selectedText() -> String? {
        guard let element = focusedElement() else { return nil }
        return attribute(kAXSelectedTextAttribute, of: element) as? String
    }

    /// Process that owns the focused element, which is where the selection and its sentence are read.
    static func focusedProcessID() -> pid_t? {
        guard let element = focusedElement() else { return nil }
        var pid: pid_t = 0
        guard AXUIElementGetPid(element, &pid) == .success else { return nil }
        return pid
    }

    static func sentenceAroundSelection() -> String? {
        guard let element = focusedElement() else { return nil }
        guard
            let text = attribute(kAXValueAttribute, of: element) as? String,
            let rangeValue = attribute(kAXSelectedTextRangeAttribute, of: element),
            CFGetTypeID(rangeValue) == AXValueGetTypeID()
        else { return nil }
        var range = CFRange()
        guard AXValueGetValue(rangeValue as! AXValue, .cfRange, &range) else { return nil }
        return SentenceExtractor.sentence(in: text, containing: NSRange(location: range.location, length: range.length))
    }

    private static func focusedElement() -> AXUIElement? {
        guard
            isTrusted,
            let focused = attribute(kAXFocusedUIElementAttribute, of: AXUIElementCreateSystemWide()),
            CFGetTypeID(focused) == AXUIElementGetTypeID()
        else { return nil }
        return (focused as! AXUIElement)
    }

    private static func attribute(_ name: String, of element: AXUIElement) -> CFTypeRef? {
        var value: CFTypeRef?
        guard AXUIElementCopyAttributeValue(element, name as CFString, &value) == .success else { return nil }
        return value
    }
}

/// Reads the selection by sending ⌘C to the frontmost app, for apps that do not expose it through Accessibility.
///
/// Posting key events requires the Accessibility permission. The previous clipboard contents are restored.
@MainActor
enum SelectionCopier {
    static func copySelection() async -> String? {
        guard AccessibilityContext.isTrusted else { return nil }
        let pasteboard = NSPasteboard.general
        let saved = pasteboard.pasteboardItems?.map(copy(of:)) ?? []
        let changeCount = pasteboard.changeCount

        let source = CGEventSource(stateID: .combinedSessionState)
        for keyDown in [true, false] {
            let event = CGEvent(keyboardEventSource: source, virtualKey: CGKeyCode(kVK_ANSI_C), keyDown: keyDown)
            event?.flags = .maskCommand  // Explicit flags drop the ⌥ the user is still holding from ⌥⌘L.
            event?.post(tap: .cghidEventTap)
        }

        for _ in 0..<20 where pasteboard.changeCount == changeCount {
            try? await Task.sleep(for: .milliseconds(20))
        }
        guard pasteboard.changeCount != changeCount else { return nil }
        let text = pasteboard.string(forType: .string)
        pasteboard.clearContents()
        if !saved.isEmpty { pasteboard.writeObjects(saved) }
        return text
    }

    private static func copy(of item: NSPasteboardItem) -> NSPasteboardItem {
        let copy = NSPasteboardItem()
        for type in item.types {
            if let data = item.data(forType: type) { copy.setData(data, forType: type) }
        }
        return copy
    }
}

/// Asks supported browsers for the active tab URL through Apple Events.
///
/// The first call per browser shows the Automation permission prompt and blocks until it is answered.
enum BrowserURL {
    private static let scripts: [String: String] = [
        "com.apple.Safari": "get URL of front document",
        "com.google.Chrome": "get URL of active tab of front window",
        "company.thebrowser.Browser": "get URL of active tab of front window",
        "com.brave.Browser": "get URL of active tab of front window",
        "com.microsoft.edgemac": "get URL of active tab of front window",
    ]

    @MainActor
    static func current(of app: NSRunningApplication) -> URL? {
        guard let bundleID = app.bundleIdentifier, let command = scripts[bundleID] else { return nil }
        let source = "tell application id \"\(bundleID)\" to \(command)"
        var error: NSDictionary?
        let result = NSAppleScript(source: source)?.executeAndReturnError(&error)
        return result?.stringValue.flatMap(URL.init(string:))
    }
}
