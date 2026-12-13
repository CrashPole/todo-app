package com.kuteos.app;

import android.content.res.Configuration;
import android.graphics.Color;
import android.os.Bundle;
import android.webkit.WebView;
import androidx.activity.OnBackPressedCallback;
import androidx.core.splashscreen.SplashScreen;
import com.getcapacitor.BridgeActivity;

/**
 * The app's main screen: kuteos.com inside Capacitor, with Kuteos's native Share queue
 * and speech recognition plugins, Obsidian & Alabaster canvas theming, and back-gesture
 * support for dialogs and hash views.
 */
public class MainActivity extends BridgeActivity {

    private static final String CLOSE_DIALOG_JS =
        "(function(){" +
        "var d=document.querySelector('[role=\"dialog\"],details[open].account-menu');" +
        "if(!d)return 'none';" +
        "var t=document.activeElement||d;" +
        "t.dispatchEvent(new KeyboardEvent('keydown',{key:'Escape',code:'Escape',keyCode:27,bubbles:true,cancelable:true}));" +
        "return 'closed';" +
        "})()";

    @Override
    protected void onCreate(Bundle savedInstanceState) {
        SplashScreen.installSplashScreen(this);
        registerPlugin(KuteosSharePlugin.class);
        registerPlugin(KuteosSpeechPlugin.class);
        super.onCreate(savedInstanceState);

        applyCanvasBackground(getResources().getConfiguration());

        getOnBackPressedDispatcher().addCallback(this, new OnBackPressedCallback(true) {
            @Override
            public void handleOnBackPressed() {
                WebView webView = getBridge() != null ? getBridge().getWebView() : null;
                if (webView == null) {
                    moveTaskToBack(true);
                    return;
                }
                webView.evaluateJavascript(CLOSE_DIALOG_JS, result -> {
                    if (result != null && result.contains("closed")) {
                        return;
                    }
                    if (webView.canGoBack()) {
                        webView.goBack();
                    } else {
                        moveTaskToBack(true);
                    }
                });
            }
        });
    }

    @Override
    public void onConfigurationChanged(Configuration newConfig) {
        super.onConfigurationChanged(newConfig);
        applyCanvasBackground(newConfig);
    }

    private void applyCanvasBackground(Configuration config) {
        boolean dark = (config.uiMode & Configuration.UI_MODE_NIGHT_MASK) == Configuration.UI_MODE_NIGHT_YES;
        int canvas = dark ? Color.rgb(0x0A, 0x0A, 0x0C) : Color.rgb(0xF7, 0xF7, 0xF5);
        getWindow().getDecorView().setBackgroundColor(canvas);
        if (getBridge() != null && getBridge().getWebView() != null) {
            getBridge().getWebView().setBackgroundColor(canvas);
        }
    }
}
