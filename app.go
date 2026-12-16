package main

import (
	"fmt"
	"log"
	"math"
	"net"
	"net/url"
	"os"
	"path/filepath"
	"slices"
	"strings"
	"sync/atomic"
	"time"

	"github.com/egoist/mygo"
	"github.com/egoist/mygo/ui"
)

// tab is one browser tab: its state in signals and its web view.
type tab struct {
	id       string
	title    *ui.Signal[string]
	url      *ui.Signal[string]
	groupID  *ui.Signal[string]
	loaded   *ui.Signal[bool]
	zoom     float64
	view     *mygo.WebView
	page     *mygo.Page
	internal bool
}

// group is a tab group.
type group struct {
	id        string
	name      *ui.Signal[string]
	color     *ui.Signal[string]
	collapsed *ui.Signal[bool]
}

type closedTab struct {
	URL     string
	Title   string
	GroupID string
	Zoom    float64
}

// app is the browser window's state.
type app struct {
	win    *mygo.Window
	store  *store
	ctx    *ui.Context
	tabs   *ui.Signal[[]*tab]
	groups *ui.Signal[[]*group]
	active *ui.Signal[string]

	address   *ui.Signal[string]
	ugliness  *ui.Signal[string]
	tabLayout *ui.Signal[string]
	status    *ui.Signal[string]
	zoomLabel *ui.Signal[string]

	findOpen  *ui.Signal[bool]
	findQuery *ui.Signal[string]
	findCount *ui.Signal[string]

	groupDialog *ui.Signal[bool]
	groupName   *ui.Signal[string]
	groupColor  *ui.Signal[string]

	updateVersion *ui.Signal[string]
	updateURL     *ui.Signal[string]

	adBlockOn    atomic.Bool
	popupBlockOn atomic.Bool
	adRules      *mygo.ContentRules

	navVersion  *ui.Signal[int]
	settingsVer *ui.Signal[int]
	pages       map[*mygo.Page]*tab
	closed      []closedTab
	lastActive  map[string]time.Time

	addressEl ui.Element
	findEl    ui.Element
}

var zoomLevels = []float64{0.25, 0.33, 0.5, 0.67, 0.75, 0.8, 0.9, 1, 1.1, 1.25, 1.5, 1.75, 2, 2.5, 3, 4, 5}

func newApp() *app {
	st := loadStore()
	a := &app{
		store:         st,
		tabs:          ui.NewSignalFunc[[]*tab](nil, nil),
		groups:        ui.NewSignalFunc[[]*group](nil, nil),
		active:        ui.NewSignal(""),
		address:       ui.NewSignal(""),
		ugliness:      ui.NewSignal(st.data.Settings.Ugliness),
		tabLayout:     ui.NewSignal(st.data.Settings.TabLayout),
		status:        ui.NewSignal("PRÊT"),
		zoomLabel:     ui.NewSignal("100 %"),
		findOpen:      ui.NewSignal(false),
		findQuery:     ui.NewSignal(""),
		findCount:     ui.NewSignal("0/0"),
		groupDialog:   ui.NewSignal(false),
		groupName:     ui.NewSignal(""),
		groupColor:    ui.NewSignal(groupColorNames[0]),
		updateVersion: ui.NewSignal(""),
		updateURL:     ui.NewSignal(""),
		navVersion:    ui.NewSignal(0),
		settingsVer:   ui.NewSignal(0),
		pages:         map[*mygo.Page]*tab{},
		lastActive:    map[string]time.Time{},
	}
	a.adBlockOn.Store(settingOn(st.data.Settings.AdBlock))
	a.popupBlockOn.Store(settingOn(st.data.Settings.PopupBlock))
	return a
}

// onMain runs fn on the main thread. Bridge methods run on their own
// goroutines; callbacks of the window and its pages run on the main thread.
func (a *app) onMain(fn func()) { mygo.RunOnMain(fn) }

