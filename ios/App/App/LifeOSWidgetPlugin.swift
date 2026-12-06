import Foundation
import Capacitor
import WidgetKit

/// Brücke zwischen Web-App und Widget.
/// Die Web-App übergibt Endpoint und Widget-Schlüssel; beides liegt in der gemeinsamen App Group,
/// aus der das Widget liest. Danach wird das Widget neu geladen.
@objc(LifeOSWidgetPlugin)
public class LifeOSWidgetPlugin: CAPPlugin, CAPBridgedPlugin {
    public let identifier = "LifeOSWidgetPlugin"
    public let jsName = "LifeOSWidget"
    public let pluginMethods: [CAPPluginMethod] = [
        CAPPluginMethod(name: "configure", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "clear", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "reload", returnType: CAPPluginReturnPromise)
    ]

    /// Muss mit der App Group beider Targets übereinstimmen (Signing & Capabilities → App Groups).
    static let appGroup = "group.de.marvmd.lifeos"
    private var store: UserDefaults? { UserDefaults(suiteName: Self.appGroup) }

    @objc func configure(_ call: CAPPluginCall) {
        guard let endpoint = call.getString("endpoint"), let token = call.getString("token"),
              URL(string: endpoint) != nil, !token.isEmpty else {
            return call.reject("endpoint und token fehlen")
        }
        guard let store else { return call.reject("App Group \(Self.appGroup) nicht verfügbar") }
        store.set(endpoint, forKey: "endpoint")
        store.set(token, forKey: "token")
        store.removeObject(forKey: "state")
        WidgetCenter.shared.reloadAllTimelines()
        call.resolve()
    }

    @objc func clear(_ call: CAPPluginCall) {
        ["endpoint", "token", "state"].forEach { store?.removeObject(forKey: $0) }
        WidgetCenter.shared.reloadAllTimelines()
        call.resolve()
    }

    @objc func reload(_ call: CAPPluginCall) {
        WidgetCenter.shared.reloadAllTimelines()
        call.resolve()
    }
}
