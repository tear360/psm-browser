package com.tear360.psmbrowser;

import android.app.Activity;
import android.app.DownloadManager;
import android.content.BroadcastReceiver;
import android.content.Context;
import android.content.Intent;
import android.content.IntentFilter;
import android.database.Cursor;
import android.graphics.Bitmap;
import android.graphics.Typeface;
import android.graphics.drawable.GradientDrawable;
import android.net.Uri;
import android.os.Build;
import android.os.Bundle;
import android.os.Environment;
import android.os.Handler;
import android.os.Looper;
import android.os.Message;
import android.text.InputType;
import android.text.TextUtils;
import android.view.Gravity;
import android.view.KeyEvent;
import android.view.MenuItem;
import android.view.MotionEvent;
import android.view.View;
import android.view.ViewGroup;
import android.view.inputmethod.EditorInfo;
import android.view.inputmethod.InputMethodManager;
import android.webkit.CookieManager;
import android.webkit.DownloadListener;
import android.webkit.URLUtil;
import android.webkit.ValueCallback;
import android.webkit.WebChromeClient;
import android.webkit.WebResourceResponse;
import android.webkit.WebSettings;
import android.webkit.WebView;
import android.webkit.WebViewClient;
import android.widget.EditText;
import android.widget.FrameLayout;
import android.widget.HorizontalScrollView;
import android.widget.LinearLayout;
import android.widget.PopupMenu;
import android.widget.TextView;
import android.widget.Toast;

import org.json.JSONArray;
import org.json.JSONObject;

import java.io.ByteArrayInputStream;
import java.io.ByteArrayOutputStream;
import java.io.InputStream;
import java.util.ArrayList;
import java.util.HashMap;
import java.util.Locale;
import java.util.concurrent.CountDownLatch;
import java.util.concurrent.TimeUnit;

/** PSM Browser on Android: native toolbar and tabs around Android's WebView. */
public class MainActivity extends Activity {
    static final String INTERNAL_HOST = "psm.local";
    static final String[] ROUTES = {"newtab", "settings", "bookmarks", "history", "downloads", "introuvable"};
    static final double[] ZOOM_LEVELS = {0.5, 0.67, 0.75, 0.8, 0.9, 1, 1.1, 1.25, 1.5, 1.75, 2};

    private static final int FILE_CHOOSER_REQ = 41;

    static class Tab {
        String id = "";
        String url = "psm://newtab";
        String title = "Nouvel onglet";
        boolean internal = true;
        WebView webView;
        long lastActive;
        double zoom = 1.0;
    }

    static class ClosedTab {
        String url;
        String title;
    }

    private Store store;

    private LinearLayout root;
    private LinearLayout toolbar;
    private HorizontalScrollView tabScroll;
    private LinearLayout tabStrip;
    private FrameLayout content;
    private EditText addressBar;
    private TextView backBtn;
    private TextView fwdBtn;
    private TextView reloadBtn;
    private TextView goBtn;
    private TextView menuBtn;
    private View divider;

    private final ArrayList<Tab> tabs = new ArrayList<Tab>();
    private final ArrayList<ClosedTab> closedTabs = new ArrayList<ClosedTab>();
    private String activeId = "";

    private volatile boolean adBlockOn = true;
    private volatile boolean popupBlockOn = true;
    private volatile int sleepMinutes = Store.DEFAULT_TAB_SLEEP_MINUTES;

    private int bgColor = 0xffffe600;
    private int surfaceColor = 0xffff00c8;
    private int accentColor = 0xff00f0ff;
    private int paperColor = 0xffffffff;
    private final int borderColor = 0xff000000;

    private long lastTouchAt = 0;
    private final Handler handler = new Handler(Looper.getMainLooper());
    private boolean destroyed = false;

    private final HashMap<Long, String> dmEntries = new HashMap<Long, String>();
    private BroadcastReceiver dmReceiver;
    private boolean receiverRegistered = false;

    private ValueCallback<Uri[]> filePathCallback;

    private final Runnable sleepRunnable = new Runnable() {
        @Override
        public void run() {
            if (destroyed) return;
            sweepInactiveTabs();
            handler.postDelayed(this, 20000);
        }
    };

    // --- Activity lifecycle -------------------------------------------------

    @Override
    protected void onCreate(Bundle savedInstanceState) {
        super.onCreate(savedInstanceState);
        store = new Store(this);
        buildUi();
        reloadSettingsFromStore();
        restoreStartup();
        registerDownloadReceiver();
        handler.postDelayed(sleepRunnable, 20000);
        handleIntent(getIntent());
    }

    @Override
    protected void onNewIntent(Intent intent) {
        super.onNewIntent(intent);
        setIntent(intent);
        handleIntent(intent);
    }

    private void handleIntent(Intent intent) {
        if (intent == null) return;
        if (Intent.ACTION_VIEW.equals(intent.getAction())) {
            Uri data = intent.getData();
            if (data != null) {
                String url = data.toString();
                if (Store.isHttp(url)) newTab(url, true);
            }
        }
    }

    @Override
    public void onBackPressed() {
        Tab t = activeTab();
        if (t != null && t.webView != null && t.webView.canGoBack()) {
            t.webView.goBack();
            return;
        }
        saveSession();
        store.save();
        moveTaskToBack(true);
    }

    @Override
    protected void onPause() {
        super.onPause();
        saveSession();
        store.save();
        if (Build.VERSION.SDK_INT >= 21) {
            try {
                CookieManager.getInstance().flush();
            } catch (Exception ignored) {
            }
        }
    }

    @Override
    protected void onDestroy() {
        destroyed = true;
        handler.removeCallbacks(sleepRunnable);
        try {
            if (receiverRegistered && dmReceiver != null) {
                unregisterReceiver(dmReceiver);
                receiverRegistered = false;
            }
        } catch (Exception ignored) {
        }
        for (int i = 0; i < tabs.size(); i++) {
            destroyWebView(tabs.get(i));
        }
        super.onDestroy();
    }

    @Override
    protected void onActivityResult(int requestCode, int resultCode, Intent data) {
        if (requestCode == FILE_CHOOSER_REQ) {
            if (filePathCallback != null) {
                Uri[] result = null;
                if (resultCode == RESULT_OK && data != null && data.getData() != null) {
                    result = new Uri[]{data.getData()};
                }
                try {
                    filePathCallback.onReceiveValue(result);
                } catch (Exception ignored) {
                }
                filePathCallback = null;
            }
            return;
        }
        super.onActivityResult(requestCode, resultCode, data);
    }

    // --- UI construction ----------------------------------------------------

    private int dp(int v) {
        return (int) (v * getResources().getDisplayMetrics().density + 0.5f);
    }

