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
        date = try box.decodeIfPresent(String.self, forKey: .date) ?? ""
        heading = try box.decodeIfPresent(String.self, forKey: .heading) ?? ""
        categories = try box.decodeIfPresent([SharedCategory].self, forKey: .categories) ?? []
        notes = try box.decodeIfPresent([String].self, forKey: .notes) ?? []
        theme = try box.decodeIfPresent(ThemeSpec.self, forKey: .theme)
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
        let name = try box.decodeIfPresent(String.self, forKey: .name) ?? ""
        let done = try box.decodeIfPresent(Int.self, forKey: .done) ?? 0
        let total = try box.decodeIfPresent(Int.self, forKey: .total) ?? 0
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
    /// A shared day is usually today; fall back to the raw text for other formats.
    static func dateLabel(_ date: String, now: Date = Date()) -> String {
        guard !date.isEmpty, WidgetLogic.parseDay(date) != nil else { return date }
        return WidgetLogic.dayLabel(date, today: WidgetLogic.dayString(now))
    }

    static func fraction(_ category: SharedCategory) -> Double {
        category.total > 0 ? Double(category.done) / Double(category.total) : 0
    }

    static func isEmpty(_ snapshot: SharedSnapshot?) -> Bool {
        guard let snapshot = snapshot else { return true }
        return snapshot.categories.isEmpty && snapshot.notes.isEmpty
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
