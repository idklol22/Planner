package dev.planner.app

import org.json.JSONObject
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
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
    fun doneAboveTotalIsClampedDown() {
        val snapshot = WidgetData.parse(
            """{"categories":[{"name":"Maths","done":9,"total":3}]}""",
        )

        assertEquals(1, snapshot.categories.size)
        assertEquals(3, snapshot.categories[0].done)
        assertEquals(3, snapshot.categories[0].total)
    }

    @Test
    fun negativeCountsNeverBecomeNegative() {
        val snapshot = WidgetData.parse(
            """{"categories":[{"name":"Maths","done":-4,"total":-5}]}""",
        )

        assertEquals(1, snapshot.categories.size)
        assertEquals(0, snapshot.categories[0].done)
        assertEquals(0, snapshot.categories[0].total)
    }

    @Test
    fun doneAboveNegativeTotalIsClampedToZero() {
        val snapshot = WidgetData.parse(
            """{"categories":[{"name":"Maths","done":9,"total":-2}]}""",
        )

        assertEquals(0, snapshot.categories[0].done)
        assertEquals(0, snapshot.categories[0].total)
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

    @Test
    fun selfPayloadIsStoredSeparatelyAndNotDropped() {
        val raw = """{"profile":"self","heading":"Today","categories":[{"name":"Maths","done":1,"total":2}]}"""

        assertTrue(WidgetData.isSelfPayload(JSONObject(raw)))
        // A self payload now has its own slot: the "My day" widget renders it.
        assertEquals(WidgetScope.SELF, WidgetScope.of(raw))
        val snapshot = WidgetData.parse(raw, "My day")
        assertFalse(snapshot.isEmpty)
        assertEquals("Today", snapshot.heading)
        assertEquals(1, snapshot.categories.size)
    }

    @Test
    fun scopeRoutingSendsSelfAndSharedToSeparateSlots() {
        assertEquals(WidgetScope.SELF, WidgetScope.of("""{"profile":"self"}"""))
        assertEquals(WidgetScope.SELF, WidgetScope.of("""{"profile":"me"}"""))
        // Legacy payloads predate `profile`: exactly "Today" is the own day.
        assertEquals(WidgetScope.SELF, WidgetScope.of("""{"heading":" Today "}"""))
        assertEquals(WidgetScope.SHARED, WidgetScope.of("""{"profile":"other"}"""))
        assertEquals(WidgetScope.SHARED, WidgetScope.of("""{"profile":"her"}"""))
        assertEquals(WidgetScope.SHARED, WidgetScope.of("""{"heading":"Their day"}"""))
        // An unparseable payload must never masquerade as self.
        assertEquals(WidgetScope.SHARED, WidgetScope.of("not json"))
    }

    @Test
    fun selfAliasAndLegacyTodayHeadingAreSelf() {
        assertTrue(WidgetData.isSelfPayload(JSONObject("""{"profile":"me","heading":"Their day"}""")))
        assertTrue(WidgetData.isSelfPayload(JSONObject("""{"heading":" Today "}""")))
        assertTrue(WidgetData.isSelfPayload(JSONObject("""{"heading":"today"}""")))
    }

    @Test
    fun sharedPayloadIsRenderedEvenWithAStaleTodayHeading() {
        val raw = """{"profile":"other","heading":"Today","categories":[{"name":"Maths","done":1,"total":2}]}"""

        assertFalse(WidgetData.isSelfPayload(JSONObject(raw)))
        assertFalse(WidgetData.isSelfPayload(JSONObject("""{"profile":"her"}""")))
        val snapshot = WidgetData.parse(raw)
        assertEquals(1, snapshot.categories.size)
        assertEquals("Maths", snapshot.categories[0].name)
    }

    @Test
    fun taskRowsWithIdsAreParsed() {
        val snapshot = WidgetData.parse(
            """{"profile":"self","tasks":[{"id":"a","title":"One","time":"","done":true},{"title":"No id"}]}""",
        )
        assertEquals(1, snapshot.tasks.size)
        assertEquals("a", snapshot.tasks[0].id)
        assertTrue(snapshot.tasks[0].done)
    }

    @Test
    fun pendingToggleLastWriteWinsAndOverlays() {
        val raw = """{"tasks":[{"id":"a","title":"One","done":false}]}"""
        val (next, done) = WidgetData.toggleInRaw(raw, "a")!!
        assertTrue(done)
        var pending = WidgetData.recordPending(org.json.JSONArray(), "a", true, 1L)
        pending = WidgetData.recordPending(pending, "a", false, 2L)
        assertEquals(1, pending.length())
        assertFalse(pending.getJSONObject(0).getBoolean("done"))
        assertTrue(WidgetData.overlayPending(next, pending).contains("\"done\":false"))
        assertEquals(0, WidgetData.withoutDrained(pending, pending).length())
    }
}