    private void buildUi() {
        root = new LinearLayout(this);
        root.setOrientation(LinearLayout.VERTICAL);

        tabScroll = new HorizontalScrollView(this);
        tabScroll.setHorizontalScrollBarEnabled(false);
        tabScroll.setFillViewport(false);

        tabStrip = new LinearLayout(this);
        tabStrip.setOrientation(LinearLayout.HORIZONTAL);
        tabStrip.setGravity(Gravity.CENTER_VERTICAL);
        tabStrip.setPadding(dp(4), dp(4), dp(4), dp(4));
        tabScroll.addView(tabStrip, new FrameLayout.LayoutParams(
                ViewGroup.LayoutParams.WRAP_CONTENT, ViewGroup.LayoutParams.WRAP_CONTENT));

        toolbar = new LinearLayout(this);
        toolbar.setOrientation(LinearLayout.HORIZONTAL);
        toolbar.setGravity(Gravity.CENTER_VERTICAL);
        toolbar.setPadding(dp(4), dp(4), dp(4), dp(4));

        backBtn = makeToolButton("◀", "Précédent");
        fwdBtn = makeToolButton("▶", "Suivant");
        reloadBtn = makeToolButton("↻", "Recharger");

        addressBar = new EditText(this);
        addressBar.setSingleLine(true);
        addressBar.setInputType(InputType.TYPE_CLASS_TEXT | InputType.TYPE_TEXT_VARIATION_URI);
        addressBar.setImeOptions(EditorInfo.IME_ACTION_GO);
        addressBar.setTextSize(14);
        addressBar.setSelectAllOnFocus(true);
        addressBar.setHint("Rechercher ou entrer une adresse");
        addressBar.setHintTextColor(0xff666666);
        addressBar.setOnEditorActionListener(new TextView.OnEditorActionListener() {
            @Override
            public boolean onEditorAction(TextView v, int actionId, KeyEvent event) {
                if (actionId == EditorInfo.IME_ACTION_GO || actionId == EditorInfo.IME_ACTION_DONE
                        || actionId == EditorInfo.IME_ACTION_NEXT
                        || (event != null && event.getKeyCode() == KeyEvent.KEYCODE_ENTER
                        && event.getAction() == KeyEvent.ACTION_DOWN)) {
                    submitAddress();
                    return true;
                }
                return false;
            }
        });
        addressBar.setOnFocusChangeListener(new View.OnFocusChangeListener() {
            @Override
            public void onFocusChange(View v, boolean hasFocus) {
                if (!hasFocus) syncAddress(false);
            }
        });

        goBtn = makeTextButton("GO!", "Aller");
        menuBtn = makeToolButton("≡", "Menu");

        LinearLayout.LayoutParams addrLp = new LinearLayout.LayoutParams(0, dp(40), 1f);
        addrLp.setMargins(dp(3), 0, dp(3), 0);

        toolbar.addView(backBtn);
        toolbar.addView(fwdBtn);
        toolbar.addView(reloadBtn);
        toolbar.addView(addressBar, addrLp);
        toolbar.addView(goBtn);
        toolbar.addView(menuBtn);

        backBtn.setOnClickListener(new View.OnClickListener() {
            public void onClick(View v) {
                goBack();
            }
        });
        fwdBtn.setOnClickListener(new View.OnClickListener() {
            public void onClick(View v) {
                goForward();
            }
        });
        reloadBtn.setOnClickListener(new View.OnClickListener() {
            public void onClick(View v) {
                reload();
            }
        });
        goBtn.setOnClickListener(new View.OnClickListener() {
            public void onClick(View v) {
                submitAddress();
            }
        });
        menuBtn.setOnClickListener(new View.OnClickListener() {
            public void onClick(View v) {
                showMenu();
            }
        });

        divider = new View(this);
        divider.setBackgroundColor(borderColor);

        content = new FrameLayout(this);
        content.setBackgroundColor(0xffffffff);

        root.addView(tabScroll, new LinearLayout.LayoutParams(
                ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.WRAP_CONTENT));
        root.addView(toolbar, new LinearLayout.LayoutParams(
                ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.WRAP_CONTENT));
        root.addView(divider, new LinearLayout.LayoutParams(ViewGroup.LayoutParams.MATCH_PARENT, dp(2)));
        root.addView(content, new LinearLayout.LayoutParams(
                ViewGroup.LayoutParams.MATCH_PARENT, 0, 1f));

        setContentView(root);
    }

    private TextView makeToolButton(String text, String desc) {
        TextView b = new TextView(this);
        b.setText(text);
        b.setTextSize(15);
        b.setGravity(Gravity.CENTER);
        b.setMinWidth(dp(38));
        b.setMinHeight(dp(38));
        b.setPadding(dp(4), 0, dp(4), 0);
        b.setContentDescription(desc);
        LinearLayout.LayoutParams lp = new LinearLayout.LayoutParams(
                ViewGroup.LayoutParams.WRAP_CONTENT, dp(38));
        lp.setMargins(dp(2), 0, dp(2), 0);
        b.setLayoutParams(lp);
        b.setClickable(true);
        return b;
    }

    private TextView makeTextButton(String text, String desc) {
        TextView b = new TextView(this);
        b.setText(text);
        b.setTextSize(13);
        b.setGravity(Gravity.CENTER);
        b.setMinHeight(dp(38));
        b.setPadding(dp(8), 0, dp(8), 0);
        b.setContentDescription(desc);
        LinearLayout.LayoutParams lp = new LinearLayout.LayoutParams(
                ViewGroup.LayoutParams.WRAP_CONTENT, dp(38));
        lp.setMargins(dp(2), 0, dp(2), 0);
        b.setLayoutParams(lp);
        b.setClickable(true);
        return b;
    }

    private void styleButton(TextView b, int bg) {
        if (b == null) return;
        GradientDrawable g = new GradientDrawable();
        g.setColor(bg);
        g.setStroke(dp(2), borderColor);
        b.setBackgroundDrawable(g);
        b.setTextColor(0xff000000);
        b.setTypeface(Typeface.DEFAULT_BOLD);
        b.setGravity(Gravity.CENTER);
    }

    private void styleAddressBar() {
        if (addressBar == null) return;
        GradientDrawable g = new GradientDrawable();
        g.setColor(paperColor);
        g.setStroke(dp(2), borderColor);
        addressBar.setBackgroundDrawable(g);
        addressBar.setTextColor(0xff000000);
        addressBar.setPadding(dp(8), dp(4), dp(8), dp(4));
    }

    private void applyPalette(String level) {
        if ("moche".equals(level)) {
            bgColor = 0xfffffbd1;
            surfaceColor = 0xffffe600;
            accentColor = 0xffff00c8;
        } else if ("tres-moche".equals(level)) {
            bgColor = 0xffff00c8;
            surfaceColor = 0xff00f0ff;
            accentColor = 0xffc8ff00;
        } else {
            bgColor = 0xffffe600;
            surfaceColor = 0xffff00c8;
            accentColor = 0xff00f0ff;
        }
        if (root == null) return;
        root.setBackgroundColor(bgColor);
        tabScroll.setBackgroundColor(surfaceColor);
        tabStrip.setBackgroundColor(surfaceColor);
        toolbar.setBackgroundColor(surfaceColor);
        divider.setBackgroundColor(borderColor);
        content.setBackgroundColor(0xffffffff);
        styleButton(backBtn, bgColor);
        styleButton(fwdBtn, bgColor);
        styleButton(reloadBtn, bgColor);
        styleButton(menuBtn, bgColor);
        styleButton(goBtn, accentColor);
        styleAddressBar();
        renderTabs();
        updateNavButtons();
    }

    private void reloadSettingsFromStore() {
        JSONObject s = store.settings();
        adBlockOn = s.optBoolean("adBlock", true);
        popupBlockOn = s.optBoolean("popupBlock", true);
        sleepMinutes = Store.clampSleep(s.optInt("tabSleepMinutes", Store.DEFAULT_TAB_SLEEP_MINUTES));
        applyPalette(s.optString("ugliness", "atroce"));
    }

