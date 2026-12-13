package com.kuteos.app;

import com.getcapacitor.JSObject;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;

/**
 * Gives the web app what was shared into Kuteos from other apps (see SharedQueue).
 * The web side is apps/web/src/lib/native.ts.
 */
@CapacitorPlugin(name = "KuteosShare")
public class KuteosSharePlugin extends Plugin {

    @PluginMethod
    public void take(PluginCall call) {
        JSObject result = new JSObject();
        result.put("items", SharedQueue.takeAll(getContext()));
        call.resolve(result);
    }
}
