import Capacitor
import Foundation

/// Gives the web app what was shared into Kuteos from other apps (see SharedQueue).
/// The web side is apps/web/src/lib/native.ts.
@objc(KuteosSharePlugin)
public class KuteosSharePlugin: CAPPlugin, CAPBridgedPlugin {
    public let identifier = "KuteosSharePlugin"
    public let jsName = "KuteosShare"
    public let pluginMethods: [CAPPluginMethod] = [
        CAPPluginMethod(name: "take", returnType: CAPPluginReturnPromise),
    ]

    @objc func take(_ call: CAPPluginCall) {
        call.resolve(["items": SharedQueue.takeAll()])
    }
}
