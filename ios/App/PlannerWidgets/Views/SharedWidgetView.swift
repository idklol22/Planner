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

    private let inset: CGFloat = 12
    private let rowHeight: CGFloat = 36

    private var limit: Int {
        switch layout {
        case .small: return 3
        case .medium: return 4
        case .large: return 8
        }
    }

    var body: some View {
        VStack(alignment: .leading, spacing: 6) {
            if let snapshot = snapshot {
                header(snapshot)
                categories(snapshot)
                notes(snapshot)
                Spacer(minLength: 0)
            } else {
                WidgetMessageView(
                    title: "Waiting for a shared day",
                    detail: "Open Planner to send their plan to this widget.",
                    palette: palette
                )
            }
        }
        .padding(inset)
        .frame(maxWidth: .infinity, maxHeight: .infinity, alignment: .topLeading)
    }

    private func header(_ snapshot: SharedSnapshot) -> some View {
        HStack(alignment: .firstTextBaseline, spacing: 6) {
            Text(snapshot.heading.isEmpty ? "Shared day" : snapshot.heading)
                .font(.system(size: layout == .small ? 15 : 17, weight: .semibold))
                .foregroundColor(palette.text)
                .lineLimit(1)
                .minimumScaleFactor(0.8)
            Spacer(minLength: 2)
            Text(dateLabel(snapshot))
                .font(.system(size: 12))
                .foregroundColor(palette.muted)
                .lineLimit(1)
        }
    }

    private func dateLabel(_ snapshot: SharedSnapshot) -> String {
        SharedWidgetLogic.dateLabel(snapshot.date, now: now)
    }

    @ViewBuilder
    private func categories(_ snapshot: SharedSnapshot) -> some View {
        if snapshot.categories.isEmpty {
            Text("No categories shared yet")
                .font(.system(size: 13))
                .foregroundColor(palette.muted)
                .frame(maxWidth: .infinity, alignment: .leading)
        } else {
            ForEach(Array(snapshot.categories.prefix(limit).enumerated()), id: \.offset) { _, category in
                categoryRow(category)
            }
            if snapshot.categories.count > limit {
                Text("+\(snapshot.categories.count - limit) more")
                    .font(.system(size: 12))
                    .foregroundColor(palette.faint)
            }
        }
    }

    private func categoryRow(_ category: SharedCategory) -> some View {
        VStack(alignment: .leading, spacing: 4) {
            HStack(spacing: 6) {
                Text(category.name.isEmpty ? "Untitled" : category.name)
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
                        .frame(width: geometry.size.width * CGFloat(SharedWidgetLogic.fraction(category)))
                }
            }
            .frame(height: 4)
        }
        .frame(height: rowHeight)
    }

    @ViewBuilder
    private func notes(_ snapshot: SharedSnapshot) -> some View {
        if layout != .small, let note = snapshot.notes.first, !note.isEmpty {
            Text(note)
                .font(.system(size: 12))
                .foregroundColor(palette.muted)
                .lineLimit(layout == .large ? 2 : 1)
                .padding(.top, 2)
        }
    }
}
