/* PSM Browser internal pages for Android: ES5 only, so old WebView engines
   (Android 4.4 KitKat, Chrome 30) can run them. Calls go synchronously to
   the native bridge window.__psm. */
(function () {
  'use strict';

  var ROUTES = ['newtab', 'settings', 'bookmarks', 'history', 'downloads'];
  var STATE_LABELS = {
    progress: 'EN COURS',
    paused: 'PAUSE',
    completed: 'TERMINÉ',
    cancelled: 'ANNULÉ',
    interrupted: 'ÉCHEC'
  };

  var root = document.getElementById('root');
  var flashEl = document.getElementById('flash');

  var data = null;
  var route = 'newtab';
  var lastJSON = '';

  function call(method) {
    if (!window.__psm || typeof window.__psm.call !== 'function') {
      throw new Error('runtime absent');
    }
    var args = Array.prototype.slice.call(arguments, 1);
    var raw = window.__psm.call('Bridge.' + method, JSON.stringify(args));
    var res = JSON.parse(raw);
    if (res && res.__error) throw new Error(res.__error);
    return res;
  }

  function routeFromLocation() {
    var hash = (location.hash || '').replace(/^#/, '').replace(/\/+$/, '').toLowerCase();
    if (hash) return ROUTES.indexOf(hash) >= 0 ? hash : 'introuvable';
    var parts = (location.pathname || '').split('/');
    var seg = '';
    for (var i = 0; i < parts.length; i++) {
      if (parts[i]) { seg = parts[i].toLowerCase(); break; }
    }
    if (!seg || seg === 'index.html') return 'newtab';
    return ROUTES.indexOf(seg) >= 0 ? seg : 'introuvable';
  }

  function appendChild(el, c) {
    if (c === null || c === undefined || c === false) return;
    if (Object.prototype.toString.call(c) === '[object Array]') {
      for (var i = 0; i < c.length; i++) appendChild(el, c[i]);
      return;
    }
    if (c.nodeType) { el.appendChild(c); return; }
    el.appendChild(document.createTextNode(String(c)));
  }

  function h(tag, props) {
    var el = document.createElement(tag);
    if (props) {
      for (var k in props) {
        if (!Object.prototype.hasOwnProperty.call(props, k)) continue;
        var v = props[k];
        if (v === null || v === undefined || v === false) continue;
        if (k === 'class') el.className = v;
        else if (k === 'text') el.textContent = v;
        else if (k === 'style') el.setAttribute('style', v);
        else if (k.indexOf('on') === 0 && typeof v === 'function') el.addEventListener(k.slice(2).toLowerCase(), v);
        else if (k === 'for') el.htmlFor = v;
        else if (k === 'checked' || k === 'disabled' || k === 'value' || k === 'type' || k === 'name' ||
                 k === 'placeholder' || k === 'id' || k === 'title' || k === 'href' || k === 'min' || k === 'max') {
          el[k] = v;
        } else {
          el.setAttribute(k, v);
        }
      }
    }
    for (var i = 2; i < arguments.length; i++) appendChild(el, arguments[i]);
    return el;
  }

  function applyUgliness(level) {
    var cls = { moche: 'ugly-1', 'tres-moche': 'ugly-2', atroce: 'ugly-3' }[level] || 'ugly-3';
    document.body.className = cls;
  }

  function flash(text) {
    if (!flashEl) return;
    flashEl.textContent = text;
    flashEl.style.display = 'block';
    if (flash._t) clearTimeout(flash._t);
    flash._t = setTimeout(function () { flashEl.style.display = 'none'; }, 1600);
  }

  function engineInfo() {
    if (!data || !data.settings) return { name: 'Brave', id: 'brave' };
    var list = data.engines || [];
    for (var i = 0; i < list.length; i++) {
      if (list[i].id === data.settings.searchEngine) return list[i];
    }
    return list[0] || { name: 'Brave', id: 'brave' };
  }

  function hostFor(u) {
    try { return new URL(u).host || u; } catch (_) { return u; }
  }

  function fmtDate(ms) {
    if (!ms) return '';
    try { return new Date(ms).toLocaleString('fr-FR'); } catch (_) { return ''; }
  }

  function fmtBytes(n) {
    var v = Number(n) || 0;
    if (v < 1024) return v + ' o';
    if (v < 1024 * 1024) return (v / 1024).toFixed(1) + ' Ko';
    if (v < 1024 * 1024 * 1024) return (v / (1024 * 1024)).toFixed(1) + ' Mo';
    return (v / (1024 * 1024 * 1024)).toFixed(2) + ' Go';
  }

  function openURL(u) {
    try { call('Open', u); } catch (e) { flash('ERREUR : ' + (e && e.message ? e.message : e)); }
  }

  function bootBar() {
    return h('div', { 'class': 'boot' },
      h('span', { 'class': 'mini' }, 'PSM'),
      h('nav', null,
        h('button', { 'class': 'small plain', onclick: function () { openURL('psm://newtab'); } }, 'NOUVEL ONGLET'),
        h('button', { 'class': 'small plain', onclick: function () { openURL('psm://bookmarks'); } }, 'FAVORIS'),
        h('button', { 'class': 'small plain', onclick: function () { openURL('psm://history'); } }, 'HISTORIQUE'),
        h('button', { 'class': 'small plain', onclick: function () { openURL('psm://downloads'); } }, 'TÉLÉCHARGEMENTS'),
        h('button', { 'class': 'small plain', onclick: function () { openURL('psm://settings'); } }, 'PARAMÈTRES')
      )
    );
  }

  function renderNewTab() {
    var eng = engineInfo();
    var input = h('input', {
      type: 'text',
      placeholder: 'Rechercher avec ' + eng.name,
      autocomplete: 'off',
      spellcheck: 'false',
      'aria-label': 'Rechercher ou entrer une adresse'
    });
    var form = h('form', {
      'class': 'searchbar',
      onsubmit: function (ev) {
        ev.preventDefault();
        var v = input.value.trim();
        if (v) {
          try { call('Search', v); } catch (e) { flash('ERREUR : ' + (e && e.message ? e.message : e)); }
        }
      }
    },
      input,
      h('button', { type: 'submit' }, 'CHERCHE !!!')
    );

    var chips = [];
    var books = data.bookmarks || [];
    for (var i = 0; i < books.length && i < 12; i++) {
      (function (b) {
        chips.push(h('button', {
          type: 'button',
          title: b.url,
          onclick: function () { openURL(b.url); }
        }, b.title || hostFor(b.url)));
      })(books[i]);
    }

    return h('div', { 'class': 'wrap' },
      bootBar(),
      h('h1', { 'class': 'logo' }, 'PSM'),
      form,
      chips.length ? h('div', { 'class': 'chips' }, chips) : null
    );
  }

  function renderSettings() {
    var s = data.settings || {};
    var engines = data.engines || [];

    var engineOptions = [];
    for (var i = 0; i < engines.length; i++) {
      (function (e) {
        engineOptions.push(h('label', { 'class': 'opt' },
          h('input', {
            type: 'radio',
            name: 'engine',
            value: e.id,
            checked: s.searchEngine === e.id,
            onchange: function () { saveSettings({ searchEngine: e.id }); }
          }),
          e.name
        ));
      })(engines[i]);
    }

    var homeInput = h('input', {
      type: 'text',
      value: s.homepage || '',
      placeholder: 'psm://newtab',
      onchange: function () { saveSettings({ homepage: homeInput.value.trim() || 'psm://newtab' }); }
    });

    var sleepInput = h('input', {
      type: 'number',
      min: '0',
      max: '1440',
      value: String(s.tabSleepMinutes === undefined || s.tabSleepMinutes === null ? 10 : s.tabSleepMinutes),
      onchange: function () {
        var n = parseInt(sleepInput.value, 10);
        if (!isFinite(n) || n < 0) n = 0;
        if (n > 1440) n = 1440;
        sleepInput.value = String(n);
        saveSettings({ tabSleepMinutes: n });
      }
    });

    var startups = [
      ['newtab', 'NOUVEL ONGLET'],
      ['homepage', "PAGE D'ACCUEIL"],
      ['restore', 'REPRENDRE LA SESSION']
    ];
    var ugliness = [
      ['atroce', 'ATROCE'],
      ['tres-moche', 'TRÈS MOCHE'],
      ['moche', 'MOCHE']
    ];

    function toggleOpt(name, label, current) {
      return h('div', { 'class': 'options' },
        h('label', { 'class': 'opt' },
          h('input', {
            type: 'checkbox',
            checked: !!current,
            onchange: function (ev) { saveSettings2(name, ev.target.checked); }
          }),
          label
        )
      );
    }

    function radios(name, list, current) {
      var out = [];
      for (var j = 0; j < list.length; j++) {
        (function (row) {
          out.push(h('label', { 'class': 'opt' },
            h('input', {
              type: 'radio',
              name: name,
              value: row[0],
              checked: current === row[0],
              onchange: function () { saveSettings2(name, row[0]); }
            }),
            row[1]
          ));
        })(list[j]);
      }
      return h('div', { 'class': 'options' }, out);
    }

    return h('div', { 'class': 'wrap' },
      bootBar(),
      h('h2', { 'class': 'page-title' }, 'PARAMÈTRES'),
      h('div', { 'class': 'panel' },
        h('h3', null, 'MOTEUR DE RECHERCHE'),
        h('div', { 'class': 'options' }, engineOptions)
      ),
      h('div', { 'class': 'panel' },
        h('h3', null, "PAGE D'ACCUEIL"),
        h('div', { 'class': 'field' }, homeInput)
      ),
      h('div', { 'class': 'panel' },
        h('h3', null, 'AU DÉMARRAGE'),
        radios('startup', startups, s.startup)
      ),
      h('div', { 'class': 'panel' },
        h('h3', null, 'BLOQUEURS'),
        h('div', { 'class': 'field' },
          h('label', null, 'BLOQUEUR DE PUBS'),
          toggleOpt('adBlock', 'ACTIVÉ', s.adBlock !== false)
        ),
        h('div', { 'class': 'field' },
          h('label', null, 'BLOQUEUR DE POP-UPS'),
          toggleOpt('popupBlock', 'ACTIVÉ', s.popupBlock !== false)
        ),
        h('div', { 'class': 'meta' }, 'RECHARGE LES PAGES DÉJÀ OUVERTES POUR APPLIQUER LES BLOQUEURS.')
      ),
      h('div', { 'class': 'panel' },
        h('h3', null, "ÉCONOMIE D'ÉNERGIE"),
        h('div', { 'class': 'field' },
          h('label', null, 'DÉCHARGER LES ONGLETS INACTIFS APRÈS (MINUTES)'),
          sleepInput
        ),
        h('div', { 'class': 'meta' }, '0 = DÉSACTIVÉ. UN ONGLET INACTIF EST DÉCHARGÉ POUR ÉCONOMISER LA MÉMOIRE ; IL SE RECHARGE AU CLIC.')
      ),
      h('div', { 'class': 'panel' },
        h('h3', null, 'LAIDEUR'),
        radios('ugliness', ugliness, s.ugliness)
      )
    );
  }

  function renderBookmarks() {
    var list = data.bookmarks || [];
    var rows = [];
    for (var i = 0; i < list.length; i++) {
      (function (b) {
        rows.push(h('div', { 'class': 'card' },
          h('div', { 'class': 'info' },
            h('a', { 'class': 'title', href: '#', onclick: function (ev) { ev.preventDefault(); openURL(b.url); } }, b.title || hostFor(b.url)),
            h('div', { 'class': 'url' }, b.url)
          ),
          h('div', { 'class': 'actions' },
            h('button', { 'class': 'small', onclick: function () { openURL(b.url); } }, 'OUVRIR'),
            h('button', {
              'class': 'small danger',
              onclick: function () {
                try {
                  data = call('RemoveBookmark', b.url);
                  lastJSON = JSON.stringify(data);
                  render();
                } catch (e) { flash('ERREUR : ' + (e && e.message ? e.message : e)); }
              }
            }, '✕')
          )
        ));
      })(list[i]);
    }
    return h('div', { 'class': 'wrap' },
      bootBar(),
      h('h2', { 'class': 'page-title' }, 'FAVORIS'),
      rows.length ? h('div', { 'class': 'list' }, rows) : h('div', { 'class': 'empty' }, 'AUCUN FAVORI')
    );
  }

  function renderHistory() {
    var list = data.history || [];
    var rows = [];
    for (var i = 0; i < list.length; i++) {
      (function (e) {
        rows.push(h('div', { 'class': 'card' },
          h('div', { 'class': 'info' },
            h('a', { 'class': 'title', href: '#', onclick: function (ev) { ev.preventDefault(); openURL(e.url); } }, e.title || e.url),
            h('div', { 'class': 'url' }, e.url),
            h('div', { 'class': 'meta' }, fmtDate(e.visitedAt))
          ),
          h('div', { 'class': 'actions' },
            h('button', { 'class': 'small', onclick: function () { openURL(e.url); } }, 'OUVRIR'),
            h('button', {
              'class': 'small danger',
              onclick: function () {
                try {
                  data = call('RemoveHistory', e.id);
                  lastJSON = JSON.stringify(data);
                  render();
                } catch (err) { flash('ERREUR : ' + (err && err.message ? err.message : err)); }
              }
            }, '✕')
          )
        ));
      })(list[i]);
    }
    return h('div', { 'class': 'wrap' },
      bootBar(),
      h('div', { 'class': 'toolbar-row' },
        h('h2', { 'class': 'page-title', style: 'margin:0' }, 'HISTORIQUE'),
        h('span', { 'class': 'spacer' }),
        list.length ? h('button', {
          'class': 'small danger',
          onclick: function () {
            try {
              data = call('ClearHistory');
              lastJSON = JSON.stringify(data);
              render();
            } catch (err) { flash('ERREUR : ' + (err && err.message ? err.message : err)); }
          }
        }, 'TOUT EFFACER') : null
      ),
      rows.length ? h('div', { 'class': 'list' }, rows) : h('div', { 'class': 'empty' }, 'HISTORIQUE VIDE')
    );
  }

  function renderDownloads() {
    var list = data.downloads || [];
    var rows = [];
    for (var i = 0; i < list.length; i++) {
      (function (d) {
        var size = d.receivedBytes > 0 ? fmtBytes(d.receivedBytes) : '';
        var meta = [STATE_LABELS[d.state] || d.state || '', size, fmtDate(d.startedAt)];
        var clean = [];
        for (var k = 0; k < meta.length; k++) if (meta[k]) clean.push(meta[k]);
        rows.push(h('div', { 'class': 'card' },
          h('div', { 'class': 'info' },
            h('div', { 'class': 'title' }, d.filename || 'TELECHARGEMENT'),
            h('div', { 'class': 'url' }, d.url || ''),
            h('div', { 'class': 'meta' }, clean.join(' — '))
          )
        ));
      })(list[i]);
    }
    return h('div', { 'class': 'wrap' },
      bootBar(),
      h('div', { 'class': 'toolbar-row' },
        h('h2', { 'class': 'page-title', style: 'margin:0' }, 'TÉLÉCHARGEMENTS'),
        h('span', { 'class': 'spacer' }),
        list.length ? h('button', {
          'class': 'small danger',
          onclick: function () {
            try {
              data = call('ClearDownloads');
              lastJSON = JSON.stringify(data);
              render();
            } catch (err) { flash('ERREUR : ' + (err && err.message ? err.message : err)); }
          }
        }, 'EFFACER LA LISTE') : null
      ),
      rows.length ? h('div', { 'class': 'list' }, rows) : h('div', { 'class': 'empty' }, 'AUCUN TÉLÉCHARGEMENT')
    );
  }

  function renderNotFound() {
    return h('div', { 'class': 'wrap' },
      bootBar(),
      h('h2', { 'class': 'page-title' }, 'INTR0UVABLE'),
      h('div', { 'class': 'empty' }, 'PAGE INCONNUE')
    );
  }

  function render() {
    if (!data) return;
    applyUgliness((data.settings || {}).ugliness);
    lastJSON = JSON.stringify(data);
    var view;
    switch (route) {
      case 'settings': view = renderSettings(); break;
      case 'bookmarks': view = renderBookmarks(); break;
      case 'history': view = renderHistory(); break;
      case 'downloads': view = renderDownloads(); break;
      case 'introuvable': view = renderNotFound(); break;
      default: view = renderNewTab(); break;
    }
    while (root.firstChild) root.removeChild(root.firstChild);
    root.appendChild(view);
  }

  function saveSettings(patch) {
    try {
      var s = data.settings || {};
      for (var k in patch) {
        if (Object.prototype.hasOwnProperty.call(patch, k)) s[k] = patch[k];
      }
      var sleepMin = s.tabSleepMinutes === undefined || s.tabSleepMinutes === null ? 10 : s.tabSleepMinutes;
      data = call('SaveSettings', s.searchEngine, s.homepage, s.startup, s.ugliness, s.tabLayout || 'top',
        s.adBlock !== false, s.popupBlock !== false, sleepMin);
      lastJSON = JSON.stringify(data);
      applyUgliness(data.settings.ugliness);
      flash('ENREGISTRÉ !');
    } catch (e) {
      flash('ERREUR : ' + (e && e.message ? e.message : e));
    }
  }

  function saveSettings2(key, value) {
    var patch = {};
    patch[key] = value;
    saveSettings(patch);
  }

  function refresh() {
    if (!data || route === 'settings') return;
    try {
      var res = call('State');
      var txt = JSON.stringify(res);
      if (txt !== lastJSON) {
        data = res;
        render();
      }
    } catch (_) { /* page gone */ }
  }

  function init() {
    route = routeFromLocation();
    window.addEventListener('hashchange', function () {
      route = routeFromLocation();
      render();
    });
    try {
      data = call('State');
    } catch (e) {
      while (root.firstChild) root.removeChild(root.firstChild);
      root.appendChild(h('div', { 'class': 'fatal' }, 'ERREUR : ' + (e && e.message ? e.message : e)));
      return;
    }
    applyUgliness((data.settings || {}).ugliness);
    render();
    setInterval(refresh, 1500);
  }

  init();
})();
