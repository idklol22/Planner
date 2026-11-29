// Data shapes shared by the widgets and their tests. See docs/WIDGET-CONTRACT.md.
// Foundation only: this file is also compiled on macOS by ios/WidgetTests.
import Foundation

/// A missing or wrong-typed field falls back on its own instead of throwing away
/// a whole hub answer. The hub contract omits optional fields when they are null.
private func decodedField<T: Decodable, K: CodingKey>(
    _ type: T.Type, _ key: K, from box: KeyedDecodingContainer<K>, or fallback: T
) -> T {
    do {
        if let value = try box.decodeIfPresent(type, forKey: key) { return value }
    } catch {
        // A wrong type is treated the same as an absent field.
    }
    return fallback
}

private func optionalField<T: Decodable, K: CodingKey>(
    _ type: T.Type, _ key: K, from box: KeyedDecodingContainer<K>
) -> T? {
    do { return try box.decodeIfPresent(type, forKey: key) } catch { return nil }
}

struct WidgetData: Codable, Equatable {
    var date: String
    var generatedAt: String
    var theme: ThemeSpec?
    var calories: CalorieSummary
    var categories: [PlannerSubject]
    var tasks: [TaskItem]

    enum CodingKeys: String, CodingKey {
        case date, generatedAt, theme, calories, categories, tasks
    }
}

extension WidgetData {
    init(from decoder: Decoder) throws {
        let box = try decoder.container(keyedBy: CodingKeys.self)
        date = decodedField(String.self, CodingKeys.date, from: box, or: "")
        generatedAt = decodedField(String.self, CodingKeys.generatedAt, from: box, or: "")
        theme = optionalField(ThemeSpec.self, CodingKeys.theme, from: box)
        calories = decodedField(CalorieSummary.self, CodingKeys.calories, from: box, or: CalorieSummary())
        categories = decodedField([PlannerSubject].self, CodingKeys.categories, from: box, or: [])
        tasks = decodedField([TaskItem].self, CodingKeys.tasks, from: box, or: [])
    }
}

struct ThemeSpec: Codable, Equatable {
    var bg: String
    var surface: String
    var text: String
    var muted: String
    var faint: String
    var accent: String
    var accentContrast: String
    var dark: Bool

    enum CodingKeys: String, CodingKey {
        case bg, surface, text, muted, faint, accent, accentContrast, dark
    }
}

extension ThemeSpec {
    init(from decoder: Decoder) throws {
        let box = try decoder.container(keyedBy: CodingKeys.self)
        // Blank strings mean "no colour" to WidgetPalette, which then falls
        // back to the bundled Wabi palette one field at a time.
        bg = decodedField(String.self, CodingKeys.bg, from: box, or: "")
        surface = decodedField(String.self, CodingKeys.surface, from: box, or: "")
        text = decodedField(String.self, CodingKeys.text, from: box, or: "")
        muted = decodedField(String.self, CodingKeys.muted, from: box, or: "")
        faint = decodedField(String.self, CodingKeys.faint, from: box, or: "")
        accent = decodedField(String.self, CodingKeys.accent, from: box, or: "")
        accentContrast = decodedField(String.self, CodingKeys.accentContrast, from: box, or: "")
        dark = decodedField(Bool.self, CodingKeys.dark, from: box, or: false)
    }
}

struct CalorieSummary: Codable, Equatable {
    var eaten: Double
    var goal: Double?
    var lastWidgetEntry: CalorieEntryRef?
    var burned: Double?
    var steps: Double?
}

extension CalorieSummary {
    init() {
        self.init(eaten: 0, goal: nil, lastWidgetEntry: nil, burned: nil, steps: nil)
    }
}

struct CalorieEntryRef: Codable, Equatable {
    var id: String
    var kcal: Double
    var at: String
}

/// A Planner category ("subject") with its pinned goals.
struct PlannerSubject: Codable, Equatable {
    var id: String
    var name: String
    var color: String
    var order: Double
    var goals: [GoalItem]
}

struct GoalItem: Codable, Equatable {
    var title: String
    var done: Bool
}

struct TaskItem: Codable, Equatable {
    var id: String
    var title: String
    var date: String
    var done: Bool
    var categoryId: String?
    var seriesId: String?
    var time: String?
    var deadline: Bool
    var order: Double
    var subtasksDone: Int
    var subtasksTotal: Int
}

/// A tap made on a widget, kept until the hub has accepted it.
struct PendingAction: Codable, Equatable {
    var type: String
    var taskId: String?
    var done: Bool?
    var id: String?
    var kcal: Int?
    var date: String?
    var at: String

    static func setDone(taskId: String, done: Bool, at: String) -> PendingAction {
        PendingAction(type: "task.set_done", taskId: taskId, done: done, at: at)
    }

    static func addCalories(id: String, kcal: Int, date: String, at: String) -> PendingAction {
        PendingAction(type: "calories.add", id: id, kcal: kcal, date: date, at: at)
    }

    static func removeCalories(id: String, at: String) -> PendingAction {
        PendingAction(type: "calories.remove", id: id, at: at)
    }
}

struct HubCredentials: Codable, Equatable {
    var url: String
    var token: String
}
