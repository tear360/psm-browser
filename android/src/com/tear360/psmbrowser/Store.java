package com.tear360.psmbrowser;

import android.content.Context;
import android.content.SharedPreferences;

import org.json.JSONArray;
import org.json.JSONObject;

import java.util.ArrayList;
import java.util.Locale;
import java.util.UUID;

/** All browser data (settings, bookmarks, history, downloads, session). */
class Store {
    static final String[] ENGINE_IDS = {"brave", "duckduckgo", "google", "startpage", "ecosia", "qwant"};
    static final String[] ENGINE_NAMES = {"Brave", "DuckDuckGo", "Google", "Startpage", "Ecosia", "Qwant"};
    static final String[] ENGINE_URLS = {
        "https://search.brave.com/search?q=",
        "https://duckduckgo.com/?q=",
        "https://www.google.com/search?q=",
        "https://www.startpage.com/sp/search?query=",
        "https://www.ecosia.org/search?q=",
        "https://www.qwant.com/?q="
    };

    static final int DEFAULT_TAB_SLEEP_MINUTES = 10;

    private static final String PREFS = "psm-data";
    private static final String KEY = "data";

    private final SharedPreferences prefs;
    private JSONObject data;

    Store(Context ctx) {
        prefs = ctx.getSharedPreferences(PREFS, Context.MODE_PRIVATE);
        load();
    }

    // --- JSON helpers -------------------------------------------------------

    static JSONObject obj() {
        return new JSONObject();
    }

    static JSONObject put(JSONObject o, String k, Object v) {
        try {
            o.put(k, v);
        } catch (Exception ignored) {
        }
        return o;
    }

    static JSONArray add(JSONArray a, Object v) {
        try {
            a.put(v);
        } catch (Exception ignored) {
        }
        return a;
    }

    static String newId(String prefix) {
        return prefix + UUID.randomUUID().toString().replace("-", "").substring(0, 12);
    }

    static String truncate(String s, int max) {
        if (s == null) return "";
        if (s.length() <= max) return s;
        return s.substring(0, max);
    }

    static boolean isHttp(String u) {
        if (u == null) return false;
        String low = u.toLowerCase(Locale.US);
        return low.startsWith("http://") || low.startsWith("https://");
    }

    static boolean isOneOf(String v, String a, String b, String c) {
        return a.equals(v) || b.equals(v) || c.equals(v);
    }

    static boolean validEngine(String id) {
        if (id == null) return false;
        for (int i = 0; i < ENGINE_IDS.length; i++) {
            if (ENGINE_IDS[i].equals(id)) return true;
        }
        return false;
    }

    static String engineName(String id) {
        for (int i = 0; i < ENGINE_IDS.length; i++) {
            if (ENGINE_IDS[i].equals(id)) return ENGINE_NAMES[i];
        }
        return ENGINE_NAMES[0];
    }

    static String engineUrl(String id) {
        for (int i = 0; i < ENGINE_IDS.length; i++) {
            if (ENGINE_IDS[i].equals(id)) return ENGINE_URLS[i];
        }
        return ENGINE_URLS[0];
    }

    // --- Load / save --------------------------------------------------------

    private JSONObject defaultSettings() {
        JSONObject s = obj();
        put(s, "searchEngine", "brave");
        put(s, "homepage", "psm://newtab");
        put(s, "startup", "newtab");
        put(s, "ugliness", "atroce");
        put(s, "tabLayout", "top");
        put(s, "adBlock", true);
        put(s, "popupBlock", true);
        put(s, "tabSleepMinutes", DEFAULT_TAB_SLEEP_MINUTES);
        return s;
    }

    private JSONObject defaults() {
        JSONObject d = obj();
        put(d, "settings", defaultSettings());
        put(d, "bookmarks", new JSONArray());
        put(d, "history", new JSONArray());
        put(d, "downloads", new JSONArray());
        put(d, "session", JSONObject.NULL);
        return d;
    }

    synchronized void load() {
        data = defaults();
        try {
            String raw = prefs.getString(KEY, null);
            if (raw == null || raw.isEmpty()) return;
            JSONObject in = new JSONObject(raw);
            put(data, "settings", normalizeSettings(in.optJSONObject("settings")));
            put(data, "bookmarks", normalizeBookmarks(in.optJSONArray("bookmarks")));
            put(data, "history", normalizeHistory(in.optJSONArray("history")));
            put(data, "downloads", normalizeDownloads(in.optJSONArray("downloads")));
            JSONObject sess = normalizeSession(in.optJSONObject("session"));
            if (sess != null) put(data, "session", sess);
        } catch (Exception e) {
            data = defaults();
        }
    }

    synchronized void save() {
        try {
            prefs.edit().putString(KEY, data.toString()).apply();
        } catch (Exception ignored) {
        }
    }

