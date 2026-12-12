import Capacitor
import UIKit

/// The app's only screen: the web app, plus Kuteos's own native plugins.
class MainViewController: CAPBridgeViewController {
    override open func capacitorDidLoad() {
        bridge?.registerPluginInstance(KuteosSharePlugin())
    }

    override func viewDidLoad() {
        super.viewDidLoad()
        // Match the Obsidian & Alabaster light/dark canvas so launch and overscroll bounce never flash.
        let canvas = UIColor { traits in
            traits.userInterfaceStyle == .dark
                ? UIColor(red: 0x0A / 255.0, green: 0x0A / 255.0, blue: 0x0C / 255.0, alpha: 1)
                : UIColor(red: 0xF7 / 255.0, green: 0xF7 / 255.0, blue: 0xF5 / 255.0, alpha: 1)
        }
        view.backgroundColor = canvas
        webView?.isOpaque = false
        webView?.backgroundColor = canvas
        webView?.scrollView.backgroundColor = canvas
    }
}
