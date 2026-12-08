package dev.planner.app

import android.content.Context
import androidx.compose.ui.graphics.Color
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.update
import org.json.JSONArray
import org.json.JSONObject
import java.util.Calendar
import java.util.TimeZone

/**
 * The home-screen widgets render the app's own day ("My day") or the *other*
 * person's shared progress ("Their day"). Both snapshots arrive through the
 * same bridge key, and each one is stored under its own prefs key, so a push
 * for one can never erase the other.
 *
 * ── Snapshot contract (v1) ─────────────────────────────────────────────────────
 * The app sends a JSON **string** or an already-parsed **object** to
 * `PlannerWidget.update({ snapshot })` (the bridge serializes objects):
 *
 * ```json
 * {
 *   "date": "2026-11-29",
 *   "heading": "Their day",
 *   "profile": "other",
 *   "categories": [
 *     { "name": "Maths", "done": 3, "total": 5 },
 *     { "name": "Reading", "done": 2, "total": 2 }
 *   ],
 *   "notes": ["Finish the revision sheet", "Bring calculator"],
 *   "theme": {
 *     "bg": "#0b0b0a", "surface": "#121210", "text": "#e9e6dd",
 *     "muted": "#a5a296", "accent": "#6df0a0", "dark": true
 *   }
 * }
 * ```
 *
 * - `profile`: `"self"` for the app's own day (alias `"me"`) or `"other"` for
 *   the shared day (alias `"her"`). Both payloads travel through this one
 *   bridge; the store routes them to separate keys. Older payloads have no
 *   `profile`, so `isSelfPayload` falls back to `heading`: exactly `"Today"`
 *   means self. See docs/SHARING.md.
 * - `date`: `YYYY-MM-DD`; displayed as a short "Nov 29" caption. Optional.
 * - `heading`: short title; defaults per widget ("My day" / "Their day").
 *   Optional.
 * - `categories`: the categories and their completed-task counts. `name` is
 *   required per row; `total` is never negative (capped at 9999) and `done` is
 *   clamped down to `total` (also never negative), so a stale count can never
 *   draw more than 100%. At most 6 rows are read.
 * - `notes`: optional short lines, at most 4 are rendered.
 * - `theme`: optional app theme tokens (hex colours, `dark` boolean). When
 *   absent the widget uses the app's default Wabi palette.
 *
 * Legacy snapshots (an earlier task-list shape) are still accepted:
 * `{ "date", "heading", "tasks": [{ "title", "time", "done" }] }`. They are
 * folded into one "Tasks" category and their open tasks become notes.
 *
 * Every field is defensive: a missing, null, wrongly typed or corrupt value
 * falls back to a safe default, and a completely unreadable payload renders a
 * gentle "couldn't read" state instead of crashing the widget host.
 * ──────────────────────────────────────────────────────────────────────────────
 */
data class WidgetCategory(
    val name: String,
    val done: Int,
    val total: Int,
)

/** A toggleable task row (own day only). `id` is the app's task id. */
data class WidgetTask(
    val id: String,
    val title: String,
    val time: String,
    val done: Boolean,
)

data class WidgetTheme(
    val bg: Color,
    val surface: Color,
    val text: Color,
    val muted: Color,
    val accent: Color,
)

data class WidgetSnapshot(
    val date: String,
    val heading: String,
    val categories: List<WidgetCategory>,
    val notes: List<String>,
    val theme: WidgetTheme,
    /** Own-day task rows that carry ids; empty for the shared day. */
    val tasks: List<WidgetTask> = emptyList(),
    /** False until the app has pushed at least one snapshot: shows a loading hint. */
    val received: Boolean,
    /** A stored payload existed but could not be parsed. */
    val corrupt: Boolean = false,
) {
    val isEmpty: Boolean get() = categories.isEmpty() && notes.isEmpty() && tasks.isEmpty()
}

/** The two independent snapshot slots: the app's own day and the shared day. */
enum class WidgetScope {
    /** The app's own day ("My day"). Pushed with `profile: "self"`. */
    SELF,

    /** The other person's shared day. Pushed with `profile: "other"`. */
    SHARED,
    ;

