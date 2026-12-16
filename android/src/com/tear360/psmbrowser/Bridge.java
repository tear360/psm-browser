package com.tear360.psmbrowser;

import android.webkit.JavascriptInterface;

/** Bridge exposed to the internal pages as window.__psm. */
class Bridge {
    private final MainActivity act;
    private final MainActivity.Tab tab;

    Bridge(MainActivity act, MainActivity.Tab tab) {
        this.act = act;
        this.tab = tab;
    }

    @JavascriptInterface
    public String call(String method, String argsJson) {
        return act.bridgeCall(tab, method, argsJson);
    }
}
