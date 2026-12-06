// The snapshot pushed by the app through the PlannerWidget Capacitor bridge.
// Foundation only: this file also compiles on macOS for ios/WidgetTests.
import Foundation

/// JSON written by `PlannerWidget.update({snapshot})` into the App Group suite.
/// Optional `theme` uses the same shape as the app's existing ThemeSpec.
struct SharedSnapshot: Codable, Equatable {
    var date: String
    var heading: String
    /// Bridge contract: `self` is the app's own day and belongs on the Tasks
    /// widget, `other` is the shared day. Older payloads omit it and fall back
    /// to `heading` ("Today" means self). See docs/SHARING.md.
    var profile: String?
    var categories: [SharedCategory]
    var notes: [String]
    var theme: ThemeSpec?

    enum CodingKeys: String, CodingKey {
        case date, heading, profile, categories, notes, theme
    }

    init(date: String, heading: String, categories: [SharedCategory], notes: [String],
         theme: ThemeSpec? = nil, profile: String? = nil) {
        self.date = date
        self.heading = heading
        self.profile = profile
        self.categories = categories
        self.notes = notes
        self.theme = theme
    }

    init(from decoder: Decoder) throws {
        let box = try decoder.container(keyedBy: CodingKeys.self)
        // Decode field by field: one malformed value must not hide the whole day.
        date = SharedWidgetLogic.clean(try? box.decode(String.self, forKey: .date))
        heading = SharedWidgetLogic.clean(try? box.decode(String.self, forKey: .heading))
        profile = SharedWidgetLogic.clean(try? box.decode(String.self, forKey: .profile))
        // Bounded reads: never materialise an untrusted array larger than the
        // widget can possibly show.
        let decodedCategories = SharedWidgetLogic.bounded(
            SharedCategory.self, forKey: .categories, from: box,
            limit: SharedWidgetLogic.maxDecodedCategories)
        categories = Array(decodedCategories.prefix(SharedWidgetLogic.maxCategories))
        let decodedNotes = SharedWidgetLogic.bounded(
            String.self, forKey: .notes, from: box,
            limit: SharedWidgetLogic.maxDecodedNotes)
        // Clean and drop blanks BEFORE the cap, so empty strings cannot crowd
        // out a real note.
        notes = Array(decodedNotes.lazy.compactMap { (raw: String) -> String? in
            let text = SharedWidgetLogic.clean(raw)
            return text.isEmpty ? nil : text
        }.prefix(SharedWidgetLogic.maxNotes))
        theme = try? box.decode(ThemeSpec.self, forKey: .theme)
    }

    /// The app pushes both profiles through one bridge; ignore its own day here.
    var isSelfPayload: Bool {
        let marker = SharedWidgetLogic.clean(profile).lowercased()
        if !marker.isEmpty { return marker == "self" || marker == "me" }
        // Legacy payloads predate the `profile` field: "Today" was self.
        return SharedWidgetLogic.clean(heading).lowercased() == "today"
    }
}

/// One of the other person's categories with its completed / total task counts.
struct SharedCategory: Codable, Equatable {
    var name: String
    var done: Int
    var total: Int

    enum CodingKeys: String, CodingKey {
        case name, done, total
    }

    init(name: String, done: Int, total: Int) {
        let safeTotal = max(0, total)
        self.name = name
        self.total = safeTotal
        // A stale or malformed count can never draw more than 100%.
        self.done = min(max(0, done), safeTotal)
    }

    init(from decoder: Decoder) throws {
        let box = try decoder.container(keyedBy: CodingKeys.self)
        let name = SharedWidgetLogic.clean(try? box.decode(String.self, forKey: .name))
        let done = (try? box.decode(Int.self, forKey: .done)) ?? 0
        let total = (try? box.decode(Int.self, forKey: .total)) ?? 0
        self.init(name: name, done: done, total: total)
    }
}

/// Both the app bridge and the widget use these identifiers. Keep in sync with
/// `PlannerWidgetPlugin.swift` (app target) and the two entitlements files.
enum PlannerWidgetBridge {
    static let groupID = "group.dev.planner.app"
    /// The app's own day. The "My day" widget is its only reader; the shared
    /// widget still skips self payloads, so a self push can never erase shared data.
    static let selfSnapshotKey = "planner.self.snapshot.v1"
    /// The shared day: the only key the shared widget reads.
    static let sharedSnapshotKey = "planner.shared.snapshot.v1"