    // --- Tabs ---------------------------------------------------------------

    private Tab activeTab() {
        return findTab(activeId);
    }

    private Tab findTab(String id) {
        if (id == null || id.isEmpty()) return null;
        for (int i = 0; i < tabs.size(); i++) {
            if (id.equals(tabs.get(i).id)) return tabs.get(i);
        }
        return null;
    }

    private int activeIndex() {
        for (int i = 0; i < tabs.size(); i++) {
            if (tabs.get(i).id.equals(activeId)) return i;
        }
        return -1;
    }

    private void restoreStartup() {
        JSONObject st = store.settings();
        String startup = st.optString("startup", "newtab");
        JSONObject sess = store.session();
        if ("restore".equals(startup) && sess != null) {
            JSONArray arr = sess.optJSONArray("tabs");
            if (arr != null && arr.length() > 0) {
                for (int i = 0; i < arr.length() && tabs.size() < 100; i++) {
                    JSONObject o = arr.optJSONObject(i);
                    if (o == null) continue;
                    Tab t = new Tab();
                    t.id = o.optString("id", "");
                    if (t.id.isEmpty() || findTab(t.id) != null) t.id = Store.newId("t-");
                    String raw = o.optString("url", "psm://newtab").trim();
                    if (raw.toLowerCase(Locale.US).startsWith("psm://")) {
                        t.url = normalizeLogical(raw);
                        t.internal = true;
                        t.title = internalTitle(t.url);
                    } else if (isWebUrl(raw)) {
                        t.url = raw;
                        t.internal = false;
                        String title = o.optString("title", "").trim();
                        t.title = title.isEmpty() ? hostOf(raw) : Store.truncate(title, 300);
                    } else {
                        t.url = "psm://newtab";
                        t.internal = true;
                        t.title = internalTitle(t.url);
                    }
                    t.lastActive = System.currentTimeMillis();
                    tabs.add(t);
                }
                if (!tabs.isEmpty()) {
                    String act = sess.optString("activeTabId", "");
                    Tab active = findTab(act);
                    if (active == null) active = tabs.get(0);
                    selectTab(active.id);
                    return;
                }
            }
        }
        if ("homepage".equals(startup)) {
            String hp = st.optString("homepage", "psm://newtab");
            newTab(resolveInput(hp), true);
            return;
        }
        newTab("psm://newtab", true);
    }

    Tab newTab(String raw, boolean activate) {
        Tab t = new Tab();
        t.id = Store.newId("t-");
        String target = raw == null ? "psm://newtab" : raw.trim();
        if (target.toLowerCase(Locale.US).startsWith("psm://")) {
            t.url = normalizeLogical(target);
            t.internal = true;
            t.title = internalTitle(t.url);
        } else if (isWebUrl(target)) {
            t.url = target;
            t.internal = false;
            t.title = hostOf(target);
        } else {
            t.url = "psm://newtab";
            t.internal = true;
            t.title = internalTitle(t.url);
        }
        t.lastActive = System.currentTimeMillis();
        tabs.add(t);
        if (tabs.size() > 100) {
            // Never keep more than 100 tabs: close the oldest inactive one.
            for (int i = 0; i < tabs.size(); i++) {
                if (!tabs.get(i).id.equals(activeId) && !tabs.get(i).id.equals(t.id)) {
                    Tab old = tabs.remove(i);
                    destroyWebView(old);
                    break;
                }
            }
        }
        if (activate) {
            selectTab(t.id);
        } else {
            renderTabs();
            saveSession();
        }
        return t;
    }

    void selectTab(String id) {
        Tab t = findTab(id);
        if (t == null) return;
        activeId = id;
        t.lastActive = System.currentTimeMillis();
        ensureLoaded(t);
        attachActiveView();
        addressBar.clearFocus();
        hideKeyboard();
        syncAddress(true);
        renderTabs();
        updateNavButtons();
        saveSession();
    }

    void closeTab(String id) {
        Tab t = findTab(id);
        if (t == null) return;
        int idx = tabs.indexOf(t);
        tabs.remove(idx);
        if (tabs.size() <= 100) {
            ClosedTab c = new ClosedTab();
            c.url = t.url;
            c.title = t.title;
            closedTabs.add(c);
            while (closedTabs.size() > 20) closedTabs.remove(0);
        }
        destroyWebView(t);
        if (tabs.isEmpty()) {
            activeId = "";
            newTab("psm://newtab", true);
            return;
        }
        if (activeId.equals(id)) {
            int next = Math.min(idx, tabs.size() - 1);
            selectTab(tabs.get(next).id);
        } else {
            renderTabs();
            saveSession();
        }
    }

    void reopenClosedTab() {
        if (closedTabs.isEmpty()) return;
        ClosedTab c = closedTabs.remove(closedTabs.size() - 1);
        Tab t = newTab(c.url, true);
        if (t != null && c.title != null && !c.title.isEmpty() && !t.internal) {
            t.title = c.title;
            renderTabs();
            saveSession();
        }
    }

    private void destroyWebView(Tab t) {
        if (t == null || t.webView == null) return;
        WebView wv = t.webView;
        t.webView = null;
        try {
            if (wv.getParent() == content) content.removeView(wv);
        } catch (Exception ignored) {
        }
        try {
            wv.stopLoading();
        } catch (Exception ignored) {
        }
        try {
            wv.destroy();
        } catch (Exception ignored) {
        }
    }

    void unloadTab(Tab t) {
        if (t == null || t.webView == null) return;
        destroyWebView(t);
    }

    void sweepInactiveTabs() {
        int mins = sleepMinutes;
        if (mins <= 0) return;
        long now = System.currentTimeMillis();
        long limit = (long) mins * 60000L;
        for (int i = 0; i < tabs.size(); i++) {
            Tab t = tabs.get(i);
            if (t.id.equals(activeId) || t.webView == null) continue;
            if (now - t.lastActive >= limit) {
                unloadTab(t);
            }
        }
    }

    private void ensureLoaded(Tab t) {
        if (t.webView != null) return;
        t.webView = buildWebView(t);
        if (destroyed) return;
        loadInTab(t, t.url);
    }

    private void attachActiveView() {
        if (content == null) return;
        content.removeAllViews();
        Tab t = activeTab();
        if (t != null && t.webView != null) {
            try {
                if (t.webView.getParent() != null) {
                    ((ViewGroup) t.webView.getParent()).removeView(t.webView);
                }
            } catch (Exception ignored) {
            }
            content.addView(t.webView, new FrameLayout.LayoutParams(
                    ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.MATCH_PARENT));
        }
    }

