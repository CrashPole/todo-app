import Capacitor
import UIKit

/// The app's only screen: the web app, plus Kuteos's own native plugins.
class MainViewController: CAPBridgeViewController {
    override open func capacitorDidLoad() {
        bridge?.registerPluginInstance(KuteosSharePlugin())
    }

    override func viewDidLoad() {
        super.viewDidLoad()
        // Match the Warm Rooms light/dark canvas so launch and overscroll bounce never flash white.
        let warmCanvas = UIColor { traits in
            traits.userInterfaceStyle == .dark
                ? UIColor(red: 0x13 / 255.0, green: 0x17 / 255.0, blue: 0x15 / 255.0, alpha: 1)
                : UIColor(red: 0xF4 / 255.0, green: 0xF2 / 255.0, blue: 0xEC / 255.0, alpha: 1)
        }
        view.backgroundColor = warmCanvas
        webView?.isOpaque = false
        webView?.backgroundColor = warmCanvas
        webView?.scrollView.backgroundColor = warmCanvas
    }
}