    companion object {
        /** The suite key a payload belongs to. Self payloads (and legacy
         *  "Today" headings) never overwrite a stored shared snapshot, and a
         *  self push never replaces the shared day. See docs/SHARING.md. */
        fun of(raw: String): WidgetScope {
            val json = try {
                JSONObject(raw)
            } catch (_: Exception) {
                // An unparseable payload must never masquerade as self.
                return SHARED
            }
            return if (WidgetData.isSelfPayload(json)) SELF else SHARED
        }
    }
}

/** Parses and stores the snapshots pushed from the web app. */
object WidgetData {
    const val PREFS = "planner_widget"

    /** Legacy key: the old single-snapshot store always held the shared day. */
    private const val LEGACY_KEY = "snapshot"

    /** Key for the app's own day. */
    const val SELF_KEY = "snapshot.self"

    /** Key for the other person's shared day. */
    const val SHARED_KEY = "snapshot.shared"

    /** Bumped after every successful save so a live widget session re-reads. */
    val revision = MutableStateFlow(0)

    private const val DEFAULT_SELF_HEADING = "My day"
    private const val DEFAULT_SHARED_HEADING = "Shared day"
    private const val MAX_CATEGORIES = 6
    private const val MAX_NOTES = 4
    private const val MAX_NAME = 32
    private const val MAX_HEADING = 40
    private const val MAX_NOTE = 120
    private const val MAX_COUNT = 9_999
    private const val MAX_TEXT = 200
    private const val MAX_TASKS = 12
    private const val MAX_ID = 64

    /** Pending home-screen toggles awaiting the app: [{taskId, done, timestamp}]. */
    const val PENDING_KEY = "widget.pendingToggles"
    private val lock = Any()

    // The whole card blends with the wallpaper: the root background sits at
    // ~80% and the row surfaces at ~70%, so both the tile and its rows let
    // the wallpaper through (launchers tint widgets on Android 12+ anyway,
    // and an opaque block of colour is what makes a widget look pasted on).
    // Text and the accent stay fully opaque so contrast never depends on
    // what is behind the widget.
    private val DARK = WidgetTheme(
        bg = Color(0xCC0B0B0A.toInt()),
        surface = Color(0xB32A2A25.toInt()),
        text = Color(0xFFE9E6DD.toInt()),
        muted = Color(0xFFA5A296.toInt()),
        accent = Color(0xFF6DF0A0.toInt()),
    )

    private val LIGHT = WidgetTheme(
        bg = Color(0xCCF5F8FE.toInt()),
        surface = Color(0xB3E2EAF8.toInt()),
        text = Color(0xFF0B2A6E.toInt()),
        muted = Color(0xFF3B5B9C.toInt()),
        accent = Color(0xFF1D5FE0.toInt()),
    )

    /** Nothing pushed yet — the widget shows an "open Planner" hint. */
    fun empty(defaultHeading: String): WidgetSnapshot = WidgetSnapshot(
        date = "",
        heading = defaultHeading,
        categories = emptyList(),
        notes = emptyList(),
        theme = DARK,
        received = false,
    )

    fun load(context: Context, scope: WidgetScope): WidgetSnapshot {
        val defaultHeading =
            if (scope == WidgetScope.SELF) DEFAULT_SELF_HEADING else DEFAULT_SHARED_HEADING
        val raw = try {
            val prefs = context.getSharedPreferences(PREFS, Context.MODE_PRIVATE)
            val key = when (scope) {
                WidgetScope.SELF -> SELF_KEY
                // Older builds kept the single shared snapshot under LEGACY_KEY.
                WidgetScope.SHARED ->
                    if (prefs.contains(SHARED_KEY)) SHARED_KEY else LEGACY_KEY
            }
            prefs.getString(key, null)
        } catch (_: Exception) {
            null
        }
        if (raw.isNullOrBlank()) return empty(defaultHeading)
        return try {
            parse(raw, defaultHeading).copy(received = true)
        } catch (_: Exception) {
            // A half-written or corrupt snapshot must never break the widget.
            empty(defaultHeading).copy(received = true, corrupt = true)
        }
    }