    private void renderTabs() {
        if (tabStrip == null) return;
        tabStrip.removeAllViews();
        for (int i = 0; i < tabs.size(); i++) {
            final Tab t = tabs.get(i);
            final boolean isActive = t.id.equals(activeId);
            LinearLayout item = new LinearLayout(this);
            item.setOrientation(LinearLayout.HORIZONTAL);
            item.setGravity(Gravity.CENTER_VERTICAL);
            GradientDrawable g = new GradientDrawable();
            g.setColor(isActive ? accentColor : paperColor);
            g.setStroke(dp(2), borderColor);
            item.setBackgroundDrawable(g);
            item.setPadding(dp(6), dp(3), dp(2), dp(3));
            item.setTag(t.id);
            LinearLayout.LayoutParams itemLp = new LinearLayout.LayoutParams(
                    ViewGroup.LayoutParams.WRAP_CONTENT, ViewGroup.LayoutParams.WRAP_CONTENT);
            itemLp.setMargins(0, 0, dp(4), 0);
            item.setLayoutParams(itemLp);

            TextView tv = new TextView(this);
            String label = t.title == null || t.title.trim().isEmpty() ? "ONGLET" : t.title.trim();
            tv.setText(label);
            tv.setTextSize(11);
            tv.setTypeface(Typeface.DEFAULT_BOLD);
            tv.setTextColor(0xff000000);
            tv.setSingleLine(true);
            tv.setEllipsize(TextUtils.TruncateAt.END);
            tv.setMaxWidth(dp(110));
            item.addView(tv);

            TextView x = new TextView(this);
            x.setText("✕");
            x.setTextSize(11);
            x.setTypeface(Typeface.DEFAULT_BOLD);
            x.setTextColor(0xff000000);
            x.setPadding(dp(7), dp(2), dp(7), dp(2));
            x.setContentDescription("Fermer l'onglet");
            x.setOnClickListener(new View.OnClickListener() {
                public void onClick(View v) {
                    closeTab(t.id);
                }
            });
            item.addView(x);

            item.setOnClickListener(new View.OnClickListener() {
                public void onClick(View v) {
                    selectTab(t.id);
                }
            });
            tabStrip.addView(item);
        }
        TextView add = new TextView(this);
        add.setText("+");
        add.setTextSize(16);
        add.setContentDescription("Nouvel onglet");
        add.setPadding(dp(9), dp(3), dp(9), dp(3));
        add.setClickable(true);
        styleButton(add, accentColor);
        add.setOnClickListener(new View.OnClickListener() {
            public void onClick(View v) {
                newTab("psm://newtab", true);
            }
        });
        tabStrip.addView(add);
        scrollToActiveTab();
    }

    private void scrollToActiveTab() {
        if (tabScroll == null || tabStrip == null) return;
        tabScroll.post(new Runnable() {
            @Override
            public void run() {
                if (tabStrip == null) return;
                for (int i = 0; i < tabStrip.getChildCount(); i++) {
                    View c = tabStrip.getChildAt(i);
                    if (activeId != null && activeId.equals(c.getTag())) {
                        int target = c.getLeft() - dp(8);
                        if (target < 0) target = 0;
                        tabScroll.smoothScrollTo(target, 0);
                        break;
                    }
                }
            }
        });
    }

    private void updateNavButtons() {
        if (backBtn == null || fwdBtn == null) return;
        Tab t = activeTab();
        boolean back = false;
        boolean fwd = false;
        if (t != null && t.webView != null) {
            try {
                back = t.webView.canGoBack();
                fwd = t.webView.canGoForward();
            } catch (Exception ignored) {
            }
        }
        backBtn.setAlpha(back ? 1f : 0.35f);
        fwdBtn.setAlpha(fwd ? 1f : 0.35f);
    }

    private void syncAddress(boolean force) {
        if (addressBar == null) return;
        Tab t = activeTab();
        if (t == null) return;
        if (force || !addressBar.hasFocus()) {
            String want = t.url == null ? "" : t.url;
            if (!want.equals(addressBar.getText().toString())) addressBar.setText(want);
        }
    }

    private void hideKeyboard() {
        try {
            InputMethodManager imm = (InputMethodManager) getSystemService(Context.INPUT_METHOD_SERVICE);
            if (imm != null && addressBar != null && addressBar.getWindowToken() != null) {
                imm.hideSoftInputFromWindow(addressBar.getWindowToken(), 0);
            }
        } catch (Exception ignored) {
        }
    }

    private void toast(String text) {
        try {
            Toast.makeText(this, text, Toast.LENGTH_SHORT).show();
        } catch (Exception ignored) {
        }
    }

    // --- Navigation ---------------------------------------------------------

    private static boolean isRoute(String r) {
        if (r == null) return false;
        for (int i = 0; i < ROUTES.length; i++) {
            if (ROUTES[i].equals(r)) return true;
        }
        return false;
    }

    static boolean isWebUrl(String u) {
        if (u == null) return false;
        String low = u.toLowerCase(Locale.US);
        return low.startsWith("http://") || low.startsWith("https://") || low.startsWith("about:");
    }

    static boolean isInternalUrl(String url) {
        if (url == null) return false;
        try {
            Uri u = Uri.parse(url);
            String h = u.getHost();
            return "https".equalsIgnoreCase(u.getScheme()) && h != null && INTERNAL_HOST.equalsIgnoreCase(h);
        } catch (Exception e) {
            return false;
        }
    }

    static String normalizeLogical(String raw) {
        String s = raw == null ? "" : raw.trim();
        String low = s.toLowerCase(Locale.US);
        if (low.startsWith("psm://")) {
            String route = low.substring(6);
            while (route.endsWith("/")) route = route.substring(0, route.length() - 1);
            if (isRoute(route)) return "psm://" + route;
            return "psm://introuvable";
        }
        if (Store.isHttp(s) || low.startsWith("about:")) return s;
        return "psm://newtab";
    }

    static String internalTitle(String logical) {
        if ("psm://settings".equals(logical)) return "Paramètres";
        if ("psm://bookmarks".equals(logical)) return "Favoris";
        if ("psm://history".equals(logical)) return "Historique";
        if ("psm://downloads".equals(logical)) return "Téléchargements";
        if ("psm://introuvable".equals(logical)) return "Introuvable";
        return "Nouvel onglet";
    }

    static String routeFromInternalUrl(String url) {
        String path = "";
        try {
            path = Uri.parse(url).getPath();
        } catch (Exception ignored) {
        }
        if (path == null) path = "/";
        while (path.startsWith("/")) path = path.substring(1);
        while (path.endsWith("/")) path = path.substring(0, path.length() - 1);
        int slash = path.indexOf('/');
        if (slash >= 0) path = path.substring(0, slash);
        path = path.toLowerCase(Locale.US);
        if (path.isEmpty() || path.equals("index.html") || path.equals("index.htm")) return "newtab";
        if (isRoute(path)) return path;
        return "introuvable";
    }

    static String hostOf(String raw) {
        if (raw == null) return "";
        try {
            Uri u = Uri.parse(raw);
            String h = u.getHost();
            if (h != null && !h.isEmpty()) return h;
        } catch (Exception ignored) {
        }
        return Store.truncate(raw, 300);
    }

    private String resolveInput(String raw) {
        String s = raw == null ? "" : raw.trim();
        if (s.isEmpty()) return "psm://newtab";
        String low = s.toLowerCase(Locale.US);
        if (low.startsWith("psm://")) return normalizeLogical(s);
        if (Store.isHttp(s) || low.startsWith("about:")) return s;
        if (looksLikeHost(s)) return "https://" + s;
        String q = Uri.encode(s);
        String engine = store.settings().optString("searchEngine", "brave");
        return Store.engineUrl(engine) + q;
    }

