(() => {
  'use strict';

  const ROUTES = ['newtab', 'settings', 'bookmarks', 'history', 'downloads'];
  const STATE_LABELS = {
    progress: 'EN COURS',
    paused: 'PAUSE',
    completed: 'TERMINÉ',
    cancelled: 'ANNULÉ',
    interrupted: 'ÉCHEC'
  };

  const root = document.getElementById('root');
  const flashEl = document.getElementById('flash');

  let data = null;
  let route = 'newtab';
  let lastJSON = '';

  function call(method, ...args) {
    if (!window.mygo || typeof window.mygo.call !== 'function') {
      return Promise.reject(new Error('runtime absent'));
    }
    return window.mygo.call('Bridge.' + method, ...args);
  }

  function routeFromLocation() {
    const hash = (location.hash || '').replace(/^#/, '').replace(/\/+$/, '').toLowerCase();
    if (hash) return ROUTES.includes(hash) ? hash : 'introuvable';
    const seg = ((location.pathname || '').split('/').filter(Boolean)[0] || '').toLowerCase();
    if (!seg || seg === 'index.html') return 'newtab';
    return ROUTES.includes(seg) ? seg : 'introuvable';
  }

  function h(tag, props, ...children) {
    const el = document.createElement(tag);
    if (props) {
      for (const [k, v] of Object.entries(props)) {
        if (v === null || v === undefined || v === false) continue;
        if (k === 'class') el.className = v;
        else if (k === 'text') el.textContent = v;
        else if (k.startsWith('on') && typeof v === 'function') el.addEventListener(k.slice(2).toLowerCase(), v);
        else if (k === 'checked' || k === 'disabled' || k === 'value' || k === 'type' || k === 'name' || k === 'placeholder' || k === 'id' || k === 'for' || k === 'title' || k === 'href') el[k] = v;
        else el.setAttribute(k, v);
      }
    }
    for (const c of children.flat()) {
      if (c === null || c === undefined || c === false) continue;
      el.append(c.nodeType ? c : document.createTextNode(String(c)));
    }
    return el;
  }

  function applyUgliness(level) {
    const cls = { moche: 'ugly-1', 'tres-moche': 'ugly-2', atroce: 'ugly-3' }[level] || 'ugly-3';
    document.body.className = cls;
  }

  function flash(text) {
    if (!flashEl) return;
    flashEl.textContent = text;
    flashEl.hidden = false;
    clearTimeout(flash._t);
    flash._t = setTimeout(() => { flashEl.hidden = true; }, 1600);
  }

  function engineInfo() {
    if (!data || !data.settings) return { name: 'Brave', id: 'brave' };
    const found = (data.engines || []).find((e) => e.id === data.settings.searchEngine);
    if (found) return found;
    return (data.engines || [])[0] || { name: 'Brave', id: 'brave' };
  }

  function hostFor(u) {
    try { return new URL(u).host || u; } catch (_) { return u; }
  }

  function fmtDate(ms) {
    if (!ms) return '';
    try { return new Date(ms).toLocaleString('fr-FR'); } catch (_) { return ''; }
  }

  function fmtBytes(n) {
    const v = Number(n) || 0;
    if (v < 1024) return v + ' o';
    if (v < 1024 * 1024) return (v / 1024).toFixed(1) + ' Ko';
    if (v < 1024 * 1024 * 1024) return (v / (1024 * 1024)).toFixed(1) + ' Mo';
    return (v / (1024 * 1024 * 1024)).toFixed(2) + ' Go';
  }

  function openURL(u) {
    return call('Open', u).catch((e) => flash('ERREUR : ' + (e && e.message ? e.message : e)));
  }

  function bootBar() {
    return h('div', { class: 'boot' },
      h('span', { class: 'mini' }, 'PSM'),
      h('nav', null,
        h('button', { class: 'small plain', onclick: () => openURL('psm://newtab') }, 'NOUVEL ONGLET'),
        h('button', { class: 'small plain', onclick: () => openURL('psm://bookmarks') }, 'FAVORIS'),
        h('button', { class: 'small plain', onclick: () => openURL('psm://history') }, 'HISTORIQUE'),
        h('button', { class: 'small plain', onclick: () => openURL('psm://downloads') }, 'TÉLÉCHARGEMENTS'),
        h('button', { class: 'small plain', onclick: () => openURL('psm://settings') }, 'PARAMÈTRES')
      )
    );
  }

  function renderNewTab() {
    const eng = engineInfo();
    const input = h('input', {
      type: 'text',
      placeholder: 'Rechercher avec ' + eng.name,
      autocomplete: 'off',
      spellcheck: 'false',
      'aria-label': 'Rechercher ou entrer une adresse'
    });
    const form = h('form', {
      class: 'searchbar',
      onsubmit: (ev) => {
        ev.preventDefault();
        const v = input.value.trim();
        if (v) call('Search', v).catch((e) => flash('ERREUR : ' + (e && e.message ? e.message : e)));
      }
    },
      input,
      h('button', { type: 'submit' }, 'CHERCHE !!!')
    );

    const chips = (data.bookmarks || []).slice(0, 12).map((b) =>
      h('button', {
        type: 'button',
        title: b.url,
        onclick: () => openURL(b.url)
      }, b.title || hostFor(b.url))
    );

    return h('div', { class: 'wrap' },
      bootBar(),
      h('h1', { class: 'logo' }, 'PSM'),
      form,
      chips.length ? h('div', { class: 'chips' }, chips) : null
    );
  }

  function renderSettings() {
    const s = data.settings || {};
    const engines = data.engines || [];

    const engineOptions = engines.map((e) =>
      h('label', { class: 'opt' },
        h('input', {
          type: 'radio',
          name: 'engine',
          value: e.id,
          checked: s.searchEngine === e.id,
          onchange: () => saveSettings({ searchEngine: e.id })
        }),
        e.name
      )
    );

    const homeInput = h('input', {
      type: 'text',
      value: s.homepage || '',
      placeholder: 'psm://newtab',
      onchange: () => saveSettings({ homepage: homeInput.value.trim() || 'psm://newtab' })
    });

    const sleepInput = h('input', {
      type: 'number',
      min: '0',
      max: '1440',
      value: String(s.tabSleepMinutes === undefined || s.tabSleepMinutes === null ? 10 : s.tabSleepMinutes),
      onchange: () => {
        let n = parseInt(sleepInput.value, 10);
        if (!Number.isFinite(n) || n < 0) n = 0;
        if (n > 1440) n = 1440;
        sleepInput.value = String(n);
        saveSettings({ tabSleepMinutes: n });
      }
    });

    const startups = [
      ['newtab', 'NOUVEL ONGLET'],
      ['homepage', "PAGE D'ACCUEIL"],
      ['restore', 'REPRENDRE LA SESSION']
    ];
    const ugliness = [
      ['moche', 'MOCHE'],
      ['tres-moche', 'TRÈS MOCHE'],
      ['atroce', 'ATROCE']
    ];
    const tabLayouts = [
      ['sidebar', 'À GAUCHE (BARRE LATÉRALE)'],
      ['top', 'EN HAUT (HORIZONTAL)']
    ];

    function toggleOpt(name, label, current) {
      return h('div', { class: 'options' },
        h('label', { class: 'opt' },
          h('input', {
            type: 'checkbox',
            checked: !!current,
            onchange: (ev) => saveSettings({ [name]: ev.target.checked })
          }),
          label
        )
      );
    }

    function radios(name, list, current) {
      return h('div', { class: 'options' }, list.map(([value, label]) =>
        h('label', { class: 'opt' },
          h('input', {
            type: 'radio',
            name,
            value,
            checked: current === value,
            onchange: () => saveSettings({ [name]: value })
          }),
          label
        )
      ));
    }

    return h('div', { class: 'wrap' },
      bootBar(),
      h('h2', { class: 'page-title' }, 'PARAMÈTRES'),
      h('div', { class: 'panel' },
        h('h3', null, 'MOTEUR DE RECHERCHE'),
        h('div', { class: 'options' }, engineOptions)
      ),
      h('div', { class: 'panel' },
        h('h3', null, "PAGE D'ACCUEIL"),
        h('div', { class: 'field' }, homeInput)
      ),
      h('div', { class: 'panel' },
        h('h3', null, 'AU DÉMARRAGE'),
        radios('startup', startups, s.startup)
      ),
      h('div', { class: 'panel' },
        h('h3', null, 'ONGLETS'),
        radios('tabLayout', tabLayouts, s.tabLayout)
      ),
      h('div', { class: 'panel' },
        h('h3', null, 'BLOQUEURS'),
        h('div', { class: 'field' },
          h('label', null, 'BLOQUEUR DE PUBS'),
          toggleOpt('adBlock', 'ACTIVÉ', s.adBlock !== false)
        ),
        h('div', { class: 'field' },
          h('label', null, 'BLOQUEUR DE POP-UPS'),
          toggleOpt('popupBlock', 'ACTIVÉ', s.popupBlock !== false)
        ),
        h('div', { class: 'meta' }, 'RECHARGE LES PAGES DÉJÀ OUVERTES POUR APPLIQUER LES BLOQUEURS.')
      ),
      h('div', { class: 'panel' },
        h('h3', null, 'ÉCONOMIE D\'ÉNERGIE'),
        h('div', { class: 'field' },
          h('label', null, 'DÉCHARGER LES ONGLETS INACTIFS APRÈS (MINUTES)'),
          sleepInput
        ),
        h('div', { class: 'meta' }, '0 = DÉSACTIVÉ. UN ONGLET INACTIF EST DÉCHARGÉ POUR ÉCONOMISER LA MÉMOIRE ; IL SE RECHARGE AU CLIC.')
      ),
      h('div', { class: 'panel' },
        h('h3', null, 'LAIDEUR'),
        radios('ugliness', ugliness, s.ugliness)
      )
    );
  }

  function renderBookmarks() {
    const list = data.bookmarks || [];
    const rows = list.map((b) =>
      h('div', { class: 'card' },
        h('div', { class: 'info' },
          h('a', { class: 'title', href: '#', onclick: (ev) => { ev.preventDefault(); openURL(b.url); } }, b.title || hostFor(b.url)),
          h('div', { class: 'url' }, b.url)
        ),
        h('div', { class: 'actions' },
          h('button', { class: 'small', onclick: () => openURL(b.url) }, 'OUVRIR'),
          h('button', {
            class: 'small danger',
            onclick: async () => {
              data = await call('RemoveBookmark', b.url);
              lastJSON = JSON.stringify(data);
              render();
            }
          }, '✕')
        )
      )
    );
    return h('div', { class: 'wrap' },
      bootBar(),
      h('h2', { class: 'page-title' }, 'FAVORIS'),
      rows.length ? h('div', { class: 'list' }, rows) : h('div', { class: 'empty' }, 'AUCUN FAVORI')
    );
  }

  function renderHistory() {
    const list = data.history || [];
    const rows = list.map((e) =>
      h('div', { class: 'card' },
        h('div', { class: 'info' },
          h('a', { class: 'title', href: '#', onclick: (ev) => { ev.preventDefault(); openURL(e.url); } }, e.title || e.url),
          h('div', { class: 'url' }, e.url),
          h('div', { class: 'meta' }, fmtDate(e.visitedAt))
        ),
        h('div', { class: 'actions' },
          h('button', { class: 'small', onclick: () => openURL(e.url) }, 'OUVRIR'),
          h('button', {
            class: 'small danger',
            onclick: async () => {
              data = await call('RemoveHistory', e.id);
              lastJSON = JSON.stringify(data);
              render();
            }
          }, '✕')
        )
      )
    );
    return h('div', { class: 'wrap' },
      bootBar(),
      h('div', { class: 'toolbar-row' },
        h('h2', { class: 'page-title', style: 'margin:0' }, 'HISTORIQUE'),
        h('span', { class: 'spacer' }),
        list.length ? h('button', {
          class: 'small danger',
          onclick: async () => {
            data = await call('ClearHistory');
            lastJSON = JSON.stringify(data);
            render();
          }
        }, 'TOUT EFFACER') : null
      ),
      rows.length ? h('div', { class: 'list' }, rows) : h('div', { class: 'empty' }, 'HISTORIQUE VIDE')
    );
  }

  function renderDownloads() {
    const list = data.downloads || [];
    const rows = list.map((d) => {
      const size = d.receivedBytes > 0 ? fmtBytes(d.receivedBytes) : '';
      return h('div', { class: 'card' },
        h('div', { class: 'info' },
          h('div', { class: 'title' }, d.filename || 'TELECHARGEMENT'),
          h('div', { class: 'url' }, d.url || ''),
          h('div', { class: 'meta' }, [STATE_LABELS[d.state] || d.state || '', size, fmtDate(d.startedAt)].filter(Boolean).join(' — '))
        )
      );
    });
    return h('div', { class: 'wrap' },
      bootBar(),
      h('div', { class: 'toolbar-row' },
        h('h2', { class: 'page-title', style: 'margin:0' }, 'TÉLÉCHARGEMENTS'),
        h('span', { class: 'spacer' }),
        list.length ? h('button', {
          class: 'small danger',
          onclick: async () => {
            data = await call('ClearDownloads');
            lastJSON = JSON.stringify(data);
            render();
          }
        }, 'EFFACER LA LISTE') : null
      ),
      rows.length ? h('div', { class: 'list' }, rows) : h('div', { class: 'empty' }, 'AUCUN TÉLÉCHARGEMENT')
    );
  }

  function renderNotFound() {
    return h('div', { class: 'wrap' },
      bootBar(),
      h('h2', { class: 'page-title' }, 'INTR0UVABLE'),
      h('div', { class: 'empty' }, 'PAGE INCONNUE')
    );
  }

  function render() {
    if (!data) return;
    applyUgliness((data.settings || {}).ugliness);
    lastJSON = JSON.stringify(data);
    let view;
    switch (route) {
      case 'settings': view = renderSettings(); break;
      case 'bookmarks': view = renderBookmarks(); break;
      case 'history': view = renderHistory(); break;
      case 'downloads': view = renderDownloads(); break;
      case 'introuvable': view = renderNotFound(); break;
      default: view = renderNewTab(); break;
    }
    root.replaceChildren(view);
  }

  async function saveSettings(patch) {
    const s = { ...(data.settings || {}), ...patch };
    try {
      const sleepMin = s.tabSleepMinutes === undefined || s.tabSleepMinutes === null ? 10 : s.tabSleepMinutes;
      data = await call('SaveSettings', s.searchEngine, s.homepage, s.startup, s.ugliness, s.tabLayout, s.adBlock !== false, s.popupBlock !== false, sleepMin);
      lastJSON = JSON.stringify(data);
      applyUgliness(data.settings.ugliness);
      flash('ENREGISTRÉ !');
    } catch (e) {
      flash('ERREUR : ' + (e && e.message ? e.message : e));
    }
  }

  async function refresh() {
    if (!data || route === 'settings') return;
    try {
      const res = await call('State');
      const txt = JSON.stringify(res);
      if (txt !== lastJSON) {
        data = res;
        render();
      }
    } catch (_) { /* page gone */ }
  }

  async function init() {
    route = routeFromLocation();
    window.addEventListener('hashchange', () => {
      route = routeFromLocation();
      render();
    });
    try {
      data = await call('State');
    } catch (e) {
      root.replaceChildren(h('div', { class: 'fatal' }, 'ERREUR : ' + (e && e.message ? e.message : e)));
      return;
    }
    applyUgliness((data.settings || {}).ugliness);
    render();
    setInterval(refresh, 1200);
  }

  init();
})();
