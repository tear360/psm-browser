package main

import (
	"strings"

	"github.com/egoist/mygo"
	s "github.com/egoist/mygo/style"
	"github.com/egoist/mygo/ui"
)

// themeFor returns the deliberately ugly theme of an ugliness level.
func themeFor(level string) *ui.Theme {
	t := ui.LightTheme()
	t.Font = "Comic Neue"
	t.FontSize = 14
	t.Radius = 0
	t.Spacing = 4
	t.FocusRingWidth = 3
	t.FocusRingOffset = 1
	t.Inverse = s.Hex("#000000")
	t.InverseText = s.Hex("#fff200")
	t.Danger = s.Hex("#ff002b")
	t.Warning = s.Hex("#ff7a00")
	t.Success = s.Hex("#00e08a")
	switch level {
	case "moche":
		t.Background = s.Hex("#fffbd1")
		t.Surface = s.Hex("#ffe600")
		t.SurfaceHover = s.Hex("#fff766")
		t.SurfacePressed = s.Hex("#ffd000")
		t.Border = s.Hex("#1a1a1a")
		t.BorderStrong = s.Hex("#000000")
		t.Text = s.Hex("#111111")
		t.TextMuted = s.Hex("#5a5300")
		t.Accent = s.Hex("#ff00c8")
		t.AccentHover = s.Hex("#ff4dd6")
		t.AccentPressed = s.Hex("#c4009a")
		t.AccentText = s.Hex("#ffffff")
		t.Selection = s.Hex("#c8ff00")
		t.Focus = s.Hex("#ff002b")
	case "tres-moche":
		t.Background = s.Hex("#ff00c8")
		t.Surface = s.Hex("#00f0ff")
		t.SurfaceHover = s.Hex("#7df6ff")
		t.SurfacePressed = s.Hex("#00c4d1")
		t.Border = s.Hex("#000000")
		t.BorderStrong = s.Hex("#fff200")
		t.Text = s.Hex("#000000")
		t.TextMuted = s.Hex("#3d0050")
		t.Accent = s.Hex("#c8ff00")
		t.AccentHover = s.Hex("#dcff5c")
		t.AccentPressed = s.Hex("#9fcc00")
		t.AccentText = s.Hex("#000000")
		t.Selection = s.Hex("#fff200")
		t.Focus = s.Hex("#00f0ff")
	default: // atroce
		t.Background = s.Hex("#ffe600")
		t.Surface = s.Hex("#ff00c8")
		t.SurfaceHover = s.Hex("#ff66dd")
		t.SurfacePressed = s.Hex("#c4009a")
		t.Border = s.Hex("#000000")
		t.BorderStrong = s.Hex("#000000")
		t.Text = s.Hex("#000000")
		t.TextMuted = s.Hex("#5c005c")
		t.Accent = s.Hex("#00f0ff")
		t.AccentHover = s.Hex("#66f6ff")
		t.AccentPressed = s.Hex("#00c4d1")
		t.AccentText = s.Hex("#000000")
		t.Selection = s.Hex("#c8ff00")
		t.Focus = s.Hex("#ff002b")
	}
	return t
}

