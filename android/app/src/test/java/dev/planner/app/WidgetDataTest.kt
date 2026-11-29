package dev.planner.app

import org.junit.Assert.assertEquals
import org.junit.Assert.assertTrue
import org.junit.Test

/** Local JVM tests for the bridge snapshot parser (no Android runtime needed). */
class WidgetDataTest {

    @Test
    fun booleanDoneCountsAsCompletedAndDoesNotBecomeANote() {
        val snapshot = WidgetData.parse(
            """{"tasks":[{"title":"Finished","done":true},{"title":"Still open","done":false}]}""",
        )

        assertEquals(1, snapshot.categories.size)
        assertEquals("Tasks", snapshot.categories[0].name)
        assertEquals(1, snapshot.categories[0].done)
        assertEquals(2, snapshot.categories[0].total)
        assertEquals(listOf("Still open"), snapshot.notes)
    }

    @Test
    fun legacyNumericDoneStillWorks() {
        val snapshot = WidgetData.parse(
            """{"tasks":[{"title":"Finished","done":1},{"title":"Still open","done":0}]}""",
        )

        assertEquals(1, snapshot.categories[0].done)
        assertEquals(2, snapshot.categories[0].total)
        assertEquals(listOf("Still open"), snapshot.notes)
    }

    @Test
    fun booleanDoneWorksForCategoryCountsToo() {
        val snapshot = WidgetData.parse(
            """{"categories":[{"name":"Maths","done":true,"total":1}]}""",
        )

        assertEquals(1, snapshot.categories.size)
        assertEquals(1, snapshot.categories[0].done)
        assertEquals(1, snapshot.categories[0].total)
    }

    @Test
    fun legacyTasksDoNotDisplaceModernCategories() {
        val snapshot = WidgetData.parse(
            """{"categories":[{"name":"Maths","done":3,"total":5}],"tasks":[{"title":"Old task","done":false}]}""",
        )

        assertEquals(1, snapshot.categories.size)
        assertEquals("Maths", snapshot.categories[0].name)
        assertTrue(snapshot.notes.isEmpty())
    }

    @Test
    fun impossibleDatesAreRejected() {
        assertEquals("2026-02-28", WidgetData.parse("""{"date":"2026-02-28"}""").date)
        assertEquals("", WidgetData.parse("""{"date":"2026-02-31"}""").date)
        assertEquals("", WidgetData.parse("""{"date":"2026-04-31"}""").date)
        assertEquals("", WidgetData.parse("""{"date":"2026-13-01"}""").date)
    }
}
