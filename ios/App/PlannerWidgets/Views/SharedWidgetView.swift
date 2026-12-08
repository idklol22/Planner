// The Shared day widget: the other person's categories and progress, nothing else.
// Plain SwiftUI so ios/WidgetTests can render it on macOS.
import SwiftUI

enum SharedLayout {
    case small, medium, large
}

struct SharedWidgetView: View {
    var snapshot: SharedSnapshot?
    var layout: SharedLayout
    var palette: WidgetPalette
    var now: Date = Date()
    /// Defaults to true so previews and macOS tests show the normal states.
    var appGroupAvailable: Bool = true

    @Environment(\.accessibilityReduceMotion) private var reduceMotion

    private let inset: CGFloat = 12
    private let spacing: CGFloat = 2
    private var headerHeight: CGFloat { 22 }
    private var rowHeight: CGFloat {
        switch layout {
        case .small: return 26
        // Intrinsic height of a 14pt title plus the 4pt bar and 4pt gap.
        case .medium: return 28
        case .large: return 30
        }
    }
    private var noteHeight: CGFloat {
        switch layout {
        case .small: return 0
        // A 12pt line plus its top padding; 16 clipped the descenders.
        case .medium: return 20
        case .large: return 30
        }
    }
    private var moreHeight: CGFloat { 14 }
    /// Conservative allowance for the gaps in the stack, kept out of the pure fit math.
    private var spacingAllowance: CGFloat {
        switch layout {
        case .small: return 12
        case .medium: return 14
        case .large: return 24
        }
    }
    private var categoryCap: Int {
        switch layout {
        case .small: return 3
        case .medium: return 4
        case .large: return 8
        }
    }
    private var showsNote: Bool { layout != .small }

    /// The card blends with the wallpaper: translucent bg and row surfaces
    /// (matching the Android widgets); text and accent stay opaque.
    private let cardOpacity: CGFloat = 0.80
    private let rowOpacity: CGFloat = 0.70

    var body: some View {
        GeometryReader { geometry in
            let height = max(geometry.size.height - inset * 2, 0)
            VStack(alignment: .leading, spacing: spacing) {
                if !appGroupAvailable {
                    // A signing problem outranks any cached or sample snapshot.
                    message
                } else if let snapshot = snapshot, !SharedWidgetLogic.isEmpty(snapshot) {
                    header(snapshot)
                    categories(snapshot, height: height)
                    notes(snapshot)
                    Spacer(minLength: 0)
                } else {
                    message
                }
            }
            .padding(inset)
            .frame(width: geometry.size.width, height: geometry.size.height, alignment: .topLeading)
            .background(palette.bg)
        }
    }

    /// An unavailable suite is a signing problem, not a loading or empty day.
    private var message: some View {
        if !appGroupAvailable {
            return WidgetMessageView(
                title: "Widget unavailable",
                detail: "Install the entitled IPA so the app and widget can share their App Group.",
                palette: palette
            )
        }
        // A missing snapshot is "loading"; a decoded but blank one is a calm empty state.
        // Wording follows the widget's own day (self) or the shared day.
        let own = palette.isSelfWidget
        return WidgetMessageView(
            title: snapshot == nil ? (own ? "Waiting for your day" : "Waiting for a shared day")
                                   : (own ? "Nothing due today" : "Nothing shared yet"),
            detail: snapshot == nil
                ? (own ? "Open Planner to send your day to this widget."
                       : "Open Planner to send the shared plan to this widget.")
                : (own ? "Your tasks and progress appear here once the Planner app has run."
                       : "Shared categories and notes will appear here once they are shared."),
            palette: palette
        )
    }