var (
	rootStyle      = s.Of(s.Width(s.Fill), s.Height(s.Fill), s.Align(s.Stretch), s.Background(s.Palette.Background))
	bodyStyle      = s.Of(s.Width(s.Fill), s.Grow(1), s.MinHeight(0), s.Align(s.Stretch))
	sidebarStyle   = s.Of(s.Width(236), s.Height(s.Fill), s.Align(s.Stretch), s.Background(s.Palette.Surface), s.BorderWidth(0, 3, 0, 0), s.BorderColor(s.Palette.Border))
	brandBar       = s.Of(s.Width(s.Fill), s.Align(s.Center), s.Gap(8), s.Padding(8), s.Background(s.Palette.Accent), s.BorderWidth(0, 0, 3, 0), s.BorderColor(s.Palette.Border))
	brandStyle     = s.Of(s.Font("Bungee Shade"), s.FontSize(26), s.TextColor(s.Palette.AccentText), s.SingleLine(true))
	addBtnStyle    = s.Of(s.Padding(0, 8), s.Background(s.Palette.Background), s.BorderWidth(2), s.BorderColor(s.Palette.Border), s.FontWeight(s.Black), s.TextColor(s.Palette.Text))
	sideScroll     = s.Of(s.Grow(1), s.Width(s.Fill), s.Padding(6), s.Gap(2), s.Align(s.Stretch))
	sectionLabel   = s.Of(s.Font("Bungee"), s.FontSize(10), s.TextColor(s.Palette.TextMuted), s.Padding(2))
	tabRowBase     = s.Of(s.Width(s.Fill), s.Padding(5), s.Gap(4), s.Align(s.Center), s.BorderWidth(0, 0, 2, 0), s.BorderColor(s.Palette.Border), s.Background(s.Palette.Surface), s.Cursor(s.CursorPointer), s.Hover(s.Background(s.Palette.SurfaceHover)))
	tabRowOn       = s.Of(tabRowBase, s.Background(s.Palette.Accent), s.Hover(s.Background(s.Palette.AccentHover)))
	tabTitleStyle  = s.Of(s.Grow(1), s.SingleLine(true), s.FontSize(12), s.FontWeight(s.Bold), s.TextColor(s.Palette.Text), s.Cursor(s.CursorPointer))
	closeBtnStyle  = s.Of(s.Padding(0, 4), s.FontSize(10), s.FontWeight(s.Black), s.BorderWidth(1), s.BorderColor(s.Palette.Border), s.Background(s.Palette.Background), s.TextColor(s.Palette.Text))
	groupHeader    = s.Of(s.Width(s.Fill), s.Align(s.Center), s.Gap(4), s.Padding(4, 6), s.MarginTop(6), s.BorderWidth(2), s.BorderColor(s.Palette.Border), s.Cursor(s.CursorPointer))
	groupDelBtn    = s.Of(s.Padding(0, 4), s.FontSize(10), s.FontWeight(s.Black), s.BorderWidth(1), s.BorderColor(s.Hex("#000000")), s.Background(s.Hex("#ffffff")), s.TextColor(s.Hex("#000000")))
	groupTextStyle = s.Of(s.SingleLine(true), s.FontSize(13), s.FontWeight(s.Black), s.TextColor(s.Hex("#000000")))
	toolbarStyle   = s.Of(s.Width(s.Fill), s.Align(s.Center), s.Gap(4), s.Padding(6, 8), s.Background(s.Palette.Surface), s.BorderWidth(0, 0, 3, 0), s.BorderColor(s.Palette.Border))
	toolBtn        = s.Of(s.Padding(4, 8), s.FontWeight(s.Black), s.FontSize(13), s.BorderWidth(2), s.BorderColor(s.Palette.Border), s.Background(s.Palette.Background), s.TextColor(s.Palette.Text), s.Hover(s.Background(s.Palette.Accent), s.TextColor(s.Palette.AccentText)), s.Disabled(s.Opacity(0.4)))
	goBtn          = s.Of(toolBtn, s.Background(s.Palette.Accent), s.TextColor(s.Palette.AccentText), s.Font("Bungee"), s.FontSize(12))
	addressStyle   = s.Of(s.Grow(1), s.MinWidth(80), s.Padding(5, 8), s.Background(s.Palette.Background), s.TextColor(s.Palette.Text), s.BorderWidth(2), s.BorderColor(s.Palette.Border), s.FontSize(14), s.FontWeight(s.Bold))
	findBarStyle   = s.Of(s.Width(s.Fill), s.Align(s.Center), s.Gap(6), s.Padding(5, 8), s.Background(s.Palette.Background), s.BorderWidth(0, 0, 3, 0), s.BorderColor(s.Palette.Border))
	findLabelStyle = s.Of(s.Font("Bungee"), s.FontSize(11), s.TextColor(s.Palette.Text))
	findInputStyle = s.Of(s.Width(260), s.Padding(4, 8), s.Background(s.Palette.Background), s.TextColor(s.Palette.Text), s.BorderWidth(2), s.BorderColor(s.Palette.Border), s.FontSize(13), s.FontWeight(s.Bold))
	findCountStyle = s.Of(s.Font("Bungee"), s.FontSize(12), s.TextColor(s.Palette.Text))
	contentStyle   = s.Of(s.Grow(1), s.MinWidth(0), s.Height(s.Fill), s.Align(s.Stretch))
	webStyle       = s.Of(s.Grow(1), s.Width(s.Fill), s.Height(s.Fill), s.MinHeight(0))
	topTabsStyle   = s.Of(s.Width(s.Fill), s.Align(s.Center), s.Gap(4), s.Padding(4, 8), s.Background(s.Palette.Surface), s.BorderWidth(0, 0, 3, 0), s.BorderColor(s.Palette.Border), s.Wrap(true))
	topTabBase     = s.Of(s.Padding(4, 8), s.Gap(4), s.Align(s.Center), s.BorderWidth(2), s.BorderColor(s.Palette.Border), s.Background(s.Palette.Surface), s.Cursor(s.CursorPointer), s.Hover(s.Background(s.Palette.SurfaceHover)))
	topTabOn       = s.Of(topTabBase, s.Background(s.Palette.Accent), s.Hover(s.Background(s.Palette.AccentHover)))
	topTabTitle    = s.Of(s.SingleLine(true), s.MaxWidth(160), s.FontSize(12), s.FontWeight(s.Bold), s.TextColor(s.Palette.Text), s.Cursor(s.CursorPointer))
	menuPanelStyle = s.Of(s.Background(s.Palette.Background), s.BorderWidth(3), s.BorderColor(s.Palette.Border), s.Radius(0))
	menuItemStyle  = s.Of(s.Padding(4, 10), s.FontWeight(s.Bold), s.TextColor(s.Palette.Text))
	dialogPanel    = s.Of(s.Background(s.Palette.Background), s.BorderWidth(3), s.BorderColor(s.Palette.Border), s.Radius(0), s.Padding(14), s.Gap(8), s.MinWidth(520), s.MaxWidth(640))
	dialogTitle    = s.Of(s.Font("Bungee Shade"), s.FontSize(22), s.TextColor(s.Palette.Text))
	dialogSub      = s.Of(s.FontSize(13), s.FontWeight(s.Bold), s.TextColor(s.Palette.Text))
	dialogLabel    = s.Of(s.Font("Bungee"), s.FontSize(11), s.TextColor(s.Palette.Text))
	dialogInput    = s.Of(s.Width(s.Fill), s.Padding(5, 8), s.Background(s.Palette.Background), s.TextColor(s.Palette.Text), s.BorderWidth(2), s.BorderColor(s.Palette.Border), s.FontWeight(s.Bold))
	dangerBtn      = s.Of(toolBtn, s.Background(s.Palette.Danger), s.TextColor(s.Palette.AccentText))
)

