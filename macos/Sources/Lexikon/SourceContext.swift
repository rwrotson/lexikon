import AppKit
import ApplicationServices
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

    static func sentenceAroundSelection() -> String? {
        guard isTrusted else { return nil }
        let systemWide = AXUIElementCreateSystemWide()
        guard
            let focused = attribute(kAXFocusedUIElementAttribute, of: systemWide),
            CFGetTypeID(focused) == AXUIElementGetTypeID()
        else { return nil }
        let element = focused as! AXUIElement
        guard
            let text = attribute(kAXValueAttribute, of: element) as? String,
            let rangeValue = attribute(kAXSelectedTextRangeAttribute, of: element),
            CFGetTypeID(rangeValue) == AXValueGetTypeID()
        else { return nil }
        var range = CFRange()
        guard AXValueGetValue(rangeValue as! AXValue, .cfRange, &range) else { return nil }
        return SentenceExtractor.sentence(in: text, containing: NSRange(location: range.location, length: range.length))
    }

    private static func attribute(_ name: String, of element: AXUIElement) -> CFTypeRef? {
        var value: CFTypeRef?
        guard AXUIElementCopyAttributeValue(element, name as CFString, &value) == .success else { return nil }
        return value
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
