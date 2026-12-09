package dev.planner.app

import org.junit.Assert.assertEquals
import org.junit.Assert.assertTrue
import org.junit.Test

/** Pure JVM tests: row budgets come from the placed height, never the width. */
class WidgetMetricsTest {

    @Test
    fun twoByTwoShowsAtLeastThreeTaskRows() {
        for (h in listOf(110f, 130f, 150f)) {
            val m = widgetMetrics(110f, h)
            assertTrue("h=$h rows=${m.taskRows}", m.taskRows >= 3)
            assertTrue("h=$h rowDp=${m.taskRowDp}", m.taskRowDp >= 26)
        }
    }

    @Test
    fun tallWidgetsKeepFullHeightRows() {
        for (h in listOf(250f, 270f, 320f, 400f)) {
            for (w in listOf(110f, 180f, 270f)) {
                val m = widgetMetrics(w, h)
                assertEquals("w=$w h=$h rowDp=${m.taskRowDp}", 48, m.taskRowDp)
            }
        }
    }

    @Test
    fun shortTilesUseTheCompactHeader() {
        val short = widgetMetrics(180f, 150f)
        assertEquals(24, short.headerDp)
        assertEquals(6, short.paddingDp)

        val tall = widgetMetrics(180f, 200f)
        assertEquals(36, tall.headerDp)
        assertEquals(8, tall.paddingDp)
    }

    @Test
    fun degenerateSizesStillFitAtLeastOneRow() {
        assertTrue(widgetMetrics(0f, 0f).taskRows >= 1)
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
                val m = widgetMetrics(w, h)
                assertTrue(m.categoryRows >= 1)
                assertTrue("w=$w h=$h rowDp=${m.categoryRowDp}", m.categoryRowDp in 26..40)
            }
        }
        assertTrue(widgetMetrics(110f, 180f).categoryRows >= 3)
    }
}