    /// Mirrors Config.key(for:) in the app bridge: both profiles arrive through
    /// one `update` call, so the profile decides which suite key is overwritten.
    static func key(for json: String) -> String {
        guard let data = json.data(using: .utf8),
              let object = (try? JSONSerialization.jsonObject(with: data)) as? [String: Any]
        else { return sharedSnapshotKey }
        let profile = SharedWidgetLogic.clean(object["profile"] as? String).lowercased()
        if !profile.isEmpty {
            return (profile == "self" || profile == "me") ? selfSnapshotKey : sharedSnapshotKey
        }
        // Legacy payloads predate `profile`: "Today" was the app's own day.
        return SharedWidgetLogic.clean(object["heading"] as? String).lowercased() == "today"
            ? selfSnapshotKey : sharedSnapshotKey
    }

    static var defaults: UserDefaults? {
        UserDefaults(suiteName: groupID)
    }

    /// A free/sideloaded build without the App Group entitlement cannot open the
    /// suite. The widget uses this to show a distinct state, not "loading".
    static var isAvailable: Bool {
        FileManager.default.containerURL(forSecurityApplicationGroupIdentifier: groupID) != nil
    }

    @discardableResult
    static func save(json: String) -> Bool {
        guard isAvailable, !json.isEmpty,
              json.utf8.count <= SharedWidgetLogic.maxSnapshotBytes,
              let defaults = defaults else { return false }
        defaults.set(json, forKey: key(for: json))
        return true
    }

    /// Only the shared key is read: a self snapshot has its own widget now.
    static func load() -> SharedSnapshot? {
        guard isAvailable, let json = defaults?.string(forKey: sharedSnapshotKey), !json.isEmpty else { return nil }
        return decode(json)
    }

    /// The self key: only the "My day" widget reads it. A shared payload can
    /// never be shown here, the same rule mirrored from [load].
    static func loadSelf() -> SharedSnapshot? {
        guard isAvailable, let json = defaults?.string(forKey: selfSnapshotKey), !json.isEmpty else { return nil }
        return decodeSelf(json)
    }

    static func decode(_ json: String) -> SharedSnapshot? {
        guard json.utf8.count <= SharedWidgetLogic.maxSnapshotBytes,
              let data = json.data(using: .utf8),
              let snapshot = try? JSONDecoder().decode(SharedSnapshot.self, from: data),
              !snapshot.isSelfPayload
        else { return nil }
        return snapshot
    }

    /// The mirror of [decode] for the self key: only self payloads pass.
    static func decodeSelf(_ json: String) -> SharedSnapshot? {
        guard json.utf8.count <= SharedWidgetLogic.maxSnapshotBytes,
              let data = json.data(using: .utf8),
              let snapshot = try? JSONDecoder().decode(SharedSnapshot.self, from: data),
              snapshot.isSelfPayload
        else { return nil }
        return snapshot
    }
}

enum SharedWidgetLogic {
    /// Bridge payloads are untrusted: keep their size bounded before they reach SwiftUI.
    static let maxCategories = 32
    static let maxNotes = 16
    // Keep in sync with PlannerWidgetPlugin.Config.maxSnapshotBytes (app target).
    static let maxSnapshotBytes = 32 * 1024
    // Raw arrays are read a little wider than the display caps so blanks can be
    // dropped before the final prefix, but never far enough to allocate freely.
    static let maxDecodedCategories = maxCategories * 2
    static let maxDecodedNotes = maxNotes * 4

    /// One element whose decoding never throws, so a bad entry cannot stall the
    /// unkeyed cursor or force the whole array to be discarded.
    private struct LooseElement<T: Decodable>: Decodable {
        let value: T?
        init(from decoder: Decoder) throws {
            value = try? T(from: decoder)
        }
    }

    /// Read at most `limit` elements instead of materialising an unbounded array.
    static func bounded<T: Decodable, K: CodingKey>(
        _ type: T.Type, forKey key: K, from box: KeyedDecodingContainer<K>, limit: Int
    ) -> [T] {
        guard limit > 0, var unkeyed = try? box.nestedUnkeyedContainer(forKey: key) else { return [] }
        var result: [T] = []
        var inspected = 0
        while inspected < limit, !unkeyed.isAtEnd {
            let before = unkeyed.currentIndex
            let element = try? unkeyed.decode(LooseElement<T>.self)
            inspected += 1
            guard unkeyed.currentIndex != before else { break }
            if let value = element?.value { result.append(value) }
        }
        return result
    }

