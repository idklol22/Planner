// Capacitor bridge for the Shared day widget.
// JavaScript: PlannerWidget.update({ snapshot: <JSON string or object> })
// The snapshot is stored in the App Group suite so the widget extension can read it.
// Keep the group id, key and size cap in sync with PlannerWidgets/Shared/SharedSnapshot.swift.
import Capacitor
import Foundation
import WidgetKit

private enum Config {
    // Must match PlannerWidgetBridge in the widget target and both entitlements files.
    static let groupID = "group.dev.planner.app"
    static let snapshotKey = "planner.shared.snapshot.v1"
    // Must match SharedWidgetLogic.maxSnapshotBytes.
    static let maxSnapshotBytes = 32 * 1024
}

@objc(PlannerWidgetPlugin)
public class PlannerWidgetPlugin: CAPPlugin, CAPBridgedPlugin {
    public let identifier = "PlannerWidgetPlugin"
    public let jsName = "PlannerWidget"
    public let pluginMethods: [CAPPluginMethod] = [
        CAPPluginMethod(name: "update", returnType: CAPPluginReturnPromise)
    ]

    @objc func update(_ call: CAPPluginCall) {
        do {
            let json = try Self.snapshotJSON(from: call)
            // A free/sideloaded build without the App Group entitlement cannot open
            // the suite. Reject distinctly instead of silently losing the snapshot:
            // the widget shows its own "unavailable" state for the same reason.
            guard Self.appGroupAvailable(), let defaults = UserDefaults(suiteName: Config.groupID) else {
                call.reject(PluginError.appGroupUnavailable.localizedDescription)
                return
            }
            defaults.set(json, forKey: Config.snapshotKey)
            WidgetCenter.shared.reloadAllTimelines()
            call.resolve()
        } catch {
            call.reject("Invalid widget snapshot: \(error.localizedDescription)")
        }
    }

    /// The suite opens only when the app is signed with the App Group entitlement.
    private static func appGroupAvailable() -> Bool {
        FileManager.default.containerURL(forSecurityApplicationGroupIdentifier: Config.groupID) != nil
    }

    /// Accepts either the JSON string the TS wrapper sends or an already-parsed object.
    private func snapshotJSON(from call: CAPPluginCall) throws -> String {
        let json: String
        if let raw = call.getString("snapshot"), !raw.isEmpty {
            guard let data = raw.data(using: .utf8),
                  let object = try? JSONSerialization.jsonObject(with: data),
                  object is [String: Any]
            else {
                throw PluginError.badJSON
            }
            json = raw
        } else if let object = call.getObject("snapshot"), JSONSerialization.isValidJSONObject(object) {
            let data = try JSONSerialization.data(withJSONObject: object, options: [])
            guard let encoded = String(data: data, encoding: .utf8) else { throw PluginError.badJSON }
            json = encoded
        } else {
            throw PluginError.missingSnapshot
        }
        // Bridge payloads are untrusted: cap them before they reach UserDefaults.
        guard json.utf8.count <= Config.maxSnapshotBytes else { throw PluginError.tooLarge }
        return json
    }
}

private enum PluginError: LocalizedError {
    case badJSON
    case missingSnapshot
    case tooLarge
    case appGroupUnavailable

    var errorDescription: String? {
        switch self {
        case .badJSON: return "snapshot must be a JSON object."
        case .missingSnapshot: return "snapshot is required."
        case .tooLarge: return "snapshot exceeds \(Config.maxSnapshotBytes) UTF-8 bytes."
        case .appGroupUnavailable: return "App Group is unavailable: install the entitled IPA so the app and widget share the suite."
        }
    }
}