    private JSONObject normalizeSettings(JSONObject in) {
        JSONObject out = defaultSettings();
        if (in == null) return out;
        String eng = in.optString("searchEngine", "brave");
        if (!validEngine(eng)) eng = "brave";
        put(out, "searchEngine", eng);
        String hp = in.optString("homepage", "psm://newtab").trim();
        if (!hp.isEmpty()) put(out, "homepage", truncate(hp, 2048));
        String st = in.optString("startup", "newtab");
        if (!isOneOf(st, "newtab", "homepage", "restore")) st = "newtab";
        put(out, "startup", st);
        String ug = in.optString("ugliness", "atroce");
        if (!isOneOf(ug, "moche", "tres-moche", "atroce")) ug = "atroce";
        put(out, "ugliness", ug);
        String tl = in.optString("tabLayout", "top");
        if (!("sidebar".equals(tl) || "top".equals(tl))) tl = "top";
        put(out, "tabLayout", tl);
        put(out, "adBlock", in.has("adBlock") ? in.optBoolean("adBlock", true) : true);
        put(out, "popupBlock", in.has("popupBlock") ? in.optBoolean("popupBlock", true) : true);
        int sleep = in.has("tabSleepMinutes") ? in.optInt("tabSleepMinutes", DEFAULT_TAB_SLEEP_MINUTES) : DEFAULT_TAB_SLEEP_MINUTES;
        put(out, "tabSleepMinutes", clampSleep(sleep));
        return out;
    }

    static int clampSleep(int v) {
        if (v < 0) return 0;
        if (v > 1440) return 1440;
        return v;
    }

    private JSONArray normalizeBookmarks(JSONArray in) {
        JSONArray out = new JSONArray();
        if (in == null) return out;
        ArrayList<String> seen = new ArrayList<String>();
        for (int i = 0; i < in.length() && out.length() < 800; i++) {
            JSONObject b = in.optJSONObject(i);
            if (b == null) continue;
            String url = truncate(b.optString("url", "").trim(), 4096);
            if (!isHttp(url) || seen.contains(url)) continue;
            seen.add(url);
            String id = truncate(b.optString("id", "").trim(), 80);
            if (id.isEmpty()) id = newId("b-");
            String title = truncate(b.optString("title", "").trim(), 300);
            if (title.isEmpty()) title = url;
            long addedAt = b.optLong("addedAt", 0);
            if (addedAt <= 0) addedAt = System.currentTimeMillis();
            JSONObject o = obj();
            put(o, "id", id);
            put(o, "url", url);
            put(o, "title", title);
            put(o, "addedAt", addedAt);
            add(out, o);
        }
        return out;
    }

    private JSONArray normalizeHistory(JSONArray in) {
        JSONArray out = new JSONArray();
        if (in == null) return out;
        for (int i = 0; i < in.length() && out.length() < 1000; i++) {
            JSONObject h = in.optJSONObject(i);
            if (h == null) continue;
            String url = truncate(h.optString("url", "").trim(), 4096);
            if (!isHttp(url)) continue;
            String id = truncate(h.optString("id", "").trim(), 80);
            if (id.isEmpty()) id = newId("h-");
            String title = truncate(h.optString("title", "").trim(), 300);
            if (title.isEmpty()) title = url;
            JSONObject o = obj();
            put(o, "id", id);
            put(o, "url", url);
            put(o, "title", title);
            put(o, "visitedAt", h.optLong("visitedAt", System.currentTimeMillis()));
            add(out, o);
        }
        return out;
    }

    private JSONArray normalizeDownloads(JSONArray in) {
        JSONArray out = new JSONArray();
        if (in == null) return out;
        for (int i = 0; i < in.length() && out.length() < 100; i++) {
            JSONObject d = in.optJSONObject(i);
            if (d == null) continue;
            String id = truncate(d.optString("id", "").trim(), 80);
            if (id.isEmpty()) id = newId("d-");
            String filename = truncate(d.optString("filename", "").trim(), 300);
            if (filename.isEmpty()) filename = "telechargement";
            String url = truncate(d.optString("url", "").trim(), 4096);
            String state = d.optString("state", "interrupted");
            if (!(state.equals("progress") || state.equals("paused") || state.equals("completed")
                    || state.equals("cancelled") || state.equals("interrupted"))) {
                state = "interrupted";
            }
            JSONObject o = obj();
            put(o, "id", id);
            put(o, "filename", filename);
            put(o, "url", url);
            put(o, "state", state);
            put(o, "receivedBytes", Math.max(0, d.optLong("receivedBytes", 0)));
            put(o, "totalBytes", Math.max(0, d.optLong("totalBytes", 0)));
            put(o, "savePath", truncate(d.optString("savePath", "").trim(), 4096));
            put(o, "startedAt", d.optLong("startedAt", System.currentTimeMillis()));
            add(out, o);
        }
        return out;
    }