func (a *app) bumpNav() { a.navVersion.Update(func(n int) int { return n + 1 }) }

// windowedSize picks the starting size of the window: 1200x760, shrunk to
// fit 85 % of the work area so the window opens windowed, not covering the
// whole screen.
func windowedSize() (int, int) {
	w, h := 1200, 760
	if d := mygo.Screen.PrimaryDisplay(); d.WorkArea.Width > 0 && d.WorkArea.Height > 0 {
		if maxW := d.WorkArea.Width * 85 / 100; w > maxW {
			w = maxW
		}
		if maxH := d.WorkArea.Height * 85 / 100; h > maxH {
			h = maxH
		}
	}
	if w < 700 {
		w = 700
	}
	if h < 480 {
		h = 480
	}
	return w, h
}

func (a *app) start() {
	a.initAdRules()
	w, h := windowedSize()
	a.win = mygo.NewWindow(mygo.WindowOptions{
		Title:     "PSM Browser",
		Width:     w,
		Height:    h,
		MinWidth:  700,
		MinHeight: 480,
		Content:   ui.View(a.view),
	})
	a.win.OnClose(func(e *mygo.CloseEvent) {
		a.saveSession()
		a.store.save()
	})
	a.restoreStartup()
	go a.tabSleepLoop()
	cleanupOldUpdates()
	a.checkUpdates(false)
}

func (a *app) activeTab() *tab {
	id := a.active.Peek()
	for _, t := range a.tabs.Peek() {
		if t.id == id {
			return t
		}
	}
	return nil
}

func (a *app) tabByID(id string) *tab {
	for _, t := range a.tabs.Peek() {
		if t.id == id {
			return t
		}
	}
	return nil
}

func (a *app) groupByID(id string) *group {
	for _, g := range a.groups.Peek() {
		if g.id == id {
			return g
		}
	}
	return nil
}

func (a *app) syncWindowTitle() {
	if a.win == nil {
		return
	}
	title := "PSM Browser"
	if t := a.activeTab(); t != nil {
		title = t.title.Peek() + " — PSM Browser"
	}
	a.win.SetTitle(title)
}

func (a *app) restoreStartup() {
	st := a.store.data.Settings
	sess := a.store.data.Session
	if st.Startup == "restore" && sess != nil && len(sess.Tabs) > 0 {
		gs := make([]*group, 0, len(sess.Groups))
		for _, gd := range sess.Groups {
			gs = append(gs, &group{
				id:        gd.ID,
				name:      ui.NewSignal(gd.Name),
				color:     ui.NewSignal(gd.Color),
				collapsed: ui.NewSignal(gd.Collapsed),
			})
		}
		a.groups.Set(gs)
		var first, act *tab
		for _, td := range sess.Tabs {
			t := a.addTab(td.URL, td.Title, td.GroupID, td.Zoom, false)
			if t == nil {
				continue
			}
			if first == nil {
				first = t
			}
			if td.ID == sess.ActiveTabID {
				act = t
			}
		}
		if act == nil {
			act = first
		}
		if act != nil {
			a.selectTab(act.id)
		} else {
			a.newTab("psm://newtab", true)
		}
		return
	}
	if st.Startup == "homepage" {
		a.newTab(st.Homepage, true)
		a.focusAddress()
		return
	}
	a.newTab("psm://newtab", true)
}

func (a *app) newTab(rawURL string, focusAddress bool) *tab {
	t := a.addTab(rawURL, "", "", 1, true)
	if t != nil && focusAddress {
		a.focusAddress()
	}
	return t
}

func (a *app) focusAddress() {
	a.addressEl.Focus()
}