    private func header(_ snapshot: SharedSnapshot) -> some View {
        let title = SharedWidgetLogic.display(snapshot.heading, limit: 32)
        let date = SharedWidgetLogic.dateLabel(snapshot.date, now: now)
        return HStack(alignment: .firstTextBaseline, spacing: 6) {
            Text(title.isEmpty ? "Shared day" : title)
                .font(.system(size: layout == .small ? 15 : 17, weight: .semibold))
                .foregroundColor(palette.text)
                .lineLimit(1)
                .minimumScaleFactor(0.8)
            Spacer(minLength: 2)
            if !date.isEmpty {
                Text(date)
                    .font(.system(size: 12))
                    .foregroundColor(palette.muted)
                    .lineLimit(1)
            }
        }
        .frame(height: headerHeight)
        .accessibilityElement(children: .combine)
    }

    @ViewBuilder
    private func categories(_ snapshot: SharedSnapshot, height: CGFloat) -> some View {
        let total = snapshot.categories.count
        if total == 0 {
            Text("No categories shared yet")
                .font(.system(size: 13))
                .foregroundColor(palette.muted)
                .frame(maxWidth: .infinity, alignment: .leading)
                .accessibilityLabel("No categories shared yet")
        } else {
            let visible = SharedWidgetLogic.visibleRows(
                total: total, cap: categoryCap, height: height, rowHeight: rowHeight,
                headerHeight: headerHeight, noteHeight: hasNote(snapshot) ? noteHeight : 0,
                moreHeight: moreHeight, spacing: spacingAllowance)
            ForEach(0..<visible, id: \.self) { index in
                categoryRow(snapshot.categories[index])
            }
            if SharedWidgetLogic.hasOverflow(total: total, visible: visible) {
                Text("+\(total - visible) more")
                    .font(.system(size: 12))
                    .foregroundColor(palette.faint)
                    .frame(height: moreHeight, alignment: .top)
                    .accessibilityLabel("\(total - visible) more categories")
            }
        }
    }

    private func hasNote(_ snapshot: SharedSnapshot) -> Bool {
        guard showsNote, let note = snapshot.notes.first else { return false }
        return !SharedWidgetLogic.clean(note).isEmpty
    }

    private func categoryRow(_ category: SharedCategory) -> some View {
        let progress = CGFloat(SharedWidgetLogic.fraction(category))
        let visualName = SharedWidgetLogic.display(category.name)
        let spokenName = SharedWidgetLogic.label(category.name)
        let name = visualName.isEmpty ? "Untitled" : visualName
        let unit = category.total == 1 ? "task" : "tasks"
        let spoken = "\(spokenName.isEmpty ? "Untitled" : spokenName), \(category.done) of \(category.total) \(unit) complete"
        return VStack(alignment: .leading, spacing: 4) {
            HStack(spacing: 6) {
                Text(name.isEmpty ? "Untitled" : name)
                    .font(.system(size: layout == .small ? 13 : 14))
                    .foregroundColor(palette.text)
                    .lineLimit(1)
                    .minimumScaleFactor(0.85)
                Spacer(minLength: 4)
                Text("\(category.done)/\(category.total)")
                    .font(.system(size: 12).monospacedDigit())
                    .foregroundColor(palette.muted)
                    .lineLimit(1)
            }
            GeometryReader { geometry in
                ZStack(alignment: .leading) {
                    Capsule().fill(palette.faint.opacity(0.28))
                    Capsule().fill(palette.accent)
                        .frame(width: geometry.size.width * progress)
                        .animation(reduceMotion ? nil : Animation.easeInOut(duration: 0.25), value: progress)
                }
                .accessibilityHidden(true)
            }
            .frame(height: 4)
        }
        .frame(height: rowHeight)
        .accessibilityElement(children: .combine)
        .accessibilityLabel(spoken)
    }

    @ViewBuilder
    private func notes(_ snapshot: SharedSnapshot) -> some View {
        if hasNote(snapshot), let note = snapshot.notes.first {
            Text(SharedWidgetLogic.display(note, limit: 110))
                .font(.system(size: 12))
                .foregroundColor(palette.muted)
                .lineLimit(layout == .large ? 2 : 1)
                .frame(height: noteHeight, alignment: .top)
                .padding(.top, 2)
                .accessibilityLabel("Note: \(SharedWidgetLogic.label(note))")
        }
    }
}