    private static boolean looksLikeHost(String s) {
        for (int i = 0; i < s.length(); i++) {
            char c = s.charAt(i);
            if (c == ' ' || c == '\t' || c == '\r' || c == '\n') return false;
        }
        if (s.contains("://")) {
            String low = s.toLowerCase(Locale.US);
            return Store.isHttp(s) || low.startsWith("about:");
        }
        String host = s;
        int cut = -1;
        for (int i = 0; i < host.length(); i++) {
            char c = host.charAt(i);
            if (c == '/' || c == '?' || c == '#') {
                cut = i;
                break;
            }
        }
        if (cut >= 0) host = host.substring(0, cut);
        int at = host.lastIndexOf('@');
        if (at >= 0) host = host.substring(at + 1);
        if (host.startsWith("[")) {
            int end = host.indexOf(']');
            if (end > 0) host = host.substring(0, end + 1);
        } else {
            int colon = host.indexOf(':');
            if (colon >= 0) host = host.substring(0, colon);
        }
        String low = host.toLowerCase(Locale.US);
        if (low.equals("localhost") || low.equals("::1")) return true;
        return low.contains(".") && !low.startsWith(".") && !low.endsWith(".");
    }

    private void submitAddress() {
        Tab t = activeTab();
        if (t == null) return;
        String raw = addressBar.getText().toString().trim();
        if (raw.isEmpty()) return;
        addressBar.clearFocus();
        hideKeyboard();
        navigateRaw(t, raw);
    }

    private void navigateRaw(Tab tab, String raw) {
        if (tab == null) return;
        loadInTab(tab, resolveInput(raw));
    }

    private void loadInTab(Tab tab, String target) {
        if (tab == null) return;
        if (target == null || target.isEmpty()) target = "psm://newtab";
        if (tab.webView == null) {
            tab.webView = buildWebView(tab);
        }
        try {
            if (target.toLowerCase(Locale.US).startsWith("psm://")) {
                String logical = normalizeLogical(target);
                tab.internal = true;
                tab.url = logical;
                tab.title = internalTitle(logical);
                tab.webView.loadUrl("https://" + INTERNAL_HOST + "/" + logical.substring(6));
            } else if (isWebUrl(target)) {
                tab.internal = false;
                tab.url = target;
                tab.title = hostOf(target);
                tab.webView.loadUrl(target);
            } else {
                tab.internal = true;
                tab.url = "psm://newtab";
                tab.title = internalTitle(tab.url);
                tab.webView.loadUrl("https://" + INTERNAL_HOST + "/newtab");
            }
        } catch (Exception ignored) {
        }
        tab.lastActive = System.currentTimeMillis();
        if (activeId.equals(tab.id)) {
            if (addressBar != null && !addressBar.hasFocus()) syncAddress(true);
            updateNavButtons();
        }
        renderTabs();
        saveSession();
    }

    private void openRoute(String raw) {
        Tab t = activeTab();
        if (t != null) navigateRaw(t, raw);
    }

    private void goBack() {
        Tab t = activeTab();
        if (t != null && t.webView != null && t.webView.canGoBack()) {
            t.webView.goBack();
            updateNavButtons();
        }
    }

    private void goForward() {
        Tab t = activeTab();
        if (t != null && t.webView != null && t.webView.canGoForward()) {
            t.webView.goForward();
            updateNavButtons();
        }
    }

    private void reload() {
        Tab t = activeTab();
        if (t == null) return;
        if (t.webView == null) {
            ensureLoaded(t);
            attachActiveView();
        } else {
            t.webView.reload();
        }
    }

    private void goHome() {
        Tab t = activeTab();
        if (t == null) return;
        String hp = store.settings().optString("homepage", "psm://newtab");
        navigateRaw(t, hp);
    }

    private void toggleBookmark() {
        Tab t = activeTab();
        if (t == null) return;
        if (!Store.isHttp(t.url)) {
            toast("FAVORI : PAGE INTERNE");
            return;
        }
        boolean added = store.toggleBookmark(t.url, t.title);
        toast(added ? "FAVORI AJOUTÉ" : "FAVORI SUPPRIMÉ");
    }

    private void zoomBy(int dir) {
        Tab t = activeTab();
        if (t == null) return;
        int idx = 0;
        double best = Double.MAX_VALUE;
        for (int i = 0; i < ZOOM_LEVELS.length; i++) {
            double d = Math.abs(ZOOM_LEVELS[i] - t.zoom);
            if (d < best) {
                best = d;
                idx = i;
            }
        }
        if (dir > 0 && idx < ZOOM_LEVELS.length - 1) idx++;
        else if (dir < 0 && idx > 0) idx--;
        t.zoom = ZOOM_LEVELS[idx];
        applyZoom(t);
        toast("ZOOM " + ((int) Math.round(t.zoom * 100)) + " %");
    }

    private void zoomReset() {
        Tab t = activeTab();
        if (t == null) return;
        t.zoom = 1.0;
        applyZoom(t);
        toast("ZOOM 100 %");
    }

    private void applyZoom(Tab t) {
        if (t == null || t.webView == null) return;
        try {
            int percent = (int) Math.round(t.zoom * 100);
            if (percent < 25) percent = 25;
            if (percent > 500) percent = 500;
            t.webView.getSettings().setTextZoom(percent);
        } catch (Exception ignored) {
        }
    }

    private void showMenu() {
        PopupMenu pm = new PopupMenu(this, menuBtn);
        pm.getMenu().add(0, 1, 0, "Nouvel onglet");
        pm.getMenu().add(0, 2, 0, "Rouvrir l'onglet fermé");
        pm.getMenu().add(0, 3, 0, "Favoris");
        pm.getMenu().add(0, 4, 0, "Historique");
        pm.getMenu().add(0, 5, 0, "Téléchargements");
        pm.getMenu().add(0, 6, 0, "Paramètres");
        pm.getMenu().add(0, 7, 0, "Accueil");
        pm.getMenu().add(0, 8, 0, "Ajouter aux favoris");
        pm.getMenu().add(0, 9, 0, "Zoom +");
        pm.getMenu().add(0, 10, 0, "Zoom -");
        pm.getMenu().add(0, 11, 0, "Zoom 100 %");
        pm.getMenu().add(0, 12, 0, "Quitter");
        pm.setOnMenuItemClickListener(new PopupMenu.OnMenuItemClickListener() {
            @Override
            public boolean onMenuItemClick(MenuItem item) {
                switch (item.getItemId()) {
                    case 1: newTab("psm://newtab", true); break;
                    case 2: reopenClosedTab(); break;
                    case 3: openRoute("psm://bookmarks"); break;
                    case 4: openRoute("psm://history"); break;
                    case 5: openRoute("psm://downloads"); break;
                    case 6: openRoute("psm://settings"); break;
                    case 7: goHome(); break;
                    case 8: toggleBookmark(); break;
                    case 9: zoomBy(1); break;
                    case 10: zoomBy(-1); break;
                    case 11: zoomReset(); break;
                    case 12: saveSession(); store.save(); finish(); break;
                    default: break;
                }
                return true;
            }
        });
        pm.show();
    }

    private void saveSession() {
        JSONArray arr = new JSONArray();
        for (int i = 0; i < tabs.size(); i++) {
            Tab t = tabs.get(i);
            JSONObject o = new JSONObject();
            Store.put(o, "id", t.id);
            Store.put(o, "url", t.url);
            Store.put(o, "title", t.title);
            Store.add(arr, o);
        }
        store.saveSession(arr, activeId);
    }