// addTab creates a tab and its web view. It must run on the main thread.
func (a *app) addTab(rawURL, titleHint, groupID string, zoom float64, activate bool) *tab {
	if a.win == nil {
		return nil
	}
	logical := normalizeLogicalURL(rawURL)
	internal := strings.HasPrefix(logical, "psm://")
	zoom = clampZoom(zoom)
	title := strings.TrimSpace(titleHint)
	if title == "" || (internal && title != internalTitles[logical]) {
		title = tabTitle(logical)
	}
	if groupID != "" && a.groupByID(groupID) == nil {
		groupID = ""
	}
	pageURL := logical
	if internal {
		pageURL = "/" + strings.TrimPrefix(logical, "psm://")
	}
	t := &tab{
		id:       newID("t-"),
		title:    ui.NewSignal(title),
		url:      ui.NewSignal(logical),
		groupID:  ui.NewSignal(groupID),
		loaded:   ui.NewSignal(false),
		zoom:     zoom,
		internal: internal,
	}
	if err := a.createTabView(t, pageURL, internal); err != nil {
		log.Printf("PSM: nouvel onglet: %v", err)
		if a.activeTab() == nil {
			a.status.Set("ERREUR : ONGLET IMPOSSIBLE")
		}
		return nil
	}
	t.loaded.Set(true)
	a.touchTab(t.id)
	a.tabs.Set(append(slices.Clone(a.tabs.Peek()), t))
	a.saveSession()
	if activate {
		a.selectTab(t.id)
	}
	return t
}

func (a *app) wireTab(t *tab) {
	p := t.page
	p.OnPageTitleUpdated(func(e *mygo.TitleEvent) {
		a.onMain(func() {
			if t.internal {
				return
			}
			title := strings.TrimSpace(e.Title)
			if title == "" {
				title = hostOf(t.url.Peek())
			}
			if t.title.Peek() == title {
				return
			}
			t.title.Set(title)
			a.recordHistory(t)
			if a.activeTab() == t {
				a.syncWindowTitle()
			}
			a.saveSession()
		})
	})
	p.OnDidNavigate(func(raw string) {
		a.onMain(func() { a.onNavigated(t, raw) })
	})
	p.OnDidFinishLoad(func() {
		a.onMain(func() { a.onLoadFinished(t) })
	})
	p.OnDidFailLoad(func(e *mygo.LoadError) {
		a.onMain(func() {
			if t.internal {
				return
			}
			if e.Code == -3 { // navigation stopped by a new one
				return
			}
			if a.activeTab() == t {
				desc := strings.TrimSpace(e.Description)
				if desc == "" {
					desc = "CHARGEMENT IMPOSSIBLE"
				}
				a.status.Set(fmt.Sprintf("ERREUR %d : %s", e.Code, desc))
			}
			a.bumpNav()
		})
	})
	p.SetWindowOpenHandler(func(req mygo.WindowOpenRequest) *mygo.WindowOptions {
		if !isHTTP(req.URL) {
			return nil
		}
		if a.popupBlockOn.Load() {
			// Block script pop-ups, sized pop-up windows and pop-ups to ad networks.
			if !req.UserInitiated || req.Width > 0 || req.Height > 0 || isAdURL(req.URL) {
				return nil
			}
		}
		a.onMain(func() {
			a.newTab(req.URL, false)
		})
		return nil
	})
	p.OnWillDownload(func(e *mygo.DownloadEvent) {
		a.onMain(func() { a.startDownload(e) })
	})
	p.OnDownloadDone(func(d *mygo.Download) {
		a.onMain(func() { a.finishDownload(d) })
	})
}

func (a *app) selectTab(id string) {
	t := a.tabByID(id)
	if t == nil {
		return
	}
	a.active.Set(id)
	a.touchTab(id)
	a.ensureTabLoaded(t)
	a.address.Set(t.url.Peek())
	a.applyZoom(t)
	if t.page != nil && t.page.IsLoading() {
		a.status.Set("CHARGEMENT...")
	} else {
		a.status.Set("PRÊT")
	}
	if a.win != nil && t.view != nil {
		t.view.Focus()
	}
	a.syncWindowTitle()
	a.bumpNav()
	a.saveSession()
}

