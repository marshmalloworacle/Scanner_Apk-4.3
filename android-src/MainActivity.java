package com.alphascanner.app;

import android.os.Bundle;
import android.webkit.WebView;

import com.getcapacitor.BridgeActivity;

public class MainActivity extends BridgeActivity {
    @Override public void onCreate(Bundle savedInstanceState) {
        registerPlugin(ScannerServicePlugin.class);   // must be before super.onCreate
        super.onCreate(savedInstanceState);
    }

    // While the background service is on, make sure the WebView's JS timers keep ticking with the screen off.
    private void keepJsRunning() {
        if (!ScannerForegroundService.running || getBridge() == null) return;
        WebView wv = getBridge().getWebView();
        if (wv != null) wv.resumeTimers();
    }
    @Override public void onPause() { super.onPause(); keepJsRunning(); }
    @Override public void onStop() { super.onStop(); keepJsRunning(); }
}
