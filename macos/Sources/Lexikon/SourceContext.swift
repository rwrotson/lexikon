import AppKit
import ApplicationServices
import Carbon.HIToolbox
import LexikonCore
import OSLog

/// Reads the selection and the sentence around it from other apps.
///
/// Requires the Accessibility permission, which survives rebuilds only when `make signing-identity` set up a stable signature.
enum AccessibilityContext {
    private static let logger = Logger(subsystem: "dev.rwrotson.lexikon", category: "context")

    /// Chromium browsers build their Accessibility tree only after a client sets `AXEnhancedUserInterface`.
    static let chromiumBundleIDs: Set<String> = [
        "com.google.Chrome",
        "company.thebrowser.Browser",
        "com.brave.Browser",
        "com.microsoft.edgemac",
    ]

    static var isTrusted: Bool { AXIsProcessTrusted() }

    static func requestTrust() {
        let options = ["AXTrustedCheckOptionPrompt": true] as CFDictionary
        _ = AXIsProcessTrustedWithOptions(options)
    }

    /// Asks a Chromium browser to expose page content. The tree is built asynchronously, so this runs
    /// when the browser activates rather than at capture time.
    static func enableWebAccessibility(for app: NSRunningApplication) {
        guard isTrusted, let bundleID = app.bundleIdentifier, chromiumBundleIDs.contains(bundleID) else { return }
        let element = AXUIElementCreateApplication(app.processIdentifier)
        // Chrome reports kAXErrorNotImplemented here but still applies the value.
        _ = AXUIElementSetAttributeValue(element, "AXEnhancedUserInterface" as CFString, kCFBooleanTrue)
    }

    /// Selected text of the focused element in the frontmost app.
    static func selectedText() -> String? {
        guard let element = systemFocusedElement() else { return nil }
        return attribute(kAXSelectedTextAttribute, of: element) as? String
    }

    /// Process that owns the system-wide focused element.
    static func focusedProcessID() -> pid_t? {
        guard let element = systemFocusedElement() else { return nil }
        var pid: pid_t = 0
        guard AXUIElementGetPid(element, &pid) == .success else { return nil }
        return pid
    }

    /// Sentence containing `selection` in the focused element of `app`, from a text field or a web page.
    static func sentence(around selection: String, in app: NSRunningApplication) -> String? {
        guard isTrusted else {
            logger.debug("No context: Accessibility is not granted")
            return nil
        }
        let appElement = AXUIElementCreateApplication(app.processIdentifier)
        guard let element = element(attribute(kAXFocusedUIElementAttribute, of: appElement)) else {
            logger.debug("No context: \(app.localizedName ?? "app", privacy: .public) has no focused element")
            enableWebAccessibility(for: app)
            return nil
        }
        if let sentence = sentenceInTextField(element) {
            logger.debug("Context from text field value")
            return sentence
        }
        if let sentence = sentenceFromTextMarkers(element, selection: selection) {
            logger.debug("Context from text markers")
            return sentence
        }
        logger.debug("No context: focused element exposes neither a value range nor text markers")
        return nil
    }

    private static func sentenceInTextField(_ element: AXUIElement) -> String? {
        guard
            let text = attribute(kAXValueAttribute, of: element) as? String,
            !text.isEmpty,
            let rangeValue = attribute(kAXSelectedTextRangeAttribute, of: element),
            CFGetTypeID(rangeValue) == AXValueGetTypeID()
        else { return nil }
        var range = CFRange()
        guard AXValueGetValue(rangeValue as! AXValue, .cfRange, &range) else { return nil }
        return SentenceExtractor.sentence(in: text, containing: NSRange(location: range.location, length: range.length))
    }

    /// Web content: the paragraph around the selection, split into sentences locally because
    /// Chrome's `AXSentenceTextMarkerRangeForTextMarker` cuts sentences short.
    private static func sentenceFromTextMarkers(_ element: AXUIElement, selection: String) -> String? {
        guard
            let selected = textMarkerRange(attribute("AXSelectedTextMarkerRange", of: element)),
            let paragraphRange = paragraphRange(around: AXTextMarkerRangeCopyStartMarker(selected), in: element),
            let paragraph = string(for: paragraphRange, in: element)
        else { return nil }
        let prefix = AXTextMarkerRangeCreate(
            kCFAllocatorDefault,
            AXTextMarkerRangeCopyStartMarker(paragraphRange),
            AXTextMarkerRangeCopyStartMarker(selected)
        )
        let offset = (parameterized("AXStringForTextMarkerRange", of: element, prefix) as? String)
            .map { ($0 as NSString).length }
        return SentenceExtractor.sentence(in: paragraph, selection: selection, offset: offset)
    }