func (a *app) view() {
	c := ui.Current()
	a.ctx = c
	ui.Effect(func() {
		c.SetTheme(themeFor(a.ugliness.Get()))
	})
	ui.Watch(a.findQuery.Get, func(q, prev string) {
		if q == prev || !a.findOpen.Peek() {
			return
		}
		a.runFind(strings.TrimSpace(q), false, false)
	})
	ui.Watch(a.findOpen.Get, func(open, prev bool) {
		if open == prev {
			return
		}
		if !open {
			a.finishFind()
		}
	})
	a.shortcuts()
	ui.Column().Style(rootStyle).Children(func() {
		ui.Show(func() bool { return a.tabLayout.Get() == "top" }, a.topTabBar)
		a.toolbar()
		ui.Show(func() bool { return a.findOpen.Get() }, func() { a.findBar() })
		ui.Row().Style(bodyStyle).Children(func() {
			ui.Show(func() bool { return a.tabLayout.Get() != "top" }, a.sidebar)
			ui.Column().Style(contentStyle).Children(func() {
				ui.For(a.tabs, func(t *tab) string { return t.id }, func(t *tab) {
					ui.Show(func() bool { return t.loaded.Get() && t.view != nil }, func() {
						ui.WebView(t.view).Style(webStyle).Hidden(func() bool { return a.active.Get() != t.id })
					})
				})
			})
		})
	})
	a.groupDialogView()
}

