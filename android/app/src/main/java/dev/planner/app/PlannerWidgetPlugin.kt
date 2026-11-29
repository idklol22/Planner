package dev.planner.app

import com.getcapacitor.JSObject
import com.getcapacitor.Plugin
import com.getcapacitor.PluginCall
import com.getcapacitor.PluginMethod
import com.getcapacitor.annotation.CapacitorPlugin
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.runBlocking
import org.json.JSONObject

private const val MAX_SNAPSHOT_BYTES = 32 * 1024

/**
 * JS bridge: the web app pushes a compact snapshot after loading the other
 * person's profile. See [WidgetData] for the exact JSON contract.
 */
@CapacitorPlugin(name = "PlannerWidget")
class PlannerWidgetPlugin : Plugin() {

    @PluginMethod
    fun update(call: PluginCall) {
        // The TS wrapper sends a JSON string; an already-parsed object is also
        // accepted, as on iOS. Serialize objects before they reach the store.
        val raw = call.getString("snapshot")?.trim()
            ?: call.getObject("snapshot")?.toString()
        if (raw.isNullOrEmpty()) {
            call.reject("snapshot is required")
            return
        }
        // Bridge payloads are untrusted. Cap them by UTF-8 bytes, not UTF-16
        // chars, so an emoji-heavy payload cannot smuggle in a larger snapshot.
        if (raw.toByteArray(Charsets.UTF_8).size > MAX_SNAPSHOT_BYTES) {
            call.reject("snapshot too large")
            return
        }
        val json = try {
            JSONObject(raw)
        } catch (_: Exception) {
            call.reject("snapshot must be a JSON object")
            return
        }
        // Both profiles use the same bridge key. This widget shows the other
        // person's progress, so an own-day push (including the legacy "Today"
        // heading) is a no-op: it must not replace a shared snapshot already
        // stored. See [WidgetData.isSelfPayload] and docs/SHARING.md.
        if (WidgetData.isSelfPayload(json)) {
            call.resolve(JSObject())
            return
        }

        val app = context.applicationContext
        // SharedPreferences.commit() is synchronous (unlike apply()) and may do
        // disk I/O. Keep it on the IO dispatcher and wait for its boolean
        // result so a failed write is reported to JS instead of looking fine.
        val stored = try {
            runBlocking(Dispatchers.IO) { WidgetData.save(app, raw) }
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