func (a *app) closeTab(id string) {
	tabs := a.tabs.Peek()
	idx := -1
	for i, x := range tabs {
		if x.id == id {
			idx = i
			break
		}
	}
	if idx < 0 {
		return
	}
	t := tabs[idx]
	a.closed = append(a.closed, closedTab{
		URL:     t.url.Peek(),
		Title:   t.title.Peek(),
		GroupID: t.groupID.Peek(),
		Zoom:    t.zoom,
	})
	if len(a.closed) > 20 {
		a.closed = a.closed[len(a.closed)-20:]
	}
	if t.internal && a.findOpen.Peek() && t.page != nil {
		t.page.StopFindInPage()
	}
	if t.view != nil && t.page != nil {
		delete(a.pages, t.page)
		t.view.Destroy()
	}
	delete(a.lastActive, t.id)
	rest := make([]*tab, 0, len(tabs)-1)
	rest = append(rest, tabs[:idx]...)
	rest = append(rest, tabs[idx+1:]...)
	a.tabs.Set(rest)
	if a.active.Peek() == id {
		if len(rest) == 0 {
			a.active.Set("")
			a.finishFind()
			a.newTab("psm://newtab", true)
		} else {
			next := rest[len(rest)-1]
			if idx < len(rest) {
				next = rest[idx]
			}
			a.selectTab(next.id)
		}
	}
	a.saveSession()
}

func (a *app) reopenClosedTab() {
	if len(a.closed) == 0 {
		return
	}
	c := a.closed[len(a.closed)-1]
	a.closed = a.closed[:len(a.closed)-1]
	a.addTab(c.URL, c.Title, c.GroupID, c.Zoom, true)
}

func (a *app) selectTabIndex(i int) {
	tabs := a.tabs.Peek()
	if i < 0 || i >= len(tabs) {
		return
	}
	a.selectTab(tabs[i].id)
}

func (a *app) cycleTab(delta int) {
	tabs := a.tabs.Peek()
	if len(tabs) < 2 {
		return
	}
	idx := 0
	cur := a.active.Peek()
	for i, t := range tabs {
		if t.id == cur {
			idx = i
			break
		}
	}
	n := len(tabs)
	next := ((idx+delta)%n + n) % n
	a.selectTab(tabs[next].id)
}

func (a *app) canGoBack() bool {
	a.navVersion.Get()
	t := a.activeTab()
	return t != nil && t.page != nil && t.page.CanGoBack()
}

func (a *app) canGoForward() bool {
	a.navVersion.Get()
	t := a.activeTab()
	return t != nil && t.page != nil && t.page.CanGoForward()
}

func (a *app) goBack() {
	if t := a.activeTab(); t != nil && t.page != nil {
		t.page.GoBack()
	}
}

func (a *app) goForward() {
	if t := a.activeTab(); t != nil && t.page != nil {
		t.page.GoForward()
	}
}

func (a *app) reload() {
	if t := a.activeTab(); t != nil && t.page != nil {
		t.page.Reload()
	}
}

func (a *app) hardReload() {
	if t := a.activeTab(); t != nil && t.page != nil {
		t.page.ReloadIgnoringCache()
	}
}

func (a *app) goHome() {
	if t := a.activeTab(); t != nil {
		a.navigateRaw(t, a.store.data.Settings.Homepage)
	}
}

func (a *app) submitAddress() {
	t := a.activeTab()
	if t == nil {
		return
	}
	a.navigateRaw(t, a.address.Peek())
	if t.view != nil {
		t.view.Focus()
	}
}

func (a *app) engine() Engine {
	return engineByID(a.store.data.Settings.SearchEngine)
}