    private static let maxParagraphSegments = 20
    private static let maxParagraphLength = 4000

    /// Chrome ends a paragraph range at every link or other inline element, so adjacent ranges are
    /// joined until a line break, which separates real paragraphs.
    private static func paragraphRange(around marker: AXTextMarker, in element: AXUIElement) -> AXTextMarkerRange? {
        guard var range = paragraph(at: marker, in: element) else { return nil }
        var segments = 1
        for forward in [false, true] {
            while segments < maxParagraphSegments {
                guard
                    let joined = adjacentParagraph(of: range, forward: forward, in: element),
                    let text = string(for: joined, in: element),
                    (text as NSString).length <= maxParagraphLength
                else { break }
                range = joined
                segments += 1
            }
        }
        logger.debug("Paragraph from \(segments) text marker segments")
        return range
    }

    /// `range` joined with the paragraph range before or after it, unless a line break separates them.
    private static func adjacentParagraph(
        of range: AXTextMarkerRange, forward: Bool, in element: AXUIElement
    ) -> AXTextMarkerRange? {
        let edge = forward ? AXTextMarkerRangeCopyEndMarker(range) : AXTextMarkerRangeCopyStartMarker(range)
        let step = forward ? "AXNextTextMarkerForTextMarker" : "AXPreviousTextMarkerForTextMarker"
        guard
            let neighbour = textMarker(parameterized(step, of: element, edge)),
            let gap = string(for: forward ? ordered(edge, neighbour) : ordered(neighbour, edge), in: element),
            let next = paragraph(at: neighbour, in: element),
            let current = string(for: range, in: element),
            let adjacent = string(for: next, in: element)
        else { return nil }
        // A line break at the seam means the neighbour is another paragraph or block.
        let seam = forward ? [current.last, gap.first, adjacent.first] : [adjacent.last, gap.last, current.first]
        guard !seam.contains(where: { $0?.isNewline == true }) else { return nil }
        let start = forward ? AXTextMarkerRangeCopyStartMarker(range) : AXTextMarkerRangeCopyStartMarker(next)
        let end = forward ? AXTextMarkerRangeCopyEndMarker(next) : AXTextMarkerRangeCopyEndMarker(range)
        let joined = ordered(start, end)
        // No progress: the neighbour belongs to the same paragraph range, or the page ends here.
        guard
            let text = string(for: joined, in: element),
            (text as NSString).length > (current as NSString).length
        else { return nil }
        return joined
    }

    private static func paragraph(at marker: AXTextMarker, in element: AXUIElement) -> AXTextMarkerRange? {
        textMarkerRange(parameterized("AXParagraphTextMarkerRangeForTextMarker", of: element, marker))
    }

    private static func ordered(_ start: AXTextMarker, _ end: AXTextMarker) -> AXTextMarkerRange {
        AXTextMarkerRangeCreate(kCFAllocatorDefault, start, end)
    }

    private static func string(for range: AXTextMarkerRange, in element: AXUIElement) -> String? {
        parameterized("AXStringForTextMarkerRange", of: element, range) as? String
    }

    private static func textMarker(_ value: CFTypeRef?) -> AXTextMarker? {
        guard let value, CFGetTypeID(value) == AXTextMarkerGetTypeID() else { return nil }
        return (value as! AXTextMarker)
    }

    private static func systemFocusedElement() -> AXUIElement? {
        guard isTrusted else { return nil }
        return element(attribute(kAXFocusedUIElementAttribute, of: AXUIElementCreateSystemWide()))
    }

    private static func element(_ value: CFTypeRef?) -> AXUIElement? {
        guard let value, CFGetTypeID(value) == AXUIElementGetTypeID() else { return nil }
        return (value as! AXUIElement)
    }

    private static func textMarkerRange(_ value: CFTypeRef?) -> AXTextMarkerRange? {
        guard let value, CFGetTypeID(value) == AXTextMarkerRangeGetTypeID() else { return nil }
        return (value as! AXTextMarkerRange)
    }

    private static func attribute(_ name: String, of element: AXUIElement) -> CFTypeRef? {
        var value: CFTypeRef?
        guard AXUIElementCopyAttributeValue(element, name as CFString, &value) == .success else { return nil }
        return value
    }

    private static func parameterized(_ name: String, of element: AXUIElement, _ parameter: CFTypeRef) -> CFTypeRef? {
        var value: CFTypeRef?
        guard AXUIElementCopyParameterizedAttributeValue(element, name as CFString, parameter, &value) == .success
        else { return nil }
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