    /// Collapses whitespace so a name made only of spacing is treated as empty.
    static func clean(_ text: String?) -> String {
        guard let text else { return "" }
        return text.trimmingCharacters(in: .whitespacesAndNewlines)
            .components(separatedBy: .whitespacesAndNewlines)
            .filter { !$0.isEmpty }
            .joined(separator: " ")
    }

    /// One visual line, with an ellipsis instead of an unbounded string.
    static func display(_ text: String?, limit: Int = 48) -> String {
        let cleaned = clean(text)
        guard cleaned.count > limit else { return cleaned }
        return String(cleaned.prefix(max(limit - 1, 0))) + "…"
    }

    /// Spoken labels may be a little longer, but never repeat a pathological note.
    static func label(_ text: String?, limit: Int = 160) -> String {
        display(text, limit: limit)
    }

    /// A shared day is usually today; fall back to the raw text for other formats.
    static func dateLabel(_ date: String, now: Date = Date()) -> String {
        guard !date.isEmpty, WidgetLogic.parseDay(date) != nil else { return date }
        return WidgetLogic.dayLabel(date, today: WidgetLogic.dayString(now))
    }

    static func fraction(_ category: SharedCategory) -> Double {
        guard category.total > 0 else { return 0 }
        return min(max(Double(category.done) / Double(category.total), 0), 1)
    }

    static func isEmpty(_ snapshot: SharedSnapshot?) -> Bool {
        guard let snapshot = snapshot else { return true }
        return snapshot.categories.isEmpty && snapshot.notes.isEmpty
    }

    /// Previews may show sample data only when the App Group is actually open.
    /// Otherwise the provider must pass nil so the view shows its unavailable state.
    static func resolvedSnapshot(_ stored: SharedSnapshot?, isPreview: Bool,
                                 appGroupAvailable: Bool) -> SharedSnapshot? {
        guard appGroupAvailable else { return nil }
        return stored ?? (isPreview ? SharedSnapshot.sample : nil)
    }

    /// An overflow line is useful only when at least one row is actually drawn.
    static func hasOverflow(total: Int, visible: Int) -> Bool {
        visible > 0 && total > visible
    }

    /// How many category rows fit, leaving room for the header, a note and a "+N more" line.
    /// Never more than `cap` or `total`, and zero when there is no room for a row.
    /// `spacing` is a conservative allowance for the gaps in the enclosing stack.
    static func visibleRows(total: Int, cap: Int, height: CGFloat, rowHeight: CGFloat,
                             headerHeight: CGFloat, noteHeight: CGFloat, moreHeight: CGFloat,
                             spacing: CGFloat) -> Int {
        guard total > 0, rowHeight > 0 else { return 0 }
        func fitting(reserved: CGFloat) -> Int {
            max(Int((height - headerHeight - reserved - spacing) / rowHeight), 0)
        }
        var shown = min(cap, fitting(reserved: noteHeight))
        if shown < total {
            // The overflow line only appears once some rows are hidden; reserve it then.
            shown = min(cap, fitting(reserved: noteHeight + moreHeight))
        }
        return max(0, min(shown, total))
    }
}

extension SharedSnapshot {
    /// Gallery and previews only. Never written into the shared suite.
    static var sample: SharedSnapshot {
        SharedSnapshot(
            date: WidgetLogic.dayString(Date()),
            heading: "Their day",
            categories: [
                SharedCategory(name: "Mathematics", done: 3, total: 5),
                SharedCategory(name: "Reading", done: 2, total: 2),
                SharedCategory(name: "Home", done: 0, total: 3)
            ],
            notes: ["Question 4 is the one to check."],
            profile: "other"
        )
    }

    /// Gallery and previews for the "My day" widget. Never written into the suite.
    static var sampleSelf: SharedSnapshot {
        SharedSnapshot(
            date: WidgetLogic.dayString(Date()),
            heading: "My day",
            categories: [
                SharedCategory(name: "Mathematics", done: 1, total: 4),
                SharedCategory(name: "Reading", done: 2, total: 2)
            ],
            notes: ["Exam date for Biology: 2027-01-10."],
            profile: "self"
        )
    }
}
