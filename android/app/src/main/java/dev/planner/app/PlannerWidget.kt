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
import java.util.Calendar

/** One of the two home-screen widgets: "My day" (own tasks) or "Their progress" (shared day). */
interface PlannerWidgetHost {
    /** Which stored snapshot this widget renders. */
    val scope: WidgetScope

    /** A short spoken label used by the shared refresh queue. */
    fun describe(): String

    companion object {
        // One writer drains a conflated queue so a burst of bridge pushes
        // results in one RemoteViews swap per widget (no flicker, no
        // half-drawn frames), whichever widget the push was for.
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
                        // Both widget classes re-read from the same prefs, so a
                        // push refreshes every placed widget; each renders its
                        // own scope's snapshot.
                        for (widget in listOf(PlannerWidget(), MyDayWidget())) {
                            manager.getGlanceIds(widget::class.java).forEach { id ->
                                widget.update(app, id)
                            }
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

/**
 * Three static layouts: a small tile shows two categories, a medium tile
 * three, and a large tile five plus notes. No sizes are animated; the
 * launcher just picks the closest bucket.
 */
private val WIDGET_SIZES = SizeMode.Responsive(
    setOf(
        DpSize(160.dp, 110.dp),
        DpSize(260.dp, 160.dp),
        DpSize(380.dp, 230.dp),
    ),
)

/** Home-screen widget showing the other person's shared categories and progress. */
class PlannerWidget : GlanceAppWidget(), PlannerWidgetHost {
    override val scope = WidgetScope.SHARED
    override fun describe(): String = "Their progress"
    override val sizeMode: SizeMode = WIDGET_SIZES

    override suspend fun provideGlance(context: Context, id: GlanceId) {
        provideContent {
            // update() only recomposes a live Glance session, so the stored
            // snapshot must be re-read inside the composition.
            val revision by WidgetData.revision.collectAsState()
            WidgetBody(remember(revision) { WidgetData.load(context, scope) }, scope)
        }
    }
}

/** Home-screen widget showing the owner's own tasks for today ("My day"). */
class MyDayWidget : GlanceAppWidget(), PlannerWidgetHost {
    override val scope = WidgetScope.SELF
    override fun describe(): String = "My day"
    override val sizeMode: SizeMode = WIDGET_SIZES

    override suspend fun provideGlance(context: Context, id: GlanceId) {
        provideContent {
            val revision by WidgetData.revision.collectAsState()
            WidgetBody(remember(revision) { WidgetData.load(context, scope) }, scope)
        }
    }
}

@Composable
private fun WidgetBody(snapshot: WidgetSnapshot, scope: WidgetScope) {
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
            // The theme bg now carries alpha, so the wallpaper shows through
            // instead of an opaque block of colour.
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
                Text(
                    text = caption(snapshot, scope),
                    style = TextStyle(color = dim, fontSize = captionSize),
                    maxLines = 1,
                )
            }
            // An accent dot reads as decoration everywhere except the shared
            // widget, where it sits next to the date. Dropped on the compact
            // tile, where it costs a row of padding for nothing.
            if (!compact && scope != WidgetScope.SHARED) {
                Box(
                    modifier = GlanceModifier
                        .size(if (large) 8.dp else 6.dp)
                        .background(accent)
                        .cornerRadius(4.dp)
                        // Purely decorative; an empty description keeps TalkBack
                        // from announcing an unlabelled coloured square.
                        .semantics { contentDescription = "" },
                ) {}
            }
        }

        when {
            !snapshot.received -> Hint(loadingHint(scope), dim, compact)
            snapshot.corrupt -> Hint("Couldn't read the latest update", dim, compact)
            snapshot.isEmpty -> Hint(emptyHint(scope), dim, compact)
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

/** The header caption: the shared widget says what it is; the own-day widget
 *  says when, and hides the dot, so neither looks like the other's clone. */
private fun caption(snapshot: WidgetSnapshot, scope: WidgetScope): String {
    if (scope == WidgetScope.SHARED) {
        return if (snapshot.date.isEmpty()) "Shared with you" else shortDate(snapshot.date)
    }
    return when {
        snapshot.date.isEmpty() -> "Today"
        snapshot.date == todayKey() -> "Today"
        else -> shortDate(snapshot.date)
    }
}

/** "2026-12-06" from the device clock, compared against the snapshot date. */
private fun todayKey(): String {
    val calendar = Calendar.getInstance()
    return "%04d-%02d-%02d".format(
        calendar.get(Calendar.YEAR),
        calendar.get(Calendar.MONTH) + 1,
        calendar.get(Calendar.DAY_OF_MONTH),
    )
}

private fun headerDescription(snapshot: WidgetSnapshot): String {
    val caption = if (snapshot.date.isEmpty()) "Shared with you" else shortDate(snapshot.date)
    return "${snapshot.heading}, $caption"
}

/** A per-scope loading hint: "My day" is about your own tasks, not theirs. */
private fun loadingHint(scope: WidgetScope): String =
    if (scope == WidgetScope.SELF) "Open Planner to see your day"
    else "Open Planner to see their progress"

/** A per-scope empty hint. */
private fun emptyHint(scope: WidgetScope): String =
    if (scope == WidgetScope.SELF) "No tasks for today yet"
    else "No shared categories yet"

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
            .cornerRadius(10.dp)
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