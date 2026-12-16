package main

import (
	"crypto/rand"
	"encoding/hex"
	"encoding/json"
	"os"
	"path/filepath"
	"strings"
	"sync"
	"time"
)

// Engine is a search engine the address bar and the new tab page use.
type Engine struct {
	ID   string `json:"id"`
	Name string `json:"name"`
	URL  string `json:"url"`
}

var engines = []Engine{
	{"brave", "Brave", "https://search.brave.com/search?q="},
	{"duckduckgo", "DuckDuckGo", "https://duckduckgo.com/?q="},
	{"google", "Google", "https://www.google.com/search?q="},
	{"startpage", "Startpage", "https://www.startpage.com/sp/search?query="},
	{"ecosia", "Ecosia", "https://www.ecosia.org/search?q="},
	{"qwant", "Qwant", "https://www.qwant.com/?q="},
}

func engineByID(id string) Engine {
	for _, e := range engines {
		if e.ID == id {
			return e
		}
	}
	return engines[0]
}

// Settings are the browser's preferences.
type Settings struct {
	SearchEngine string `json:"searchEngine"`
	Homepage     string `json:"homepage"`
	Startup      string `json:"startup"`
	Ugliness     string `json:"ugliness"`
	TabLayout    string `json:"tabLayout"`
	AdBlock         *bool `json:"adBlock,omitempty"`
	PopupBlock      *bool `json:"popupBlock,omitempty"`
	TabSleepMinutes *int  `json:"tabSleepMinutes,omitempty"`
}

// defaultTabSleepMinutes is the inactivity delay before a tab is unloaded.
const defaultTabSleepMinutes = 10

// settingOn reads a boolean setting whose nil value means on.
func settingOn(p *bool) bool {
	return p == nil || *p
}

// settingSleepMinutes reads the tab unload delay in minutes: nil means the
// default, 0 disables unloading, 1440 (one day) is the maximum.
func settingSleepMinutes(p *int) int {
	if p == nil {
		return defaultTabSleepMinutes
	}
	v := *p
	if v < 0 {
		return 0
	}
	if v > 1440 {
		return 1440
	}
	return v
}

func boolPtr(v bool) *bool {
	return &v
}

func intPtr(v int) *int {
	return &v
}

// Bookmark is a saved page.
type Bookmark struct {
	ID      string `json:"id"`
	URL     string `json:"url"`
	Title   string `json:"title"`
	AddedAt int64  `json:"addedAt"`
}

// HistoryEntry is a visited page.
type HistoryEntry struct {
	ID        string `json:"id"`
	URL       string `json:"url"`
	Title     string `json:"title"`
	VisitedAt int64  `json:"visitedAt"`
}

// DownloadEntry is a file the browser downloaded.
type DownloadEntry struct {
	ID            string `json:"id"`
	Filename      string `json:"filename"`
	URL           string `json:"url"`
	State         string `json:"state"`
	ReceivedBytes int64  `json:"receivedBytes"`
	TotalBytes    int64  `json:"totalBytes"`
	SavePath      string `json:"savePath"`
	StartedAt     int64  `json:"startedAt"`
}

// GroupData is a saved tab group.
type GroupData struct {
	ID        string `json:"id"`
	Name      string `json:"name"`
	Color     string `json:"color"`
	Collapsed bool   `json:"collapsed"`
}

// TabData is a saved tab.
type TabData struct {
	ID      string  `json:"id"`
	URL     string  `json:"url"`
	Title   string  `json:"title"`
	GroupID string  `json:"groupId,omitempty"`
	Zoom    float64 `json:"zoom"`
}

// Session is the tabs and groups saved when the browser closes or changes.
type Session struct {
	Groups      []GroupData `json:"groups"`
	Tabs        []TabData   `json:"tabs"`
	ActiveTabID string      `json:"activeTabId"`
}

// persisted is the content of psm-data.json.
type persisted struct {
	Settings  Settings        `json:"settings"`
	Bookmarks []Bookmark      `json:"bookmarks"`
	History   []HistoryEntry  `json:"history"`
	Downloads []DownloadEntry `json:"downloads"`
	Session   *Session        `json:"session"`
}

