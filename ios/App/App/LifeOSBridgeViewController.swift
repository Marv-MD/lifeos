import Capacitor

/// Eigener Bridge-Controller, damit das lokale Widget-Plugin registriert wird.
class LifeOSBridgeViewController: CAPBridgeViewController {
    override open func capacitorDidLoad() {
        bridge?.registerPluginInstance(LifeOSWidgetPlugin())
    }
}
