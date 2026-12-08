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
 * JS bridge: the web app pushes a compact snapshot after loading either the
 * owner's own day or the other person's profile. See [WidgetData] for the exact
 * JSON contract. The payload's `profile` decides which stored slot it lands in,
 * so the two home-screen widgets never overwrite each other's data.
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
        // Both profiles use the same bridge key, but the store is keyed: a
        // self push lands in the "My day" slot and an "other" push in the
        // shared slot. Neither can erase the other widget's data.
        // See [WidgetScope.of] and docs/SHARING.md.
        val scope = WidgetScope.of(raw)

        val app = context.applicationContext
        // SharedPreferences.commit() is synchronous (unlike apply()) and may do
        // disk I/O. Keep it on the IO dispatcher and wait for its boolean
        // result so a failed write is reported to JS instead of looking fine.
        val stored = try {
            runBlocking(Dispatchers.IO) { WidgetData.save(app, raw, scope) }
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
            PlannerWidgetHost.refresh(app)
        } catch (_: Exception) {
            // No widget placed yet, or the host is unavailable.
        }
        call.resolve(JSObject())
    }

    /** Returns the toggles made on the home screen, without clearing them. */
    @PluginMethod
    fun pendingToggles(call: PluginCall) {
        val out = JSObject()
        out.put("toggles", com.getcapacitor.JSArray(WidgetData.pendingToggles(context.applicationContext).toString()))
        call.resolve(out)
    }

    /** Clears exactly the drained entries (same taskId + timestamp). */
    @PluginMethod
    fun clearToggles(call: PluginCall) {
        val drained = try {
            org.json.JSONArray(call.getArray("toggles")?.toString() ?: "[]")
        } catch (_: Exception) {
            call.reject("toggles must be an array")
            return
        }
        val ok = runBlocking(Dispatchers.IO) { WidgetData.clearPending(context.applicationContext, drained) }
        if (ok) call.resolve(JSObject()) else call.reject("could not clear toggles")
    }
}
