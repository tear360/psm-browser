package main

import (
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"io"
	"net/http"
	"net/url"
	"os"
	"path/filepath"
	"runtime"
	"strconv"
	"strings"
	"time"

	"github.com/egoist/mygo"
)

const (
	appVersion        = "2.0.2"
	releasesAPIURL    = "https://api.github.com/repos/tear360/psm-browser/releases/latest"
	releasesPageURL   = "https://github.com/tear360/psm-browser/releases/latest"
	updateAssetPrefix = "PSM-Browser-Setup-"
	updateTempPrefix  = "psm-browser-update-"
)

// updateInfo describes a newer release found on GitHub.
type updateInfo struct {
	Version       string
	Tag           string
	PageURL       string
	InstallerURL  string
	InstallerSize int64
}

type githubRelease struct {
	TagName    string        `json:"tag_name"`
	HTMLURL    string        `json:"html_url"`
	Draft      bool          `json:"draft"`
	Prerelease bool          `json:"prerelease"`
	Assets     []githubAsset `json:"assets"`
}

type githubAsset struct {
	Name               string `json:"name"`
	BrowserDownloadURL string `json:"browser_download_url"`
	Size               int64  `json:"size"`
}

// updateAPI returns the releases endpoint; PSM_UPDATE_API overrides it for tests.
func updateAPI() string {
	if v := strings.TrimSpace(os.Getenv("PSM_UPDATE_API")); v != "" {
		return v
	}
	return releasesAPIURL
}

func updatesDisabled() bool {
	v := strings.TrimSpace(os.Getenv("PSM_DISABLE_UPDATE"))
	return v == "1" || strings.EqualFold(v, "true")
}

// parseVersion reads the major, minor and patch numbers of a version tag.
func parseVersion(v string) [3]int {
	v = strings.TrimSpace(strings.ToLower(v))
	v = strings.TrimPrefix(v, "v")
	if i := strings.IndexAny(v, "-+ "); i >= 0 {
		v = v[:i]
	}
	var out [3]int
	for i, part := range strings.SplitN(v, ".", 3) {
		n, _ := strconv.Atoi(part)
		out[i] = n
	}
	return out
}

func newerVersion(latest, current string) bool {
	a, b := parseVersion(latest), parseVersion(current)
	for i := 0; i < 3; i++ {
		if a[i] != b[i] {
			return a[i] > b[i]
		}
	}
	return false
}

// pickInstallerAsset finds the Windows setup file of a release.
func pickInstallerAsset(r *githubRelease) (string, int64) {
	for _, a := range r.Assets {
		if strings.HasPrefix(a.Name, updateAssetPrefix) && strings.HasSuffix(strings.ToLower(a.Name), ".exe") && a.BrowserDownloadURL != "" {
			return a.BrowserDownloadURL, a.Size
		}
	}
	return "", 0
}

// checkForUpdate asks GitHub for the latest release and returns it when it is newer.
func checkForUpdate(ctx context.Context) (*updateInfo, error) {
	req, err := http.NewRequestWithContext(ctx, http.MethodGet, updateAPI(), nil)
	if err != nil {
		return nil, err
	}
	req.Header.Set("Accept", "application/vnd.github+json")
	req.Header.Set("User-Agent", "PSM-Browser/"+appVersion)
	req.Header.Set("X-GitHub-Api-Version", "2022-11-28")
	client := &http.Client{Timeout: 12 * time.Second}
	resp, err := client.Do(req)
	if err != nil {
		return nil, err
	}
	defer resp.Body.Close()
	if resp.StatusCode != http.StatusOK {
		return nil, fmt.Errorf("github: %s", resp.Status)
	}
	var rel githubRelease
	if err := json.NewDecoder(io.LimitReader(resp.Body, 1<<20)).Decode(&rel); err != nil {
		return nil, err
	}
	if rel.Draft || rel.Prerelease {
		return nil, nil
	}
	ver := strings.TrimSpace(rel.TagName)
	ver = strings.TrimPrefix(strings.TrimPrefix(ver, "v"), "V")
	if ver == "" || !newerVersion(ver, appVersion) {
		return nil, nil
	}
	info := &updateInfo{Version: ver, Tag: rel.TagName, PageURL: rel.HTMLURL}
	if info.PageURL == "" {
		info.PageURL = releasesPageURL
	}
	info.InstallerURL, info.InstallerSize = pickInstallerAsset(&rel)
	return info, nil
}