func (a *app) resolveInput(raw string) string {
	s := strings.TrimSpace(raw)
	if s == "" {
		return "psm://newtab"
	}
	low := strings.ToLower(s)
	if strings.HasPrefix(low, "psm://") {
		return normalizeLogicalURL(s)
	}
	if isHTTP(s) || strings.HasPrefix(low, "about:") {
		return s
	}
	if looksLikeHost(s) {
		return "https://" + s
	}
	q := strings.ReplaceAll(url.QueryEscape(s), "+", "%20")
	return a.engine().URL + q
}

func looksLikeHost(s string) bool {
	if strings.ContainsAny(s, " \t\r\n") {
		return false
	}
	if strings.Contains(s, "://") {
		return isHTTP(s) || strings.HasPrefix(strings.ToLower(s), "about:")
	}
	host := s
	if i := strings.IndexAny(host, "/?#"); i >= 0 {
		host = host[:i]
	}
	if i := strings.LastIndex(host, "@"); i >= 0 {
		host = host[i+1:]
	}
	if h, _, err := net.SplitHostPort(host); err == nil {
		host = h
	}
	low := strings.ToLower(strings.Trim(host, "[]"))
	if low == "localhost" || low == "::1" {
		return true
	}
	if strings.Contains(low, ".") && !strings.HasPrefix(low, ".") && !strings.HasSuffix(low, ".") {
		return true
	}
	return false
}

func hostOf(raw string) string {
	if u, err := url.Parse(raw); err == nil && u.Host != "" {
		return u.Host
	}
	return truncate(raw, 300)
}

func (a *app) navigateRaw(t *tab, raw string) {
	if t == nil {
		return
	}
	target := a.resolveInput(raw)
	if strings.HasPrefix(target, "psm://") {
		a.loadInternal(t, target)
		return
	}
	t.internal = false
	t.title.Set(hostOf(target))
	if a.activeTab() == t {
		a.address.Set(target)
		a.status.Set("CHARGEMENT...")
		a.syncWindowTitle()
	}
	if t.page == nil && !a.ensureTabLoaded(t) {
		return
	}
	t.page.LoadURL(target)
}

func (a *app) loadInternal(t *tab, logical string) {
	logical = normalizeLogicalURL(logical)
	route := strings.TrimPrefix(logical, "psm://")
	if !internalRoutes[route] {
		route = "introuvable"
		logical = "psm://introuvable"
	}
	t.internal = true
	t.url.Set(logical)
	t.title.Set(internalTitles[logical])
	if a.activeTab() == t {
		a.address.Set(logical)
		a.status.Set("CHARGEMENT...")
		a.syncWindowTitle()
	}
	if t.page == nil && !a.ensureTabLoaded(t) {
		return
	}
	if err := t.page.LoadURL("/" + route); err != nil {
		log.Printf("PSM: charger %s: %v", logical, err)
	}
	a.saveSession()
}

func (a *app) openRoute(rawURL string) {
	t := a.activeTab()
	if t == nil {
		return
	}
	a.navigateRaw(t, rawURL)
}

// classifyURL tells whether a URL of a web view is one of the internal pages.
func classifyURL(raw string) (logical string, internal bool, route string) {
	u, err := url.Parse(raw)
	if err != nil {
		return raw, false, ""
	}
	host := strings.ToLower(u.Hostname())
	scheme := strings.ToLower(u.Scheme)
	if scheme == "mygo" || (host == "mygo.localhost" && (scheme == "http" || scheme == "https")) {
		r := strings.Trim(strings.ToLower(u.Fragment), "/")
		if r == "" {
			r = strings.Trim(strings.ToLower(u.Path), "/")
			if i := strings.Index(r, "/"); i >= 0 {
				r = r[:i]
			}
			if r == "index.html" {
				r = "newtab"
			}
		}
		if !internalRoutes[r] {
			r = "introuvable"
		}
		return "psm://" + r, true, r
	}
	return raw, false, ""
}