    /**
     * Writes synchronously so a bridge push cannot report success when the
     * snapshot never reached disk. Must be called off the main thread:
     * [android.content.SharedPreferences.Editor.commit] blocks on storage.
     * Returns false when the write failed; the caller must reject in that case.
     */
    fun save(context: Context, raw: String, scope: WidgetScope): Boolean {
        val key = if (scope == WidgetScope.SELF) SELF_KEY else SHARED_KEY
        val value = if (scope == WidgetScope.SELF) overlayPending(raw, pendingToggles(context)) else raw
        return context.getSharedPreferences(PREFS, Context.MODE_PRIVATE).edit()
            .putString(key, value)
            .commit()
            .also { saved -> if (saved) revision.update { it + 1 } }
    }

    /**
     * Both profiles are pushed through the same bridge key, but the store is
     * keyed: a self payload goes to [SELF_KEY] and an `"other"` payload to
     * [SHARED_KEY]. Older payloads have no `profile`, so fall back to
     * `heading`: exactly `"Today"` means self. `"other"` / `"her"` and
     * everything else are shared days. See docs/SHARING.md.
     */
    internal fun isSelfPayload(json: JSONObject): Boolean {
        val marker = clean(json.optString("profile", "")).lowercase()
        if (marker.isNotEmpty()) return marker == "self" || marker == "me"
        return clean(json.optString("heading", "")).lowercase() == "today"
    }

    /** Visible to local JVM tests; parsed input is pure JSON with no Android calls. */
    internal fun parse(raw: String, defaultHeading: String = DEFAULT_SHARED_HEADING): WidgetSnapshot {
        val json = JSONObject(raw)
        val theme = parseTheme(json.optJSONObject("theme"))
        val categories = mutableListOf<WidgetCategory>()
        val notes = mutableListOf<String>()

        val array = json.optJSONArray("categories")
        val categoryCount = minOf(array?.length() ?: 0, MAX_CATEGORIES)
        for (i in 0 until categoryCount) {
            val row = array?.optJSONObject(i) ?: continue
            val name = text(row, "name").take(MAX_NAME)
            if (name.isEmpty()) continue
            val rawDone = count(row, "done", count(row, "completed", 0))
            // count() already keeps both values >= 0; clamp done *down* to
            // total (as iOS does) so a stale count cannot exceed 100%.
            val total = count(row, "total", count(row, "count", rawDone))
                .coerceAtMost(MAX_COUNT)
            val done = minOf(rawDone, total)
            categories.add(WidgetCategory(name, done, total))
        }

        val noteArray = json.optJSONArray("notes")
        if (noteArray != null) {
            val noteCount = minOf(noteArray.length(), MAX_NOTES * 2)
            for (i in 0 until noteCount) {
                val note = clean(noteArray.optString(i, "")).take(MAX_NOTE)
                if (note.isNotEmpty()) notes.add(note)
            }
        }

        // Older builds sent a task list instead of categories. Only use the
        // fallback when there are no modern rows, otherwise the synthetic
        // "Tasks" row would steal one of the compact widget slots.
        if (categories.isEmpty()) {
            val tasks = json.optJSONArray("tasks")
            if (tasks != null) {
                val taskCount = minOf(tasks.length(), MAX_CATEGORIES * 4)
                var doneCount = 0
                var total = 0
                for (i in 0 until taskCount) {
                    val task = tasks.optJSONObject(i) ?: continue
                    total++
                    // JS sends a real JSON boolean; older senders used 0/1.
                    val done = task.optBoolean("done", false) || count(task, "done", 0) > 0
                    if (done) {
                        doneCount++
                    } else {
                        val title = text(task, "title").take(MAX_NOTE)
                        val time = text(task, "time").take(16)
                        if (title.isNotEmpty()) {
                            notes.add(if (time.isEmpty()) title else "$title · $time")
                        }
                    }
                }
                if (total > 0) categories.add(0, WidgetCategory("Tasks", doneCount, total))
            }
        }

        val idTasks = mutableListOf<WidgetTask>()
        val taskArray = json.optJSONArray("tasks")
        if (taskArray != null) {
            for (i in 0 until minOf(taskArray.length(), MAX_TASKS)) {
                val task = taskArray.optJSONObject(i) ?: continue
                val id = task.optString("id", "").trim().take(MAX_ID)
                val title = text(task, "title").take(MAX_NOTE)
                if (id.isEmpty() || title.isEmpty()) continue
                idTasks.add(
                    WidgetTask(
                        id, title, text(task, "time").take(16),
                        task.optBoolean("done", false),
                    ),
                )
            }
        }

        return WidgetSnapshot(
            tasks = idTasks,
            date = cleanDate(text(json, "date")),
            heading = text(json, "heading", defaultHeading).take(MAX_HEADING)
                .ifEmpty { defaultHeading },
            categories = categories.take(MAX_CATEGORIES),
            notes = notes.take(MAX_NOTES),
            theme = theme,
            received = true,
        )
    }

