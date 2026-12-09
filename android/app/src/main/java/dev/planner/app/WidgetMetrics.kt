package dev.planner.app

import kotlin.math.max
import kotlin.math.min

data class WidgetMetrics(
    val compact: Boolean,
    val paddingDp: Int,
    val headerDp: Int,
    val taskRowDp: Int,
    val categoryRowDp: Int,
    val taskRows: Int,
    val categoryRows: Int,
)

/**
 * Derives layout sizes from the placed widget size.
 *
 * Width affects only [compact] (font/decoration choice). The row budget is a
 * height question so the same height shows the same number of rows at any width.
 */
fun widgetMetrics(widthDp: Float, heightDp: Float): WidgetMetrics {
    val w = if (widthDp.isFinite()) widthDp.coerceAtLeast(80f) else 80f
    val h = if (heightDp.isFinite()) heightDp.coerceAtLeast(80f) else 80f
    val compact = w < 180f || h < 150f

    // Short tiles trade header room for task rows: a 24dp header and 6dp
    // padding below 200dp, the roomier 36/8 above it.
    val tightHeader = h < 200f
    val paddingDp = if (tightHeader) 6 else 8
    val headerDp = if (tightHeader) 24 else 36
    val usable = (h - 2 * paddingDp - headerDp).coerceAtLeast(26f)

    // Owner rule: a 2x2 tile shows at least 3 task rows. Rows are at most
    // 48dp; short tiles shrink them towards the 26dp floor instead of
    // dropping a row. The list stays scrollable, so a partly visible third
    // row is still reachable when even 3 * 26dp does not fit.
    val taskRows = max(3, (usable / 48f).toInt()).coerceAtMost(12)
    val taskRowDp = min(48f, usable / taskRows).coerceAtLeast(26f).toInt()

    // Category rows get the same treatment inside their own 26..40dp range.
    val categoryRows = max(1, (usable / 40f).toInt()).coerceAtMost(6)
    val categoryRowDp = min(40f, usable / categoryRows).coerceAtLeast(26f).toInt()

    return WidgetMetrics(
        compact = compact,
        paddingDp = paddingDp,
        headerDp = headerDp,
        taskRowDp = taskRowDp,
        categoryRowDp = categoryRowDp,
        taskRows = taskRows,
        categoryRows = categoryRows,
    )
}
