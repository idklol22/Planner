package dev.planner.app

import android.content.Context
import androidx.compose.runtime.Composable
import androidx.compose.runtime.collectAsState
import androidx.compose.runtime.getValue
import androidx.compose.runtime.remember
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.unit.DpSize
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import androidx.glance.GlanceId
import androidx.glance.GlanceModifier
import androidx.glance.LocalSize
import androidx.glance.action.actionStartActivity
import androidx.glance.action.clickable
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
import androidx.glance.semantics.contentDescription
import androidx.glance.semantics.semantics
import androidx.glance.text.FontWeight
import androidx.glance.text.Text
import androidx.glance.text.TextStyle
import androidx.glance.unit.ColorProvider
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.SupervisorJob
import kotlinx.coroutines.channels.Channel
import kotlinx.coroutines.delay
import kotlinx.coroutines.launch

/** Home-screen widget showing the other person's shared categories and progress. */
class PlannerWidget : GlanceAppWidget() {

    /**
     * Three static layouts: a small tile shows two categories, a medium tile
     * three, and a large tile five plus notes. No sizes are animated; the
     * launcher just picks the closest bucket.
     */
    override val sizeMode: SizeMode = SizeMode.Responsive(
        setOf(
            DpSize(160.dp, 110.dp),
            DpSize(260.dp, 160.dp),
            DpSize(380.dp, 230.dp),
        ),
    )

    override suspend fun provideGlance(context: Context, id: GlanceId) {
        provideContent {
            // update() only recomposes a live Glance session, so the stored
            // snapshot must be re-read inside the composition.
            val revision by WidgetData.revision.collectAsState()
            WidgetBody(remember(revision) { WidgetData.load(context) })
        }
    }

    companion object {
        // One writer drains a conflated queue so a burst of bridge pushes
        // results in one RemoteViews swap (no flicker / half-drawn frames).
        private val scope = CoroutineScope(SupervisorJob() + Dispatchers.IO)
        private val requests = Channel<Unit>(Channel.CONFLATED)
        private var appContext: Context? = null

        init {
            scope.launch {
                for (ignored in requests) {
                    // Let a load + refresh burst settle before rendering.
                    delay(120L)
                    val app = appContext ?: continue
                    try {
                        val manager = GlanceAppWidgetManager(app)
                        val widget = PlannerWidget()
                        manager.getGlanceIds(PlannerWidget::class.java).forEach { id ->
                            widget.update(app, id)
                        }
                    } catch (_: Exception) {
                        // No widget placed yet, or the host is unavailable.
                    }
                }
            }
        }

        /** Called by the JS bridge after a fresh snapshot is stored. */
        fun refresh(context: Context) {
            appContext = context.applicationContext
            requests.trySend(Unit)
        }
    }
}

