// Runs on a Mac (CI): checks the widget rules and draws the widgets to one picture.
//   swiftc ios/App/PlannerWidgets/Shared/*.swift ios/App/PlannerWidgets/Views/*.swift ios/WidgetTests/main.swift
import Foundation
import ImageIO
import SwiftUI
import UniformTypeIdentifiers

var failures = 0
func check(_ condition: Bool, _ what: String) {
    if !condition {
        failures += 1
        print("::error::widget test failed: \(what)")
    }
}

let today = "2026-11-27"
let sample = SampleData.widget(today: today)

// Widget code
let payload = Data(#"{"u":"https://hub.example/functions/v1/hub/","t":"abc123"}"#.utf8).base64EncodedString()
    .replacingOccurrences(of: "+", with: "-").replacingOccurrences(of: "/", with: "_")
    .replacingOccurrences(of: "=", with: "")
let credentials = WidgetLogic.decodeCode("  PLW1.\(payload)\n")
check(credentials == HubCredentials(url: "https://hub.example/functions/v1/hub", token: "abc123"), "code decodes")
check(WidgetLogic.decodeCode("hello") == nil, "bad code rejected")
check(WidgetLogic.decodeCode(nil) == nil, "missing code rejected")

// Dates
check(WidgetLogic.dayLabel("2026-11-26", today: today) == "Yesterday", "yesterday label")
check(WidgetLogic.dayLabel("2026-11-28", today: today) == "Tomorrow", "tomorrow label")
check(WidgetLogic.dayLabel("2026-12-01", today: today) == "Tue", "weekday label")
check(WidgetLogic.dayLabel("2026-12-08", today: today) == "8 Dec", "date label")

// Scopes
func model(_ data: WidgetData, _ scope: TaskScope, _ subject: String? = nil, done: Bool = false,
           recent: Set<String> = []) -> TasksModel {
    WidgetLogic.tasksModel(data: data, scope: scope, subjectId: subject, showGoals: true, showDone: done, recent: recent)
}
let todayModel = model(sample, .today)
check(todayModel.rows.map(\.id) == ["t1", "t2", "t3", "t4", "t5"], "today shows overdue then today")
check(todayModel.rows[0].overdue, "yesterday is overdue")
check(todayModel.openCount == 5, "today count")
check(model(sample, .today, done: true).rows.last?.id == "t11", "finished task at the bottom")
let math = model(sample, .subject, "math")
check(math.title == "Mathematics", "subject title")
check(math.goals.map(\.done) == [false, false, true], "open goals first")
check(math.rows.map(\.id) == ["t1", "t2", "t3", "t6", "t7", "t8", "t9", "t10"], "subject shows every open task")
check(model(sample, .all).rows.count == 10, "all shows every open task")
check(model(sample, .today).goals.isEmpty, "no goals outside a subject")

// Repeating tasks show once
var repeating = sample
repeating.tasks = [-1, 0, 1, 2].map { offset in
    TaskItem(id: "r\(offset)", title: "Stretch", date: "2026-11-\(27 + offset)", done: false, categoryId: nil,
             seriesId: "series", time: nil, deadline: false, order: 0, subtasksDone: 0, subtasksTotal: 0)
}
check(model(repeating, .all).rows.map(\.id) == ["r0"], "one occurrence per repeating task")

// Tap targets
check(WidgetLogic.tapRowHeight(30) == 44, "small rows keep a 44pt target")
check(WidgetLogic.tapRowHeight(36) == 44, "medium rows keep a 44pt target")
check(WidgetLogic.tapRowHeight(52) == 52, "taller rows are not shrunk")

// Taps
let tick = PendingAction.setDone(taskId: "t2", done: true, at: "2026-11-27T10:00:00.000Z")
let ticked = WidgetLogic.apply(tick, to: sample)
check(ticked.tasks.first { $0.id == "t2" }?.done == true, "tick completes")
check(!model(ticked, .today).rows.contains { $0.id == "t2" }, "finished task leaves the list")
let kept = model(ticked, .today, recent: ["t2"])
check(kept.rows.map(\.id) == ["t1", "t2", "t3", "t4", "t5"], "just ticked task stays in place")
check(kept.openCount == 4, "count drops at once")

let add = PendingAction.addCalories(id: "wcal_test00000001", kcal: 300, date: today, at: "2026-11-27T11:00:00.000Z")
let added = WidgetLogic.apply(add, to: sample)
check(added.calories.eaten == 1540, "calories added")
check(WidgetLogic.apply(add, to: added).calories.eaten == 1540, "adding twice counts once")
let removed = WidgetLogic.apply(.removeCalories(id: "wcal_test00000001", at: "2026-11-27T11:01:00.000Z"), to: added)
check(removed.calories.eaten == 1240, "undo removes the entry")
check(removed.calories.lastWidgetEntry == nil, "undo removes the entry")
var otherDay = add
otherDay.date = "2026-11-26"
check(WidgetLogic.apply(otherDay, to: sample).calories.eaten == 1240, "another day's calories ignored")

// Paging
let numbers = Array(1...10)
let first = WidgetLogic.page(numbers, capacity: 4, requested: 0)
check(first.items == [1, 2, 3], "first page leaves room for the pager")
check(first.count == 4, "first page leaves room for the pager")
check(first.hidden == 7, "first page leaves room for the pager")
check(WidgetLogic.page(numbers, capacity: 4, requested: 3).items == [10], "last page")
check(WidgetLogic.page(numbers, capacity: 4, requested: 4).items == [1, 2, 3], "pages wrap around")
check(WidgetLogic.page(numbers, capacity: 20, requested: 5).count == 1, "everything fits")
let full = WidgetLogic.page(numbers, capacity: 4, requested: 2, reservePager: false)
check(full.items == [9, 10], "header paging uses every line")
check(full.count == 3, "header paging uses every line")
check(WidgetLogic.page(numbers, capacity: 4, requested: -1).items == [10], "negative page wraps to the last one")
check(WidgetLogic.page(numbers, capacity: 4, requested: -4).items == [1, 2, 3], "negative page wraps again")
check(WidgetLogic.normalizedPage(-1, count: 3) == 2, "negative request normalises")
check(WidgetLogic.normalizedPage(7, count: 3) == 1, "large request normalises")
check(WidgetLogic.normalizedPage(2, count: 0) == 0, "no pages normalises to zero")
check(WidgetLogic.stepPage(-1, by: 1, count: 3) == 0, "next from a wrapped last page")
check(WidgetLogic.stepPage(0, by: -1, count: 3) == 2, "previous from the first page wraps")
check(WidgetLogic.stepPage(-3, by: -1, count: 3) == 2, "previous from a wrapped first page")
check(WidgetLogic.stepPage(5, by: 2, count: 1) == 0, "stepping with one page stays put")

/// Every widget tap must be handled by the button factory (and by previews).
func tapName(_ tap: WidgetTap) -> String {
    switch tap {
    case .toggle(_, _): return "toggle"
    case .addCalories(_): return "add"
    case .undoCalories(_): return "undo"
    case .nextPage: return "next"
    case .previousPage: return "previous"
    case .open(_): return "open"
    }
}
check(tapName(.previousPage) == "previous", "previous page tap exists")

// The hub's JSON decodes.
let wire = """
{"date":"2026-11-27","generatedAt":"x","theme":null,
 "calories":{"eaten":0,"goal":null,"lastWidgetEntry":null,"burned":null,"steps":null},
 "categories":[{"id":"c","name":"C","color":"#fff","order":0,"goals":[]}],
 "tasks":[{"id":"a","title":"A","date":"2026-11-27","done":false,"categoryId":null,"seriesId":null,"time":null,
           "deadline":false,"order":1,"subtasksDone":0,"subtasksTotal":0}]}
"""
check((try? JSONDecoder().decode(WidgetData.self, from: Data(wire.utf8))) != nil, "hub answer decodes")
check(Color(css: "rgba(109,240,160,0.24)") != nil, "colours parse")
check(Color(css: "#6df0a0") != nil, "colours parse")

// Missing or wrong-typed hub fields fall back one at a time, not all at once.
let sparseHub = try? JSONDecoder().decode(WidgetData.self, from: Data(#"{"date":7,"calories":"none","tasks":"x"}"#.utf8))
check(sparseHub?.date == "", "hub scalars fall back per field")
check(sparseHub?.generatedAt == "", "hub scalars fall back per field")
check(sparseHub?.calories.eaten == 0, "hub scalars fall back per field")
check(sparseHub?.categories.isEmpty == true, "hub arrays and optional theme fall back")
check(sparseHub?.tasks.isEmpty == true, "hub arrays and optional theme fall back")
check(sparseHub?.theme == nil, "hub arrays and optional theme fall back")
let partialTheme = try? JSONDecoder().decode(ThemeSpec.self, from: Data(##"{"bg":"#123456","dark":false}"##.utf8))
check(partialTheme?.bg == "#123456", "partial theme decodes field by field")
check(partialTheme?.accent == "", "partial theme decodes field by field")
check(partialTheme?.dark == false, "partial theme decodes field by field")

// Nested structs fall back per field too: a broken row never drops its good siblings.
let nestedJSON = #"""
{
  "calories":{"eaten":1200,"goal":"none","lastWidgetEntry":{"id":7,"kcal":90,"at":5},"burned":true,"steps":8000},
  "categories":[{"id":"c1","name":"Good","color":7,"order":"x",
                 "goals":[{"title":"g1","done":"yes"},{"title":7,"done":true}]}, 7,
                {"id":"c2","name":"Also good","goals":[]}],
  "tasks":[{"id":"t1","title":"T","date":7,"done":"false","order":2,"subtasksDone":1,"subtasksTotal":"2"}]}
"""#
let nested = try? JSONDecoder().decode(WidgetData.self, from: Data(nestedJSON.utf8))
check(nested?.calories.eaten == 1200, "calorie fields fall back independently")
check(nested?.calories.goal == nil, "calorie fields fall back independently")
check(nested?.calories.burned == nil, "calorie fields fall back independently")
check(nested?.calories.steps == 8000, "calorie fields fall back independently")
check(nested?.calories.lastWidgetEntry?.id == "", "nested calorie entry fields fall back")
check(nested?.calories.lastWidgetEntry?.kcal == 90, "nested calorie entry fields fall back")
check(nested?.calories.lastWidgetEntry?.at == "", "nested calorie entry fields fall back")
check(nested?.categories.count == 2, "bad category row is skipped, good rows survive")
check(nested?.categories[0].name == "Good", "bad category row is skipped, good rows survive")
check(nested?.categories[0].color == "", "bad category row is skipped, good rows survive")
check(nested?.categories[0].order == 0, "bad category row is skipped, good rows survive")
check(nested?.categories[1].name == "Also good", "bad category row is skipped, good rows survive")
check(nested?.categories[0].goals.count == 2, "goal fields fall back per field")
check(nested?.categories[0].goals[0].done == false, "goal fields fall back per field")
check(nested?.categories[0].goals[1].title == "", "goal fields fall back per field")
check(nested?.categories[0].goals[1].done == true, "goal fields fall back per field")
check(nested?.tasks.count == 1, "task fields fall back per field")
check(nested?.tasks[0].id == "t1", "task fields fall back per field")
check(nested?.tasks[0].title == "T", "task fields fall back per field")
check(nested?.tasks[0].date == "", "task fields fall back per field")
check(nested?.tasks[0].done == false, "task fields fall back per field")
check(nested?.tasks[0].order == 2, "task fields fall back per field")
check(nested?.tasks[0].subtasksDone == 1, "task fields fall back per field")
check(nested?.tasks[0].subtasksTotal == 0, "task fields fall back per field")

// Shared-day snapshot written by the PlannerWidget bridge.
let sharedJSON = """
{"date":"2026-11-27","heading":"Their day",
 "categories":[{"name":"Reading","done":2,"total":2},{"name":"Maths","done":9,"total":3},
               {"name":"Home","done":-2,"total":-1}],
 "notes":["Check question 4"]}
"""
let shared = PlannerWidgetBridge.decode(sharedJSON)
check(shared?.heading == "Their day", "shared snapshot decodes")
check(shared?.notes == ["Check question 4"], "shared snapshot decodes")
check(shared?.categories.count == 3, "done clamps to total")
check(shared?.categories[1].done == 3, "done clamps to total")
check(shared?.categories[2].total == 0, "negative counts clamp")
check(shared?.categories[2].done == 0, "negative counts clamp")
check(SharedWidgetLogic.fraction(shared!.categories[0]) == 1, "full progress")
check(SharedWidgetLogic.isEmpty(nil), "empty state detection")
check(!SharedWidgetLogic.isEmpty(shared), "empty state detection")
// Local midday, so the day is 27 November whatever timezone the Mac runner uses.
let fixedNow = Calendar.current.date(from: DateComponents(year: 2026, month: 11, day: 27, hour: 12))!
check(SharedWidgetLogic.dateLabel("2026-11-27", now: fixedNow) == "Today", "shared date label")
check(SharedWidgetLogic.dateLabel("2026-11-28", now: fixedNow) == "Tomorrow", "shared tomorrow label")

// A partial or wrong-typed bridge payload still renders a calm day, not an error.
let sparse = PlannerWidgetBridge.decode(#"{"heading":"Only a title"}"#)
check(sparse != nil, "partial snapshot decodes")
check(sparse?.date == "", "missing fields fall back")
check(sparse?.categories.isEmpty == true, "missing fields fall back")
check(sparse?.notes.isEmpty == true, "missing fields fall back")
let wrongTypes = PlannerWidgetBridge.decode(#"{"date":7,"heading":[],"categories":"none","notes":{},"theme":false}"#)
check(wrongTypes != nil, "wrong field types do not lose the snapshot")
check(wrongTypes?.date == "", "wrong-typed fields fall back")
check(wrongTypes?.heading == "", "wrong-typed fields fall back")
check(wrongTypes?.theme == nil, "wrong-typed fields fall back")
check(wrongTypes?.categories.isEmpty == true, "wrong-typed arrays fall back")
check(wrongTypes?.notes.isEmpty == true, "wrong-typed arrays fall back")

// Both profiles travel through one bridge: the shared widget ignores its own day.
let selfPayload = PlannerWidgetBridge.decode(#"{"heading":"Their day","profile":"self","categories":[{"name":"Mine","done":1,"total":1}]}"#)
check(selfPayload == nil, "self profile is skipped by the shared widget")
let legacySelf = PlannerWidgetBridge.decode(#"{"heading":"Today","categories":[{"name":"Mine","done":1,"total":1}]}"#)
check(legacySelf == nil, "legacy Today heading falls back to self")
let otherPayload = PlannerWidgetBridge.decode(#"{"heading":"Today","profile":"other","categories":[{"name":"Theirs","done":1,"total":1}]}"#)
check(otherPayload?.categories.first?.name == "Theirs", "other profile renders regardless of heading")

// Both profiles arrive through one bridge, so each is stored under its own key.
check(PlannerWidgetBridge.selfSnapshotKey != PlannerWidgetBridge.sharedSnapshotKey,
      "self and shared snapshots use separate keys")
check(PlannerWidgetBridge.key(for: #"{"profile":"self","heading":"Their day"}"#) == PlannerWidgetBridge.selfSnapshotKey,
      "self profile is stored under the self key")
check(PlannerWidgetBridge.key(for: #"{"profile":"me","heading":"Their day"}"#) == PlannerWidgetBridge.selfSnapshotKey,
      "me alias is stored under the self key")
check(PlannerWidgetBridge.key(for: #"{"profile":"other","heading":"Today"}"#) == PlannerWidgetBridge.sharedSnapshotKey,
      "other profile is stored under the shared key")
check(PlannerWidgetBridge.key(for: #"{"profile":"her","heading":"Today"}"#) == PlannerWidgetBridge.sharedSnapshotKey,
      "her alias is stored under the shared key")
check(PlannerWidgetBridge.key(for: #"{"heading":"Today"}"#) == PlannerWidgetBridge.selfSnapshotKey,
      "legacy Today heading still routes to self")
check(PlannerWidgetBridge.key(for: #"{"heading":"Their day"}"#) == PlannerWidgetBridge.sharedSnapshotKey,
      "legacy Their day heading routes to shared")
check(PlannerWidgetBridge.key(for: #"{"profile":7,"heading":"Today"}"#) == PlannerWidgetBridge.selfSnapshotKey,
      "wrong-typed profile falls back to the heading")
check(PlannerWidgetBridge.key(for: "not json") == PlannerWidgetBridge.sharedSnapshotKey,
      "unparsable payload cannot invent a self key")

// The self key has its own reader: only self payloads decode there, and the
// shared decoder still refuses them (and vice versa).
let selfDay = PlannerWidgetBridge.decodeSelf(#"{"heading":"Today","profile":"self","categories":[{"name":"Mine","done":1,"total":2}]}"#)
check(selfDay?.categories.first?.name == "Mine", "self key renders the own day")
check(PlannerWidgetBridge.decodeSelf(#"{"heading":"Their day","profile":"other"}"#) == nil,
      "shared payload cannot appear on the self key")
check(PlannerWidgetBridge.decode(#"{"heading":"Today","profile":"self","categories":[{"name":"Mine","done":1,"total":2}]}"#) == nil,
      "shared widget still refuses the own day")
check(PlannerWidgetBridge.decodeSelf("not json") == nil, "unparsable self payload is rejected")

// Oversized payloads are rejected before SwiftUI sees them.
let hugeNote = String(repeating: "x", count: SharedWidgetLogic.maxSnapshotBytes + 1)
let hugeJSON = "{\"heading\":\"Their day\",\"notes\":[\"\(hugeNote)\"]}"
check(PlannerWidgetBridge.decode(hugeJSON) == nil, "oversized snapshot is rejected")

// Blank notes are dropped before the cap instead of crowding out real ones.
let mixedNotes = (0..<20).map { _ in "   " } + (0..<20).map { "Note \($0)" }
let notesData = try! JSONSerialization.data(withJSONObject: ["heading": "Their day", "notes": mixedNotes])
let notesJSON = String(data: notesData, encoding: .utf8)!
let filteredNotes = PlannerWidgetBridge.decode(notesJSON)?.notes ?? []
check(filteredNotes.count == SharedWidgetLogic.maxNotes, "blank notes are dropped before the cap")
check(filteredNotes.first == "Note 0", "blank notes are dropped before the cap")
check(filteredNotes.last == "Note 15", "blank notes are dropped before the cap")

// Long and messy text is bounded for display without changing the wire model.
let longName = String(repeating: "Long subject ", count: 40).trimmingCharacters(in: .whitespaces)
let longNote = String(repeating: "note ", count: 400).trimmingCharacters(in: .whitespaces)
let messyJSON = """
{"date":"2026-11-27","heading":"  Their\\n day  ",
 "categories":[{"name":"  \(longName)  ","done":1,"total":4},{"name":"   ","done":0,"total":0}],
 "notes":["   ","\(longNote)"]}
"""
let messy = PlannerWidgetBridge.decode(messyJSON)
check(messy?.heading == "Their day", "heading whitespace collapses")
check(messy?.categories.count == 2, "blank name stays empty")
check(messy?.categories[1].name.isEmpty == true, "blank name stays empty")
check(messy?.categories[0].name == longName, "long name retained in the model")
check(SharedWidgetLogic.display(messy?.categories[0].name).count <= 48, "long name clipped for one line")
check(messy?.notes == [longNote], "blank notes are dropped")
check(SharedWidgetLogic.label(messy?.notes.first).count <= 160, "long note clipped for speech")
check(SharedWidgetLogic.isEmpty(messy) == false, "cleaned snapshot is not empty")
let themed = PlannerWidgetBridge.decode(##"{"date":"2026-11-27","heading":"H","categories":[],"notes":[],"theme":{"bg":"#ffffff","surface":"#ffffff","text":"#10203f","muted":"#45577d","faint":"#6c7c9e","accent":"#1d5fd6","accentContrast":"#ffffff","dark":false}}"##)
check(themed?.theme?.dark == false, "optional theme decodes for theme-true rendering")

// Rows follow the intrinsic height of the family, leaving room for a note and an overflow line.
let mediumFit = SharedWidgetLogic.visibleRows(total: 4, cap: 4, height: 134, rowHeight: 28,
                                               headerHeight: 22, noteHeight: 0, moreHeight: 14, spacing: 14)
check(mediumFit == 3, "medium fits three intrinsic rows without a note")
let tightFit = SharedWidgetLogic.visibleRows(total: 6, cap: 4, height: 134, rowHeight: 28,
                                              headerHeight: 22, noteHeight: 20, moreHeight: 14, spacing: 14)
check(tightFit >= 1, "a note and an overflow line shrink the row count")
check(tightFit < 4, "a note and an overflow line shrink the row count")
let largeFit = SharedWidgetLogic.visibleRows(total: 12, cap: 8, height: 330, rowHeight: 30,
                                              headerHeight: 22, noteHeight: 30, moreHeight: 14, spacing: 24)
check(largeFit == 8, "large fits its cap of eight")
check(SharedWidgetLogic.visibleRows(total: 3, cap: 4, height: 0, rowHeight: 28, headerHeight: 22,
                                    noteHeight: 20, moreHeight: 14, spacing: 14) == 0,
      "no height means no rows")
check(SharedWidgetLogic.visibleRows(total: 3, cap: 4, height: 40, rowHeight: 28, headerHeight: 22,
                                    noteHeight: 20, moreHeight: 14, spacing: 14) == 0,
      "no room for a full row means no rows")
check(SharedWidgetLogic.visibleRows(total: 0, cap: 4, height: 134, rowHeight: 28, headerHeight: 22,
                                    noteHeight: 20, moreHeight: 14, spacing: 14) == 0,
      "no data needs no rows")
check(!SharedWidgetLogic.hasOverflow(total: 4, visible: 0), "no overflow line when no row fits")
check(!SharedWidgetLogic.hasOverflow(total: 0, visible: 0), "no overflow line when there is no data")
check(SharedWidgetLogic.hasOverflow(total: 4, visible: 3), "overflow line counts hidden rows")

// Previews never fake a working App Group: without it the unavailable state wins.
check(SharedWidgetLogic.resolvedSnapshot(nil, isPreview: true, appGroupAvailable: false) == nil,
      "preview without App Group does not substitute sample data")
check(SharedWidgetLogic.resolvedSnapshot(nil, isPreview: true, appGroupAvailable: true) == SharedSnapshot.sample,
      "preview with App Group keeps sample data")
check(SharedWidgetLogic.resolvedSnapshot(shared, isPreview: true, appGroupAvailable: false) == nil,
      "a stored snapshot is hidden when the App Group is unavailable")
check(SharedWidgetLogic.resolvedSnapshot(shared, isPreview: false, appGroupAvailable: true) == shared,
      "live timeline still reads the shared key")

// Rendered previews at iPhone 15 widget sizes.
struct Tile: View {
    var label: String
    var size: CGSize
    var palette: WidgetPalette
    var content: AnyView

    var body: some View {
        VStack(alignment: .leading, spacing: 6) {
            content
                .frame(width: size.width, height: size.height)
                .background(palette.bg)
                .clipShape(RoundedRectangle(cornerRadius: 24, style: .continuous))
            Text(label).font(.system(size: 11, weight: .semibold)).foregroundColor(.white)
        }
    }
}

let smallSize = CGSize(width: 158, height: 158)
let mediumSize = CGSize(width: 338, height: 158)
let largeSize = CGSize(width: 338, height: 354)
let plain: WidgetInteraction = { _, label in label }
let dark = WidgetPalette(nil)
let light = WidgetPalette(ThemeSpec(bg: "#eef3ff", surface: "#ffffff", text: "#10203f", muted: "#45577d",
                                    faint: "#6c7c9e", accent: "#1d5fd6", accentContrast: "#ffffff", dark: false))

func tasksTile(_ label: String, _ layout: TasksLayout, _ model: TasksModel, page: Int = 0,
               palette: WidgetPalette = dark) -> Tile {
    let size = layout == .small ? smallSize : (layout == .medium ? mediumSize : largeSize)
    return Tile(label: label, size: size, palette: palette, content: AnyView(
        TasksWidgetView(model: model, layout: layout, page: page, offline: false, palette: palette, interact: plain)))
}

func caloriesTile(_ label: String, wide: Bool, _ calories: CalorieSummary, palette: WidgetPalette = dark) -> Tile {
    Tile(label: label, size: wide ? mediumSize : smallSize, palette: palette, content: AnyView(
        CaloriesWidgetView(calories: calories, amounts: [100, 250, 500], wide: wide, offline: false,
                           palette: palette, interact: plain)))
}

var overGoal = sample.calories
overGoal.eaten = 2460
overGoal.lastWidgetEntry = nil
var cleared = model(sample, .today)
cleared.rows = []
cleared.openCount = 0
var overloaded = SharedSnapshot.sample
overloaded.categories = (1...12).map { SharedCategory(name: "Subject \($0)", done: $0 % 4, total: 4) }
overloaded.notes = ["A longer note that should wrap onto two lines when the widget has room."]
let blankShared = SharedSnapshot(date: "", heading: "", categories: [], notes: [])

/// GitHub shows only small notices, so each column is its own picture of at most `limit` bytes.
@MainActor
func writePicture(_ column: AnyView, to path: String, limit: Int) {
    let framed = column
        .padding(14)
        .background(Color(.sRGB, red: 0.22, green: 0.24, blue: 0.3, opacity: 1))
        .environment(\.colorScheme, .dark)
    for (scale, quality) in [(1.5, 0.7), (1.5, 0.5), (1.25, 0.5), (1.0, 0.55), (1.0, 0.35), (0.85, 0.35)] {
        let renderer = ImageRenderer(content: framed)
        renderer.scale = CGFloat(scale)
        let data = NSMutableData()
        guard let image = renderer.cgImage,
              let destination = CGImageDestinationCreateWithData(
                  data as CFMutableData, UTType.jpeg.identifier as CFString, 1, nil)
        else { break }
        CGImageDestinationAddImage(destination, image,
                                   [kCGImageDestinationLossyCompressionQuality: quality] as CFDictionary)
        guard CGImageDestinationFinalize(destination) else { break }
        if data.length <= limit || scale < 0.9 {
            check(data.write(toFile: path, atomically: true), "preview written")
            return
        }
    }
    check(false, "preview rendered")
}

MainActor.assumeIsolated {
    let columns: [AnyView] = [
        AnyView(VStack(alignment: .leading, spacing: 14) {
            tasksTile("Large · subject", .large, math)
            tasksTile("Large · subject, page 2", .large, math, page: 1)
            tasksTile("Medium · subject", .medium, math)
        }),
        AnyView(VStack(alignment: .leading, spacing: 14) {
            tasksTile("Large · all tasks, light theme", .large, model(sample, .all), palette: light)
            tasksTile("Medium · today, page 2", .medium, kept, page: 1)
            caloriesTile("Calories · medium", wide: true, sample.calories)
            caloriesTile("Calories · medium, over goal, light", wide: true, overGoal, palette: light)
        }),
        AnyView(VStack(alignment: .leading, spacing: 14) {
            tasksTile("Small · today", .small, todayModel)
            tasksTile("Small · today, page 2", .small, todayModel, page: 1)
            tasksTile("Small · all clear", .small, cleared)
            caloriesTile("Calories · small", wide: false, sample.calories)
            Tile(label: "Shared · medium", size: mediumSize, palette: dark, content: AnyView(
                SharedWidgetView(snapshot: SharedSnapshot.sample, layout: .medium, palette: dark)))
            Tile(label: "Setup", size: smallSize, palette: dark, content: AnyView(WidgetMessageView(
                title: "Connect to Planner",
                detail: "Touch and hold, Edit Widget, then paste the code from Planner › Settings.", palette: dark)))
        }),
        AnyView(VStack(alignment: .leading, spacing: 14) {
            Tile(label: "Shared · small", size: smallSize, palette: dark, content: AnyView(
                SharedWidgetView(snapshot: SharedSnapshot.sample, layout: .small, palette: dark)))
            Tile(label: "Shared · medium, long name", size: mediumSize, palette: dark, content: AnyView(
                SharedWidgetView(snapshot: messy ?? SharedSnapshot.sample, layout: .medium, palette: dark)))
            Tile(label: "Shared · large", size: largeSize, palette: dark, content: AnyView(
                SharedWidgetView(snapshot: SharedSnapshot.sample, layout: .large, palette: dark)))
        }),
        AnyView(VStack(alignment: .leading, spacing: 14) {
            Tile(label: "Shared · large, overflow", size: largeSize, palette: dark, content: AnyView(
                SharedWidgetView(snapshot: overloaded, layout: .large, palette: dark)))
            Tile(label: "My day · medium", size: mediumSize, palette: dark, content: AnyView(
                SharedWidgetView(snapshot: SharedSnapshot.sampleSelf, layout: .medium,
                                 palette: WidgetPalette(nil, isSelf: true))))
            Tile(label: "My day · small, empty", size: smallSize, palette: dark, content: AnyView(
                SharedWidgetView(snapshot: SharedSnapshot(date: "", heading: "", categories: [], notes: [], profile: "self"),
                                 layout: .small, palette: WidgetPalette(nil, isSelf: true))))
            Tile(label: "Shared · empty", size: smallSize, palette: dark, content: AnyView(
                SharedWidgetView(snapshot: blankShared, layout: .small, palette: dark)))
            Tile(label: "Shared · loading, light", size: smallSize, palette: light, content: AnyView(
                SharedWidgetView(snapshot: nil, layout: .small, palette: light)))
            Tile(label: "Shared · no App Group", size: smallSize, palette: dark, content: AnyView(
                SharedWidgetView(snapshot: nil, layout: .small, palette: dark, appGroupAvailable: false)))
            Tile(label: "Shared · preview without App Group", size: smallSize, palette: dark, content: AnyView(
                SharedWidgetView(
                    snapshot: SharedWidgetLogic.resolvedSnapshot(nil, isPreview: true, appGroupAvailable: false),
                    layout: .small, palette: dark, appGroupAvailable: false)))
        })
    ]
    let folder = CommandLine.arguments.count > 1 ? CommandLine.arguments[1] : "."
    for (index, column) in columns.enumerated() {
        writePicture(column, to: "\(folder)/widgets-\(index + 1).jpg", limit: 29000)
    }
}

if failures > 0 {
    print("\(failures) widget test(s) failed")
    exit(1)
}
print("widget tests passed")
