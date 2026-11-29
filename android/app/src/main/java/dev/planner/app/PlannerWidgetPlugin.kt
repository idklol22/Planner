package dev.planner.app

import com.getcapacitor.JSObject
import com.getcapacitor.Plugin
import com.getcapacitor.PluginCall
import com.getcapacitor.PluginMethod
import com.getcapacitor.annotation.CapacitorPlugin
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

        try {
            val app = context.applicationContext
            WidgetData.save(app, snapshot)
            PlannerWidget.refresh(app)
            call.resolve(JSObject())
        } catch (e: Exception) {
            call.reject("could not store snapshot: ${e.message}")
        }
    }
}
