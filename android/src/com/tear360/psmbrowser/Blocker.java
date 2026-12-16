package com.tear360.psmbrowser;

import android.net.Uri;

import org.json.JSONObject;

import java.util.Locale;

/** Ad blocker lists, shared in spirit with the desktop blocker.go. */
final class Blocker {
    static final String[] AD_HOSTS = {
        "doubleclick.net",
        "googlesyndication.com",
        "googleadservices.com",
        "googletagservices.com",
        "adservice.google.com",
        "admob.com",
        "adsafeprotected.com",
        "amazon-adsystem.com",
        "adsrvr.org",
        "adnxs.com",
        "adnxs-simple.com",
        "adsymptotic.com",
        "rubiconproject.com",
        "pubmatic.com",
        "openx.net",
        "criteo.com",
        "criteo.net",
        "taboola.com",
        "outbrain.com",
        "revcontent.com",
        "mgid.com",
        "zedo.com",
        "adform.net",
        "smartadserver.com",
        "quantserve.com",
        "quantcount.com",
        "scorecardresearch.com",
        "moatads.com",
        "doubleverify.com",
        "teads.tv",
        "springserve.com",
        "spotxchange.com",
        "spotx.tv",
        "freewheel.tv",
        "innovid.com",
        "tremorhub.com",
        "sharethrough.com",
        "gumgum.com",
        "indexww.com",
        "casalemedia.com",
        "contextweb.com",
        "advertising.com",
        "yieldmo.com",
        "3lift.com",
        "triplelift.com",
        "districtm.io",
        "smaato.net",
        "lijit.com",
        "sovrn.com",
        "adcolony.com",
        "applovin.com",
        "inmobi.com",
        "mopub.com",
        "adsterra.com",
        "propellerads.com",
        "popads.net",
        "popcash.net",
        "onclickads.net",
        "exoclick.com",
        "juicyads.com",
        "trafficjunky.net",
        "adcash.com",
        "clickadu.com",
        "hilltopads.net",
        "bidvertiser.com",
        "plugrush.com",
        "ero-advertising.com",
        "adnium.com",
        "adskeeper.com",
        "admaven.com",
        "adsupply.com",
        "adxpansion.com",
        "adbull.com",
        "exdynsrv.com",
        "realsrv.com",
        "trafficstars.com",
        "popmyads.com",
        "bidswitch.net",
        "mathtag.com",
        "rlcdn.com",
        "agkn.com",
        "tapad.com",
        "exelator.com",
        "demdex.net",
        "omtrdc.net",
        "everesttech.net",
        "bluekai.com",
        "krxd.net",
        "google-analytics.com",
        "googletagmanager.com"
    };

    static final String[] HIDE_SELECTORS = {
        ".adsbygoogle",
        "ins.adsbygoogle",
        "[id^=\"google_ads_iframe\"]",
        "iframe[src*=\"doubleclick.net\"]",
        "iframe[src*=\"googlesyndication.com\"]",
        "iframe[src*=\"adservice.google.com\"]",
        "iframe[src*=\"amazon-adsystem.com\"]",
        ".ad-banner",
        ".ad-container",
        ".ad-wrapper",
        ".ad-slot",
        ".ad-unit",
        ".ad-box",
        ".ad-placeholder",
        ".advertisement",
        ".advertising",
        "[id^=\"div-gpt-ad\"]",
        ".gpt-ad",
        ".taboola",
        "[id^=\"taboola\"]",
        ".trc_rbox_container"
    };

    private Blocker() {}

    static boolean isAdUrl(String raw) {
        if (raw == null || raw.isEmpty()) return false;
        String host = null;
        try {
            Uri u = Uri.parse(raw);
            host = u.getHost();
        } catch (Exception e) {
            return false;
        }
        if (host == null || host.isEmpty()) return false;
        host = host.toLowerCase(Locale.US);
        if (host.startsWith("ads.") || host.startsWith("adserver.")) return true;
        for (int i = 0; i < AD_HOSTS.length; i++) {
            String d = AD_HOSTS[i];
            if (host.equals(d) || host.endsWith("." + d)) return true;
        }
        return false;
    }

    static String hideCss() {
        StringBuilder sb = new StringBuilder();
        for (int i = 0; i < HIDE_SELECTORS.length; i++) {
            if (i > 0) sb.append(", ");
            sb.append(HIDE_SELECTORS[i]);
        }
        sb.append("{display:none !important;}");
        return sb.toString();
    }

    static String hideJs() {
        return "(function(){if(window.__psmAdHide)return;window.__psmAdHide=true;"
                + "var s=document.createElement('style');s.textContent=" + JSONObject.quote(hideCss())
                + ";document.documentElement.appendChild(s);})();";
    }
}