var (
	internalTitles = map[string]string{
		"psm://newtab":      "Nouvel onglet",
		"psm://settings":    "Paramètres",
		"psm://bookmarks":   "Favoris",
		"psm://history":     "Historique",
		"psm://downloads":   "Téléchargements",
		"psm://introuvable": "Introuvable",
	}
	internalRoutes = map[string]bool{
		"newtab": true, "settings": true, "bookmarks": true,
		"history": true, "downloads": true, "introuvable": true,
	}
	startupValues   = map[string]bool{"newtab": true, "homepage": true, "restore": true}
	uglinessValues  = map[string]bool{"moche": true, "tres-moche": true, "atroce": true}
	tabLayoutValues = map[string]bool{"sidebar": true, "top": true}
	groupColors    = []string{
		"#ff00c8", "#c8ff00", "#00f0ff", "#fff200",
		"#ff7a00", "#7a00ff", "#ff002b", "#00e08a",
	}
	groupColorNames = []string{
		"ROSE", "VERT", "CYAN", "JAUNE",
		"ORANGE", "VIOLET", "ROUGE", "MENTHE",
	}
	downloadStates = map[string]bool{
		"progress": true, "paused": true, "completed": true,
		"cancelled": true, "interrupted": true,
	}
)

func defaultSettings() Settings {
	return Settings{
		SearchEngine: "brave",
		Homepage:     "psm://newtab",
		Startup:      "newtab",
		Ugliness:     "atroce",
		TabLayout:    "sidebar",
		AdBlock:         boolPtr(true),
		PopupBlock:      boolPtr(true),
		TabSleepMinutes: intPtr(defaultTabSleepMinutes),
	}
}

func newID(prefix string) string {
	var b [10]byte
	if _, err := rand.Read(b[:]); err != nil {
		return prefix + time.Now().Format("150405.000000")
	}
	return prefix + hex.EncodeToString(b[:])
}

func validGroupColor(c string) bool {
	for _, x := range groupColors {
		if x == c {
			return true
		}
	}
	return false
}

func groupColorHex(name string) string {
	for i, n := range groupColorNames {
		if n == name || strings.EqualFold(n, name) {
			return groupColors[i]
		}
	}
	if validGroupColor(name) {
		return name
	}
	return groupColors[0]
}

func groupColorName(hex string) string {
	for i, c := range groupColors {
		if c == hex {
			return groupColorNames[i]
		}
	}
	return groupColorNames[0]
}

func normalizeSettings(in Settings) Settings {
	out := defaultSettings()
	if engineByID(in.SearchEngine).ID == in.SearchEngine {
		out.SearchEngine = in.SearchEngine
	}
	if hp := strings.TrimSpace(in.Homepage); hp != "" {
		out.Homepage = truncate(hp, 2048)
	}
	if startupValues[in.Startup] {
		out.Startup = in.Startup
	}
	if uglinessValues[in.Ugliness] {
		out.Ugliness = in.Ugliness
	}
	if tabLayoutValues[in.TabLayout] {
		out.TabLayout = in.TabLayout
	}
	if in.AdBlock != nil {
		out.AdBlock = boolPtr(*in.AdBlock)
	}
	if in.PopupBlock != nil {
		out.PopupBlock = boolPtr(*in.PopupBlock)
	}
	out.TabSleepMinutes = intPtr(settingSleepMinutes(in.TabSleepMinutes))
	return out
}

func isHTTP(u string) bool {
	low := strings.ToLower(u)
	return strings.HasPrefix(low, "http://") || strings.HasPrefix(low, "https://")
}

func truncate(s string, max int) string {
	if len(s) <= max {
		return s
	}
	return s[:max]
}

func normalizeBookmarks(in []Bookmark) []Bookmark {
	out := []Bookmark{}
	seen := map[string]bool{}
	for _, b := range in {
		if len(out) >= 800 {
			break
		}
		b.URL = truncate(strings.TrimSpace(b.URL), 4096)
		if !isHTTP(b.URL) || seen[b.URL] {
			continue
		}
		seen[b.URL] = true
		b.ID = truncate(strings.TrimSpace(b.ID), 80)
		if b.ID == "" {
			b.ID = newID("b-")
		}
		b.Title = truncate(strings.TrimSpace(b.Title), 300)
		if b.Title == "" {
			b.Title = b.URL
		}
		if b.AddedAt <= 0 {
			b.AddedAt = time.Now().UnixMilli()
		}
		out = append(out, b)
	}
	return out
}

func normalizeHistory(in []HistoryEntry) []HistoryEntry {
	out := []HistoryEntry{}
	for _, h := range in {
		if len(out) >= 1000 {
			break
		}
		h.URL = truncate(strings.TrimSpace(h.URL), 4096)
		if !isHTTP(h.URL) {
			continue
		}
		h.ID = truncate(strings.TrimSpace(h.ID), 80)
		if h.ID == "" {
			h.ID = newID("h-")
		}
		h.Title = truncate(strings.TrimSpace(h.Title), 300)
		if h.Title == "" {
			h.Title = h.URL
		}
		out = append(out, h)
	}
	return out
}

