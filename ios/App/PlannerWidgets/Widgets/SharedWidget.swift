import SwiftUI
import WidgetKit

struct SharedEntry: TimelineEntry {
    var date: Date
    var snapshot: SharedSnapshot?
}

struct SharedProvider: TimelineProvider {
    func placeholder(in context: Context) -> SharedEntry {
        SharedEntry(date: Date(), snapshot: SharedSnapshot.sample)
    }

    func getSnapshot(in context: Context, completion: @escaping (SharedEntry) -> Void) {
        let stored = PlannerWidgetBridge.load()
        let shown = context.isPreview && stored == nil ? SharedSnapshot.sample : stored
        completion(SharedEntry(date: Date(), snapshot: shown))
    }

    func getTimeline(in context: Context, completion: @escaping (Timeline<SharedEntry>) -> Void) {
        let now = Date()
        let entry = SharedEntry(date: now, snapshot: PlannerWidgetBridge.load())
        // The app pushes a reload on every update; this is only a safety net.
        completion(Timeline(entries: [entry], policy: .after(nextRefresh(after: now))))
    }
}

struct SharedEntryView: View {
    @Environment(\.widgetFamily) private var family
    var entry: SharedEntry

    private var palette: WidgetPalette {
        WidgetPalette(entry.snapshot?.theme)
    }

    var body: some View {
        SharedWidgetView(
            snapshot: entry.snapshot,
            layout: family == .systemSmall ? .small : (family == .systemMedium ? .medium : .large),
            palette: palette,
            now: entry.date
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