    /** Trim, drop control characters/newlines and collapse runs of whitespace. */
    private fun clean(raw: String?, fallback: String = ""): String {
        if (raw.isNullOrBlank()) return fallback
        val out = StringBuilder(64)
        var pendingSpace = false
        for (ch in raw) {
            if (ch.isWhitespace() || ch.isISOControl()) {
                pendingSpace = out.isNotEmpty()
                continue
            }
            if (out.length >= MAX_TEXT) break
            if (pendingSpace) out.append(' ')
            pendingSpace = false
            out.append(ch)
        }
        return out.toString().trim().ifEmpty { fallback }
    }

    private fun text(obj: JSONObject, key: String, fallback: String = ""): String =
        clean(obj.optString(key, fallback), fallback)

    private fun count(obj: JSONObject, key: String, fallback: Int): Int {
        val value = obj.opt(key) ?: return fallback
        val number = when (value) {
            // JSON serializers emit `done: true/false`, not just 0/1.
            is Boolean -> if (value) 1.0 else 0.0
            is Number -> {
                val double = value.toDouble()
                if (!double.isFinite()) return fallback
                double
            }
            is String -> value.trim().toDoubleOrNull()?.takeIf { it.isFinite() } ?: return fallback
            else -> return fallback
        }
        return number.coerceAtLeast(0.0).toInt().coerceAtMost(MAX_COUNT)
    }

    /** Only a real YYYY-MM-DD date is used for the caption. */
    private fun cleanDate(raw: String): String {
        if (raw.isEmpty()) return ""
        val parts = raw.split("-")
        if (parts.size != 3) return ""
        val year = parts[0].toIntOrNull() ?: return ""
        val month = parts[1].toIntOrNull() ?: return ""
        val day = parts[2].takeWhile { it.isDigit() }.toIntOrNull() ?: return ""
        if (year !in 2000..2100 || month !in 1..12 || day !in 1..31) return ""
        // Lenient parsing silently rolls 2026-02-31 into March; reject it.
        val calendar = Calendar.getInstance(TimeZone.getTimeZone("UTC"))
        calendar.isLenient = false
        try {
            calendar.clear()
            calendar.set(year, month - 1, day)
            calendar.timeInMillis
        } catch (_: Exception) {
            return ""
        }
        return "$year-${month.toString().padStart(2, '0')}-${day.toString().padStart(2, '0')}"
    }

    private fun parseTheme(json: JSONObject?): WidgetTheme {
        if (json == null) return DARK
        val dark = json.optBoolean("dark", true)
        val base = if (dark) DARK else LIGHT
        return WidgetTheme(
            bg = optColor(json, "bg", base.bg),
            surface = optColor(json, "surface", base.surface),
            text = optColor(json, "text", base.text),
            muted = optColor(json, "muted", base.muted),
            accent = optColor(json, "accent", base.accent),
        )
    }

    private fun optColor(obj: JSONObject, key: String, fallback: Color): Color =
        color(obj.optString(key, ""), fallback)

    private fun color(value: String?, fallback: Color): Color {
        var hex = value?.trim().orEmpty().removePrefix("#")
        if (hex.length == 6) hex = "FF$hex"
        if (hex.length != 8) return fallback
        return try {
            Color(hex.toLong(16).toInt())
        } catch (_: Exception) {
            fallback
        }
    }