// topTabBar shows the tabs in a horizontal bar at the top of the window.
func (a *app) topTabBar() {
	ui.Row().Style(topTabsStyle).Children(func() {
		ui.For(a.tabs, func(t *tab) string { return t.id }, func(t *tab) { a.topTab(t) })
		ui.Button("+").Label("Nouvel onglet").Tooltip("Nouvel onglet (Ctrl+T)").Style(addBtnStyle).
			OnClick(func() { a.newTab("psm://newtab", true) })
	})
}

func (a *app) topTab(t *tab) {
	ui.Row().Focusable().Role(ui.RoleButton).Label(func() string { return t.title.Get() }).
		Style(s.Dynamic(func() s.Attr {
			if a.active.Get() == t.id {
				return topTabOn
			}
			return topTabBase
		})).
		OnClick(func() { a.selectTab(t.id) }).
		Children(func() {
			ui.Box().Style(
				s.Width(8), s.Height(14), s.BorderWidth(1), s.BorderColor(s.Palette.Border),
				s.Background(func() s.Color {
					gid := t.groupID.Get()
					if gid != "" {
						if g := a.groupByID(gid); g != nil {
							return s.Hex(g.color.Peek())
						}
					}
					return s.Transparent
				}),
			)
			ui.Text(t.title).Style(topTabTitle)
			ui.Button("✕").Label("Fermer l'onglet").Style(closeBtnStyle).OnClick(func() { a.closeTab(t.id) })
		})
}

func (a *app) toolbar() {
	ui.Row().Style(toolbarStyle).Children(func() {
		ui.Button("◀").Label("Précédent").Tooltip("Précédent (Alt+←)").Style(toolBtn).
			Disabled(func() bool { return !a.canGoBack() }).OnClick(a.goBack)
		ui.Button("▶").Label("Suivant").Tooltip("Suivant (Alt+→)").Style(toolBtn).
			Disabled(func() bool { return !a.canGoForward() }).OnClick(a.goForward)
		ui.Button("⟳").Label("Recharger").Tooltip("Recharger (Ctrl+R)").Style(toolBtn).OnClick(a.reload)
		ui.Button("⌂").Label("Accueil").Tooltip("Accueil").Style(toolBtn).OnClick(a.goHome)
		ui.TextInput(a.address).
			Placeholder(func() string {
				a.settingsVer.Get()
				return "Rechercher avec " + engineByID(a.store.data.Settings.SearchEngine).Name
			}).
			OnSubmit(a.submitAddress).
			Label("Adresse ou recherche").
			Style(addressStyle).
			Ref(&a.addressEl)
		ui.Button("GO!").Label("Aller").Style(goBtn).OnClick(a.submitAddress)
		ui.Button("★").Label("Ajouter aux favoris").Tooltip("Favori (Ctrl+D)").Style(toolBtn).OnClick(a.toggleBookmark)
		ui.Button("▣ GROUPE").Label("Groupes d'onglets").Tooltip("Groupes d'onglets").Style(toolBtn).OnClick(a.openGroupDialog)
		ui.PopoverMenuButton("☰", a.buildMenu, ui.PopoverMenuButtonOptions{
			Placement: ui.Placement{Align: s.End},
			Panel:     menuPanelStyle,
			Item:      menuItemStyle,
		}).Style(toolBtn)
	})
}