func (a *app) onNavigated(t *tab, raw string) {
	logical, internal, _ := classifyURL(raw)
	if internal {
		t.internal = true
		t.url.Set(logical)
		t.title.Set(internalTitles[logical])
	} else {
		t.internal = false
		t.url.Set(raw)
		t.title.Set(hostOf(raw))
	}
	if a.activeTab() == t {
		a.address.Set(t.url.Peek())
		a.status.Set("CHARGEMENT...")
		a.syncWindowTitle()
	}
	a.bumpNav()
	a.saveSession()
}

func (a *app) onLoadFinished(t *tab) {
	a.bumpNav()
	if a.activeTab() == t {
		a.status.Set("PRÊT")
	}
	if !t.internal {
		a.recordHistory(t)
		if a.activeTab() == t {
			a.syncWindowTitle()
		}
	}
	a.saveSession()
}

func (a *app) recordHistory(t *tab) {
	if t.internal {
		return
	}
	u := t.url.Peek()
	if !isHTTP(u) {
		return
	}
	title := strings.TrimSpace(t.title.Peek())
	if title == "" || title == hostOf(u) {
		if title == "" {
			title = u
		}
	}
	list := a.store.data.History
	if len(list) > 0 && list[0].URL == u {
		if list[0].Title != title {
			list[0].Title = title
			a.store.save()
		}
		return
	}
	entry := HistoryEntry{ID: newID("h-"), URL: u, Title: title, VisitedAt: time.Now().UnixMilli()}
	out := make([]HistoryEntry, 0, len(list)+1)
	out = append(out, entry)
	for _, h := range list {
		if h.URL != u {
			out = append(out, h)
		}
	}
	if len(out) > 1000 {
		out = out[:1000]
	}
	a.store.data.History = out
	a.store.save()
}

// --- Zoom ---

func (a *app) applyZoom(t *tab) {
	if t == nil || t.page == nil {
		return
	}
	t.page.SetZoomFactor(t.zoom)
	a.zoomLabel.Set(fmt.Sprintf("%d %%", int(math.Round(t.zoom*100))))
}

func (a *app) setZoom(t *tab, z float64) {
	if t == nil {
		return
	}
	t.zoom = clampZoom(z)
	if t.page != nil {
		t.page.SetZoomFactor(t.zoom)
	}
	if a.activeTab() == t {
		a.zoomLabel.Set(fmt.Sprintf("%d %%", int(math.Round(t.zoom*100))))
	}
	a.saveSession()
}

func (a *app) zoomBy(dir int) {
	t := a.activeTab()
	if t == nil {
		return
	}
	idx := 0
	best := math.MaxFloat64
	for i, z := range zoomLevels {
		if d := math.Abs(z - t.zoom); d < best {
			best = d
			idx = i
		}
	}
	if dir > 0 && idx < len(zoomLevels)-1 {
		idx++
	} else if dir < 0 && idx > 0 {
		idx--
	}
	a.setZoom(t, zoomLevels[idx])
}

func (a *app) zoomReset() {
	if t := a.activeTab(); t != nil {
		a.setZoom(t, 1)
	}
}

// --- Find ---

func (a *app) openFind() {
	if a.activeTab() == nil {
		return
	}
	a.findOpen.Set(true)
	if a.ctx != nil {
		a.ctx.After(16*time.Millisecond, func() { a.findEl.Focus() })
	}
	if q := strings.TrimSpace(a.findQuery.Peek()); q != "" {
		a.runFind(q, false, false)
	}
}

func (a *app) closeFind() {
	a.findOpen.Set(false)
	a.findQuery.Set("")
	a.finishFind()
}

func (a *app) finishFind() {
	if t := a.activeTab(); t != nil && t.page != nil {
		t.page.StopFindInPage()
	}
	a.findCount.Set("0/0")
}

func (a *app) findStep(backward bool) {
	q := strings.TrimSpace(a.findQuery.Peek())
	if q == "" {
		return
	}
	a.runFind(q, backward, true)
}

