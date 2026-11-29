// The snapshot pushed by the app through the PlannerWidget Capacitor bridge.
// Foundation only: this file also compiles on macOS for ios/WidgetTests.
import Foundation

/// JSON written by `PlannerWidget.update({snapshot})` into the App Group suite.
/// Optional `theme` uses the same shape as the app's existing ThemeSpec.
struct SharedSnapshot: Codable, Equatable {
    var date: String
    var heading: String
    var categories: [SharedCategory]
    var notes: [String]
    var theme: ThemeSpec?

    enum CodingKeys: String, CodingKey {
        case date, heading, categories, notes, theme
    }

    init(date: String, heading: String, categories: [SharedCategory], notes: [String], theme: ThemeSpec? = nil) {
        self.date = date
        self.heading = heading
        self.categories = categories
        self.notes = notes
        self.theme = theme
    }

    init(from decoder: Decoder) throws {
        let box = try decoder.container(keyedBy: CodingKeys.self)
        // Decode field by field: one malformed value must not hide the whole day.
        date = SharedWidgetLogic.clean(try? box.decode(String.self, forKey: .date))
        heading = SharedWidgetLogic.clean(try? box.decode(String.self, forKey: .heading))
        let decodedCategories = (try? box.decode([SharedCategory].self, forKey: .categories)) ?? []
        categories = Array(decodedCategories.prefix(SharedWidgetLogic.maxCategories))
        let decodedNotes = (try? box.decode([String].self, forKey: .notes)) ?? []
        notes = decodedNotes.prefix(SharedWidgetLogic.maxNotes).compactMap { raw in
            let text = SharedWidgetLogic.clean(raw)
            return text.isEmpty ? nil : text
        }
        theme = try? box.decode(ThemeSpec.self, forKey: .theme)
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
    static let snapshotKey = "planner.shared.snapshot.v1"

    static var defaults: UserDefaults? {
        UserDefaults(suiteName: groupID)
    }

    @discardableResult
    static func save(json: String) -> Bool {
        guard !json.isEmpty, let defaults = defaults else { return false }
        defaults.set(json, forKey: snapshotKey)
        return true
    }

    static func load() -> SharedSnapshot? {
        guard let json = defaults?.string(forKey: snapshotKey), !json.isEmpty else { return nil }
        return decode(json)
    }

    static func decode(_ json: String) -> SharedSnapshot? {
        guard let data = json.data(using: .utf8) else { return nil }
        return try? JSONDecoder().decode(SharedSnapshot.self, from: data)
    }
}

enum SharedWidgetLogic {
    /// Bridge payloads are untrusted: keep their size bounded before they reach SwiftUI.
    static let maxCategories = 32
    static let maxNotes = 16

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

    /// How many category rows fit, leaving room for the header, a note and a "+N more" line.
    /// Never more than `cap`, never more than `total`, and at least one when there is data.
    /// `spacing` is a conservative allowance for the gaps in the enclosing stack.
    static func visibleRows(total: Int, cap: Int, height: CGFloat, rowHeight: CGFloat,
                            headerHeight: CGFloat, noteHeight: CGFloat, moreHeight: CGFloat,
                            spacing: CGFloat) -> Int {
        guard total > 0 else { return 0 }
        func fitting(reserved: CGFloat) -> Int {
            max(Int((height - headerHeight - reserved - spacing) / rowHeight), 1)
        }
        var shown = min(cap, fitting(reserved: noteHeight))
        if shown < total {
            // The overflow line only appears once some rows are hidden; reserve it then.
            shown = min(cap, fitting(reserved: noteHeight + moreHeight))
        }
        return max(1, min(shown, total))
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
            notes: ["Question 4 is the one to check."]
        )
    }
}