    // --- WebView construction -----------------------------------------------

    private WebView buildWebView(final Tab tab) {
        final WebView wv = new WebView(this);
        WebSettings s = wv.getSettings();
        s.setJavaScriptEnabled(true);
        s.setDomStorageEnabled(true);
        s.setDatabaseEnabled(true);
        s.setSupportMultipleWindows(true);
        s.setJavaScriptCanOpenWindowsAutomatically(true);
        s.setLoadWithOverviewMode(true);
        s.setUseWideViewPort(true);
        s.setBuiltInZoomControls(true);
        s.setDisplayZoomControls(false);
        try {
            s.setAllowFileAccess(false);
        } catch (Exception ignored) {
        }
        try {
            s.setAllowContentAccess(false);
        } catch (Exception ignored) {
        }
        if (Build.VERSION.SDK_INT >= 21) {
            try {
                s.setMixedContentMode(WebSettings.MIXED_CONTENT_COMPATIBILITY_MODE);
                CookieManager.getInstance().setAcceptThirdPartyCookies(wv, true);
            } catch (Exception ignored) {
            }
        }
        try {
            CookieManager.getInstance().setAcceptCookie(true);
        } catch (Exception ignored) {
        }
        wv.setBackgroundColor(0xffffffff);
        wv.setLayoutParams(new FrameLayout.LayoutParams(
                ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.MATCH_PARENT));
        wv.addJavascriptInterface(new Bridge(this, tab), "__psm");
        wv.setWebViewClient(new BrowserClient(tab));
        if (Build.VERSION.SDK_INT >= 21) {
            wv.setWebChromeClient(new Chrome21(tab));
        } else {
            wv.setWebChromeClient(new BrowserChrome(tab));
        }
        wv.setDownloadListener(new DownloadListener() {
            @Override
            public void onDownloadStart(String url, String userAgent, String contentDisposition,
                                        String mimetype, long contentLength) {
                startDownload(url, userAgent, contentDisposition, mimetype);
            }
        });
        wv.setOnTouchListener(new View.OnTouchListener() {
            @Override
            public boolean onTouch(View v, MotionEvent event) {
                lastTouchAt = System.currentTimeMillis();
                tab.lastActive = lastTouchAt;
                return false;
            }
        });
        applyZoom(tab);
        return wv;
    }

    private void updateTabFromUrl(Tab tab, String url) {
        if (url == null) return;
        if (isInternalUrl(url)) {
            tab.internal = true;
            tab.url = "psm://" + routeFromInternalUrl(url);
            tab.title = internalTitle(tab.url);
        } else if (isWebUrl(url)) {
            boolean wasInternal = tab.internal;
            tab.internal = false;
            tab.url = url;
            if (wasInternal || tab.title == null || tab.title.trim().isEmpty()) {
                tab.title = hostOf(url);
            }
        }
    }

    private void applyAdHide(WebView view) {
        if (!adBlockOn) return;
        try {
            view.evaluateJavascript(Blocker.hideJs(), null);
        } catch (Exception ignored) {
        }
    }

    private class BrowserClient extends WebViewClient {
        private final Tab tab;

        BrowserClient(Tab tab) {
            this.tab = tab;
        }

        @Override
        public void onPageStarted(WebView view, String url, Bitmap favicon) {
            if (tab.webView != view) return;
            updateTabFromUrl(tab, url);
            tab.lastActive = System.currentTimeMillis();
            if (activeId.equals(tab.id) && addressBar != null) {
                updateNavButtons();
                if (!addressBar.hasFocus()) syncAddress(true);
            }
            renderTabs();
        }

        @Override
        public void onPageFinished(WebView view, String url) {
            if (tab.webView != view) return;
            updateTabFromUrl(tab, url);
            if (tab.internal) {
                tab.title = internalTitle(tab.url);
            } else {
                String title = null;
                try {
                    title = view.getTitle();
                } catch (Exception ignored) {
                }
                if (title != null && title.trim().length() > 0) {
                    tab.title = Store.truncate(title.trim(), 300);
                } else if (tab.title == null || tab.title.trim().isEmpty()) {
                    tab.title = hostOf(tab.url);
                }
                store.recordHistory(tab.url, tab.title);
                if (adBlockOn) applyAdHide(view);
            }
            tab.lastActive = System.currentTimeMillis();
            if (activeId.equals(tab.id) && addressBar != null) {
                updateNavButtons();
                if (!addressBar.hasFocus()) syncAddress(true);
            }
            renderTabs();
            saveSession();
        }

        @Override
        public boolean shouldOverrideUrlLoading(WebView view, String url) {
            return handleOverride(tab, url);
        }

        @Override
        public void doUpdateVisitedHistory(WebView view, String url, boolean isReload) {
            if (tab.webView != view) return;
            if (activeId.equals(tab.id)) updateNavButtons();
        }

        @Override
        public void onReceivedError(WebView view, int errorCode, String description, String failingUrl) {
            if (tab.webView != view) return;
            if (activeId.equals(tab.id)) updateNavButtons();
        }

        @Override
        public WebResourceResponse shouldInterceptRequest(WebView view, String url) {
            if (url == null || url.isEmpty()) return null;
            Uri uri;
            try {
                uri = Uri.parse(url);
            } catch (Exception e) {
                return null;
            }
            String scheme = uri.getScheme() == null ? "" : uri.getScheme().toLowerCase(Locale.US);
            String host = uri.getHost() == null ? "" : uri.getHost().toLowerCase(Locale.US);
            if ("https".equals(scheme) && INTERNAL_HOST.equals(host)) {
                return serveInternal(uri);
            }
            if (adBlockOn && Blocker.isAdUrl(url)) {
                return emptyResponse();
            }
            return null;
        }
    }

    private boolean handleOverride(Tab tab, String url) {
        if (url == null || url.isEmpty()) return false;
        String low = url.toLowerCase(Locale.US);
        if (low.startsWith("psm://")) {
            loadInTab(tab, normalizeLogical(url));
            return true;
        }
        if (low.startsWith("http://") || low.startsWith("https://") || low.startsWith("about:")) {
            return false;
        }
        if (low.startsWith("javascript:") || low.startsWith("file:") || low.startsWith("content:")) {
            return true;
        }
        try {
            Intent i;
            if (low.startsWith("intent:")) {
                i = Intent.parseUri(url, Intent.URI_INTENT_SCHEME);
                i.addCategory(Intent.CATEGORY_BROWSABLE);
                i.setComponent(null);
            } else {
                i = new Intent(Intent.ACTION_VIEW, Uri.parse(url));
            }
            startActivity(i);
        } catch (Exception ignored) {
        }
        return true;
    }

    private class BrowserChrome extends WebChromeClient {
        final Tab tab;

        BrowserChrome(Tab tab) {
            this.tab = tab;
        }

        @Override
        public void onReceivedTitle(WebView view, String title) {
            if (tab.webView != view || tab.internal) return;
            if (title == null) return;
            String t = title.trim();
            if (t.isEmpty()) return;
            tab.title = Store.truncate(t, 300);
            store.recordHistory(tab.url, tab.title);
            renderTabs();
            saveSession();
        }