func (a *app) findBar() {
	ui.Row().Style(findBarStyle).Children(func() {
		ui.Text("TROUVER").Style(findLabelStyle)
		ui.TextInput(a.findQuery).
			Placeholder("Chercher dans la page").
			OnSubmit(func() { a.findStep(false) }).
			Label("Chercher dans la page").
			Style(findInputStyle).
			OnKey(func(ev ui.KeyEvent) bool {
				if ev.Key == ui.KeyEscape {
					a.closeFind()
					return true
				}
				return false
			}).
			Ref(&a.findEl)
		ui.Text(a.findCount).Style(findCountStyle)
		ui.Button("▲").Label("Résultat précédent").Tooltip("Précédent (Maj+F3)").Style(toolBtn).OnClick(func() { a.findStep(true) })
		ui.Button("▼").Label("Résultat suivant").Tooltip("Suivant (F3)").Style(toolBtn).OnClick(func() { a.findStep(false) })
		ui.Button("✕").Label("Fermer la recherche").Tooltip("Fermer (Échap)").Style(toolBtn).OnClick(a.closeFind)
	})
}

func (a *app) sidebar() {
	ui.Column().Style(sidebarStyle).Children(func() {
		ui.Row().Style(brandBar).Children(func() {
			ui.Text("PSM").Style(brandStyle)
			ui.Spacer()
			ui.Button("+").Label("Nouvel onglet").Tooltip("Nouvel onglet (Ctrl+T)").Style(addBtnStyle).
				OnClick(func() { a.newTab("psm://newtab", true) })
		})
		ui.ScrollView().Style(sideScroll).Children(func() {
			ungrouped := ui.NewMemoFunc(func() []*tab {
				a.tabs.Get()
				a.groups.Get()
				var out []*tab
				for _, t := range a.tabs.Peek() {
					gid := t.groupID.Get()
					if gid == "" || a.groupByID(gid) == nil {
						out = append(out, t)
					}
				}
				return out
			}, nil)
			ui.Text("SANS GROUPE").Style(sectionLabel)
			ui.For(ungrouped, func(t *tab) string { return t.id }, func(t *tab) { a.tabRow(t) })
			ui.For(a.groups, func(g *group) string { return g.id }, func(g *group) { a.groupSection(g) })
		})
	})
}

func (a *app) tabRow(t *tab) {
	ui.Row().Focusable().Role(ui.RoleButton).Label(func() string { return t.title.Get() }).
		Style(s.Dynamic(func() s.Attr {
			if a.active.Get() == t.id {
				return tabRowOn
			}
			return tabRowBase
		})).
		OnClick(func() { a.selectTab(t.id) }).
		Children(func() {
			ui.Box().Style(
				s.Width(8), s.Height(14), s.BorderWidth(1), s.BorderColor(s.Palette.Border),
				s.Background(func() s.Color {
					gid := t.groupID.Get()
					if gid != "" {
						if g := a.groupByID(gid); g != nil {
							return s.Hex(g.color.Peek())
						}
					}
					return s.Transparent
				}),
			)
			ui.Text(t.title).Style(tabTitleStyle)
			ui.Button("✕").Label("Fermer l'onglet").Style(closeBtnStyle).OnClick(func() { a.closeTab(t.id) })
		})
}

func (a *app) groupSection(g *group) {
	ui.Row().Style(groupHeader, s.Background(func() s.Color { return s.Hex(g.color.Get()) })).
		OnClick(func() { a.toggleGroup(g) }).
		Children(func() {
			ui.Text(func() string {
				if g.collapsed.Get() {
					return "▸"
				}
				return "▾"
			}).Style(s.FontSize(14), s.FontWeight(s.Black), s.TextColor(s.Hex("#000000")))
			ui.Text(g.name).Style(s.Grow(1), groupTextStyle)
			ui.Button("✕").Label("Supprimer le groupe").Style(groupDelBtn).OnClick(func() { a.removeGroup(g.id) })
		})
	ui.Show(func() bool { return !g.collapsed.Get() }, func() {
		rows := ui.NewMemoFunc(func() []*tab {
			a.tabs.Get()
			var out []*tab
			for _, t := range a.tabs.Peek() {
				if t.groupID.Get() == g.id {
					out = append(out, t)
				}
			}
			return out
		}, nil)
		ui.For(rows, func(t *tab) string { return t.id }, func(t *tab) { a.tabRow(t) })
	})
}

