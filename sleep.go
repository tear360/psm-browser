package main

import (
	"errors"
	"log"
	"strings"
	"time"

	"github.com/egoist/mygo"
)

// createTabView creates the web view of a tab and starts loading pageURL.
// It must run on the main thread.
func (a *app) createTabView(t *tab, pageURL string, internal bool) error {
	if a.win == nil {
		return errors.New("fenêtre absente")
	}
	viewOpts := mygo.WebViewOptions{
		URL:             pageURL,
		BackgroundColor: "#ff00c8",
	}
	if !internal {
		if a.adRules != nil && a.adBlockOn.Load() {
			viewOpts.Page.ContentRules = []*mygo.ContentRules{a.adRules}
		}
		if a.popupBlockOn.Load() {
			viewOpts.Page.PreloadScript = popupGuardScript
			viewOpts.Page.PreloadAllFrames = true
		}
	}
	v, err := a.win.NewWebView(viewOpts)
	if err != nil {
		return err
	}
	t.view = v
	t.page = v.Page()
	t.internal = internal
	a.pages[t.page] = t
	a.wireTab(t)
	if z := clampZoom(t.zoom); z != 1 {
		t.page.SetZoomFactor(z)
	}
	return nil
}

// ensureTabLoaded creates the web view of a tab that was unloaded to save
// energy. It must run on the main thread.
func (a *app) ensureTabLoaded(t *tab) bool {
	if t == nil {
		return false
	}
	if t.view != nil && t.page != nil && t.loaded.Peek() {
		return true
	}
	logical := normalizeLogicalURL(t.url.Peek())
	internal := strings.HasPrefix(logical, "psm://")
	pageURL := logical
	if internal {
		pageURL = "/" + strings.TrimPrefix(logical, "psm://")
	}
	if err := a.createTabView(t, pageURL, internal); err != nil {
		log.Printf("PSM: recharger l'onglet: %v", err)
		a.status.Set("ERREUR : ONGLET IMPOSSIBLE")
		return false
	}
	t.loaded.Set(true)
	a.touchTab(t.id)
	return true
}

// touchTab notes that a tab was used now, which delays its unloading.
func (a *app) touchTab(id string) {
	if a.lastActive == nil {
		a.lastActive = map[string]time.Time{}
	}
	a.lastActive[id] = time.Now()
}

// tabSleepLoop unloads inactive tabs in the background. It runs until the
// app quits.
func (a *app) tabSleepLoop() {
	ticker := time.NewTicker(20 * time.Second)
	defer ticker.Stop()
	for range ticker.C {
		a.onMain(a.sweepInactiveTabs)
	}
}

// sweepInactiveTabs unloads the tabs that have not been active for the
// configured time. It must run on the main thread.
func (a *app) sweepInactiveTabs() {
	if a.win == nil {
		return
	}
	minutes := settingSleepMinutes(a.store.data.Settings.TabSleepMinutes)
	if minutes <= 0 {
		return
	}
	limit := time.Duration(minutes) * time.Minute
	now := time.Now()
	activeID := a.active.Peek()
	for _, t := range a.tabs.Peek() {
		if t.id == activeID || t.view == nil || t.page == nil {
			continue
		}
		last, ok := a.lastActive[t.id]
		if !ok {
			a.touchTab(t.id)
			continue
		}
		if now.Sub(last) < limit {
			continue
		}
		if t.page.IsAudible() {
			continue
		}
		a.unloadTab(t)
	}
}

// unloadTab destroys the web view of an inactive tab, keeping its title,
// URL, group and zoom. The view is created again when the tab is selected.
// It must run on the main thread.
func (a *app) unloadTab(t *tab) {
	if t == nil || t.view == nil || t.page == nil {
		return
	}
	if t.id == a.active.Peek() {
		return
	}
	delete(a.pages, t.page)
	v := t.view
	t.view = nil
	t.page = nil
	t.loaded.Set(false)
	v.Destroy()
	a.saveSession()
}
