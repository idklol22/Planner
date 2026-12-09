package dev.planner.app

import android.content.Context
import androidx.compose.runtime.Composable
import androidx.compose.runtime.collectAsState
import androidx.compose.runtime.getValue
import androidx.compose.runtime.remember
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.unit.Dp
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import androidx.glance.GlanceId
import androidx.glance.GlanceModifier
import androidx.glance.LocalSize
import androidx.glance.action.ActionParameters
import androidx.glance.action.actionParametersOf
import androidx.glance.action.actionStartActivity
import androidx.glance.appwidget.GlanceAppWidget
import androidx.glance.appwidget.GlanceAppWidgetManager
import androidx.glance.appwidget.LinearProgressIndicator
import androidx.glance.appwidget.SizeMode
import androidx.glance.appwidget.action.ActionCallback
import androidx.glance.appwidget.action.actionRunCallback
import androidx.glance.appwidget.cornerRadius
import androidx.glance.appwidget.lazy.LazyColumn
import androidx.glance.appwidget.lazy.items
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
import androidx.glance.layout.width
import androidx.glance.semantics.contentDescription
import androidx.glance.semantics.semantics
import androidx.glance.text.FontWeight
import androidx.glance.text.Text
import androidx.glance.text.TextDecoration
import androidx.glance.text.TextStyle
import androidx.glance.unit.ColorProvider
import androidx.glance.action.clickable
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.SupervisorJob
import kotlinx.coroutines.channels.Channel
import kotlinx.coroutines.delay
import kotlinx.coroutines.launch
import kotlinx.coroutines.withContext
import java.util.Calendar

/** One of the two home-screen widgets: "My day" (own tasks) or "Shared day" (shared day). */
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

/** Home-screen widget showing the other person's shared categories and progress. */
class PlannerWidget : GlanceAppWidget(), PlannerWidgetHost {
    override val scope = WidgetScope.SHARED
    override fun describe(): String = "Shared day"
    override val sizeMode: SizeMode = SizeMode.Exact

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
    override val sizeMode: SizeMode = SizeMode.Exact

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
    val m = widgetMetrics(size.width.value, size.height.value)
    val compact = m.compact
    val tightHeader = m.headerDp < 36
    val large = !m.compact && size.width >= 270.dp && size.height >= 180.dp

    val padding = m.paddingDp.dp
    val titleSize = when {
        tightHeader -> 12.sp
        compact -> 13.sp
        large -> 17.sp
        else -> 15.sp
    }
    val captionSize = if (tightHeader || compact) 8.sp else 10.sp
    val headerGap = if (tightHeader) 2.dp else 4.dp
    val headerH = m.headerDp
    val usable = size.height.value - 2 * m.paddingDp - headerH
    val shownCategories = snapshot.categories.size.coerceAtMost(m.categoryRows)
    val maxNotes = ((usable - shownCategories * m.categoryRowDp - 22) / 16).toInt().coerceIn(0, 2)
    // The "+N more" count lives in the header so it is visible without
    // scrolling the LazyColumn.
    val moreTasks =
        if (scope == WidgetScope.SELF) (snapshot.tasks.size - m.taskRows).coerceAtLeast(0) else 0
    val heading = snapshot.heading + if (moreTasks > 0) " · +$moreTasks" else ""
    val taskTextWidth = (size.width.value - 2 * m.paddingDp - 52f).coerceAtLeast(40f)

    val theme = snapshot.theme
    val ink = ColorProvider(theme.text)
    val dim = ColorProvider(theme.muted)
    val accent = ColorProvider(theme.accent)