func (a *app) buildMenu(m *ui.Menu) {
	m.Item("Nouvel onglet").Shortcut(ui.Cmd, ui.KeyT).OnClick(func() { a.newTab("psm://newtab", true) })
	m.Item("Rouvrir l'onglet fermé").Shortcut(ui.Cmd|ui.Shift, ui.KeyT).OnClick(a.reopenClosedTab)
	m.Separator()
	m.Item("Grouper l'onglet").OnClick(a.openGroupDialog)
	m.Item("Favoris").Shortcut(ui.Cmd|ui.Shift, ui.KeyO).OnClick(func() { a.openRoute("psm://bookmarks") })
	m.Item("Historique").Shortcut(ui.Cmd, ui.KeyH).OnClick(func() { a.openRoute("psm://history") })
	m.Item("Téléchargements").Shortcut(ui.Cmd, ui.KeyJ).OnClick(func() { a.openRoute("psm://downloads") })
	m.Item("Paramètres").Shortcut(ui.Cmd, ui.KeyComma).OnClick(func() { a.openRoute("psm://settings") })
	m.Separator()
	m.Item("Zoom −").Shortcut(ui.Cmd, ui.KeyMinus).OnClick(func() { a.zoomBy(-1) })
	m.Item("Zoom +").Shortcut(ui.Cmd, ui.KeyEqual).OnClick(func() { a.zoomBy(1) })
	m.Item("Zoom 100 %").Shortcut(ui.Cmd, ui.Key0).OnClick(a.zoomReset)
	m.Separator()
	m.Item("Rechercher dans la page").Shortcut(ui.Cmd, ui.KeyF).OnClick(a.openFind)
	m.Item("Plein écran").Shortcut(0, ui.KeyF11).OnClick(func() {
		if a.win != nil {
			a.win.ToggleFullScreen()
		}
	})
	m.Separator()
	if v := a.updateVersion.Peek(); v != "" {
		page := a.updateURL.Peek()
		m.Item("Télécharger la mise à jour " + v).OnClick(func() {
			if page != "" {
				a.newTab(page, false)
			}
		})
	}
	m.Item("Vérifier les mises à jour").OnClick(func() { a.checkUpdates(true) })
	m.Item("Quitter").OnClick(func() { mygo.App.Quit() })
}

func (a *app) shortcuts() {
	ui.Shortcut(ui.Cmd, ui.KeyT, func() { a.newTab("psm://newtab", true) })
	ui.Shortcut(ui.Cmd, ui.KeyW, func() { a.closeTab(a.active.Peek()) })
	ui.Shortcut(ui.Cmd|ui.Shift, ui.KeyT, a.reopenClosedTab)
	ui.Shortcut(ui.Cmd, ui.KeyTab, func() { a.cycleTab(1) })
	ui.Shortcut(ui.Cmd|ui.Shift, ui.KeyTab, func() { a.cycleTab(-1) })
	ui.Shortcut(ui.Cmd, ui.KeyL, a.focusAddress)
	ui.Shortcut(ui.Cmd, ui.KeyR, a.reload)
	ui.Shortcut(0, ui.KeyF5, a.reload)
	ui.Shortcut(ui.Cmd|ui.Shift, ui.KeyR, a.hardReload)
	ui.Shortcut(ui.Shift, ui.KeyF5, a.hardReload)
	ui.Shortcut(ui.Cmd, ui.KeyF, a.openFind)
	ui.Shortcut(0, ui.KeyF3, func() { a.findStep(false) })
	ui.Shortcut(ui.Shift, ui.KeyF3, func() { a.findStep(true) })
	ui.Shortcut(0, ui.KeyEscape, func() {
		if a.findOpen.Peek() {
			a.closeFind()
		}
	})
	ui.Shortcut(ui.Cmd, ui.KeyD, a.toggleBookmark)
	ui.Shortcut(ui.Cmd|ui.Shift, ui.KeyO, func() { a.openRoute("psm://bookmarks") })
	ui.Shortcut(ui.Cmd, ui.KeyH, func() { a.openRoute("psm://history") })
	ui.Shortcut(ui.Cmd, ui.KeyJ, func() { a.openRoute("psm://downloads") })
	ui.Shortcut(ui.Cmd, ui.KeyComma, func() { a.openRoute("psm://settings") })
	ui.Shortcut(ui.Cmd, ui.KeyEqual, func() { a.zoomBy(1) })
	ui.Shortcut(ui.Cmd, ui.KeyMinus, func() { a.zoomBy(-1) })
	ui.Shortcut(ui.Cmd, ui.Key0, a.zoomReset)
	ui.Shortcut(ui.Alt, ui.KeyLeft, a.goBack)
	ui.Shortcut(ui.Alt, ui.KeyRight, a.goForward)
	ui.Shortcut(0, ui.KeyF11, func() {
		if a.win != nil {
			a.win.ToggleFullScreen()
		}
	})
	ui.Shortcut(ui.Cmd, ui.KeyP, func() {
		if t := a.activeTab(); t != nil {
			t.page.Print()
		}
	})
	tabKeys := []ui.Key{ui.Key1, ui.Key2, ui.Key3, ui.Key4, ui.Key5, ui.Key6, ui.Key7, ui.Key8, ui.Key9}
	for i, k := range tabKeys {
		idx := i
		ui.Shortcut(ui.Cmd, k, func() { a.selectTabIndex(idx) })
	}
}

