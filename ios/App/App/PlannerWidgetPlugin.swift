// Capacitor bridge for the Shared day widget.
// JavaScript: PlannerWidget.update({ snapshot: <JSON string or object> })
// The snapshot is stored in the App Group suite so the widget extension can read it.
// Keep the group id and key in sync with PlannerWidgets/Shared/SharedSnapshot.swift.
import Capacitor
import Foundation
import WidgetKit

@objc(PlannerWidgetPlugin)
public class PlannerWidgetPlugin: CAPPlugin, CAPBridgedPlugin {
    public let identifier = "PlannerWidgetPlugin"
    public let jsName = "PlannerWidget"
    public let pluginMethods: [CAPPluginMethod] = [
        CAPPluginMethod(name: "update", returnType: CAPPluginReturnPromise)
    ]

    private enum Config {
        // Must match PlannerWidgetBridge in the widget target and both entitlements files.
        static let groupID = "group.dev.planner.app"
        static let snapshotKey = "planner.shared.snapshot.v1"
    }

    @objc func update(_ call: CAPPluginCall) {
        do {
            let json = try Self.snapshotJSON(from: call)
            guard let defaults = UserDefaults(suiteName: Config.groupID) else {
                call.reject("App group \(Config.groupID) is unavailable. Check the iOS App Groups entitlement.")
                return
            }
            defaults.set(json, forKey: Config.snapshotKey)
            WidgetCenter.shared.reloadAllTimelines()
            call.resolve()
        } catch {
            call.reject("Invalid widget snapshot: \(error.localizedDescription)")
        }
    }

    /// Accepts either the JSON string the TS wrapper sends or an already-parsed object.
    private func snapshotJSON(from call: CAPPluginCall) throws -> String {
        if let json = call.getString("snapshot"), !json.isEmpty {
            guard let data = json.data(using: .utf8),
                  let object = try? JSONSerialization.jsonObject(with: data),
                  object is [String: Any]
            else {
                throw PluginError.badJSON
            }
            return json
        }
        if let object = call.getObject("snapshot"), JSONSerialization.isValidJSONObject(object) {
            let data = try JSONSerialization.data(withJSONObject: object, options: [])
            guard let json = String(data: data, encoding: .utf8) else { throw PluginError.badJSON }
            return json
        }
        throw PluginError.missingSnapshot
    }
}

private enum PluginError: LocalizedError {
    case badJSON
    case missingSnapshot

    var errorDescription: String? {
        switch self {
        case .badJSON: return "snapshot must be a JSON object."
        case .missingSnapshot: return "snapshot is required."
        }
    }
}
