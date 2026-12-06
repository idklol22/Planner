import SwiftUI
import WidgetKit

struct SharedEntry: TimelineEntry {
    var date: Date
    var snapshot: SharedSnapshot?
    /// A missing App Group entitlement is different from "not pushed yet".
    var appGroupAvailable: Bool = true
    /// Empty/loading wording belongs to the shared day; "My day" passes true.
    var isSelfWidget: Bool = false
}

struct SharedProvider: TimelineProvider {
    func placeholder(in context: Context) -> SharedEntry {
        let available = PlannerWidgetBridge.isAvailable
        return SharedEntry(date: Date(),
                           snapshot: SharedWidgetLogic.resolvedSnapshot(nil, isPreview: true,
                                                                        appGroupAvailable: available),
                           appGroupAvailable: available)
    }

    func getSnapshot(in context: Context, completion: @escaping (SharedEntry) -> Void) {
        let available = PlannerWidgetBridge.isAvailable
        let stored = available ? PlannerWidgetBridge.load() : nil
        // Never let sample data stand in for a suite that cannot be opened.
        let shown = SharedWidgetLogic.resolvedSnapshot(stored, isPreview: context.isPreview,
                                                       appGroupAvailable: available)
        completion(SharedEntry(date: Date(), snapshot: shown, appGroupAvailable: available))
    }

    func getTimeline(in context: Context, completion: @escaping (Timeline<SharedEntry>) -> Void) {
        let now = Date()
        let available = PlannerWidgetBridge.isAvailable
        let entry = SharedEntry(date: now,
                                snapshot: available ? PlannerWidgetBridge.load() : nil,
                                appGroupAvailable: available)
        // The app pushes a reload on every update; this is only a safety net.
        completion(Timeline(entries: [entry], policy: .after(nextRefresh(after: now))))
    }
}

struct SharedEntryView: View {
    @Environment(\.widgetFamily) private var family
    var entry: SharedEntry

    private var palette: WidgetPalette {
        WidgetPalette(entry.snapshot?.theme, isSelf: entry.isSelfWidget)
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

struct SharedWidget: Widget {
    var body: some WidgetConfiguration {
        StaticConfiguration(kind: "PlannerSharedDay", provider: SharedProvider()) { entry in
            SharedEntryView(entry: entry)
        }
        .configurationDisplayName("Shared day")
        .description("The other person's categories, progress and notes.")
        .supportedFamilies([.systemSmall, .systemMedium, .systemLarge])
        .contentMarginsDisabled()
    }
}
