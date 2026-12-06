import SwiftUI
import WidgetKit

/// The "My day" widget: the owner's own day pushed through the same bridge,
/// stored under the app's own suite key. See docs/SHARING.md.
struct MyDayEntry: TimelineEntry {
    var date: Date
    var snapshot: SharedSnapshot?
    /// A missing App Group entitlement is different from "not pushed yet".
    var appGroupAvailable: Bool = true
}

struct MyDayProvider: TimelineProvider {
    func placeholder(in context: Context) -> MyDayEntry {
        let available = PlannerWidgetBridge.isAvailable
        return MyDayEntry(date: Date(),
                          snapshot: SharedWidgetLogic.resolvedSnapshot(nil, isPreview: true,
                                                                       appGroupAvailable: available),
                          appGroupAvailable: available)
    }

    func getSnapshot(in context: Context, completion: @escaping (MyDayEntry) -> Void) {
        let available = PlannerWidgetBridge.isAvailable
        let stored = available ? PlannerWidgetBridge.loadSelf() : nil
        // Never let sample data stand in for a suite that cannot be opened.
        let shown = SharedWidgetLogic.resolvedSnapshot(stored, isPreview: context.isPreview,
                                                       appGroupAvailable: available)
        completion(MyDayEntry(date: Date(), snapshot: shown, appGroupAvailable: available))
    }

    func getTimeline(in context: Context, completion: @escaping (Timeline<MyDayEntry>) -> Void) {
        let now = Date()
        let available = PlannerWidgetBridge.isAvailable
        let entry = MyDayEntry(date: now,
                               snapshot: available ? PlannerWidgetBridge.loadSelf() : nil,
                               appGroupAvailable: available)
        // The app pushes a reload on every update; this is only a safety net.
        completion(Timeline(entries: [entry], policy: .after(nextRefresh(after: now))))
    }
}

struct MyDayEntryView: View {
    @Environment(\.widgetFamily) private var family
    var entry: MyDayEntry

    private var palette: WidgetPalette {
        WidgetPalette(entry.snapshot?.theme, isSelf: true)
    }

    var body: some View {
        SharedWidgetView(
            snapshot: entry.snapshot,
            layout: family == .systemSmall ? .small : (family == .systemMedium ? .medium : .large),
            palette: palette,
            now: entry.date,
            appGroupAvailable: entry.appGroupAvailable
        )
        .containerBackground(for: .widget) { palette.bg }
        .widgetURL(URL(string: "planner://today"))
    }
}

struct MyDayWidget: Widget {
    var body: some WidgetConfiguration {
        StaticConfiguration(kind: "PlannerMyDay", provider: MyDayProvider()) { entry in
            MyDayEntryView(entry: entry)
        }
        .configurationDisplayName("My day")
        .description("Your own tasks and progress for today.")
        .supportedFamilies([.systemSmall, .systemMedium, .systemLarge])
        .contentMarginsDisabled()
    }
}