// downloadInstaller saves the setup file and checks that it is a real Windows executable.
func downloadInstaller(ctx context.Context, info *updateInfo, dest string) error {
	u, err := url.Parse(info.InstallerURL)
	if err != nil || (u.Scheme != "https" && u.Scheme != "http") || u.Host == "" {
		return errors.New("adresse de mise à jour invalide")
	}
	fromGitHub := updateAPI() == releasesAPIURL
	if fromGitHub {
		if u.Scheme != "https" || !strings.EqualFold(u.Host, "github.com") || !strings.HasPrefix(u.Path, "/tear360/psm-browser/releases/download/") {
			return errors.New("source de mise à jour refusée")
		}
	}
	req, err := http.NewRequestWithContext(ctx, http.MethodGet, info.InstallerURL, nil)
	if err != nil {
		return err
	}
	req.Header.Set("User-Agent", "PSM-Browser/"+appVersion)
	client := &http.Client{Timeout: 5 * time.Minute}
	resp, err := client.Do(req)
	if err != nil {
		return err
	}
	defer resp.Body.Close()
	if resp.StatusCode != http.StatusOK {
		return fmt.Errorf("téléchargement : %s", resp.Status)
	}
	if fromGitHub {
		if resp.Request == nil || resp.Request.URL == nil || resp.Request.URL.Scheme != "https" || !strings.EqualFold(resp.Request.URL.Host, "github.com") {
			return errors.New("redirection refusée")
		}
	}
	f, err := os.Create(dest)
	if err != nil {
		return err
	}
	n, copyErr := io.Copy(f, io.LimitReader(resp.Body, 300<<20))
	closeErr := f.Close()
	if copyErr != nil {
		_ = os.Remove(dest)
		return copyErr
	}
	if closeErr != nil {
		_ = os.Remove(dest)
		return closeErr
	}
	if info.InstallerSize > 0 && n != info.InstallerSize {
		_ = os.Remove(dest)
		return fmt.Errorf("taille inattendue : %d au lieu de %d", n, info.InstallerSize)
	}
	if n < 1<<20 {
		_ = os.Remove(dest)
		return errors.New("fichier de mise à jour trop petit")
	}
	head := make([]byte, 2)
	hf, err := os.Open(dest)
	if err != nil {
		_ = os.Remove(dest)
		return err
	}
	_, readErr := io.ReadFull(hf, head)
	_ = hf.Close()
	if readErr != nil || head[0] != 'M' || head[1] != 'Z' {
		_ = os.Remove(dest)
		return errors.New("fichier de mise à jour invalide")
	}
	return nil
}

// cleanupOldUpdates removes installer folders left by earlier updates.
func cleanupOldUpdates() {
	entries, err := os.ReadDir(os.TempDir())
	if err != nil {
		return
	}
	for _, e := range entries {
		if e.IsDir() && strings.HasPrefix(e.Name(), updateTempPrefix) {
			_ = os.RemoveAll(filepath.Join(os.TempDir(), e.Name()))
		}
	}
}

// checkUpdates looks for a newer release in the background. At startup
// (manual false) it stays silent when there is none or on network errors.
func (a *app) checkUpdates(manual bool) {
	if updatesDisabled() {
		if manual {
			a.status.Set("MISES À JOUR DÉSACTIVÉES")
		}
		return
	}
	if manual {
		a.status.Set("RECHERCHE DE MISE À JOUR...")
	}
	go func() {
		ctx, cancel := context.WithTimeout(context.Background(), 15*time.Second)
		info, err := checkForUpdate(ctx)
		cancel()
		if err != nil || info == nil {
			if manual {
				a.onMain(func() {
					if err != nil {
						a.status.Set("MISE À JOUR : ERREUR RÉSEAU")
					} else {
						a.status.Set("VERSION " + appVersion + " À JOUR")
					}
				})
			}
			return
		}
		if runtime.GOOS == "windows" && info.InstallerURL != "" {
			a.onMain(func() { a.status.Set("MISE À JOUR " + info.Version + " : TÉLÉCHARGEMENT...") })
			a.installUpdate(info)
			return
		}
		a.onMain(func() {
			a.updateVersion.Set(info.Version)
			a.updateURL.Set(info.PageURL)
			a.status.Set("MISE À JOUR DISPONIBLE : " + info.Version)
		})
	}()
}

// installUpdate downloads the setup file, starts it silently after this
// process quits, then the setup starts the new version.
func (a *app) installUpdate(info *updateInfo) {
	dir, err := os.MkdirTemp("", updateTempPrefix+"*")
	if err != nil {
		a.onMain(func() { a.status.Set("MISE À JOUR IMPOSSIBLE") })
		return
	}
	installer := filepath.Join(dir, updateAssetPrefix+info.Version+".exe")
	ctx, cancel := context.WithTimeout(context.Background(), 5*time.Minute)
	err = downloadInstaller(ctx, info, installer)
	cancel()
	if err != nil {
		_ = os.RemoveAll(dir)
		a.onMain(func() { a.status.Set("MISE À JOUR IMPOSSIBLE") })
		return
	}
	if err := launchUpdateHelper(installer); err != nil {
		_ = os.RemoveAll(dir)
		a.onMain(func() { a.status.Set("MISE À JOUR IMPOSSIBLE") })
		return
	}
	a.onMain(func() {
		a.status.Set("MISE À JOUR " + info.Version + " : REDÉMARRAGE...")
		mygo.App.Quit()
	})
}