func (a *app) groupDialogView() {
	ui.Dialog(a.groupDialog, func(panel ui.Element) {
		panel.Style(dialogPanel).Label("Groupes d'onglets")
		ui.Text("GROUPES D'ONGLETS").Style(dialogTitle)
		ui.Text(func() string {
			if t := a.activeTab(); t != nil {
				return "ONGLET ACTIF : " + t.title.Get()
			}
			return "ONGLET ACTIF : AUCUN"
		}).Style(dialogSub)
		ui.Text("METTRE L'ONGLET ACTIF DANS :").Style(dialogLabel)
		ui.Row().Style(s.Gap(6), s.Align(s.Center), s.Wrap(true)).Children(func() {
			ui.Button("AUCUN GROUPE").Style(toolBtn).OnClick(func() {
				a.assignActiveToGroup("")
				a.groupDialog.Set(false)
			})
			ui.For(a.groups, func(g *group) string { return g.id }, func(g *group) {
				ui.Row().Style(s.Gap(4), s.Align(s.Center)).Children(func() {
					ui.Button(func() string { return "▣ " + g.name.Get() }).
						Label(func() string { return "Mettre dans " + g.name.Get() }).
						Style(s.Padding(4, 8), s.BorderWidth(2), s.BorderColor(s.Palette.Border), s.FontWeight(s.Black), s.TextColor(s.Hex("#000000")),
							s.Background(func() s.Color { return s.Hex(g.color.Get()) })).
						OnClick(func() {
							a.assignActiveToGroup(g.id)
							a.groupDialog.Set(false)
						})
					ui.Button("✕").Label("Supprimer le groupe").Style(dangerBtn).OnClick(func() { a.removeGroup(g.id) })
				})
			})
		})
		ui.Box().Style(s.Width(s.Fill), s.Height(2), s.Background(s.Palette.Border))
		ui.Text("NOUVEAU GROUPE").Style(dialogLabel)
		ui.TextInput(a.groupName).Placeholder("Nom du groupe").OnSubmit(a.createGroupFromDialog).Label("Nom du groupe").Style(dialogInput)
		ui.Row().Style(s.Gap(6), s.Align(s.Center)).Children(func() {
			ui.Text("COULEUR").Style(dialogLabel)
			ui.Select(a.groupColor, groupColorNames).Style(s.Width(150))
			ui.PrimaryButton("CRÉER").Style(toolBtn).OnClick(a.createGroupFromDialog)
		})
		ui.Row().Style(s.Gap(8), s.Justify(s.End)).Children(func() {
			ui.Button("FERMER").Style(toolBtn).OnClick(func() { a.groupDialog.Set(false) })
		})
	})
}