    // -- Pending toggles ------------------------------------------------------

    /** Flip `done` of [taskId] inside a raw self snapshot. Null when absent. */
    internal fun toggleInRaw(raw: String, taskId: String): Pair<String, Boolean>? {
        val json = try { JSONObject(raw) } catch (_: Exception) { return null }
        val tasks = json.optJSONArray("tasks") ?: return null
        for (i in 0 until tasks.length()) {
            val task = tasks.optJSONObject(i) ?: continue
            if (task.optString("id", "") != taskId) continue
            val done = !task.optBoolean("done", false)
            task.put("done", done)
            return json.toString() to done
        }
        return null
    }

    /** Record a toggle; the newest write per task id wins. */
    internal fun recordPending(pending: JSONArray, taskId: String, done: Boolean, timestamp: Long): JSONArray {
        val out = JSONArray()
        for (i in 0 until pending.length()) {
            val entry = pending.optJSONObject(i) ?: continue
            if (entry.optString("taskId") != taskId) out.put(entry)
        }
        out.put(JSONObject().put("taskId", taskId).put("done", done).put("timestamp", timestamp))
        return out
    }

    /** Apply pending toggles on top of an incoming snapshot so a stale push
     *  from the app cannot undo a tap the app has not drained yet. */
    internal fun overlayPending(raw: String, pending: JSONArray): String {
        if (pending.length() == 0) return raw
        val json = try { JSONObject(raw) } catch (_: Exception) { return raw }
        val tasks = json.optJSONArray("tasks") ?: return raw
        val wanted = HashMap<String, Boolean>()
        for (i in 0 until pending.length()) {
            val entry = pending.optJSONObject(i) ?: continue
            wanted[entry.optString("taskId")] = entry.optBoolean("done")
        }
        for (i in 0 until tasks.length()) {
            val task = tasks.optJSONObject(i) ?: continue
            wanted[task.optString("id", "")]?.let { task.put("done", it) }
        }
        return json.toString()
    }

    /** Remove exactly the entries the app drained (same id and timestamp). */
    internal fun withoutDrained(pending: JSONArray, drained: JSONArray): JSONArray {
        val out = JSONArray()
        for (i in 0 until pending.length()) {
            val entry = pending.optJSONObject(i) ?: continue
            var gone = false
            for (j in 0 until drained.length()) {
                val d = drained.optJSONObject(j) ?: continue
                if (d.optString("taskId") == entry.optString("taskId") &&
                    d.optLong("timestamp") == entry.optLong("timestamp")
                ) gone = true
            }
            if (!gone) out.put(entry)
        }
        return out
    }

    private fun readPending(context: Context): JSONArray = try {
        JSONArray(
            context.getSharedPreferences(PREFS, Context.MODE_PRIVATE).getString(PENDING_KEY, null) ?: "[]",
        )
    } catch (_: Exception) {
        JSONArray()
    }

    fun pendingToggles(context: Context): JSONArray = synchronized(lock) { readPending(context) }

    /** Optimistically toggle a task in the stored own-day snapshot and queue it. */
    fun toggleTask(context: Context, taskId: String): Boolean = synchronized(lock) {
        val prefs = context.getSharedPreferences(PREFS, Context.MODE_PRIVATE)
        val raw = prefs.getString(SELF_KEY, null) ?: return false
        val (next, done) = toggleInRaw(raw, taskId) ?: return false
        val pending = recordPending(readPending(context), taskId, done, System.currentTimeMillis())
        prefs.edit().putString(SELF_KEY, next).putString(PENDING_KEY, pending.toString()).commit()
            .also { saved -> if (saved) revision.update { it + 1 } }
    }

    fun clearPending(context: Context, drained: JSONArray): Boolean = synchronized(lock) {
        val left = withoutDrained(readPending(context), drained)
        context.getSharedPreferences(PREFS, Context.MODE_PRIVATE).edit()
            .putString(PENDING_KEY, left.toString()).commit()
    }
}
