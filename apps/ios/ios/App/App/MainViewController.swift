import Capacitor
import UIKit

/// The app's only screen: the web app, plus Kuteos's own native plugins.
class MainViewController: CAPBridgeViewController {
    override open func capacitorDidLoad() {
        bridge?.registerPluginInstance(KuteosSharePlugin())
    }
}
