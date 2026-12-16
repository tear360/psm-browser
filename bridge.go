package main

import (
	"context"
	"strings"

	"github.com/egoist/mygo"
)

// bridgeDTOs are what internal pages receive from Bridge.State.

type engineDTO struct {
	ID   string `json:"id"`
	Name string `json:"name"`
}

type settingsDTO struct {
	SearchEngine string `json:"searchEngine"`
	Homepage     string `json:"homepage"`
	Startup      string `json:"startup"`
	Ugliness     string `json:"ugliness"`
	TabLayout    string `json:"tabLayout"`
	AdBlock         bool `json:"adBlock"`
	PopupBlock      bool `json:"popupBlock"`
	TabSleepMinutes int  `json:"tabSleepMinutes"`
}

type stateDTO struct {
	Settings    settingsDTO    `json:"settings"`
	Engines     []engineDTO    `json:"engines"`
	Bookmarks   []Bookmark     `json:"bookmarks"`
	History     []HistoryEntry `json:"history"`
	Downloads   []DownloadEntry `json:"downloads"`
	ActiveTitle string         `json:"activeTitle"`
	ActiveURL   string         `json:"activeUrl"`
}

// Bridge is bound to the internal pages (window.mygo.call("Bridge.Method")).
type Bridge struct {
	app *app
}

func (b *Bridge) snapshot() stateDTO {
	st := b.app.store.data
	out := stateDTO{
		Settings: settingsDTO{
			SearchEngine: st.Settings.SearchEngine,
			Homepage:     st.Settings.Homepage,
			Startup:      st.Settings.Startup,
			Ugliness:     st.Settings.Ugliness,
			TabLayout:    st.Settings.TabLayout,
			AdBlock:         settingOn(st.Settings.AdBlock),
			PopupBlock:      settingOn(st.Settings.PopupBlock),
			TabSleepMinutes: settingSleepMinutes(st.Settings.TabSleepMinutes),
		},
		Engines:   make([]engineDTO, 0, len(engines)),
		Bookmarks: append([]Bookmark{}, st.Bookmarks...),
		History:   append([]HistoryEntry{}, st.History...),
		Downloads: append([]DownloadEntry{}, st.Downloads...),
	}
	for _, e := range engines {
		out.Engines = append(out.Engines, engineDTO{ID: e.ID, Name: e.Name})
	}
	if t := b.app.activeTab(); t != nil {
		out.ActiveTitle = t.title.Peek()
		out.ActiveURL = t.url.Peek()
	}
	return out
}

func (b *Bridge) tabForCaller(ctx context.Context) *tab {
	p := mygo.CallerPage(ctx)
	if p == nil {
		return nil
	}
	return b.app.pages[p]
}

// State returns the settings, bookmarks, history and downloads.
func (b *Bridge) State() stateDTO {
	var out stateDTO
	b.app.onMain(func() { out = b.snapshot() })
	return out
}

// SaveSettings stores the settings and applies them.
func (b *Bridge) SaveSettings(searchEngine, homepage, startup, ugliness, tabLayout string, adBlock, popupBlock bool, tabSleepMinutes int) stateDTO {
	var out stateDTO
	b.app.onMain(func() {
		s := &b.app.store.data.Settings
		if engineByID(searchEngine).ID == searchEngine {
			s.SearchEngine = searchEngine
		}
		if hp := strings.TrimSpace(homepage); hp != "" {
			s.Homepage = truncate(hp, 2048)
		}
		if startupValues[startup] {
			s.Startup = startup
		}
		if uglinessValues[ugliness] {
			s.Ugliness = ugliness
		}
		if tabLayoutValues[tabLayout] {
			s.TabLayout = tabLayout
		}
		s.AdBlock = boolPtr(adBlock)
		s.PopupBlock = boolPtr(popupBlock)
		if tabSleepMinutes < 0 {
			tabSleepMinutes = 0
		}
		if tabSleepMinutes > 1440 {
			tabSleepMinutes = 1440
		}
		s.TabSleepMinutes = intPtr(tabSleepMinutes)
		b.app.ugliness.Set(s.Ugliness)
		b.app.tabLayout.Set(s.TabLayout)
		b.app.popupBlockOn.Store(popupBlock)
		b.app.setAdBlock(adBlock)
		b.app.settingsVer.Update(func(n int) int { return n + 1 })
		b.app.store.save()
		if t := b.app.activeTab(); t != nil && t.internal {
			b.app.status.Set("RÉGLAGES ENREGISTRÉS")
		}
		out = b.snapshot()
	})
	return out
}

// Search navigates the calling tab to query: a URL, or a search with the
// current engine.
func (b *Bridge) Search(ctx context.Context, query string) error {
	query = strings.TrimSpace(query)
	if query == "" {
		return nil
	}
	b.app.onMain(func() {
		t := b.tabForCaller(ctx)
		if t == nil {
			t = b.app.activeTab()
		}
		if t == nil {
			return
		}
		b.app.navigateRaw(t, query)
		t.view.Focus()
	})
	return nil
}

// Open navigates the calling tab to url.
func (b *Bridge) Open(ctx context.Context, rawURL string) error {
	rawURL = strings.TrimSpace(rawURL)
	if rawURL == "" {
		return nil
	}
	b.app.onMain(func() {
		t := b.tabForCaller(ctx)
		if t == nil {
			t = b.app.activeTab()
		}
		if t == nil {
			return
		}
		b.app.navigateRaw(t, rawURL)
		t.view.Focus()
	})
	return nil
}

// OpenNew opens url in a new tab.
func (b *Bridge) OpenNew(ctx context.Context, rawURL string) error {
	rawURL = strings.TrimSpace(rawURL)
	if rawURL == "" {
		return nil
	}
	b.app.onMain(func() {
		b.app.newTab(rawURL, false)
	})
	return nil
}

// AddBookmark adds a bookmark.
func (b *Bridge) AddBookmark(url, title string) stateDTO {
	var out stateDTO
	b.app.onMain(func() {
		b.app.addBookmarkURL(url, title)
		out = b.snapshot()
	})
	return out
}

// RemoveBookmark removes the bookmark of a URL.
func (b *Bridge) RemoveBookmark(url string) stateDTO {
	var out stateDTO
	b.app.onMain(func() {
		b.app.removeBookmarkURL(url)
		out = b.snapshot()
	})
	return out
}

// ClearHistory removes every history entry.
func (b *Bridge) ClearHistory() stateDTO {
	var out stateDTO
	b.app.onMain(func() {
		b.app.clearHistory()
		out = b.snapshot()
	})
	return out
}

// RemoveHistory removes one history entry.
func (b *Bridge) RemoveHistory(id string) stateDTO {
	var out stateDTO
	b.app.onMain(func() {
		b.app.removeHistoryID(id)
		out = b.snapshot()
	})
	return out
}

// ClearDownloads empties the download list.
func (b *Bridge) ClearDownloads() stateDTO {
	var out stateDTO
	b.app.onMain(func() {
		b.app.clearDownloads()
		out = b.snapshot()
	})
	return out
}