        @Override
        public boolean onCreateWindow(WebView view, boolean isDialog, boolean isUserGesture, Message resultMsg) {
            if (resultMsg == null) return false;
            final boolean[] done = {false};
            final WebView dummy = new WebView(MainActivity.this);
            final Runnable destroyDummy = new Runnable() {
                @Override
                public void run() {
                    if (done[0]) return;
                    done[0] = true;
                    try {
                        dummy.stopLoading();
                    } catch (Exception ignored) {
                    }
                    try {
                        dummy.destroy();
                    } catch (Exception ignored) {
                    }
                }
            };
            dummy.setWebViewClient(new WebViewClient() {
                @Override
                public boolean shouldOverrideUrlLoading(WebView v, String url) {
                    handlePopupUrl(url);
                    handler.post(destroyDummy);
                    return true;
                }

                @Override
                public void onPageStarted(WebView v, String url, Bitmap favicon) {
                    if (url != null) {
                        String low = url.toLowerCase(Locale.US);
                        if (low.startsWith("http://") || low.startsWith("https://")) {
                            handlePopupUrl(url);
                            handler.post(destroyDummy);
                        }
                    }
                }
            });
            Object obj = resultMsg.obj;
            if (!(obj instanceof WebView.WebViewTransport)) {
                handler.post(destroyDummy);
                return false;
            }
            WebView.WebViewTransport transport = (WebView.WebViewTransport) obj;
            transport.setWebView(dummy);
            resultMsg.sendToTarget();
            handler.postDelayed(destroyDummy, 5000);
            return true;
        }
    }

    private class Chrome21 extends BrowserChrome {
        Chrome21(Tab tab) {
            super(tab);
        }

        @Override
        public boolean onShowFileChooser(WebView webView, ValueCallback<Uri[]> callback, FileChooserParams params) {
            if (callback == null) return false;
            if (filePathCallback != null) {
                try {
                    filePathCallback.onReceiveValue(null);
                } catch (Exception ignored) {
                }
            }
            filePathCallback = callback;
            try {
                Intent i = new Intent(Intent.ACTION_GET_CONTENT);
                i.addCategory(Intent.CATEGORY_OPENABLE);
                i.setType("*/*");
                startActivityForResult(Intent.createChooser(i, "CHOISIR UN FICHIER"), FILE_CHOOSER_REQ);
                return true;
            } catch (Exception e) {
                filePathCallback = null;
                try {
                    callback.onReceiveValue(null);
                } catch (Exception ignored) {
                }
                return false;
            }
        }
    }

    private void handlePopupUrl(String url) {
        if (url == null) return;
        String low = url.toLowerCase(Locale.US);
        if (!low.startsWith("http://") && !low.startsWith("https://")) return;
        if (popupBlockOn) {
            long since = System.currentTimeMillis() - lastTouchAt;
            if (lastTouchAt == 0 || since > 1000 || Blocker.isAdUrl(url)) return;
        }
        newTab(url, true);
    }

    // --- Internal pages -----------------------------------------------------

    private WebResourceResponse serveInternal(Uri uri) {
        String path = uri.getPath();
        if (path == null) path = "/";
        while (path.startsWith("/")) path = path.substring(1);
        while (path.endsWith("/")) path = path.substring(0, path.length() - 1);
        if (path.isEmpty() || isRoute(path)) {
            try {
                return textResponse("text/html", readAsset("web/index.html"));
            } catch (Exception e) {
                return emptyResponse();
            }
        }
        try {
            if (path.equals("index.html")) {
                return textResponse("text/html", readAsset("web/index.html"));
            }
            if (path.equals("app.css")) {
                String css = readAsset("web/extra.css") + "\n" + readAsset("web/app.css");
                return textResponse("text/css", css);
            }
            if (path.equals("app.js")) {
                return textResponse("application/javascript", readAsset("web/app.js"));
            }
            if (path.startsWith("fonts/")) {
                String name = path.substring("fonts/".length());
                if (name.matches("[A-Za-z0-9._-]+")) {
                    InputStream is = getAssets().open("web/fonts/" + name);
                    return new WebResourceResponse("font/ttf", null, is);
                }
            }
        } catch (Exception ignored) {
        }
        return emptyResponse();
    }

    private WebResourceResponse textResponse(String mime, String text) {
        try {
            return new WebResourceResponse(mime, "utf-8",
                    new ByteArrayInputStream(text.getBytes("UTF-8")));
        } catch (Exception e) {
            return emptyResponse();
        }
    }

    private WebResourceResponse emptyResponse() {
        return new WebResourceResponse("text/plain", "utf-8", new ByteArrayInputStream(new byte[0]));
    }

    private String readAsset(String name) throws Exception {
        InputStream is = getAssets().open(name);
        try {
            ByteArrayOutputStream bos = new ByteArrayOutputStream();
            byte[] buf = new byte[8192];
            int n;
            while ((n = is.read(buf)) > 0) bos.write(buf, 0, n);
            return new String(bos.toByteArray(), "UTF-8");
        } finally {
            try {
                is.close();
            } catch (Exception ignored) {
            }
        }
    }

    // --- Bridge -------------------------------------------------------------

    private void runSyncOnUi(final Runnable r) {
        if (Looper.myLooper() == Looper.getMainLooper()) {
            r.run();
            return;
        }
        final CountDownLatch latch = new CountDownLatch(1);
        handler.post(new Runnable() {
            @Override
            public void run() {
                try {
                    r.run();
                } finally {
                    latch.countDown();
                }
            }
        });
        try {
            latch.await(8, TimeUnit.SECONDS);
        } catch (InterruptedException e) {
            Thread.currentThread().interrupt();
        }
    }

    String bridgeCall(final Tab tab, final String method, final String argsJson) {
        final String[] out = new String[1];
        runSyncOnUi(new Runnable() {
            @Override
            public void run() {
                out[0] = bridgeCallUi(tab, method, argsJson);
            }
        });
        return out[0] == null ? "null" : out[0];
    }

    private static String errorJson(String message) {
        return Store.put(new JSONObject(), "__error", message == null ? "erreur" : message).toString();
    }

    private static String argStr(JSONArray a, int i) {
        Object v = a.opt(i);
        if (v == null || v == JSONObject.NULL) return "";
        if (v instanceof String) return (String) v;
        return String.valueOf(v);
    }

    private static boolean argBool(JSONArray a, int i, boolean def) {
        Object v = a.opt(i);
        if (v instanceof Boolean) return ((Boolean) v).booleanValue();
        if (v instanceof String) return "true".equalsIgnoreCase((String) v);
        return def;
    }

    private static int argInt(JSONArray a, int i, int def) {
        Object v = a.opt(i);
        if (v instanceof Number) return ((Number) v).intValue();
        try {
            return Integer.parseInt(String.valueOf(v));
        } catch (Exception e) {
            return def;
        }
    }