    private JSONObject normalizeSession(JSONObject in) {
        if (in == null) return null;
        JSONArray tabsIn = in.optJSONArray("tabs");
        if (tabsIn == null || tabsIn.length() == 0) return null;
        JSONArray tabs = new JSONArray();
        ArrayList<String> seen = new ArrayList<String>();
        for (int i = 0; i < tabsIn.length() && tabs.length() < 100; i++) {
            JSONObject t = tabsIn.optJSONObject(i);
            if (t == null) continue;
            String id = truncate(t.optString("id", "").trim(), 80);
            if (id.isEmpty() || seen.contains(id)) id = newId("t-");
            seen.add(id);
            String url = t.optString("url", "psm://newtab").trim();
            String title = truncate(t.optString("title", "").trim(), 300);
            JSONObject o = obj();
            put(o, "id", id);
            put(o, "url", url);
            put(o, "title", title);
            add(tabs, o);
        }
        if (tabs.length() == 0) return null;
        JSONObject out = obj();
        put(out, "tabs", tabs);
        String active = in.optString("activeTabId", "");
        if (!seen.contains(active)) active = tabs.optJSONObject(0).optString("id", "");
        put(out, "activeTabId", active);
        return out;
    }

    // --- Queries ------------------------------------------------------------

    synchronized JSONObject settings() {
        JSONObject s = data.optJSONObject("settings");
        if (s == null) {
            s = defaultSettings();
            put(data, "settings", s);
        }
        return s;
    }

    synchronized JSONObject session() {
        return data.optJSONObject("session");
    }

    synchronized JSONObject snapshot() {
        JSONObject out = obj();
        put(out, "settings", data.optJSONObject("settings"));
        JSONArray engines = new JSONArray();
        for (int i = 0; i < ENGINE_IDS.length; i++) {
            JSONObject e = obj();
            put(e, "id", ENGINE_IDS[i]);
            put(e, "name", ENGINE_NAMES[i]);
            add(engines, e);
        }
        put(out, "engines", engines);
        put(out, "bookmarks", data.optJSONArray("bookmarks"));
        put(out, "history", data.optJSONArray("history"));
        put(out, "downloads", data.optJSONArray("downloads"));
        put(out, "activeTitle", "");
        put(out, "activeUrl", "");
        return out;
    }

    // --- Settings -----------------------------------------------------------

    synchronized JSONObject saveSettings(String engine, String homepage, String startup, String ugliness,
                                         String tabLayout, boolean adBlock, boolean popupBlock, int sleepMinutes) {
        JSONObject s = settings();
        if (validEngine(engine)) put(s, "searchEngine", engine);
        String hp = homepage == null ? "" : homepage.trim();
        if (!hp.isEmpty()) put(s, "homepage", truncate(hp, 2048));
        if (isOneOf(startup, "newtab", "homepage", "restore")) put(s, "startup", startup);
        if (isOneOf(ugliness, "moche", "tres-moche", "atroce")) put(s, "ugliness", ugliness);
        if ("sidebar".equals(tabLayout) || "top".equals(tabLayout)) put(s, "tabLayout", tabLayout);
        put(s, "adBlock", adBlock);
        put(s, "popupBlock", popupBlock);
        put(s, "tabSleepMinutes", clampSleep(sleepMinutes));
        save();
        return s;
    }

    // --- Bookmarks ----------------------------------------------------------

    /** Returns true when the bookmark was added, false when it was removed. */
    synchronized boolean toggleBookmark(String url, String title) {
        if (!isHttp(url)) return false;
        JSONArray list = data.optJSONArray("bookmarks");
        if (list == null) {
            list = new JSONArray();
            put(data, "bookmarks", list);
        }
        int found = -1;
        for (int i = 0; i < list.length(); i++) {
            JSONObject b = list.optJSONObject(i);
            if (b != null && url.equals(b.optString("url", ""))) {
                found = i;
                break;
            }
        }
        if (found >= 0) {
            JSONArray out = new JSONArray();
            for (int i = 0; i < list.length(); i++) {
                if (i != found) add(out, list.opt(i));
            }
            put(data, "bookmarks", out);
            save();
            return false;
        }
        addBookmarkLocked(url, title);
        save();
        return true;
    }

    synchronized void addBookmark(String url, String title) {
        if (!isHttp(url == null ? "" : url.trim())) return;
        addBookmarkLocked(url.trim(), title);
        save();
    }