    Box(
        modifier = GlanceModifier
            .fillMaxSize()
            .clickable(actionStartActivity<MainActivity>()),
    ) {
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
                .padding(bottom = headerGap)
                .semantics {
                    contentDescription = headerDescription(snapshot) +
                        if (moreTasks > 0) ", $moreTasks more tasks" else ""
                },
            verticalAlignment = Alignment.Vertical.CenterVertically,
        ) {
            Column(modifier = GlanceModifier.defaultWeight()) {
                Text(
                    text = heading,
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
            scope == WidgetScope.SELF && snapshot.tasks.isNotEmpty() -> {
                // Own day: toggleable rows. Each checkbox runs a callback and
                // never opens the app; the rest of the tile still does.
                LazyColumn(
                    modifier = GlanceModifier.fillMaxWidth().defaultWeight(),
                ) {
                    items(snapshot.tasks) { task ->
                        TaskRow(task, theme, m.compact, m.taskRowDp.dp, taskTextWidth)
                    }
                }
            }
            else -> {
                for (category in snapshot.categories.take(m.categoryRows)) {
                    CategoryRow(category, theme, compact, m.categoryRowDp.dp)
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
    if (scope == WidgetScope.SELF) "Open Planner to set up"
    else "Open Planner to set up"

/** A per-scope empty hint. */
private fun emptyHint(scope: WidgetScope): String =
    if (scope == WidgetScope.SELF) "No tasks for today yet"
    else "No shared categories yet"

private val TaskIdKey = ActionParameters.Key<String>("taskId")

/** Toggles a task from the home screen: optimistic local flip + queued for the app. */
class ToggleTaskAction : ActionCallback {
    override suspend fun onAction(context: Context, glanceId: GlanceId, parameters: ActionParameters) {
        val id = parameters[TaskIdKey] ?: return
        val app = context.applicationContext
        val saved = withContext(Dispatchers.IO) { WidgetData.toggleTask(app, id) }
        if (saved) {
            try {
                PlannerWidget().update(app, glanceId)
            } catch (_: Exception) {
                // The revision flow re-renders live sessions anyway.
            }
        }
    }
}

@Composable
private fun TaskRow(
    task: WidgetTask,
    theme: WidgetTheme,
    compact: Boolean,
    rowHeight: Dp,
    textWidthDp: Float,
) {
    val ink = ColorProvider(theme.text)
    val dim = ColorProvider(theme.muted)
    val accent = ColorProvider(theme.accent)
    val box = if (compact) 18.dp else 20.dp
    val fontSize = when {
        rowHeight < 36.dp -> 10.sp
        compact -> 11.sp
        else -> 12.sp
    }
    val label = if (task.time.isEmpty() || compact) task.title else "${task.time}  ${task.title}"
    // Glance's Text has no overflow parameter, so ellipsize to the space the
    // text column actually gets (roughly 0.55em per character).
    val maxChars = (textWidthDp / (fontSize.value * 0.55f)).toInt().coerceAtLeast(6)
    val labelText = if (label.length <= maxChars) label else label.take(maxChars - 1).trimEnd() + "…"
    Row(
        modifier = GlanceModifier.fillMaxWidth().height(rowHeight),
        verticalAlignment = Alignment.Vertical.CenterVertically,
    ) {
        Box(
            modifier = GlanceModifier
                .width(48.dp)
                .height(rowHeight)
                .clickable(
                    actionRunCallback<ToggleTaskAction>(actionParametersOf(TaskIdKey to task.id)),
                )
                .semantics {
                    contentDescription =
                        (if (task.done) "Mark not done: " else "Mark done: ") + task.title
                },
            contentAlignment = Alignment.Center,
        ) {
            Box(
                modifier = GlanceModifier
                    .size(box)
                    .background(if (task.done) accent else ColorProvider(trackColor(theme.surface, theme.muted)))
                    .cornerRadius(box / 2),
                contentAlignment = Alignment.Center,
            ) {
                if (task.done) {
                    Text(
                        text = "✓",
                        style = TextStyle(color = ColorProvider(Color(0xFF0B0B0A)), fontSize = 11.sp, fontWeight = FontWeight.Bold),
                    )
                }
            }
        }
        Text(
            text = labelText,
            style = TextStyle(
                color = if (task.done) dim else ink,
                fontSize = fontSize,
                textDecoration = if (task.done) TextDecoration.LineThrough else TextDecoration.None,
            ),
            modifier = GlanceModifier.defaultWeight().padding(start = 4.dp),
            maxLines = 1,
        )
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
private fun CategoryRow(category: WidgetCategory, theme: WidgetTheme, compact: Boolean, rowHeight: Dp) {
    val ink = ColorProvider(theme.text)
    val dim = ColorProvider(theme.muted)
    val accent = ColorProvider(theme.accent)
    val summary = "${category.name}, ${category.done} of ${category.total} done"
    // The row budget can shrink to 26dp; trim the padding and progress bar
    // with it so the two text lines are never clipped.
    val tight = rowHeight < 32.dp

    Column(
        modifier = GlanceModifier
            .fillMaxWidth()
            .height(rowHeight)
            .background(ColorProvider(theme.surface))
            .cornerRadius(10.dp)
            .padding(
                start = 8.dp,
                end = 8.dp,
                top = if (tight) 2.dp else if (compact) 4.dp else 5.dp,
                bottom = if (tight) 2.dp else if (compact) 4.dp else 6.dp,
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
                    .height(if (tight) 2.dp else if (compact) 3.dp else 4.dp)
                    .padding(top = if (tight) 1.dp else 3.dp)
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