func normalizeDownloads(in []DownloadEntry) []DownloadEntry {
	out := []DownloadEntry{}
	for _, d := range in {
		if len(out) >= 100 {
			break
		}
		d.ID = truncate(strings.TrimSpace(d.ID), 80)
		if d.ID == "" {
			d.ID = newID("d-")
		}
		d.Filename = truncate(strings.TrimSpace(d.Filename), 300)
		if d.Filename == "" {
			d.Filename = "telechargement"
		}
		d.URL = truncate(strings.TrimSpace(d.URL), 4096)
		if !downloadStates[d.State] {
			d.State = "interrupted"
		}
		d.SavePath = truncate(strings.TrimSpace(d.SavePath), 4096)
		if d.ReceivedBytes < 0 {
			d.ReceivedBytes = 0
		}
		if d.TotalBytes < 0 {
			d.TotalBytes = 0
		}
		out = append(out, d)
	}
	return out
}

func normalizeSession(in *Session) *Session {
	if in == nil {
		return nil
	}
	out := &Session{Groups: []GroupData{}, Tabs: []TabData{}}
	groupSeen := map[string]bool{}
	for _, g := range in.Groups {
		if len(out.Groups) >= 60 {
			break
		}
		g.ID = truncate(strings.TrimSpace(g.ID), 80)
		if g.ID == "" || groupSeen[g.ID] {
			g.ID = newID("g-")
		}
		groupSeen[g.ID] = true
		g.Name = truncate(strings.TrimSpace(g.Name), 24)
		if g.Name == "" {
			g.Name = "GROUPE"
		}
		if !validGroupColor(g.Color) {
			g.Color = groupColors[0]
		}
		out.Groups = append(out.Groups, g)
	}
	tabSeen := map[string]bool{}
	for _, t := range in.Tabs {
		if len(out.Tabs) >= 100 {
			break
		}
		t.ID = truncate(strings.TrimSpace(t.ID), 80)
		if t.ID == "" || tabSeen[t.ID] {
			t.ID = newID("t-")
		}
		tabSeen[t.ID] = true
		t.URL = normalizeLogicalURL(t.URL)
		t.Title = truncate(strings.TrimSpace(t.Title), 300)
		if t.Title == "" {
			t.Title = tabTitle(t.URL)
		}
		if !groupSeen[t.GroupID] {
			t.GroupID = ""
		}
		t.Zoom = clampZoom(t.Zoom)
		out.Tabs = append(out.Tabs, t)
	}
	if len(out.Tabs) == 0 {
		return nil
	}
	if !tabSeen[in.ActiveTabID] {
		out.ActiveTabID = out.Tabs[0].ID
	} else {
		out.ActiveTabID = in.ActiveTabID
	}
	return out
}

func normalizeLogicalURL(raw string) string {
	s := strings.TrimSpace(raw)
	low := strings.ToLower(s)
	if strings.HasPrefix(low, "psm://") {
		route := strings.Trim(strings.TrimPrefix(low, "psm://"), "/")
		logical := "psm://" + route
		if _, ok := internalTitles[logical]; ok {
			return logical
		}
		return "psm://introuvable"
	}
	if isHTTP(s) || strings.HasPrefix(low, "about:") {
		return s
	}
	return "psm://newtab"
}

func tabTitle(logical string) string {
	if title, ok := internalTitles[logical]; ok {
		return title
	}
	return logical
}

func clampZoom(z float64) float64 {
	if z < 0.25 || z > 5 || z != z {
		if z != z {
			return 1
		}
		if z < 0.25 {
			return 0.25
		}
		return 5
	}
	if z == 0 {
		return 1
	}
	return z
}

// store holds the browser's data in memory and in psm-data.json.
type store struct {
	mu   sync.Mutex
	file string
	data persisted
}

func loadStore() *store {
	s := &store{data: persisted{Settings: defaultSettings()}}
	dir, err := userDataDir()
	if err == nil {
		s.file = filepath.Join(dir, "psm-data.json")
	}
	raw := persisted{}
	if s.file != "" {
		if b, err := os.ReadFile(s.file); err == nil {
			_ = json.Unmarshal(b, &raw)
		}
	}
	s.data.Settings = normalizeSettings(raw.Settings)
	s.data.Bookmarks = normalizeBookmarks(raw.Bookmarks)
	s.data.History = normalizeHistory(raw.History)
	s.data.Downloads = normalizeDownloads(raw.Downloads)
	s.data.Session = normalizeSession(raw.Session)
	return s
}

func (s *store) save() {
	if s == nil || s.file == "" {
		return
	}
	s.mu.Lock()
	defer s.mu.Unlock()
	b, err := json.MarshalIndent(s.data, "", "  ")
	if err != nil {
		return
	}
	_ = os.MkdirAll(filepath.Dir(s.file), 0o755)
	tmp := s.file + ".tmp"
	if err := os.WriteFile(tmp, b, 0o644); err != nil {
		return
	}
	_ = os.Rename(tmp, s.file)
}
