package dev.planner.app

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
    // Task rows are 48dp so the check target meets the 48dp minimum. Fixed sizes (do not band them: a band jump would make a taller widget show
    // fewer rows).
    val paddingDp = 8
    val headerDp = 36
    val taskRowDp = 48
    val categoryRowDp = 40
    val usable = (h - 2 * paddingDp - headerDp).coerceAtLeast(taskRowDp.toFloat())
    val taskRows = (usable / taskRowDp).toInt().coerceIn(1, 12)
    val categoryRows = (usable / categoryRowDp).toInt().coerceIn(1, 6)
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