@Composable
private fun WidgetBody(snapshot: WidgetSnapshot) {
    val size = LocalSize.current
    val compact = size.width < 230.dp || size.height < 140.dp
    val large = size.width >= 330.dp && size.height >= 200.dp

    val padding = if (compact) 8.dp else if (large) 14.dp else 12.dp
    val titleSize = if (compact) 13.sp else if (large) 17.sp else 15.sp
    val captionSize = if (compact) 9.sp else 10.sp
    val maxRows = if (compact) 2 else if (large) 5 else 3
    val maxNotes = if (large) 2 else if (size.height >= 180.dp) 1 else 0

    val theme = snapshot.theme
    val ink = ColorProvider(theme.text)
    val dim = ColorProvider(theme.muted)
    val accent = ColorProvider(theme.accent)

    Column(
        modifier = GlanceModifier
            .fillMaxSize()
            .clickable(actionStartActivity<MainActivity>())
            // The whole tile is the tap target; give it a spoken label.
            .semantics { contentDescription = "Open Planner" }
            .background(ColorProvider(theme.bg))
            .padding(padding),
    ) {
        Row(
            modifier = GlanceModifier
                .fillMaxWidth()
                .padding(bottom = if (compact) 5.dp else 8.dp)
                .semantics { contentDescription = headerDescription(snapshot) },
            verticalAlignment = Alignment.Vertical.CenterVertically,
        ) {
            Column(modifier = GlanceModifier.defaultWeight()) {
                Text(
                    text = snapshot.heading,
                    style = TextStyle(
                        color = ink,
                        fontSize = titleSize,
                        fontWeight = FontWeight.Bold,
                    ),
                    maxLines = 1,
                )
                val caption = if (snapshot.date.isEmpty()) "Shared with you" else shortDate(snapshot.date)
                Text(
                    text = caption,
                    style = TextStyle(color = dim, fontSize = captionSize),
                    maxLines = 1,
                )
            }
            Box(
                modifier = GlanceModifier
                    .size(if (compact) 6.dp else 8.dp)
                    .background(accent)
                    .cornerRadius(4.dp)
                    // Purely decorative; an empty description keeps TalkBack
                    // from announcing an unlabelled coloured square.
                    .semantics { contentDescription = "" },
            ) {}
        }

        when {
            !snapshot.received -> Hint("Open Planner to see their progress", dim, compact)
            snapshot.corrupt -> Hint("Couldn't read the latest update", dim, compact)
            snapshot.isEmpty -> Hint("No shared categories yet", dim, compact)
            else -> {
                for (category in snapshot.categories.take(maxRows)) {
                    CategoryRow(category, theme, compact)
                }

                val notes = snapshot.notes.take(maxNotes)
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
                            modifier = GlanceModifier.semantics { contentDescription = note },
                            maxLines = 1,
                        )
                    }
                }
            }
        }
    }
}

@Composable
private fun Hint(message: String, color: ColorProvider, compact: Boolean) {
    Text(
        text = message,
        style = TextStyle(color = color, fontSize = if (compact) 11.sp else 12.sp),
        modifier = GlanceModifier.semantics { contentDescription = message },
        maxLines = 2,
    )
}

@Composable
private fun CategoryRow(category: WidgetCategory, theme: WidgetTheme, compact: Boolean) {
    val ink = ColorProvider(theme.text)
    val dim = ColorProvider(theme.muted)
    val accent = ColorProvider(theme.accent)
    val summary = "${category.name}, ${category.done} of ${category.total} done"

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
            )
            .semantics { contentDescription = summary },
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
                    .padding(top = 3.dp)
                    .semantics {
                        contentDescription = "Progress: ${category.done} of ${category.total} done"
                    },
                color = accent,
                // An opaque blend keeps the track visible on tinted surfaces
                // without a platform progress animation.
                backgroundColor = ColorProvider(trackColor(theme.surface, theme.muted)),
            )
        }
    }
}

private fun headerDescription(snapshot: WidgetSnapshot): String {
    val caption = if (snapshot.date.isEmpty()) "Shared with you" else shortDate(snapshot.date)
    return "${snapshot.heading}, $caption"
}

/** Blend the card surface with the muted ink for a deterministic track colour. */
private fun trackColor(surface: Color, muted: Color): Color = Color(
    red = surface.red * 0.72f + muted.red * 0.28f,
    green = surface.green * 0.72f + muted.green * 0.28f,
    blue = surface.blue * 0.72f + muted.blue * 0.28f,
    alpha = 1f,
)

/** "2026-11-29" → "Nov 29" without java.time (minSdk 23). */
private fun shortDate(raw: String): String {
    val parts = raw.split("-")
    if (parts.size != 3) return raw.take(10)
    val month = parts[1].toIntOrNull() ?: return raw.take(10)
    val day = parts[2].takeWhile { it.isDigit() }.toIntOrNull() ?: return raw.take(10)
    val months = arrayOf(
        "Jan", "Feb", "Mar", "Apr", "May", "Jun",
        "Jul", "Aug", "Sep", "Oct", "Nov", "Dec",
    )
    if (month !in 1..12) return raw.take(10)
    return "${months[month - 1]} $day"
}
