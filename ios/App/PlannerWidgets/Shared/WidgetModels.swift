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

/// One element that never stalls a list: a broken row is skipped, not allowed to
/// throw away every good row beside it.
private struct LooseElement<T: Decodable>: Decodable {
    let value: T?
    init(from decoder: Decoder) throws {
        value = try? T(from: decoder)
    }
}

private func decodedList<T: Decodable, K: CodingKey>(
    _ type: T.Type, _ key: K, from box: KeyedDecodingContainer<K>
) -> [T] {
    guard var items = try? box.nestedUnkeyedContainer(forKey: key) else { return [] }
    var result: [T] = []
    while !items.isAtEnd {
        let before = items.currentIndex
        let element = try? items.decode(LooseElement<T>.self)
        // If the cursor cannot advance, stop instead of looping on a bad entry.
        guard items.currentIndex != before else { break }
        if let value = element?.value { result.append(value) }
    }
    return result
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
        categories = decodedList(PlannerSubject.self, CodingKeys.categories, from: box)
        tasks = decodedList(TaskItem.self, CodingKeys.tasks, from: box)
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
    enum CodingKeys: String, CodingKey {
        case eaten, goal, lastWidgetEntry, burned, steps
    }

    init() {
        self.init(eaten: 0, goal: nil, lastWidgetEntry: nil, burned: nil, steps: nil)
    }

    init(from decoder: Decoder) throws {
        let box = try decoder.container(keyedBy: CodingKeys.self)
        eaten = decodedField(Double.self, CodingKeys.eaten, from: box, or: 0)
        goal = optionalField(Double.self, CodingKeys.goal, from: box)
        lastWidgetEntry = optionalField(CalorieEntryRef.self, CodingKeys.lastWidgetEntry, from: box)
        burned = optionalField(Double.self, CodingKeys.burned, from: box)
        steps = optionalField(Double.self, CodingKeys.steps, from: box)
    }
}

struct CalorieEntryRef: Codable, Equatable {
    var id: String
    var kcal: Double
    var at: String
}

extension CalorieEntryRef {
    enum CodingKeys: String, CodingKey { case id, kcal, at }

    init(from decoder: Decoder) throws {
        let box = try decoder.container(keyedBy: CodingKeys.self)
        id = decodedField(String.self, CodingKeys.id, from: box, or: "")
        kcal = decodedField(Double.self, CodingKeys.kcal, from: box, or: 0)
        at = decodedField(String.self, CodingKeys.at, from: box, or: "")
    }
}

/// A Planner category ("subject") with its pinned goals.
struct PlannerSubject: Codable, Equatable {
    var id: String
    var name: String
    var color: String
    var order: Double
    var goals: [GoalItem]
}

extension PlannerSubject {
    enum CodingKeys: String, CodingKey { case id, name, color, order, goals }

    init(from decoder: Decoder) throws {
        let box = try decoder.container(keyedBy: CodingKeys.self)
        id = decodedField(String.self, CodingKeys.id, from: box, or: "")
        name = decodedField(String.self, CodingKeys.name, from: box, or: "")
        color = decodedField(String.self, CodingKeys.color, from: box, or: "")
        order = decodedField(Double.self, CodingKeys.order, from: box, or: 0)
        goals = decodedList(GoalItem.self, CodingKeys.goals, from: box)
    }
}

struct GoalItem: Codable, Equatable {
    var title: String
    var done: Bool
}

extension GoalItem {
    enum CodingKeys: String, CodingKey { case title, done }

    init(from decoder: Decoder) throws {
        let box = try decoder.container(keyedBy: CodingKeys.self)
        title = decodedField(String.self, CodingKeys.title, from: box, or: "")
        done = decodedField(Bool.self, CodingKeys.done, from: box, or: false)
    }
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

extension TaskItem {
    enum CodingKeys: String, CodingKey {
        case id, title, date, done, categoryId, seriesId, time, deadline, order,
             subtasksDone, subtasksTotal
    }

    init(from decoder: Decoder) throws {
        let box = try decoder.container(keyedBy: CodingKeys.self)
        id = decodedField(String.self, CodingKeys.id, from: box, or: "")
        title = decodedField(String.self, CodingKeys.title, from: box, or: "")
        date = decodedField(String.self, CodingKeys.date, from: box, or: "")
        done = decodedField(Bool.self, CodingKeys.done, from: box, or: false)
        categoryId = optionalField(String.self, CodingKeys.categoryId, from: box)
        seriesId = optionalField(String.self, CodingKeys.seriesId, from: box)
        time = optionalField(String.self, CodingKeys.time, from: box)
        deadline = decodedField(Bool.self, CodingKeys.deadline, from: box, or: false)
        order = decodedField(Double.self, CodingKeys.order, from: box, or: 0)
        subtasksDone = decodedField(Int.self, CodingKeys.subtasksDone, from: box, or: 0)
        subtasksTotal = decodedField(Int.self, CodingKeys.subtasksTotal, from: box, or: 0)
    }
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

extension PendingAction {
    enum CodingKeys: String, CodingKey {
        case type, taskId, done, id, kcal, date, at
    }

    init(from decoder: Decoder) throws {
        let box = try decoder.container(keyedBy: CodingKeys.self)
        type = decodedField(String.self, CodingKeys.type, from: box, or: "")
        taskId = optionalField(String.self, CodingKeys.taskId, from: box)
        done = optionalField(Bool.self, CodingKeys.done, from: box)
        id = optionalField(String.self, CodingKeys.id, from: box)
        kcal = optionalField(Int.self, CodingKeys.kcal, from: box)
        date = optionalField(String.self, CodingKeys.date, from: box)
        at = decodedField(String.self, CodingKeys.at, from: box, or: "")
    }
}

struct HubCredentials: Codable, Equatable {
    var url: String
    var token: String
}

extension HubCredentials {
    enum CodingKeys: String, CodingKey { case url, token }

    init(from decoder: Decoder) throws {
        let box = try decoder.container(keyedBy: CodingKeys.self)
        url = decodedField(String.self, CodingKeys.url, from: box, or: "")
        token = decodedField(String.self, CodingKeys.token, from: box, or: "")
    }
}
