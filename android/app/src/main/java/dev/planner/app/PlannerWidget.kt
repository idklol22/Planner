package dev.planner.app

import android.content.Context
import androidx.compose.runtime.Composable
import androidx.compose.ui.unit.DpSize
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import androidx.glance.GlanceId
import androidx.glance.GlanceModifier
import androidx.glance.LocalSize
import androidx.glance.appwidget.GlanceAppWidget
import androidx.glance.appwidget.GlanceAppWidgetManager
import androidx.glance.appwidget.LinearProgressIndicator
import androidx.glance.appwidget.SizeMode
import androidx.glance.appwidget.cornerRadius
import androidx.glance.appwidget.provideContent
import androidx.glance.background
import androidx.glance.layout.Alignment
import androidx.glance.layout.Box
import androidx.glance.layout.Column
import androidx.glance.layout.Row
import androidx.glance.layout.fillMaxSize
import androidx.glance.layout.fillMaxWidth
import androidx.glance.layout.height
import androidx.glance.layout.padding
import androidx.glance.layout.size
import androidx.glance.text.FontWeight
import androidx.glance.text.Text
import androidx.glance.text.TextStyle
import androidx.glance.unit.ColorProvider
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.launch

/** Home-screen widget showing the other person's shared categories and progress. */
class PlannerWidget : GlanceAppWidget() {

    /** Small / medium / large layouts; LocalSize drives how much we show in each. */
    override val sizeMode: SizeMode = SizeMode.Responsive(
        setOf(
            DpSize(160.dp, 110.dp),
            DpSize(260.dp, 160.dp),
            DpSize(380.dp, 230.dp),
        ),
    )

    override suspend fun provideGlance(context: Context, id: GlanceId) {
        val snapshot = WidgetData.load(context)
        provideContent { WidgetBody(snapshot) }
    }

    companion object {
        /** Called by the JS bridge after a fresh snapshot is stored. */
        fun refresh(context: Context) {
            CoroutineScope(Dispatchers.IO).launch {
                try {
                    val manager = GlanceAppWidgetManager(context.applicationContext)
                    val widget = PlannerWidget()
                    manager.getGlanceIds(PlannerWidget::class.java).forEach { id ->
                        widget.update(context.applicationContext, id)
                    }
                } catch (_: Exception) {
                    // No widget placed yet, or the host is unavailable.
                }
            }
        }
    }
}

@Composable
private fun WidgetBody(snapshot: WidgetSnapshot) {
    val compact = LocalSize.current.width < 230.dp
    val theme = snapshot.theme
    val ink = ColorProvider(theme.text)
    val dim = ColorProvider(theme.muted)
    val accent = ColorProvider(theme.accent)

    Column(
        modifier = GlanceModifier
            .fillMaxSize()
            .background(ColorProvider(theme.bg))
            .padding(if (compact) 10.dp else 14.dp),
    ) {
        Row(
            modifier = GlanceModifier.fillMaxWidth().padding(bottom = if (compact) 6.dp else 10.dp),
            verticalAlignment = Alignment.Vertical.CenterVertically,
        ) {
            Column(modifier = GlanceModifier.defaultWeight()) {
                Text(
                    text = snapshot.heading,
                    style = TextStyle(
                        color = ink,
                        fontSize = if (compact) 14.sp else 17.sp,
                        fontWeight = FontWeight.Bold,
                    ),
                    maxLines = 1,
                )
                val caption = if (snapshot.date.isEmpty()) "Shared with you" else shortDate(snapshot.date)
                Text(
                    text = caption,
                    style = TextStyle(color = dim, fontSize = 10.sp),
                    maxLines = 1,
                )
            }
            Box(
                modifier = GlanceModifier
                    .size(if (compact) 6.dp else 8.dp)
                    .background(accent)
                    .cornerRadius(4.dp),
            ) {}
        }

        if (!snapshot.received) {
            Text(
                text = "Open Planner to see their progress",
                style = TextStyle(color = dim, fontSize = 12.sp),
                maxLines = 2,
            )
        } else if (snapshot.isEmpty) {
            Text(
                text = "No shared categories yet",
                style = TextStyle(color = dim, fontSize = 12.sp),
                maxLines = 2,
            )
        } else {
            for (category in snapshot.categories.take(if (compact) 2 else 5)) {
                CategoryRow(category, theme, compact)
            }

            val notes = snapshot.notes.take(if (compact) 1 else 2)
            if (notes.isNotEmpty()) {
                Text(
                    text = "Notes",
                    style = TextStyle(
                        color = dim,
                        fontSize = 10.sp,
                        fontWeight = FontWeight.Medium,
                    ),
                    modifier = GlanceModifier.padding(top = if (compact) 5.dp else 8.dp),
                    maxLines = 1,
                )
                for (note in notes) {
                    Text(
                        text = "• ${note.take(46)}",
                        style = TextStyle(color = ink, fontSize = 11.sp),
                        maxLines = 1,
                    )
                }
            }
        }
    }
}

@Composable
private fun CategoryRow(category: WidgetCategory, theme: WidgetTheme, compact: Boolean) {
    val ink = ColorProvider(theme.text)
    val dim = ColorProvider(theme.muted)
    val accent = ColorProvider(theme.accent)

    Column(
        modifier = GlanceModifier
            .fillMaxWidth()
            .background(ColorProvider(theme.surface))
            .cornerRadius(8.dp)
            .padding(
                start = 8.dp,
                end = 8.dp,
                top = if (compact) 4.dp else 6.dp,
                bottom = if (compact) 6.dp else 9.dp,
            ),
    ) {
        Row(
            modifier = GlanceModifier.fillMaxWidth(),
            verticalAlignment = Alignment.Vertical.CenterVertically,
        ) {
            Text(
                text = category.name.take(24),
                style = TextStyle(
                    color = ink,
                    fontSize = if (compact) 11.sp else 12.sp,
                    fontWeight = FontWeight.Medium,
                ),
                modifier = GlanceModifier.defaultWeight(),
                maxLines = 1,
            )
            Text(
                text = "${category.done}/${category.total}",
                style = TextStyle(color = dim, fontSize = 10.sp),
                maxLines = 1,
            )
        }
        if (category.total > 0) {
            LinearProgressIndicator(
                progress = (category.done.toFloat() / category.total.toFloat()).coerceIn(0f, 1f),
                modifier = GlanceModifier
                    .fillMaxWidth()
                    .height(if (compact) 3.dp else 4.dp)
                    .padding(top = 3.dp),
                color = accent,
                backgroundColor = ColorProvider(theme.surface),
            )
        }
    }
}

/** "2026-11-29" → "Nov 29" without java.time (minSdk 23). */
private fun shortDate(raw: String): String {
    val parts = raw.split("-")
    if (parts.size != 3) return raw.take(10)
    val month = parts[1].toIntOrNull() ?: return raw.take(10)
    val day = parts[2].take(2).toIntOrNull() ?: return raw.take(10)
    val months = arrayOf(
        "Jan", "Feb", "Mar", "Apr", "May", "Jun",
        "Jul", "Aug", "Sep", "Oct", "Nov", "Dec",
    )
    if (month !in 1..12) return raw.take(10)
    return "${months[month - 1]} $day"
}