func (a *app) runFind(query string, backward, next bool) {
	t := a.activeTab()
	if t == nil || t.page == nil {
		return
	}
	if query == "" {
		t.page.StopFindInPage()
		a.findCount.Set("0/0")
		return
	}
	page := t.page
	ctx := a.ctx
	go func() {
		res, err := page.FindInPage(query, mygo.FindOptions{Backward: backward, FindNext: next})
		if ctx == nil {
			return
		}
		ctx.Post(func() {
			if err != nil {
				a.findCount.Set("0/0")
				return
			}
			a.findCount.Set(fmt.Sprintf("%d/%d", res.Active, res.Matches))
		})
	}()
}

// --- Bookmarks ---

func (a *app) toggleBookmark() {
	t := a.activeTab()
	if t == nil {
		return
	}
	u := t.url.Peek()
	if !isHTTP(u) {
		a.status.Set("FAVORI : PAGE INTERNE")
		return
	}
	list := a.store.data.Bookmarks
	found := -1
	for i, b := range list {
		if b.URL == u {
			found = i
			break
		}
	}
	if found >= 0 {
		a.store.data.Bookmarks = append(slices.Clone(list[:found]), list[found+1:]...)
		a.status.Set("FAVORI SUPPRIMÉ")
	} else {
		title := strings.TrimSpace(t.title.Peek())
		if title == "" {
			title = u
		}
		bm := Bookmark{ID: newID("b-"), URL: u, Title: title, AddedAt: time.Now().UnixMilli()}
		a.store.data.Bookmarks = append([]Bookmark{bm}, list...)
		a.status.Set("FAVORI AJOUTÉ")
	}
	a.store.save()
}

func (a *app) addBookmarkURL(rawURL, title string) {
	u := strings.TrimSpace(rawURL)
	if !isHTTP(u) {
		return
	}
	list := a.store.data.Bookmarks
	for _, b := range list {
		if b.URL == u {
			return
		}
	}
	title = strings.TrimSpace(title)
	if title == "" {
		title = u
	}
	bm := Bookmark{ID: newID("b-"), URL: u, Title: truncate(title, 300), AddedAt: time.Now().UnixMilli()}
	out := append([]Bookmark{bm}, list...)
	if len(out) > 800 {
		out = out[:800]
	}
	a.store.data.Bookmarks = out
	a.store.save()
}

func (a *app) removeBookmarkURL(rawURL string) {
	list := a.store.data.Bookmarks
	out := make([]Bookmark, 0, len(list))
	for _, b := range list {
		if b.URL != rawURL {
			out = append(out, b)
		}
	}
	a.store.data.Bookmarks = out
	a.store.save()
}

// --- History ---

func (a *app) removeHistoryID(id string) {
	list := a.store.data.History
	out := make([]HistoryEntry, 0, len(list))
	for _, h := range list {
		if h.ID != id {
			out = append(out, h)
		}
	}
	a.store.data.History = out
	a.store.save()
}

func (a *app) clearHistory() {
	a.store.data.History = []HistoryEntry{}
	a.store.save()
}

// --- Downloads ---

func (a *app) startDownload(e *mygo.DownloadEvent) {
	if e == nil {
		return
	}
	name := filepath.Base(e.Path)
	if name == "" || name == "." || name == string(filepath.Separator) {
		name = e.SuggestedName
	}
	if name == "" {
		name = "telechargement"
	}
	d := DownloadEntry{
		ID:        newID("d-"),
		Filename:  truncate(name, 300),
		URL:       truncate(e.URL, 4096),
		State:     "progress",
		SavePath:  truncate(e.Path, 4096),
		StartedAt: time.Now().UnixMilli(),
	}
	list := append([]DownloadEntry{d}, a.store.data.Downloads...)
	if len(list) > 100 {
		list = list[:100]
	}
	a.store.data.Downloads = list
	a.store.save()
	a.status.Set("TÉLÉCHARGEMENT : " + strings.ToUpper(d.Filename))
}