    private String bridgeCallUi(Tab tab, String method, String argsJson) {
        try {
            boolean internalCaller = false;
            if (tab != null && tab.webView != null && !destroyed) {
                try {
                    internalCaller = isInternalUrl(tab.webView.getUrl());
                } catch (Exception ignored) {
                }
            }
            if (!internalCaller) return errorJson("interdit");
            JSONArray args = new JSONArray(argsJson == null || argsJson.isEmpty() ? "[]" : argsJson);
            if ("Bridge.State".equals(method)) {
                return buildState().toString();
            }
            if ("Bridge.Open".equals(method) || "Bridge.Search".equals(method)) {
                String s = argStr(args, 0).trim();
                if (!s.isEmpty()) {
                    hideKeyboard();
                    if (addressBar != null) addressBar.clearFocus();
                    navigateRaw(tab, s);
                }
                return "null";
            }
            if ("Bridge.OpenNew".equals(method)) {
                String s = argStr(args, 0).trim();
                if (!s.isEmpty()) newTab(resolveInput(s), true);
                return "null";
            }
            if ("Bridge.SaveSettings".equals(method)) {
                String engine = argStr(args, 0);
                String homepage = argStr(args, 1);
                String startup = argStr(args, 2);
                String ugliness = argStr(args, 3);
                String tabLayout = argStr(args, 4);
                boolean adBlock = argBool(args, 5, true);
                boolean popupBlock = argBool(args, 6, true);
                int sleep = argInt(args, 7, Store.DEFAULT_TAB_SLEEP_MINUTES);
                store.saveSettings(engine, homepage, startup, ugliness, tabLayout, adBlock, popupBlock, sleep);
                reloadSettingsFromStore();
                if (adBlockOn) {
                    for (int i = 0; i < tabs.size(); i++) {
                        Tab t = tabs.get(i);
                        if (t.webView != null && !t.internal) applyAdHide(t.webView);
                    }
                }
                return buildState().toString();
            }
            if ("Bridge.AddBookmark".equals(method)) {
                store.addBookmark(argStr(args, 0), argStr(args, 1));
                return buildState().toString();
            }
            if ("Bridge.RemoveBookmark".equals(method)) {
                store.removeBookmark(argStr(args, 0));
                return buildState().toString();
            }
            if ("Bridge.RemoveHistory".equals(method)) {
                store.removeHistory(argStr(args, 0));
                return buildState().toString();
            }
            if ("Bridge.ClearHistory".equals(method)) {
                store.clearHistory();
                return buildState().toString();
            }
            if ("Bridge.ClearDownloads".equals(method)) {
                store.clearDownloads();
                return buildState().toString();
            }
            return errorJson("méthode inconnue");
        } catch (Exception e) {
            return errorJson(e.getMessage() == null ? "erreur" : e.getMessage());
        }
    }

    private JSONObject buildState() {
        JSONObject out = store.snapshot();
        Tab t = activeTab();
        Store.put(out, "activeTitle", t != null ? t.title : "");
        Store.put(out, "activeUrl", t != null ? t.url : "");
        return out;
    }

    // --- Downloads ----------------------------------------------------------

    private void registerDownloadReceiver() {
        dmReceiver = new BroadcastReceiver() {
            @Override
            public void onReceive(Context context, Intent intent) {
                if (intent == null) return;
                if (DownloadManager.ACTION_DOWNLOAD_COMPLETE.equals(intent.getAction())) {
                    long id = intent.getLongExtra(DownloadManager.EXTRA_DOWNLOAD_ID, -1);
                    String entryId = dmEntries.remove(Long.valueOf(id));
                    if (entryId != null) updateDownloadFromDm(entryId, id);
                }
            }
        };
        IntentFilter filter = new IntentFilter(DownloadManager.ACTION_DOWNLOAD_COMPLETE);
        try {
            if (Build.VERSION.SDK_INT >= 33) {
                registerReceiver(dmReceiver, filter, Context.RECEIVER_EXPORTED);
            } else {
                registerReceiver(dmReceiver, filter);
            }
            receiverRegistered = true;
        } catch (Exception ignored) {
        }
    }

    private void startDownload(String url, String userAgent, String contentDisposition, String mimetype) {
        if (url == null || url.isEmpty()) return;
        String low = url.toLowerCase(Locale.US);
        if (!low.startsWith("http://") && !low.startsWith("https://")) {
            toast("TÉLÉCHARGEMENT IMPOSSIBLE");
            return;
        }
        try {
            String name = URLUtil.guessFileName(url, contentDisposition, mimetype);
            if (name == null || name.trim().isEmpty()) name = "telechargement";
            DownloadManager dm = (DownloadManager) getSystemService(DOWNLOAD_SERVICE);
            if (dm == null) {
                toast("TÉLÉCHARGEMENT IMPOSSIBLE");
                return;
            }
            DownloadManager.Request req = new DownloadManager.Request(Uri.parse(url));
            if (mimetype != null && !mimetype.isEmpty()) req.setMimeType(mimetype);
            req.setTitle(name);
            req.setDescription(url);
            req.setNotificationVisibility(DownloadManager.Request.VISIBILITY_VISIBLE_NOTIFY_COMPLETED);
            req.setDestinationInExternalFilesDir(this, Environment.DIRECTORY_DOWNLOADS, name);
            String cookie = null;
            try {
                cookie = CookieManager.getInstance().getCookie(url);
            } catch (Exception ignored) {
            }
            if (cookie != null && !cookie.isEmpty()) req.addRequestHeader("Cookie", cookie);
            if (userAgent != null && !userAgent.isEmpty()) req.addRequestHeader("User-Agent", userAgent);
            long dmId = dm.enqueue(req);
            String entryId = Store.newId("d-");
            dmEntries.put(Long.valueOf(dmId), entryId);
            String dir = "";
            try {
                java.io.File f = getExternalFilesDir(Environment.DIRECTORY_DOWNLOADS);
                if (f != null) dir = f.getAbsolutePath();
            } catch (Exception ignored) {
            }
            store.addDownload(entryId, name, url, "progress", dir.isEmpty() ? name : dir + "/" + name);
            toast("TÉLÉCHARGEMENT : " + name);
        } catch (Exception e) {
            toast("TÉLÉCHARGEMENT IMPOSSIBLE");
        }
    }

    private void updateDownloadFromDm(String entryId, long dmId) {
        Cursor c = null;
        try {
            DownloadManager dm = (DownloadManager) getSystemService(DOWNLOAD_SERVICE);
            if (dm == null) return;
            c = dm.query(new DownloadManager.Query().setFilterById(dmId));
            if (c != null && c.moveToFirst()) {
                int statusIdx = c.getColumnIndex(DownloadManager.COLUMN_STATUS);
                int status = statusIdx >= 0 ? c.getInt(statusIdx) : -1;
                long received = 0;
                long total = 0;
                int rIdx = c.getColumnIndex(DownloadManager.COLUMN_BYTES_DOWNLOADED_SO_FAR);
                if (rIdx >= 0) received = c.getLong(rIdx);
                int tIdx = c.getColumnIndex(DownloadManager.COLUMN_TOTAL_SIZE_BYTES);
                if (tIdx >= 0) total = c.getLong(tIdx);
                String state = "progress";
                if (status == DownloadManager.STATUS_SUCCESSFUL) state = "completed";
                else if (status == DownloadManager.STATUS_FAILED) state = "interrupted";
                else if (status == DownloadManager.STATUS_PAUSED) state = "paused";
                store.updateDownload(entryId, state, received, total);
            }
        } catch (Exception ignored) {
        } finally {
            if (c != null) {
                try {
                    c.close();
                } catch (Exception ignored) {
                }
            }
        }
    }
}
