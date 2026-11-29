package dev.planner.app

import com.getcapacitor.JSObject
import com.getcapacitor.Plugin
import com.getcapacitor.PluginCall
import com.getcapacitor.PluginMethod
import com.getcapacitor.annotation.CapacitorPlugin
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.runBlocking
import org.json.JSONObject

/**
 * JS bridge: the web app pushes a compact snapshot after loading the other
 * person's profile. See [WidgetData] for the exact JSON contract.
 */
@CapacitorPlugin(name = "PlannerWidget")
class PlannerWidgetPlugin : Plugin() {

    @PluginMethod
    fun update(call: PluginCall) {
        val snapshot = call.getString("snapshot")?.trim()
        if (snapshot.isNullOrEmpty()) {
            call.reject("snapshot is required")
            return
        }
        // Bounded payload: a widget should never carry a whole chat or PDF.
        if (snapshot.length > 32_000) {
            call.reject("snapshot too large")
            return
        }
        try {
            JSONObject(snapshot)
        } catch (_: Exception) {
            call.reject("snapshot must be a JSON string")
            return
        }

        val app = context.applicationContext
        // commit() blocks on disk — keep it off the main thread and never
        // resolve before the snapshot is actually durable.
        val stored = try {
            runBlocking(Dispatchers.IO) { WidgetData.save(app, snapshot) }
        } catch (e: Exception) {
            call.reject("could not store snapshot: ${e.message}")
            return
        }
        if (!stored) {
            call.reject("could not store snapshot")
            return
        }
        // A refresh failure does not undo the write and must not be reported
        // as a storage failure to JS.
        try {
            PlannerWidget.refresh(app)
        } catch (_: Exception) {
            // No widget placed yet, or the host is unavailable.
        }
        call.resolve(JSObject())
    }
}
