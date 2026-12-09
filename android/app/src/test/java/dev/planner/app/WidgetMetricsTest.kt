package dev.planner.app

import org.junit.Assert.assertEquals
import org.junit.Assert.assertTrue
import org.junit.Test

/** Pure JVM tests: row budgets come from the placed height, never the width. */
class WidgetMetricsTest {

    @Test
    fun taskRowsFillShortAndTallTiles() {
        assertEquals(2, widgetMetrics(110f, 110f).taskRows)
        assertEquals(2, widgetMetrics(180f, 100f).taskRows)
        assertEquals(2, widgetMetrics(270f, 100f).taskRows)
        assertEquals(5, widgetMetrics(110f, 180f).taskRows)
        assertEquals(5, widgetMetrics(180f, 180f).taskRows)
        assertEquals(5, widgetMetrics(270f, 180f).taskRows)
        assertTrue(widgetMetrics(270f, 270f).taskRows >= 8)
    }

    @Test
    fun degenerateSizesStillFitAtLeastOneRow() {
        assertEquals(1, widgetMetrics(0f, 0f).taskRows)
        assertTrue(widgetMetrics(-10f, -10f).taskRows >= 1)
        assertTrue(widgetMetrics(Float.NaN, Float.NaN).taskRows >= 1)
        assertTrue(widgetMetrics(Float.POSITIVE_INFINITY, Float.NEGATIVE_INFINITY).taskRows >= 1)
    }

    @Test
    fun taskRowsNeverDecreaseAsHeightGrows() {
        for (w in listOf(110f, 180f, 270f)) {
            var previous = 0
            for (h in 80..400) {
                val rows = widgetMetrics(w, h.toFloat()).taskRows
                assertTrue("w=$w h=$h rows=$rows previous=$previous", rows >= previous)
                previous = rows
            }
        }
    }

    @Test
    fun categoryRowsHaveAFloorAndFitTallTiles() {
        for (w in listOf(110f, 180f, 270f)) {
            for (h in listOf(0f, -10f, 80f, 100f, 110f, 180f, 270f, Float.NaN)) {
                assertTrue(widgetMetrics(w, h).categoryRows >= 1)
            }
        }
        assertTrue(widgetMetrics(110f, 180f).categoryRows >= 4)
    }
}