func (a *app) finishDownload(d *mygo.Download) {
	if d == nil {
		return
	}
	list := a.store.data.Downloads
	idx := -1
	for i := range list {
		if list[i].SavePath == d.Path && (list[i].State == "progress" || list[i].State == "paused") {
			idx = i
			break
		}
	}
	if idx < 0 {
		for i := range list {
			if list[i].URL == d.URL && (list[i].State == "progress" || list[i].State == "paused") {
				idx = i
				break
			}
		}
	}
	if idx < 0 {
		return
	}
	if d.Err != nil {
		list[idx].State = "interrupted"
	} else {
		list[idx].State = "completed"
		if fi, err := os.Stat(d.Path); err == nil {
			list[idx].ReceivedBytes = fi.Size()
			list[idx].TotalBytes = fi.Size()
		}
	}
	a.store.save()
}

func (a *app) clearDownloads() {
	a.store.data.Downloads = []DownloadEntry{}
	a.store.save()
}

// --- Groups ---

func (a *app) createGroup(name, colorHex string) *group {
	name = strings.TrimSpace(name)
	if name == "" {
		name = fmt.Sprintf("GROUPE %d", len(a.groups.Peek())+1)
	}
	if len(name) > 24 {
		name = name[:24]
	}
	if !validGroupColor(colorHex) {
		colorHex = groupColors[0]
	}
	g := &group{
		id:        newID("g-"),
		name:      ui.NewSignal(name),
		color:     ui.NewSignal(colorHex),
		collapsed: ui.NewSignal(false),
	}
	a.groups.Set(append(slices.Clone(a.groups.Peek()), g))
	a.saveSession()
	return g
}

func (a *app) createGroupFromDialog() {
	if len(a.groups.Peek()) >= 60 {
		a.status.Set("TROP DE GROUPES")
		return
	}
	g := a.createGroup(a.groupName.Peek(), groupColorHex(a.groupColor.Peek()))
	a.groupName.Set("")
	if t := a.activeTab(); t != nil {
		t.groupID.Set(g.id)
	}
	a.groupDialog.Set(false)
	a.saveSession()
}

func (a *app) assignActiveToGroup(gid string) {
	t := a.activeTab()
	if t == nil {
		return
	}
	if gid != "" && a.groupByID(gid) == nil {
		gid = ""
	}
	t.groupID.Set(gid)
	a.saveSession()
}

func (a *app) removeGroup(gid string) {
	groups := a.groups.Peek()
	out := make([]*group, 0, len(groups))
	for _, g := range groups {
		if g.id != gid {
			out = append(out, g)
		}
	}
	a.groups.Set(out)
	for _, t := range a.tabs.Peek() {
		if t.groupID.Peek() == gid {
			t.groupID.Set("")
		}
	}
	a.saveSession()
}

func (a *app) toggleGroup(g *group) {
	if g == nil {
		return
	}
	g.collapsed.Set(!g.collapsed.Peek())
	a.saveSession()
}

func (a *app) openGroupDialog() {
	a.groupDialog.Set(true)
}

// --- Persistence of the session ---

func (a *app) saveSession() {
	groups := a.groups.Peek()
	tabs := a.tabs.Peek()
	sess := &Session{
		Groups:      make([]GroupData, 0, len(groups)),
		Tabs:        make([]TabData, 0, len(tabs)),
		ActiveTabID: a.active.Peek(),
	}
	for _, g := range groups {
		sess.Groups = append(sess.Groups, GroupData{
			ID:        g.id,
			Name:      g.name.Peek(),
			Color:     g.color.Peek(),
			Collapsed: g.collapsed.Peek(),
		})
	}
	for _, t := range tabs {
		sess.Tabs = append(sess.Tabs, TabData{
			ID:      t.id,
			URL:     t.url.Peek(),
			Title:   t.title.Peek(),
			GroupID: t.groupID.Peek(),
			Zoom:    t.zoom,
		})
	}
	a.store.data.Session = sess
	a.store.save()
}
