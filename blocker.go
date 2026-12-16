package main

import (
	"encoding/json"
	"log"
	"net/url"
	"regexp"
	"strings"

	"github.com/egoist/mygo"
)

// adHosts are the ad, tracker and pop-up networks blocked by default.
var adHosts = []string{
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
	"googletagmanager.com",
}

// genericAdFilters block common ad subdomains whatever their domain.
var genericAdFilters = []string{
	`^https?://ads\.`,
	`^https?://adserver\.`,
}

// adHideSelectors hide the usual ad containers that scripts fill.
var adHideSelectors = []string{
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
	".trc_rbox_container",
}

type contentRule struct {
	Trigger map[string]any `json:"trigger"`
	Action  map[string]any `json:"action"`
}

// adBlockRules builds the content blocker rules in WebKit's format, read
// by MyGo and WebKitGTK.
func adBlockRules() string {
	rules := make([]contentRule, 0, len(adHosts)+len(genericAdFilters)+1)
	for _, host := range adHosts {
		filter := `^https?://([a-z0-9-]+\.)*` + regexp.QuoteMeta(host) + `/`
		rules = append(rules, contentRule{
			Trigger: map[string]any{"url-filter": filter},
			Action:  map[string]any{"type": "block"},
		})
	}
	for _, filter := range genericAdFilters {
		rules = append(rules, contentRule{
			Trigger: map[string]any{"url-filter": filter},
			Action:  map[string]any{"type": "block"},
		})
	}
	if len(adHideSelectors) > 0 {
		rules = append(rules, contentRule{
			Trigger: map[string]any{"url-filter": ".*"},
			Action: map[string]any{
				"type":     "css-display-none",
				"selector": strings.Join(adHideSelectors, ", "),
			},
		})
	}
	b, err := json.Marshal(rules)
	if err != nil {
		return "[]"
	}
	return string(b)
}

// popupGuardScript wraps window.open in every page and iframe: a pop-up
// opened without a user gesture (from a timer or at load) is refused. A
// click on a link (target="_blank") does not use window.open and still
// opens a tab.
const popupGuardScript = `(function(){
  if (window.__psmPopupGuard) return;
  window.__psmPopupGuard = true;
  var gestureAt = 0;
  function mark(){ gestureAt = Date.now(); }
  window.addEventListener('pointerdown', mark, true);
  window.addEventListener('mousedown', mark, true);
  window.addEventListener('touchstart', mark, true);
  window.addEventListener('keydown', mark, true);
  var open = window.open;
  window.open = function(){
    if (Date.now() - gestureAt > 1000) return null;
    return open.apply(window, arguments);
  };
})();`

// isAdURL reports whether a URL belongs to a known ad network.
func isAdURL(raw string) bool {
	u, err := url.Parse(raw)
	if err != nil {
		return false
	}
	host := strings.ToLower(u.Hostname())
	if host == "" {
		return false
	}
	if strings.HasPrefix(host, "ads.") || strings.HasPrefix(host, "adserver.") {
		return true
	}
	for _, d := range adHosts {
		if host == d || strings.HasSuffix(host, "."+d) {
			return true
		}
	}
	return false
}

// initAdRules compiles the ad blocker rules at startup. It runs before the
// first tab loads so that the first page is filtered too.
func (a *app) initAdRules() {
	if !a.adBlockOn.Load() {
		return
	}
	rules, err := mygo.CompileContentRules("psm-adblock", adBlockRules())
	if err != nil {
		log.Printf("PSM: bloqueur de pubs: %v", err)
		return
	}
	a.adRules = rules
}

// setAdBlock turns the ad blocker on or off for existing and new tabs.
func (a *app) setAdBlock(on bool) {
	a.adBlockOn.Store(on)
	if !on {
		if a.adRules != nil {
			for _, t := range a.tabs.Peek() {
				if !t.internal {
					t.page.SetContentRules()
				}
			}
		}
		return
	}
	if a.adRules != nil {
		a.applyAdRules()
		return
	}
	go func() {
		rules, err := mygo.CompileContentRules("psm-adblock", adBlockRules())
		if err != nil {
			log.Printf("PSM: bloqueur de pubs: %v", err)
			return
		}
		a.onMain(func() {
			a.adRules = rules
			if a.adBlockOn.Load() {
				a.applyAdRules()
			}
		})
	}()
}

func (a *app) applyAdRules() {
	if a.adRules == nil {
		return
	}
	for _, t := range a.tabs.Peek() {
		if !t.internal {
			t.page.SetContentRules(a.adRules)
		}
	}
}
