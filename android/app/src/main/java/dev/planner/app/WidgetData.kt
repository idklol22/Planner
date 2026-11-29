package dev.planner.app

import android.content.Context
import androidx.compose.ui.graphics.Color
import org.json.JSONArray
import org.json.JSONObject

/**
 * The home-screen widget renders the *other* person's shared progress.
 *
 * ── Snapshot contract (v1) ─────────────────────────────────────────────────────
 * The app sends a JSON **string** to `PlannerWidget.update({ snapshot })`:
 *
 * ```json
 * {
 *   "date": "2026-11-29",
 *   "heading": "Their day",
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
 * - `date`: `YYYY-MM-DD`; displayed as a short "Nov 29" caption. Optional.
 * - `heading`: short title; defaults to "Their day". Optional.
 * - `categories`: the shared categories and their completed-task counts.
 *   `name` is required per row; `done` is clamped to `[0, total]` and
 *   `total` is raised to at least `done`. At most 6 rows are read.
 * - `notes`: optional short lines, at most 2 are rendered.
 * - `theme`: optional app theme tokens (hex colours, `dark` boolean). When
 *   absent the widget uses the app's default Wabi palette.
 *
 * Legacy Android snapshots (an earlier task-list shape) are still accepted:
 * `{ "date", "heading", "tasks": [{ "title", "time", "done" }] }`. They are
 * folded into one "Tasks" category and their open tasks become notes.
 * ──────────────────────────────────────────────────────────────────────────────
 */
data class WidgetCategory(
    val name: String,
    val done: Int,
    val total: Int,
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
    /** False until the app has pushed at least one snapshot: shows a loading hint. */
    val received: Boolean,
) {
    val isEmpty: Boolean get() = categories.isEmpty() && notes.isEmpty()
}

/** Parses and stores the snapshot JSON pushed from the web app. */
object WidgetData {
    const val PREFS = "planner_widget"
    const val KEY = "snapshot"
    private const val KEY_RECEIVED = "snapshot_received"

    private const val DEFAULT_HEADING = "Their day"

    private val DARK = WidgetTheme(
        bg = Color(0xFF0B0B0A.toInt()),
        surface = Color(0xFF191916.toInt()),
        text = Color(0xFFE9E6DD.toInt()),
        muted = Color(0xFFA5A296.toInt()),
        accent = Color(0xFF6DF0A0.toInt()),
    )

    private val LIGHT = WidgetTheme(
        bg = Color(0xFFF5F8FE.toInt()),
        surface = Color(0xFFEEF3FC.toInt()),
        text = Color(0xFF0B2A6E.toInt()),
        muted = Color(0xFF3B5B9C.toInt()),
        accent = Color(0xFF1D5FE0.toInt()),
    )

    /** Nothing pushed yet — the widget shows an "open Planner" hint. */
    fun empty(): WidgetSnapshot = WidgetSnapshot(
        date = "",
        heading = DEFAULT_HEADING,
        categories = emptyList(),
        notes = emptyList(),
        theme = DARK,
        received = false,
    )

    fun load(context: Context): WidgetSnapshot {
        val prefs = context.getSharedPreferences(PREFS, Context.MODE_PRIVATE)
        val raw = prefs.getString(KEY, null)
        if (raw.isNullOrBlank()) return empty()
        return try {
            parse(raw).copy(received = true)
        } catch (_: Exception) {
            // A half-written or corrupt snapshot must never break the widget.
            empty().copy(received = true)
        }
    }

    fun save(context: Context, raw: String) {
        context.getSharedPreferences(PREFS, Context.MODE_PRIVATE).edit()
            .putString(KEY, raw)
            .putBoolean(KEY_RECEIVED, true)
            .apply()
    }

    private fun parse(raw: String): WidgetSnapshot {
        val json = JSONObject(raw)
        val theme = parseTheme(json.optJSONObject("theme"))
        val categories = mutableListOf<WidgetCategory>()
        val notes = mutableListOf<String>()

        val array = json.optJSONArray("categories")
        if (array != null) {
            for (i in 0 until array.length()) {
                val row = array.optJSONObject(i) ?: continue
                val name = text(row, "name")
                if (name.isEmpty()) continue
                val done = count(row, "done", count(row, "completed", 0))
                val total = maxOf(count(row, "total", count(row, "count", done)), done)
                categories.add(WidgetCategory(name, done, total))
            }
        }

        val noteArray = json.optJSONArray("notes")
        if (noteArray != null) {
            for (i in 0 until noteArray.length()) {
                val note = noteArray.optString(i, "").trim()
                if (note.isNotEmpty()) notes.add(note)
            }
        }

        // Older Android builds sent a task list instead of categories.
        val tasks = json.optJSONArray("tasks")
        if (tasks != null && tasks.length() > 0) {
            var doneCount = 0
            for (i in 0 until tasks.length()) {
                val task = tasks.optJSONObject(i) ?: continue
                if (count(task, "done", 0) > 0) doneCount++
                else {
                    val title = text(task, "title")
                    val time = text(task, "time")
                    if (title.isNotEmpty()) {
                        notes.add(if (time.isEmpty()) title else "$title · $time")
                    }
                }
            }
            categories.add(0, WidgetCategory("Tasks", doneCount, tasks.length()))
        }

        return WidgetSnapshot(
            date = text(json, "date"),
            heading = text(json, "heading", DEFAULT_HEADING),
            categories = categories.take(6),
            notes = notes.take(4),
            theme = theme,
            received = true,
        )
    }

    private fun text(obj: JSONObject, key: String, fallback: String = ""): String =
        obj.optString(key, fallback).trim().ifEmpty { fallback }

    private fun count(obj: JSONObject, key: String, fallback: Int): Int {
        val value = obj.opt(key) ?: return fallback
        return when (value) {
            is Number -> value.toDouble().toInt().coerceAtLeast(0)
            is String -> value.toIntOrNull()?.coerceAtLeast(0) ?: fallback
            else -> fallback
        }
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
}
