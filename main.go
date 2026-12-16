package main

import (
	"embed"
	"io/fs"
	"log"
	"os"
	"path/filepath"
	"strings"

	"github.com/egoist/mygo"
	"github.com/egoist/mygo/ui"
)

// web holds the internal pages (new tab, settings, bookmarks, history,
// downloads) and their fonts; mygo.SetFrontend serves them to the tabs.
//
//go:embed all:web
var webFS embed.FS

func main() {
	if dir := strings.TrimSpace(os.Getenv("PSM_USER_DATA")); dir != "" {
		mygo.App.SetPath(mygo.PathUserData, dir)
	}
	if dir := strings.TrimSpace(os.Getenv("PSM_DOWNLOAD_DIR")); dir != "" {
		mygo.App.SetPath(mygo.PathDownloads, dir)
	}
	mygo.App.SetName("PSM Browser")
	web, err := fs.Sub(webFS, "web")
	if err != nil {
		log.Fatal(err)
	}
	registerFonts(web)
	mygo.SetFrontend(web)
	a := newApp()
	mygo.Bind(&Bridge{app: a})
	mygo.App.WhenReady(func() { a.start() })
	if err := mygo.App.Run(); err != nil {
		log.Fatal(err)
	}
}

func registerFonts(web fs.FS) {
	for _, f := range []struct{ file, family string }{
		{"fonts/ComicNeue-Bold.ttf", "Comic Neue"},
		{"fonts/Bungee-Regular.ttf", "Bungee"},
		{"fonts/BungeeShade-Regular.ttf", "Bungee Shade"},
	} {
		b, err := fs.ReadFile(web, f.file)
		if err != nil {
			log.Printf("PSM: font %s: %v", f.file, err)
			continue
		}
		if err := ui.RegisterFont(b, f.family); err != nil {
			log.Printf("PSM: font %s: %v", f.file, err)
		}
	}
}

func userDataDir() (string, error) {
	if dir := strings.TrimSpace(os.Getenv("PSM_USER_DATA")); dir != "" {
		return dir, nil
	}
	dir, err := mygo.App.Path(mygo.PathUserData)
	if err != nil {
		return filepath.Join(os.TempDir(), "psm-browser"), nil
	}
	return dir, nil
}