    private void addBookmarkLocked(String url, String title) {
        JSONArray list = data.optJSONArray("bookmarks");
        if (list == null) {
            list = new JSONArray();
            put(data, "bookmarks", list);
        }
        for (int i = 0; i < list.length(); i++) {
            JSONObject b = list.optJSONObject(i);
            if (b != null && url.equals(b.optString("url", ""))) return;
        }
        String t = title == null ? "" : title.trim();
        if (t.isEmpty()) t = url;
        JSONObject bm = obj();
        put(bm, "id", newId("b-"));
        put(bm, "url", url);
        put(bm, "title", truncate(t, 300));
        put(bm, "addedAt", System.currentTimeMillis());
        JSONArray out = new JSONArray();
        add(out, bm);
        for (int i = 0; i < list.length() && out.length() < 800; i++) add(out, list.opt(i));
        put(data, "bookmarks", out);
    }

    synchronized void removeBookmark(String url) {
        JSONArray list = data.optJSONArray("bookmarks");
        if (list == null) return;
        JSONArray out = new JSONArray();
        for (int i = 0; i < list.length(); i++) {
            JSONObject b = list.optJSONObject(i);
            if (b == null || !url.equals(b.optString("url", ""))) add(out, list.opt(i));
        }
        put(data, "bookmarks", out);
        save();
    }

    // --- History ------------------------------------------------------------

    synchronized void recordHistory(String url, String title) {
        if (!isHttp(url)) return;
        if (title == null || title.trim().isEmpty()) title = url;
        title = truncate(title.trim(), 300);
        JSONArray list = data.optJSONArray("history");
        if (list == null) {
            list = new JSONArray();
            put(data, "history", list);
        }
        if (list.length() > 0) {
            JSONObject first = list.optJSONObject(0);
            if (first != null && url.equals(first.optString("url", ""))) {
                if (!title.equals(first.optString("title", ""))) {
                    put(first, "title", title);
                    save();
                }
                return;
            }
        }
        JSONObject entry = obj();
        put(entry, "id", newId("h-"));
        put(entry, "url", truncate(url, 4096));
        put(entry, "title", title);
        put(entry, "visitedAt", System.currentTimeMillis());
        JSONArray out = new JSONArray();
        add(out, entry);
        for (int i = 0; i < list.length() && out.length() < 1000; i++) {
            JSONObject h = list.optJSONObject(i);
            if (h != null && url.equals(h.optString("url", ""))) continue;
            add(out, list.opt(i));
        }
        put(data, "history", out);
        save();
    }

    synchronized void removeHistory(String id) {
        JSONArray list = data.optJSONArray("history");
        if (list == null) return;
        JSONArray out = new JSONArray();
        for (int i = 0; i < list.length(); i++) {
            JSONObject h = list.optJSONObject(i);
            if (h == null || !id.equals(h.optString("id", ""))) add(out, list.opt(i));
        }
        put(data, "history", out);
        save();
    }

    synchronized void clearHistory() {
        put(data, "history", new JSONArray());
        save();
    }

    // --- Downloads ----------------------------------------------------------

    synchronized void addDownload(String entryId, String filename, String url, String state, String savePath) {
        JSONObject entry = obj();
        put(entry, "id", entryId);
        put(entry, "filename", truncate(filename == null ? "telechargement" : filename, 300));
        put(entry, "url", truncate(url == null ? "" : url, 4096));
        put(entry, "state", state);
        put(entry, "receivedBytes", 0);
        put(entry, "totalBytes", 0);
        put(entry, "savePath", truncate(savePath == null ? "" : savePath, 4096));
        put(entry, "startedAt", System.currentTimeMillis());
        JSONArray list = data.optJSONArray("downloads");
        JSONArray out = new JSONArray();
        add(out, entry);
        if (list != null) {
            for (int i = 0; i < list.length() && out.length() < 100; i++) add(out, list.opt(i));
        }
        put(data, "downloads", out);
        save();
    }

    synchronized void updateDownload(String entryId, String state, long received, long total) {
        JSONArray list = data.optJSONArray("downloads");
        if (list == null) return;
        for (int i = 0; i < list.length(); i++) {
            JSONObject d = list.optJSONObject(i);
            if (d != null && entryId.equals(d.optString("id", ""))) {
                put(d, "state", state);
                if (received > 0) put(d, "receivedBytes", received);
                if (total > 0) put(d, "totalBytes", total);
                save();
                return;
            }
        }
    }

    synchronized void clearDownloads() {
        put(data, "downloads", new JSONArray());
        save();
    }

    // --- Session ------------------------------------------------------------

    synchronized void saveSession(JSONArray tabs, String activeTabId) {
        JSONObject sess = obj();
        put(sess, "tabs", tabs);
        put(sess, "activeTabId", activeTabId == null ? "" : activeTabId);
        put(data, "session", sess);
        save();
    }
}
