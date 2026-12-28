import Capacitor
import UIKit

/// The web app's screen, with Planner's own native plugin attached.
class MainViewController: CAPBridgeViewController {
    override open func capacitorDidLoad() {
        bridge?.registerPluginInstance(PlannerNativePlugin())
        bridge?.registerPluginInstance(PlannerWidgetPlugin())
        bridge?.registerPluginInstance(PlannerChromePlugin())
    }
}

@objc(PlannerChromePlugin)
public class PlannerChromePlugin: CAPPlugin, CAPBridgedPlugin {
    public let identifier = "PlannerChromePlugin"
    public let jsName = "PlannerChrome"
    public let pluginMethods: [CAPPluginMethod] = [
        CAPPluginMethod(name: "apply", returnType: CAPPluginReturnPromise)
    ]

    @objc func apply(_ call: CAPPluginCall) {
        guard let hex = call.getString("color"), hex.count == 7, hex.first == "#",
              let rgb = UInt32(hex.dropFirst(), radix: 16) else {
            call.reject("Expected a six-digit frame colour")
            return
        }
        let dark = call.getBool("dark") ?? true
        DispatchQueue.main.async {
            let color = UIColor(red: CGFloat(rgb >> 16) / 255, green: CGFloat((rgb >> 8) & 255) / 255,
                                blue: CGFloat(rgb & 255) / 255, alpha: 1)
            self.bridge?.webView?.backgroundColor = color
            self.bridge?.webView?.scrollView.backgroundColor = color
            self.bridge?.viewController?.view.backgroundColor = color
            (self.bridge?.viewController as? CAPBridgeViewController)?.setStatusBarStyle(dark ? .lightContent : .darkContent)
            call.resolve()
        }
    }
}
