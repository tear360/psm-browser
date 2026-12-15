'use strict';

const api = window.psm;

const INTERNAL_TITLES = {
  'psm://newtab': 'Nouvel onglet',
  'psm://settings': 'Paramètres',
  'psm://bookmarks': 'Favoris',
  'psm://history': 'Historique',
  'psm://downloads': 'Téléchargements',
  'psm://introuvable': 'Introuvable'
};

const INTERNAL_ROUTES = new Set(Object.keys(INTERNAL_TITLES));
const PALETTE = ['#ff00c8', '#c8ff00', '#00f0ff', '#fff200', '#ff7a00', '#7a00ff', '#ff002b', '#00e08a'];
const ZOOM_LEVELS = [0.25, 0.33, 0.5, 0.67, 0.75, 0.8, 0.9, 1, 1.1, 1.25, 1.5, 1.75, 2, 2.5, 3, 4, 5];
const ERROR_TEXT = {
  '-105': 'Nom de domaine introuvable',
  '-106': 'Pas de connexion Internet',
  '-102': 'Connexion refusée',
  '-118': 'Délai dépassé',
  '-200': 'Certificat invalide',
  '-312': 'Port interdit',
  '-501': 'Non pris en charge'
};
const APP_TITLE = 'PSM Browser';

const state = {
  windowId: 0,
  isPrimary: false,
  settings: { searchEngine: 'brave', homepage: 'psm://newtab', startup: 'newtab', ugliness: 'atroce' },
  engines: {},
  bookmarks: [],
  history: [],
  downloads: [],
  groups: [],
  tabs: [],
  activeTabId: null,
  closedTabs: [],
  addressDirty: false,
  forceAddressSync: false,
  statusOverride: '',
  statusTimer: null,
  menuOpen: false,
  modal: null,
  find: { open: false, query: '', matches: 0, active: 0 },
  lastEscapeAt: 0
};

const tabbarEl = document.getElementById('tabbar');
const tabstripEl = document.getElementById('tabstrip');
const toolbarEl = document.getElementById('toolbar');
const webviewHost = document.getElementById('webview-host');
const internalEl = document.getElementById('internal');
const backBtn = document.getElementById('back-btn');
const forwardBtn = document.getElementById('forward-btn');
const reloadBtn = document.getElementById('reload-btn');
const homeBtn = document.getElementById('home-btn');
const addressEl = document.getElementById('address');
const goBtn = document.getElementById('go-btn');
const starBtn = document.getElementById('star-btn');
const groupBtn = document.getElementById('group-btn');
const menuBtn = document.getElementById('menu-btn');
const errorOverlay = document.getElementById('error-overlay');
const errorCodeEl = document.getElementById('error-code');
const errorDescEl = document.getElementById('error-desc');
const errorUrlEl = document.getElementById('error-url');
const retryBtn = document.getElementById('retry-btn');
const findbarEl = document.getElementById('findbar');
const findInput = document.getElementById('find-input');
const findCountEl = document.getElementById('find-count');
const findPrevBtn = document.getElementById('find-prev');
const findNextBtn = document.getElementById('find-next');
const findCloseBtn = document.getElementById('find-close');
const statusLeftEl = document.getElementById('status-left');
const statusRightEl = document.getElementById('status-right');
const menuPopEl = document.getElementById('menu-pop');
const modalRoot = document.getElementById('modal-root');

let findDebounce = null;

/* ---------------- HELPERS ---------------- */

function h(tag, attrs = {}, ...children) {
  const node = document.createElement(tag);
  for (const [key, value] of Object.entries(attrs || {})) {
    if (value === null || value === undefined || value === false) continue;
    if (key === 'class') node.className = value;
    else if (key === 'text') node.textContent = value;
    else if (key === 'style' && typeof value === 'object') {
      for (const [prop, val] of Object.entries(value)) {
        if (prop.startsWith('--')) node.style.setProperty(prop, val);
        else node.style[prop] = val;
      }
    } else if (key.startsWith('on') && typeof value === 'function') {
      node.addEventListener(key.slice(2).toLowerCase(), value);
    } else if (value === true) node.setAttribute(key, '');
    else node.setAttribute(key, String(value));
  }
  for (const child of children.flat(Infinity)) {
    if (child === null || child === undefined || child === false) continue;
    node.append(child.nodeType ? child : document.createTextNode(String(child)));
  }
  return node;
}

function uid(prefix) {
  if (window.crypto && typeof window.crypto.randomUUID === 'function') {
    return `${prefix}-${window.crypto.randomUUID()}`;
  }
  return `${prefix}-${Date.now().toString(36)}-${Math.random().toString(36).slice(2)}`;
}

function clampZoom(value) {
  const n = Number(value);
  if (!Number.isFinite(n)) return 1;
  let closest = ZOOM_LEVELS[0];
  let diff = Infinity;
  for (const level of ZOOM_LEVELS) {
    const d = Math.abs(level - n);
    if (d < diff) {
      diff = d;
      closest = level;
    }
  }
  return closest;
}

function safeFavicon(value) {
  if (typeof value !== 'string') return '';
  if (/^(https?:\/\/|data:image\/)/i.test(value)) return value.slice(0, 4096);
  return '';
}

function isInternalUrl(url) {
  return typeof url === 'string' && /^psm:\/\//i.test(url);
}

function isWebUrl(url) {
  return typeof url === 'string' && /^(https?:|about:blank(?:$|[?#]))/i.test(url);
}

function internalTitle(url) {
  return INTERNAL_TITLES[url] || 'Introuvable';
}

function currentEngine() {
  return state.engines[state.settings.searchEngine] || state.engines.brave || { name: 'Brave', url: 'https://search.brave.com/search?q=' };
}

function normalizeInternalUrl(raw) {
  const url = String(raw || '').trim().toLowerCase().replace(/\/+$/, '');
  return INTERNAL_ROUTES.has(url) ? url : 'psm://introuvable';
}

function normalizeStoredUrl(raw) {
  const text = String(raw || '').trim();
  if (isInternalUrl(text)) return normalizeInternalUrl(text);
  if (/^about:blank(?:$|[?#])/i.test(text)) return 'about:blank';
  if (/^https?:\/\//i.test(text)) {
    try {
      return new URL(text).href;
    } catch (_) {
      return 'psm://introuvable';
    }
  }
  return 'psm://introuvable';
}

function looksLikeDomain(text) {
  if (/^[a-z][a-z0-9+.-]*:/i.test(text)) return false;
  const host = text.split(/[/?#]/)[0].replace(/:\d+$/, '');
  if (!host || /[\s@]/.test(host)) return false;
  if (/^(\d{1,3}\.){3}\d{1,3}$/.test(host)) return true;
  return /^[a-zA-Z0-9-]+(\.[a-zA-Z0-9-]+)+$/.test(host) && /\.(?:[a-zA-Z]{2,}|xn--[a-zA-Z0-9-]+)$/.test(host);
}

function parseInput(raw) {
  const text = String(raw || '').trim();
  if (!text) return { kind: 'internal', url: 'psm://newtab' };

  if (isInternalUrl(text)) {
    return { kind: 'internal', url: normalizeInternalUrl(text) };
  }

  if (/^about:blank(?:$|[?#])/i.test(text)) {
    return { kind: 'url', url: 'about:blank' };
  }

  if (/^https?:\/\//i.test(text)) {
    try {
      return { kind: 'url', url: new URL(text).href };
    } catch (_) {
      // Fall through and search it.
    }
  } else if (/^(mailto:|tel:)/i.test(text)) {
    return { kind: 'external', url: text.slice(0, 2048) };
  } else if (!/\s/.test(text)) {
    if (/^(localhost|127\.0\.0\.1|\[::1\])(:\d+)?([/?#].*)?$/i.test(text)) {
      try {
        return { kind: 'url', url: new URL('http://' + text).href };
      } catch (_) {}
    }
    if (/^(\d{1,3}\.){3}\d{1,3}(:\d+)?([/?#].*)?$/.test(text)) {
      try {
        return { kind: 'url', url: new URL('http://' + text).href };
      } catch (_) {}
    }
    if (looksLikeDomain(text)) {
      try {
        return { kind: 'url', url: new URL('https://' + text).href };
      } catch (_) {}
    }
  }

  const engine = currentEngine();
  return { kind: 'url', url: engine.url + encodeURIComponent(text) };
}

function displayUrl(url) {
  if (!url) return '';
  if (url === 'psm://newtab') return '';
  return url;
}

function hostForUrl(url) {
  if (/^about:blank/i.test(url)) return 'about:blank';
  try {
    const parsed = new URL(url);
    return parsed.hostname.replace(/^www\./i, '') || parsed.protocol.replace(':', '');
  } catch (_) {
    return url.slice(0, 60);
  }
}

function stripHash(url) {
  const index = url.indexOf('#');
  return index >= 0 ? url.slice(0, index) : url;
}

function getTab(id) {
  return state.tabs.find((tab) => tab.id === id) || null;
}

function activeTab() {
  return getTab(state.activeTabId);
}

function getGroup(id) {
  return state.groups.find((group) => group.id === id) || null;
}

function isActiveInternal(route) {
  const tab = activeTab();
  return Boolean(tab && tab.internal && tab.url === route);
}

function visualTabsInOrder(includeCollapsed = false) {
  const ungrouped = state.tabs.filter((tab) => !tab.groupId || !getGroup(tab.groupId));
  const out = [...ungrouped];
  for (const group of state.groups) {
    if (group.collapsed && !includeCollapsed) continue;
    for (const tab of state.tabs) {
      if (tab.groupId === group.id) out.push(tab);
    }
  }
  return out;
}

function makeFaviconFallback(text, className) {
  const clean = String(text || '').replace(/^https?:\/\//i, '').replace(/^www\./i, '').trim();
  const letter = clean ? clean.charAt(0).toUpperCase() : '?';
  return h('span', { class: className, 'aria-hidden': 'true' }, letter);
}

function faviconNode(item, imgClass, fallbackClass) {
  const src = safeFavicon(item.favicon);
  if (src) {
    const img = h('img', { class: imgClass, src, alt: '', referrerpolicy: 'no-referrer' });
    img.addEventListener('error', () => {
      img.replaceWith(makeFaviconFallback(item.title || item.url, fallbackClass));
    });
    return img;
  }
  return makeFaviconFallback(item.title || item.url, fallbackClass);
}

function formatBytes(bytes) {
  const n = Math.max(0, Number(bytes) || 0);
  if (n >= 1048576) return `${(n / 1048576).toFixed(1)} Mo`;
  if (n >= 1024) return `${Math.round(n / 1024)} Ko`;
  return `${n} o`;
}

/* ---------------- WEBVIEWS ---------------- */

function createWebviewForTab(tab) {
  const wv = document.createElement('webview');
  wv.className = 'tab-webview';
  wv.setAttribute('allowpopups', '');
  wv.dataset.tabId = tab.id;
  attachWebviewEvents(tab, wv);
  tab.webview = wv;
  webviewHost.appendChild(wv);
  wv.setAttribute('src', tab.url);
}

function destroyWebview(tab) {
  if (!tab.webview) return;
  const wv = tab.webview;
  tab.webview = null;
  try {
    wv.remove();
  } catch (_) {}
}

function applyTabZoom(tab) {
  if (tab.internal) {
    if (tab.id === state.activeTabId) internalEl.style.zoom = String(tab.zoom || 1);
    return;
  }
  if (!tab.webview) return;
  try {
    tab.webview.setZoomFactor(tab.zoom || 1);
  } catch (_) {}
}

function updateNavState(tab) {
  if (!tab.webview) {
    tab.canGoBack = false;
    tab.canGoForward = false;
    return Promise.resolve();
  }
  let webContentsId;
  try {
    webContentsId = tab.webview.getWebContentsId();
  } catch (_) {
    return Promise.resolve();
  }
  return api.webviewNavState(webContentsId).then((nav) => {
    if (!state.tabs.includes(tab) || !tab.webview) return;
    tab.canGoBack = Boolean(nav && nav.canGoBack);
    tab.canGoForward = Boolean(nav && nav.canGoForward);
    if (tab.id === state.activeTabId) updateChrome();
  }).catch(() => {});
}

function attachWebviewEvents(tab, wv) {
  wv.addEventListener('focus', () => {
    if (state.menuOpen) closeMenu();
  });

  wv.addEventListener('dom-ready', () => {
    applyTabZoom(tab);
    updateNavState(tab);
  });

  wv.addEventListener('did-finish-load', () => {
    updateNavState(tab);
  });

  wv.addEventListener('did-start-loading', () => {
    tab.loading = true;
    tab.error = null;
    if (tab.id === state.activeTabId) errorOverlay.hidden = true;
    updateTabUi(tab);
  });

  wv.addEventListener('did-stop-loading', () => {
    tab.loading = false;
    updateNavState(tab);
    if (!tab.error) recordTab(tab);
    updateTabUi(tab);
  });

  wv.addEventListener('did-navigate', (event) => {
    if (!isWebUrl(event.url)) return;
    tab.url = event.url;
    tab.error = null;
    updateNavState(tab);
    recordTab(tab);
    updateTabUi(tab);
  });

  wv.addEventListener('did-navigate-in-page', (event) => {
    if (event.isMainFrame === false) return;
    if (tab.error) return;
    if (!isWebUrl(event.url)) return;
    tab.url = event.url;
    updateNavState(tab);
    recordTab(tab);
    updateTabUi(tab);
  });

  wv.addEventListener('page-title-updated', (event) => {
    if (tab.error) return;
    const title = String(event.title || '').trim();
    if (!title) return;
    tab.title = title.slice(0, 300);
    recordTab(tab);
    updateTabUi(tab);
  });

  wv.addEventListener('page-favicon-updated', (event) => {
    const list = Array.isArray(event.favicons) ? event.favicons : [];
    const found = list.find((url) => /^(https?:\/\/|data:image\/)/i.test(String(url || '')));
    if (found) {
      tab.favicon = String(found).slice(0, 4096);
      updateTabUi(tab);
    }
  });

  wv.addEventListener('did-fail-load', (event) => {
    if (event.isMainFrame === false) return;
    if (event.errorCode === -3) return;
    if (event.validatedURL && isWebUrl(event.validatedURL)) tab.url = event.validatedURL;
    tab.loading = false;
    tab.error = {
      code: event.errorCode,
      desc: event.errorDescription || '',
      url: event.validatedURL || tab.url
    };
    updateNavState(tab);
    updateTabUi(tab);
  });

  wv.addEventListener('found-in-page', (event) => {
    if (!state.find.open || tab.id !== state.activeTabId) return;
    const result = event.result || {};
    state.find.matches = Number(result.matches) || 0;
    state.find.active = Number(result.activeMatchOrdinal) || 0;
    findCountEl.textContent = `${state.find.active}/${state.find.matches}`;
  });

  wv.addEventListener('render-process-gone', () => {
    tab.loading = false;
    tab.error = { code: 'CRASH', desc: 'Processus arrêté', url: tab.url };
    updateTabUi(tab);
  });
}

function recordTab(tab) {
  if (!/^https?:\/\//i.test(tab.url)) return;
  const title = String(tab.title || tab.url).slice(0, 300);
  const lastUrl = tab.lastRecordedUrl;
  if (lastUrl && lastUrl !== tab.url && stripHash(lastUrl) === stripHash(tab.url)) {
    return;
  }
  if (lastUrl === tab.url && tab.lastRecordedTitle === title) return;
  tab.lastRecordedUrl = tab.url;
  tab.lastRecordedTitle = title;
  api.historyVisit({ url: tab.url, title }).then((list) => {
    if (Array.isArray(list)) state.history = list;
  }).catch(() => {});
}

function updateTabUi(tab) {
  if (!state.tabs.includes(tab)) return;
  renderTabs();
  if (tab.id === state.activeTabId) {
    if (tab.internal) {
      syncActiveView();
    } else if (tab.error) {
      errorOverlay.hidden = false;
      renderError(tab);
    } else {
      errorOverlay.hidden = true;
    }
    updateChrome();
  }
  persistSession();
}

function renderError(tab) {
  const error = tab.error || {};
  const numeric = Number(error.code);
  errorCodeEl.textContent = Number.isFinite(numeric) && numeric !== 0
    ? `ERREUR ${Math.abs(numeric)}`
    : 'ERREUR';
  errorDescEl.textContent = ERROR_TEXT[String(error.code)] || error.desc || 'Échec du chargement';
  errorUrlEl.textContent = error.url || tab.url;
}

/* ---------------- TABS ---------------- */

function createTabRecord(url, options = {}) {
  const finalUrl = normalizeStoredUrl(url);
  const internal = isInternalUrl(finalUrl);
  const groupId = options.groupId && getGroup(options.groupId) ? options.groupId : null;
  const title = internal
    ? internalTitle(finalUrl)
    : (typeof options.title === 'string' && options.title.trim() ? options.title.trim().slice(0, 300) : hostForUrl(finalUrl));

  const tab = {
    id: options.id || uid('t'),
    url: finalUrl,
    title,
    favicon: internal ? '' : safeFavicon(options.favicon),
    groupId,
    zoom: clampZoom(options.zoom ?? 1),
    internal,
    loading: !internal,
    error: null,
    webview: null,
    canGoBack: false,
    canGoForward: false,
    lastRecordedUrl: null,
    lastRecordedTitle: null
  };
  state.tabs.push(tab);
  if (!internal) createWebviewForTab(tab);
  return tab;
}

function addTab(url, options = {}) {
  const {
    activate = true,
    focusAddress = false,
    focusPage = false
  } = options;
  const tab = createTabRecord(url, options);
  if (activate) {
    activateTab(tab.id, { focusAddress, focusPage });
  } else {
    renderTabs();
    updateChrome();
    persistSession();
  }
  return tab;
}

function restoreSession(session) {
  const usedIds = new Set();
  state.groups = [];
  for (const raw of Array.isArray(session.groups) ? session.groups : []) {
    if (!raw || typeof raw.id !== 'string' || !raw.id) continue;
    state.groups.push({
      id: raw.id,
      name: String(raw.name || 'Groupe').trim().slice(0, 24) || 'Groupe',
      color: PALETTE.includes(raw.color) ? raw.color : PALETTE[state.groups.length % PALETTE.length],
      collapsed: Boolean(raw.collapsed)
    });
  }
  for (const raw of Array.isArray(session.tabs) ? session.tabs : []) {
    if (!raw || typeof raw !== 'object') continue;
    let id = typeof raw.id === 'string' && raw.id && !usedIds.has(raw.id) ? raw.id : uid('t');
    usedIds.add(id);
    const groupId = state.groups.some((g) => g.id === raw.groupId) ? raw.groupId : null;
    createTabRecord(raw.url, { id, title: raw.title, favicon: raw.favicon, groupId, zoom: raw.zoom });
  }
  if (!state.tabs.length) {
    addTab('psm://newtab', { focusAddress: true });
    return;
  }
  const target = state.tabs.find((tab) => tab.id === session.activeTabId) || state.tabs[0];
  if (target.groupId) {
    const group = getGroup(target.groupId);
    if (group && group.collapsed) group.collapsed = false;
  }
  state.activeTabId = target.id;
  state.forceAddressSync = true;
  syncActiveView();
  renderTabs();
  updateChrome();
  persistSession();
  const active = activeTab();
  if (active && active.url === 'psm://newtab') focusAddress();
}

function activateTab(id, options = {}) {
  const tab = getTab(id);
  if (!tab) return;
  const { focusAddress = false, focusPage = false, force = false } = options;

  if (state.activeTabId === id && !force) {
    if (focusAddress) focusAddressBar();
    else if (focusPage && tab.webview) {
      try { tab.webview.focus(); } catch (_) {}
    }
    return;
  }

  closeFind({ refocus: false });
  state.activeTabId = id;
  state.addressDirty = false;
  state.forceAddressSync = true;

  if (tab.groupId) {
    const group = getGroup(tab.groupId);
    if (group && group.collapsed) group.collapsed = false;
  }

  syncActiveView();
  renderTabs();
  updateChrome();
  persistSession();

  if (focusAddress) focusAddressBar();
  else if (focusPage && !tab.internal && tab.webview && !tab.error) {
    try { tab.webview.focus(); } catch (_) {}
  }
}

function syncActiveView() {
  const tab = activeTab();
  for (const item of state.tabs) {
    if (!item.webview) continue;
    item.webview.classList.toggle('active', Boolean(tab && item === tab && !tab.internal));
  }

  if (tab && tab.internal) {
    internalEl.hidden = false;
    internalEl.style.zoom = String(tab.zoom || 1);
    renderInternal();
  } else {
    internalEl.hidden = true;
  }

  if (tab && !tab.internal && tab.error) {
    errorOverlay.hidden = false;
    renderError(tab);
  } else {
    errorOverlay.hidden = true;
  }
}

function closeTab(id) {
  const tab = getTab(id);
  if (!tab) return;
  const orderBefore = visualTabsInOrder(true);
  const pos = orderBefore.findIndex((item) => item.id === id);
  const wasActive = state.activeTabId === id;

  state.closedTabs.push({
    url: tab.url,
    title: tab.title,
    favicon: tab.favicon,
    groupId: tab.groupId,
    zoom: tab.zoom
  });
  if (state.closedTabs.length > 30) state.closedTabs.shift();

  destroyWebview(tab);
  state.tabs = state.tabs.filter((item) => item.id !== id);

  if (wasActive) {
    state.activeTabId = null;
    const visible = new Set(visualTabsInOrder().map((item) => item.id));
    let next = null;
    for (let i = pos + 1; i < orderBefore.length && !next; i += 1) {
      const cand = getTab(orderBefore[i].id);
      if (cand && visible.has(cand.id)) next = cand;
    }
    for (let i = pos - 1; i >= 0 && !next; i -= 1) {
      const cand = getTab(orderBefore[i].id);
      if (cand && visible.has(cand.id)) next = cand;
    }
    if (!next) {
      const all = visualTabsInOrder(true);
      next = all.find((item) => item.id !== id) || null;
    }
    if (next) {
      if (next.groupId) {
        const group = getGroup(next.groupId);
        if (group && group.collapsed) group.collapsed = false;
      }
      activateTab(next.id, { focusPage: true, force: true });
    } else {
      addTab('psm://newtab', { focusAddress: true });
    }
  } else {
    renderTabs();
    updateChrome();
    persistSession();
  }
}

function reopenClosedTab() {
  const item = state.closedTabs.pop();
  if (!item) return;
  const group = item.groupId ? getGroup(item.groupId) : null;
  addTab(item.url, {
    title: item.title,
    favicon: item.favicon,
    groupId: group ? group.id : null,
    zoom: item.zoom,
    activate: true,
    focusPage: !isInternalUrl(item.url),
    focusAddress: item.url === 'psm://newtab'
  });
}

function cycleTab(direction) {
  const visible = visualTabsInOrder();
  if (visible.length < 2) return;
  const index = visible.findIndex((tab) => tab.id === state.activeTabId);
  const next = visible[(index + direction + visible.length) % visible.length];
  if (next) activateTab(next.id, { focusPage: true });
}

function selectNthTab(n) {
  if (!Number.isFinite(n) || n < 1) return;
  const visible = visualTabsInOrder();
  const target = n === 9 ? visible[visible.length - 1] : visible[n - 1];
  if (target) activateTab(target.id, { focusPage: true });
}

function buildTabElement(tab) {
  const active = tab.id === state.activeTabId;
  const el = document.createElement('div');
  el.className = 'tab' + (active ? ' active' : '') + (tab.groupId ? ' grouped' : '') + (tab.loading ? ' loading' : '');
  el.setAttribute('role', 'tab');
  el.setAttribute('aria-selected', active ? 'true' : 'false');
  el.setAttribute('tabindex', active ? '0' : '-1');
  el.dataset.tabId = tab.id;

  el.append(faviconNode(tab, 'tab-fav', 'tab-fav-fallback'));

  const title = h('span', { class: 'tab-title' }, tab.title || internalTitle(tab.url) || 'Onglet');
  title.title = tab.title || tab.url;
  el.append(title);

  const close = h('button', {
    class: 'tab-close',
    type: 'button',
    title: 'Fermer l’onglet',
    'aria-label': 'Fermer l’onglet'
  }, '×');
  close.addEventListener('click', (event) => {
    event.stopPropagation();
    closeTab(tab.id);
  });
  el.append(close);

  el.addEventListener('click', (event) => {
    if (event.target.closest('.tab-close')) return;
    activateTab(tab.id, { focusPage: true });
  });
  el.addEventListener('auxclick', (event) => {
    if (event.button === 1) {
      event.preventDefault();
      closeTab(tab.id);
    }
  });
  el.addEventListener('keydown', (event) => {
    if (event.target !== el) return;
    if (event.key === 'Enter' || event.key === ' ') {
      event.preventDefault();
      activateTab(tab.id, { focusPage: true });
    }
  });
  return el;
}

function renderTabs() {
  const fragment = document.createDocumentFragment();
  const ungrouped = state.tabs.filter((tab) => !tab.groupId || !getGroup(tab.groupId));
  for (const tab of ungrouped) fragment.append(buildTabElement(tab));

  for (const group of state.groups) {
    const groupEl = h('div', {
      class: 'tab-group' + (group.collapsed ? ' collapsed' : ''),
      style: { '--group-color': group.color }
    });
    const groupTabs = state.tabs.filter((tab) => tab.groupId === group.id);
    const toggle = h('button', {
      class: 'group-toggle',
      type: 'button',
      title: group.name,
      'aria-expanded': group.collapsed ? 'false' : 'true'
    }, `${group.collapsed ? '▸' : '▾'} ${group.name} (${groupTabs.length})`);
    toggle.addEventListener('click', (event) => {
      event.stopPropagation();
      toggleGroup(group.id);
    });
    const edit = h('button', {
      class: 'group-edit',
      type: 'button',
      title: 'Modifier le groupe',
      'aria-label': 'Modifier le groupe'
    }, '✎');
    edit.addEventListener('click', (event) => {
      event.stopPropagation();
      openEditGroupDialog(group.id);
    });
    groupEl.append(h('div', { class: 'group-head' }, toggle, edit));
    if (!group.collapsed) {
      for (const tab of groupTabs) groupEl.append(buildTabElement(tab));
    }
    fragment.append(groupEl);
  }

  const addBtn = h('button', {
    id: 'new-tab-btn',
    type: 'button',
    title: 'Nouvel onglet (Ctrl+T)',
    'aria-label': 'Nouvel onglet'
  }, '+');
  addBtn.addEventListener('click', () => runAction('new-tab'));
  fragment.append(addBtn);

  tabstripEl.replaceChildren(fragment);
}

/* ---------------- GROUP MANAGEMENT ---------------- */

function createGroup(name, color) {
  const fallbackName = `Groupe ${state.groups.length + 1}`;
  const group = {
    id: uid('g'),
    name: (String(name || '').trim() || fallbackName).slice(0, 24),
    color: PALETTE.includes(color) ? color : PALETTE[state.groups.length % PALETTE.length],
    collapsed: false
  };
  state.groups.push(group);
  return group;
}

function assignTabToGroup(tabId, groupId) {
  const tab = getTab(tabId);
  if (!tab) return;
  const group = groupId ? getGroup(groupId) : null;
  tab.groupId = group ? group.id : null;
  if (group && group.collapsed) group.collapsed = false;
  renderTabs();
  persistSession();
}

function toggleGroup(groupId) {
  const group = getGroup(groupId);
  if (!group) return;
  if (!group.collapsed) {
    group.collapsed = true;
    const active = activeTab();
    if (active && active.groupId === group.id) {
      const visibleIds = new Set(visualTabsInOrder().map((tab) => tab.id));
      const all = visualTabsInOrder(true);
      const pos = all.findIndex((tab) => tab.id === active.id);
      let next = null;
      for (let i = pos + 1; i < all.length && !next; i += 1) {
        if (visibleIds.has(all[i].id)) next = all[i];
      }
      for (let i = pos - 1; i >= 0 && !next; i -= 1) {
        if (visibleIds.has(all[i].id)) next = all[i];
      }
      if (next) {
        activateTab(next.id, { focusPage: true });
      } else {
        group.collapsed = false;
      }
    }
  } else {
    group.collapsed = false;
  }
  renderTabs();
  persistSession();
}

function deleteGroup(groupId) {
  for (const tab of state.tabs) {
    if (tab.groupId === groupId) tab.groupId = null;
  }
  state.groups = state.groups.filter((group) => group.id !== groupId);
  renderTabs();
  persistSession();
}

function openAssignDialog(tabId) {
  const tab = getTab(tabId);
  if (!tab) return;
  closeMenu();
  state.modal = {
    type: 'assign',
    tabId,
    color: PALETTE[(state.groups.length + 3) % PALETTE.length]
  };
  renderModal();
}

function openEditGroupDialog(groupId) {
  const group = getGroup(groupId);
  if (!group) return;
  closeMenu();
  state.modal = { type: 'edit-group', groupId, color: group.color };
  renderModal();
}

function closeModal() {
  state.modal = null;
  modalRoot.replaceChildren();
}

function buildSwatches(selectedColor) {
  const swatches = h('div', { class: 'swatches' });
  for (const color of PALETTE) {
    const btn = h('button', {
      type: 'button',
      class: 'swatch-btn' + (color === selectedColor ? ' selected' : ''),
      title: color,
      'aria-label': 'Couleur ' + color
    });
    btn.style.background = color;
    btn.dataset.color = color;
    btn.addEventListener('click', () => {
      if (!state.modal) return;
      state.modal.color = color;
      for (const child of swatches.children) {
        child.classList.toggle('selected', child.dataset.color === color);
      }
    });
    swatches.append(btn);
  }
  return swatches;
}

function renderModal() {
  modalRoot.replaceChildren();
  if (!state.modal) return;

  const backdrop = h('div', { class: 'modal-backdrop' });
  backdrop.addEventListener('pointerdown', (event) => {
    if (event.target === backdrop) closeModal();
  });
  const modal = h('div', { class: 'modal', role: 'dialog', 'aria-modal': 'true' });
  backdrop.append(modal);
  modalRoot.append(backdrop);

  if (state.modal.type === 'assign') {
    const tab = getTab(state.modal.tabId);
    if (!tab) {
      closeModal();
      return;
    }
    modal.append(h('h2', {}, 'GROUPE'));

    if (state.groups.length) {
      const list = h('div', { class: 'group-pick-list' });
      for (const group of state.groups) {
        const count = state.tabs.filter((item) => item.groupId === group.id).length;
        const isCurrent = tab.groupId === group.id;
        const pick = h('button', {
          type: 'button',
          class: 'group-pick' + (isCurrent ? ' current' : ''),
          title: group.name,
          style: { '--group-color': group.color }
        },
        h('span', { class: 'swatch' }),
        h('span', { class: 'pick-name' }, group.name),
        h('span', { class: 'pick-count' }, isCurrent ? '✓' : String(count)));
        pick.addEventListener('click', () => {
          assignTabToGroup(tab.id, group.id);
          closeModal();
        });
        const edit = h('button', {
          type: 'button',
          class: 'group-pick-edit',
          title: 'Modifier le groupe',
          'aria-label': 'Modifier le groupe'
        }, '✎');
        edit.addEventListener('click', () => openEditGroupDialog(group.id));
        list.append(h('div', { class: 'group-pick-row' }, pick, edit));
      }
      modal.append(list);
    }

    if (tab.groupId) {
      const remove = h('button', { type: 'button', class: 'danger-btn' }, 'RETIRER DU GROUPE');
      remove.addEventListener('click', () => {
        assignTabToGroup(tab.id, null);
        closeModal();
      });
      modal.append(remove);
    }

    modal.append(h('div', { class: 'modal-divider' }));
    modal.append(h('label', { for: 'new-group-name' }, 'NOUVEAU GROUPE'));

    const nameInput = h('input', {
      id: 'new-group-name',
      type: 'text',
      maxlength: '24',
      placeholder: `Groupe ${state.groups.length + 1}`,
      autocomplete: 'off'
    });
    const form = h('form', {
      onsubmit: (event) => {
        event.preventDefault();
        const group = createGroup(nameInput.value, state.modal ? state.modal.color : PALETTE[0]);
        assignTabToGroup(tab.id, group.id);
        closeModal();
      }
    },
    nameInput,
    buildSwatches(state.modal.color),
    h('div', { class: 'modal-actions' },
      h('button', { type: 'submit', class: 'big-btn' }, 'CRÉER'),
      h('button', { type: 'button', class: 'danger-btn', onclick: closeModal }, 'FERMER')
    ));
    modal.append(form);
    setTimeout(() => nameInput.focus(), 0);
    return;
  }

  if (state.modal.type === 'edit-group') {
    const group = getGroup(state.modal.groupId);
    if (!group) {
      closeModal();
      return;
    }
    modal.append(h('h2', {}, 'MODIFIER'));
    const nameInput = h('input', {
      id: 'edit-group-name',
      type: 'text',
      maxlength: '24',
      value: group.name,
      autocomplete: 'off'
    });
    const form = h('form', {
      onsubmit: (event) => {
        event.preventDefault();
        const newName = nameInput.value.trim().slice(0, 24);
        if (newName) group.name = newName;
        group.color = state.modal ? state.modal.color : group.color;
        renderTabs();
        persistSession();
        closeModal();
      }
    },
    h('label', { for: 'edit-group-name' }, 'NOM'),
    nameInput,
    h('label', {}, 'COULEUR'),
    buildSwatches(state.modal.color),
    h('div', { class: 'modal-actions' },
      h('button', { type: 'submit', class: 'big-btn' }, 'SAUVER'),
      h('button', {
        type: 'button',
        class: 'danger-btn',
        onclick: () => {
          deleteGroup(group.id);
          closeModal();
        }
      }, 'SUPPRIMER'),
      h('button', { type: 'button', class: 'danger-btn', onclick: closeModal }, 'ANNULER')
    ));
    modal.append(form);
    setTimeout(() => {
      nameInput.focus();
      nameInput.select();
    }, 0);
  }
}

/* ---------------- NAVIGATION ---------------- */

function focusAddressBar() {
  closeMenu();
  addressEl.focus();
  addressEl.select();
}

function syncAddress(force) {
  const tab = activeTab();
  if (!tab) return;
  addressEl.placeholder = `Rechercher avec ${currentEngine().name}`;
  if (force) state.addressDirty = false;
  if (force || (!state.addressDirty && document.activeElement !== addressEl)) {
    addressEl.value = displayUrl(tab.url);
    state.addressDirty = false;
  }
}

function updateChrome() {
  const tab = activeTab();
  if (!tab) return;

  const hasWeb = !tab.internal && Boolean(tab.webview);
  backBtn.disabled = !(hasWeb && tab.canGoBack);
  forwardBtn.disabled = !(hasWeb && tab.canGoForward);
  reloadBtn.textContent = tab.loading ? '✕' : '⟳';
  reloadBtn.title = tab.loading ? 'Arrêter' : 'Recharger';
  reloadBtn.setAttribute('aria-label', reloadBtn.title);
  reloadBtn.disabled = tab.internal ? false : !tab.webview;

  const force = state.forceAddressSync;
  state.forceAddressSync = false;
  syncAddress(force);

  const canBookmark = !tab.internal && /^https?:\/\//i.test(tab.url);
  starBtn.disabled = !canBookmark;
  const marked = canBookmark && state.bookmarks.some((bookmark) => bookmark.url === tab.url);
  starBtn.classList.toggle('on', marked);
  starBtn.textContent = marked ? '★' : '☆';
  starBtn.title = marked ? 'Retirer des favoris' : 'Ajouter aux favoris';
  starBtn.setAttribute('aria-label', starBtn.title);

  syncStatus();
  updateWindowTitle();
}

function updateWindowTitle() {
  const tab = activeTab();
  let pageTitle = APP_TITLE;
  if (tab) {
    if (tab.internal) {
      pageTitle = tab.url === 'psm://newtab' ? APP_TITLE : internalTitle(tab.url);
    } else {
      pageTitle = tab.title || hostForUrl(tab.url) || APP_TITLE;
    }
  }
  document.title = pageTitle === APP_TITLE ? APP_TITLE : `${pageTitle} - ${APP_TITLE}`;
}

function syncStatus() {
  const tab = activeTab();
  const zoom = tab ? Math.round((tab.zoom || 1) * 100) : 100;
  statusRightEl.textContent = `${zoom} % · ${currentEngine().name}`;

  let text = 'PRÊT';
  let busy = false;
  if (state.statusOverride) {
    text = state.statusOverride;
  } else if (tab && tab.loading) {
    text = 'CHARGEMENT...';
    busy = true;
  } else if (tab && tab.error) {
    text = 'ERREUR';
  }
  statusLeftEl.textContent = text;
  statusLeftEl.classList.toggle('busy', busy && !state.statusOverride);
}

function flashStatus(text, duration = 1600) {
  state.statusOverride = text;
  if (state.statusTimer) clearTimeout(state.statusTimer);
  syncStatus();
  state.statusTimer = setTimeout(() => {
    state.statusTimer = null;
    state.statusOverride = '';
    syncStatus();
  }, duration);
}

function navigateFromInput(raw) {
  const parsed = parseInput(raw);
  if (parsed.kind === 'external') {
    api.openExternal(parsed.url).catch(() => {});
    return;
  }
  const tab = activeTab();
  if (!tab) {
    addTab(parsed.url, { focusPage: parsed.kind === 'url' });
    return;
  }
  navigateTab(tab, parsed);
}

function navigateTab(tab, parsed) {
  if (!tab || !parsed) return;
  closeMenu();

  if (parsed.kind === 'external') {
    api.openExternal(parsed.url).catch(() => {});
    return;
  }

  state.addressDirty = false;
  try { addressEl.blur(); } catch (_) {}

  if (parsed.kind === 'internal') {
    const url = parsed.url;
    destroyWebview(tab);
    tab.internal = true;
    tab.url = url;
    tab.title = internalTitle(url);
    tab.favicon = '';
    tab.error = null;
    tab.loading = false;
    tab.canGoBack = false;
    tab.canGoForward = false;
    tab.lastRecordedUrl = null;
    tab.lastRecordedTitle = null;
    closeFind({ refocus: false });
    if (tab.id === state.activeTabId) {
      syncActiveView();
      renderTabs();
      updateChrome();
      persistSession();
      internalEl.scrollTop = 0;
    } else {
      activateTab(tab.id, { force: true });
    }
    return;
  }

  const url = normalizeStoredUrl(parsed.url);
  closeFind({ refocus: false });

  if (tab.internal || !tab.webview) {
    tab.internal = false;
    tab.error = null;
    tab.url = url;
    tab.title = hostForUrl(url);
    tab.favicon = '';
    tab.loading = true;
    tab.canGoBack = false;
    tab.canGoForward = false;
    tab.lastRecordedUrl = null;
    tab.lastRecordedTitle = null;
    if (tab.webview) {
      tab.webview.setAttribute('src', url);
    } else {
      createWebviewForTab(tab);
    }
    if (tab.id === state.activeTabId) {
      syncActiveView();
      renderTabs();
      updateChrome();
    } else {
      activateTab(tab.id);
    }
    persistSession();
    return;
  }

  if (url !== tab.url) {
    tab.title = hostForUrl(url);
    tab.favicon = '';
    tab.lastRecordedUrl = null;
    tab.lastRecordedTitle = null;
  }
  tab.url = url;
  tab.error = null;
  tab.loading = true;
  if (tab.id === state.activeTabId) errorOverlay.hidden = true;

  try {
    const result = tab.webview.loadURL(url);
    if (result && typeof result.catch === 'function') result.catch(() => {});
  } catch (_) {}

  if (tab.id === state.activeTabId) {
    syncActiveView();
    renderTabs();
    updateChrome();
  } else {
    renderTabs();
  }
  persistSession();
}

function openInternal(url) {
  closeMenu();
  const normalized = normalizeInternalUrl(url);
  const existing = state.tabs.find((tab) => tab.url === normalized && tab.internal);
  if (existing) {
    activateTab(existing.id, { force: true });
    return;
  }
  addTab(normalized, { activate: true });
}

function goHome() {
  const raw = (state.settings.homepage || '').trim() || 'psm://newtab';
  navigateFromInput(raw);
}

function goBack() {
  const tab = activeTab();
  if (!tab || tab.internal || !tab.webview) return;
  closeMenu();
  try {
    api.webviewNavigate(tab.webview.getWebContentsId(), 'back').catch(() => {});
  } catch (_) {}
}

function goForward() {
  const tab = activeTab();
  if (!tab || tab.internal || !tab.webview) return;
  closeMenu();
  try {
    api.webviewNavigate(tab.webview.getWebContentsId(), 'forward').catch(() => {});
  } catch (_) {}
}

function reloadActive(hard) {
  const tab = activeTab();
  if (!tab) return;
  if (tab.internal) {
    renderInternal();
    return;
  }
  if (!tab.webview) return;
  tab.error = null;
  tab.loading = true;
  errorOverlay.hidden = true;
  try {
    if (hard && typeof tab.webview.reloadIgnoringCache === 'function') tab.webview.reloadIgnoringCache();
    else tab.webview.reload();
  } catch (_) {}
  syncActiveView();
  renderTabs();
  updateChrome();
}

function stopLoading() {
  const tab = activeTab();
  if (!tab || tab.internal || !tab.webview || !tab.loading) return;
  try { tab.webview.stop(); } catch (_) {}
}

function retryActive() {
  const tab = activeTab();
  if (!tab || tab.internal) return;
  tab.error = null;
  tab.loading = true;
  errorOverlay.hidden = true;
  if (!tab.webview) {
    createWebviewForTab(tab);
  } else {
    try {
      const result = tab.webview.loadURL(tab.url);
      if (result && typeof result.catch === 'function') result.catch(() => {});
    } catch (_) {}
  }
  syncActiveView();
  renderTabs();
  updateChrome();
}

function zoomActive(direction) {
  const tab = activeTab();
  if (!tab) return;
  if (direction > 0) {
    const next = ZOOM_LEVELS.find((level) => level > tab.zoom + 0.001);
    if (next) tab.zoom = next;
  } else if (direction < 0) {
    const prev = [...ZOOM_LEVELS].reverse().find((level) => level < tab.zoom - 0.001);
    if (prev) tab.zoom = prev;
  } else {
    tab.zoom = 1;
  }
  applyTabZoom(tab);
  updateChrome();
  flashStatus(`${Math.round(tab.zoom * 100)} %`, 900);
  persistSession();
}

async function toggleBookmarkActive() {
  const tab = activeTab();
  if (!tab || tab.internal || !/^https?:\/\//i.test(tab.url)) return;
  const wasMarked = state.bookmarks.some((bookmark) => bookmark.url === tab.url);
  try {
    const list = await api.toggleBookmark({
      url: tab.url,
      title: tab.title || hostForUrl(tab.url),
      favicon: tab.favicon
    });
    if (Array.isArray(list)) state.bookmarks = list;
    updateChrome();
    flashStatus(wasMarked ? 'Favori retiré' : 'Favori ajouté');
  } catch (_) {}
}

function toggleDevTools() {
  const tab = activeTab();
  if (!tab) return;
  if (tab.internal) {
    api.hostDevTools().catch(() => {});
    return;
  }
  const wv = tab.webview;
  if (!wv) return;
  try {
    if (wv.isDevToolsOpened()) wv.closeDevTools();
    else wv.openDevTools();
  } catch (_) {}
}

function printActive() {
  const tab = activeTab();
  if (!tab) return;
  if (tab.internal) {
    try { window.print(); } catch (_) {}
  } else if (tab.webview) {
    try { tab.webview.print(); } catch (_) {}
  }
}

/* ---------------- FIND ---------------- */

function openFind() {
  const tab = activeTab();
  if (!tab) return;
  closeMenu();
  state.find.open = true;
  findbarEl.hidden = false;
  findInput.value = state.find.query || '';
  findInput.focus();
  findInput.select();
  if (findInput.value) runFind(false);
}

function closeFind(options = {}) {
  const { refocus = true } = options;
  const tab = activeTab();
  if (tab && !tab.internal && tab.webview) {
    try { tab.webview.stopFindInPage('clearSelection'); } catch (_) {}
  }
  if (!state.find.open && findbarEl.hidden) return;
  state.find.open = false;
  state.find.matches = 0;
  state.find.active = 0;
  findbarEl.hidden = true;
  if (refocus && tab && !tab.internal && tab.webview) {
    try { tab.webview.focus(); } catch (_) {}
  }
}

function runFind(findNext) {
  const tab = activeTab();
  const query = findInput.value;
  state.find.query = query;
  state.find.matches = 0;
  state.find.active = 0;

  if (!tab || !query) {
    findCountEl.textContent = '0/0';
    if (tab && !tab.internal && tab.webview) {
      try { tab.webview.stopFindInPage('clearSelection'); } catch (_) {}
    }
    return;
  }

  if (!tab.internal && tab.webview) {
    findCountEl.textContent = '…';
    try {
      tab.webview.findInPage(query, { forward: true, findNext: Boolean(findNext) });
    } catch (_) {
      findCountEl.textContent = '0/0';
    }
  } else {
    let found = false;
    try {
      found = window.find(query, false, false, true, false, true, false);
    } catch (_) {}
    state.find.matches = found ? 1 : 0;
    state.find.active = found ? 1 : 0;
    findCountEl.textContent = found ? '1/1' : '0/0';
  }
}

function findStep(direction) {
  if (!state.find.open) {
    openFind();
    return;
  }
  const tab = activeTab();
  const query = findInput.value;
  if (!tab || !query) return;
  if (!tab.internal && tab.webview) {
    try {
      tab.webview.findInPage(query, { forward: direction > 0, findNext: true });
    } catch (_) {}
  } else {
    let found = false;
    try {
      found = window.find(query, false, direction < 0, true, false, true, false);
    } catch (_) {}
    state.find.matches = found ? 1 : 0;
    state.find.active = found ? 1 : 0;
    findCountEl.textContent = found ? '1/1' : '0/0';
  }
}

/* ---------------- MENU ---------------- */

const MENU_ITEMS = [
  { label: 'Nouvel onglet', shortcut: 'Ctrl+T', action: 'new-tab' },
  { label: 'Nouvelle fenêtre', shortcut: 'Ctrl+N', action: 'new-window' },
  { separator: true },
  { label: 'Grouper l’onglet', action: 'open-groups' },
  { label: 'Favoris', shortcut: 'Ctrl+Maj+O', action: 'open-bookmarks' },
  { label: 'Historique', shortcut: 'Ctrl+H', action: 'open-history' },
  { label: 'Téléchargements', shortcut: 'Ctrl+J', action: 'open-downloads' },
  { label: 'Paramètres', shortcut: 'Ctrl+,', action: 'open-settings' },
  { separator: true },
  { label: 'Zoom −', shortcut: 'Ctrl+-', action: 'zoom-out' },
  { label: 'Zoom +', shortcut: 'Ctrl+=', action: 'zoom-in' },
  { label: 'Zoom 100 %', shortcut: 'Ctrl+0', action: 'zoom-reset' },
  { separator: true },
  { label: 'Imprimer', shortcut: 'Ctrl+P', action: 'print' },
  { label: 'Outils de développement', shortcut: 'F12', action: 'devtools' },
  { label: 'Plein écran', shortcut: 'F11', action: 'fullscreen' }
];

function renderMenu() {
  const fragment = document.createDocumentFragment();
  for (const item of MENU_ITEMS) {
    if (item.separator) {
      fragment.append(h('div', { class: 'sep' }));
      continue;
    }
    const btn = h('button', { type: 'button' },
      h('span', {}, item.label),
      item.shortcut ? h('span', { class: 'shortcut' }, item.shortcut) : null
    );
    btn.addEventListener('click', () => {
      closeMenu();
      runAction(item.action);
    });
    fragment.append(btn);
  }
  menuPopEl.replaceChildren(fragment);
}

function positionMenu() {
  const rect = toolbarEl.getBoundingClientRect();
  const top = Math.round(rect.bottom) + 2;
  menuPopEl.style.top = `${top}px`;
  menuPopEl.style.right = '8px';
  menuPopEl.style.left = 'auto';
  menuPopEl.style.maxHeight = `${Math.max(120, window.innerHeight - top - 10)}px`;
}

function openMenu() {
  state.menuOpen = true;
  renderMenu();
  menuPopEl.hidden = false;
  positionMenu();
  menuBtn.setAttribute('aria-expanded', 'true');
}

function closeMenu() {
  if (!state.menuOpen) return;
  state.menuOpen = false;
  menuPopEl.hidden = true;
  menuBtn.setAttribute('aria-expanded', 'false');
}

function toggleMenu() {
  if (state.menuOpen) closeMenu();
  else openMenu();
}

/* ---------------- ACTIONS ---------------- */

function runAction(action, arg) {
  if (state.modal && action !== 'escape') return;

  switch (action) {
    case 'new-tab':
      closeMenu();
      addTab('psm://newtab', { focusAddress: true });
      break;
    case 'new-window':
      closeMenu();
      api.newWindow().catch(() => {});
      break;
    case 'close-tab':
      closeTab(state.activeTabId);
      break;
    case 'reopen-tab':
      reopenClosedTab();
      break;
    case 'next-tab':
      cycleTab(1);
      break;
    case 'prev-tab':
      cycleTab(-1);
      break;
    case 'select-tab':
      selectNthTab(Number(arg));
      break;
    case 'focus-address':
      focusAddressBar();
      break;
    case 'back':
      goBack();
      break;
    case 'forward':
      goForward();
      break;
    case 'reload':
      reloadActive(false);
      break;
    case 'hard-reload':
      reloadActive(true);
      break;
    case 'home':
      goHome();
      break;
    case 'escape':
      handleEscape();
      break;
    case 'find':
      openFind();
      break;
    case 'find-next':
      findStep(1);
      break;
    case 'find-prev':
      findStep(-1);
      break;
    case 'bookmark':
      toggleBookmarkActive();
      break;
    case 'open-bookmarks':
      openInternal('psm://bookmarks');
      break;
    case 'open-history':
      openInternal('psm://history');
      break;
    case 'open-downloads':
      openInternal('psm://downloads');
      break;
    case 'open-settings':
      openInternal('psm://settings');
      break;
    case 'open-groups': {
      const tab = activeTab();
      if (tab) openAssignDialog(tab.id);
      break;
    }
    case 'zoom-in':
      zoomActive(1);
      break;
    case 'zoom-out':
      zoomActive(-1);
      break;
    case 'zoom-reset':
      zoomActive(0);
      break;
    case 'devtools':
      toggleDevTools();
      break;
    case 'print':
      printActive();
      break;
    case 'fullscreen':
      api.toggleFullscreen().catch(() => {});
      break;
    default:
      break;
  }
}

function handleEscape() {
  const now = Date.now();
  if (now - state.lastEscapeAt < 90) return;
  state.lastEscapeAt = now;

  if (state.modal) {
    closeModal();
    return;
  }
  if (state.menuOpen) {
    closeMenu();
    return;
  }
  if (state.find.open) {
    closeFind();
    return;
  }
  if (document.activeElement === addressEl) {
    state.addressDirty = false;
    syncAddress(true);
    addressEl.blur();
    return;
  }
  const tab = activeTab();
  if (tab && !tab.internal && tab.loading) stopLoading();
}

/* ---------------- INTERNAL PAGES ---------------- */

function applyUgliness() {
  document.body.classList.remove('ugly-1', 'ugly-2', 'ugly-3');
  const level = state.settings.ugliness;
  document.body.classList.add(level === 'moche' ? 'ugly-1' : level === 'tres-moche' ? 'ugly-2' : 'ugly-3');
  document.body.dataset.ugliness = level || 'atroce';
}

function openRowUrl(url) {
  if (!/^https?:\/\//i.test(url)) return;
  const tab = activeTab();
  if (!tab) {
    addTab(url, { focusPage: true });
    return;
  }
  navigateTab(tab, { kind: 'url', url });
}

function renderInternal() {
  const tab = activeTab();
  if (!tab || !tab.internal) return;
  internalEl.replaceChildren();

  switch (tab.url) {
    case 'psm://newtab':
      renderNewTabPage();
      break;
    case 'psm://settings':
      renderSettingsPage();
      break;
    case 'psm://bookmarks':
      renderBookmarksPage();
      break;
    case 'psm://history':
      renderHistoryPage();
      break;
    case 'psm://downloads':
      renderDownloadsPage();
      break;
    default:
      renderNotFoundPage();
      break;
  }
}

function renderNewTabPage() {
  const engine = currentEngine();
  const input = h('input', {
    class: 'nt-input',
    type: 'text',
    placeholder: `Rechercher avec ${engine.name}`,
    autocomplete: 'off',
    spellcheck: 'false',
    'aria-label': 'Rechercher ou entrer une adresse'
  });
  const form = h('form', {
    class: 'nt-form',
    onsubmit: (event) => {
      event.preventDefault();
      const value = input.value.trim();
      if (value) navigateFromInput(value);
      else focusAddressBar();
    }
  },
  input,
  h('button', { class: 'nt-go', type: 'submit' }, 'CHERCHE !!!'));

  const wrap = h('div', { class: 'nt' },
    h('div', { class: 'nt-logo', 'aria-hidden': 'true' }, 'PSM'),
    form
  );

  if (state.bookmarks.length) {
    const chips = h('div', { class: 'nt-chips' });
    for (const bookmark of state.bookmarks.slice(0, 12)) {
      chips.append(h('button', {
        class: 'nt-chip',
        type: 'button',
        title: bookmark.url,
        onclick: () => openRowUrl(bookmark.url)
      }, bookmark.title || hostForUrl(bookmark.url)));
    }
    wrap.append(chips);
  }

  internalEl.append(wrap);
}

function renderSettingsPage() {
  const settings = state.settings;

  const engineSelect = h('select', { id: 'set-engine' });
  for (const [key, engine] of Object.entries(state.engines)) {
    const option = h('option', { value: key }, engine.name);
    if (key === settings.searchEngine) option.selected = true;
    engineSelect.append(option);
  }

  const homeInput = h('input', {
    id: 'set-home',
    type: 'text',
    value: settings.homepage || 'psm://newtab',
    placeholder: 'psm://newtab',
    autocomplete: 'off',
    spellcheck: 'false'
  });

  const startupSelect = h('select', { id: 'set-start' },
    h('option', { value: 'newtab' }, 'Nouvel onglet'),
    h('option', { value: 'homepage' }, "Page d'accueil"),
    h('option', { value: 'restore' }, 'Restaurer la session')
  );
  startupSelect.value = settings.startup;

  const uglySelect = h('select', { id: 'set-ugly' },
    h('option', { value: 'moche' }, 'Moche'),
    h('option', { value: 'tres-moche' }, 'Très moche'),
    h('option', { value: 'atroce' }, 'Atroce')
  );
  uglySelect.value = settings.ugliness;

  const form = h('form', {
    class: 'set-form',
    onsubmit: async (event) => {
      event.preventDefault();
      try {
        const saved = await api.saveSettings({
          searchEngine: engineSelect.value,
          homepage: homeInput.value.trim() || 'psm://newtab',
          startup: startupSelect.value,
          ugliness: uglySelect.value
        });
        if (saved) state.settings = saved;
        applyUgliness();
        updateChrome();
        flashStatus('OK');
      } catch (_) {
        flashStatus('ERREUR');
      }
    }
  },
  h('div', { class: 'set-row' }, h('label', { for: 'set-engine' }, 'Moteur'), engineSelect),
  h('div', { class: 'set-row' }, h('label', { for: 'set-home' }, "Page d'accueil"), homeInput),
  h('div', { class: 'set-row' }, h('label', { for: 'set-start' }, 'Au démarrage'), startupSelect),
  h('div', { class: 'set-row' }, h('label', { for: 'set-ugly' }, 'Laideur'), uglySelect),
  h('div', { class: 'set-actions' }, h('button', { class: 'big-btn', type: 'submit' }, 'SAUVER')));

  const historyBtn = h('button', {
    class: 'danger-btn',
    type: 'button',
    onclick: async () => {
      if (!window.confirm("Effacer l'historique ?")) return;
      try {
        const list = await api.clearHistory();
        if (Array.isArray(list)) state.history = list;
        flashStatus('Historique effacé');
      } catch (_) {}
    }
  }, "EFFACER L'HISTORIQUE");

  const storageBtn = h('button', {
    class: 'danger-btn',
    type: 'button',
    onclick: async () => {
      if (!window.confirm('Effacer les cookies et le cache ?')) return;
      try {
        await api.clearStorage();
        flashStatus('Cookies et cache effacés');
      } catch (_) {}
    }
  }, 'EFFACER COOKIES + CACHE');

  const page = h('section', { class: 'internal-page' },
    h('h1', { class: 'big-title' }, 'PARAMÈTRES'),
    form,
    h('div', { class: 'set-section' },
      h('h2', { class: 'section-title' }, 'DONNÉES'),
      h('div', { class: 'set-section-buttons' }, historyBtn, storageBtn)
    )
  );
  internalEl.append(page);
}

function renderBookmarksPage() {
  const rows = h('div', { class: 'rows' });

  for (const bookmark of state.bookmarks) {
    const titleBtn = h('button', {
      class: 'row-title',
      type: 'button',
      title: bookmark.url,
      onclick: () => openRowUrl(bookmark.url)
    }, bookmark.title || hostForUrl(bookmark.url));

    const removeBtn = h('button', {
      class: 'mini-btn',
      type: 'button',
      onclick: async () => {
        try {
          const list = await api.removeBookmark(bookmark.id);
          if (Array.isArray(list)) state.bookmarks = list;
          renderInternal();
          updateChrome();
        } catch (_) {}
      }
    }, 'SUPPRIMER');

    rows.append(h('div', { class: 'row' },
      faviconNode(bookmark, 'row-fav', 'row-fav-fallback'),
      h('div', { class: 'row-main' }, titleBtn, h('div', { class: 'row-url' }, bookmark.url)),
      h('div', { class: 'row-btns' }, removeBtn)
    ));
  }

  const clearBtn = h('button', {
    class: 'danger-btn',
    type: 'button',
    onclick: async () => {
      if (!state.bookmarks.length) return;
      if (!window.confirm('Tout supprimer ?')) return;
      try {
        const list = await api.clearBookmarks();
        if (Array.isArray(list)) state.bookmarks = list;
        renderInternal();
        updateChrome();
      } catch (_) {}
    }
  }, 'TOUT SUPPRIMER');

  const page = h('section', { class: 'internal-page' },
    h('h1', { class: 'big-title' }, 'FAVORIS'),
    h('div', { class: 'list-bar' }, clearBtn),
    state.bookmarks.length ? rows : h('p', { class: 'empty' }, 'Aucun favori')
  );
  internalEl.append(page);
}

function renderHistoryPage() {
  const rows = h('div', { class: 'rows' });
  const dateFormatter = new Intl.DateTimeFormat('fr-FR', { dateStyle: 'short', timeStyle: 'medium' });

  for (const entry of state.history.slice(0, 500)) {
    let dateText = '';
    try { dateText = dateFormatter.format(new Date(entry.visitedAt)); } catch (_) { dateText = ''; }

    const titleBtn = h('button', {
      class: 'row-title',
      type: 'button',
      title: entry.url,
      onclick: () => openRowUrl(entry.url)
    }, entry.title || hostForUrl(entry.url));

    const removeBtn = h('button', {
      class: 'mini-btn',
      type: 'button',
      onclick: async () => {
        try {
          const list = await api.removeHistory(entry.id);
          if (Array.isArray(list)) state.history = list;
          renderInternal();
        } catch (_) {}
      }
    }, '✕');

    rows.append(h('div', { class: 'row' },
      h('div', { class: 'row-main' },
        titleBtn,
        h('div', { class: 'row-url' }, entry.url)
      ),
      h('span', { class: 'row-date' }, dateText),
      h('div', { class: 'row-btns' }, removeBtn)
    ));
  }

  const clearBtn = h('button', {
    class: 'danger-btn',
    type: 'button',
    onclick: async () => {
      if (!state.history.length) return;
      if (!window.confirm("Effacer l'historique ?")) return;
      try {
        const list = await api.clearHistory();
        if (Array.isArray(list)) state.history = list;
        renderInternal();
      } catch (_) {}
    }
  }, 'TOUT EFFACER');

  const page = h('section', { class: 'internal-page' },
    h('h1', { class: 'big-title' }, 'HISTORIQUE'),
    h('div', { class: 'list-bar' }, clearBtn),
    state.history.length ? rows : h('p', { class: 'empty' }, 'Aucun historique')
  );
  internalEl.append(page);
}

function downloadStateLabel(entry) {
  switch (entry.state) {
    case 'completed': return 'TERMINÉ';
    case 'cancelled': return 'ANNULÉ';
    case 'interrupted': return 'ÉCHEC';
    case 'paused': return 'PAUSE';
    default: {
      if (entry.totalBytes > 0) {
        const pct = Math.min(100, Math.round((entry.receivedBytes / entry.totalBytes) * 100));
        return `EN COURS ${pct} %`;
      }
      return 'EN COURS';
    }
  }
}

function downloadPercent(entry) {
  if (!entry.totalBytes || entry.totalBytes <= 0) return entry.state === 'completed' ? 100 : 8;
  return Math.min(100, Math.round((entry.receivedBytes / entry.totalBytes) * 100));
}

function renderDownloadsPage() {
  const rows = h('div', { class: 'rows' });

  for (const entry of state.downloads) {
    const pct = downloadPercent(entry);
    const stateLabel = downloadStateLabel(entry);
    const meta = entry.totalBytes > 0
      ? `${formatBytes(entry.receivedBytes)} / ${formatBytes(entry.totalBytes)} · ${stateLabel}`
      : stateLabel;

    const buttons = [];
    if (entry.state === 'completed') {
      buttons.push(h('button', {
        class: 'mini-btn',
        type: 'button',
        onclick: async () => {
          try {
            const error = await api.openDownload(entry.id);
            if (error) flashStatus(String(error));
          } catch (_) {}
        }
      }, 'OUVRIR'));
    }
    if (entry.savePath) {
      buttons.push(h('button', {
        class: 'mini-btn',
        type: 'button',
        onclick: async () => {
          try {
            const error = await api.showDownloadInFolder(entry.id);
            if (error) flashStatus(String(error));
          } catch (_) {}
        }
      }, 'DOSSIER'));
    }

    rows.append(h('div', { class: 'row' },
      makeFaviconFallback('↓', 'row-fav-fallback'),
      h('div', { class: 'row-main' },
        h('div', { class: 'row-file', title: entry.filename }, entry.filename),
        h('div', { class: 'row-url', title: entry.savePath || entry.url }, entry.savePath || entry.url),
        entry.state === 'progress'
          ? h('div', { class: 'dl-progress' }, h('span', { style: { width: `${pct}%` } }))
          : null,
        h('div', { class: 'dl-state' }, meta)
      ),
      buttons.length ? h('div', { class: 'row-btns' }, buttons) : null
    ));
  }

  const page = h('section', { class: 'internal-page' },
    h('h1', { class: 'big-title' }, 'TÉLÉCHARGEMENTS'),
    state.downloads.length ? rows : h('p', { class: 'empty' }, 'Aucun téléchargement')
  );
  internalEl.append(page);
}

function renderNotFoundPage() {
  const page = h('section', { class: 'internal-page' },
    h('h1', { class: 'big-title' }, 'INTROUVABLE'),
    h('div', { class: 'list-bar' },
      h('button', {
        class: 'big-btn',
        type: 'button',
        onclick: () => navigateTab(activeTab(), { kind: 'internal', url: 'psm://newtab' })
      }, 'ACCUEIL')
    )
  );
  internalEl.append(page);
}

/* ---------------- SESSION ---------------- */

function persistSession() {
  if (!state.isPrimary) return;
  const snapshot = {
    groups: state.groups.map((group) => ({
      id: group.id,
      name: group.name,
      color: group.color,
      collapsed: Boolean(group.collapsed)
    })),
    tabs: state.tabs.map((tab) => ({
      id: tab.id,
      url: tab.url,
      title: tab.title,
      favicon: tab.favicon,
      groupId: tab.groupId,
      zoom: tab.zoom
    })),
    activeTabId: state.activeTabId
  };
  api.saveSession(snapshot).catch(() => {});
}

/* ---------------- EVENTS ---------------- */

function bindUi() {
  backBtn.addEventListener('click', goBack);
  forwardBtn.addEventListener('click', goForward);
  reloadBtn.addEventListener('click', () => {
    const tab = activeTab();
    if (tab && !tab.internal && tab.loading) stopLoading();
    else reloadActive(false);
  });
  homeBtn.addEventListener('click', goHome);
  retryBtn.addEventListener('click', retryActive);
  groupBtn.addEventListener('click', () => {
    const tab = activeTab();
    if (tab) openAssignDialog(tab.id);
  });
  menuBtn.addEventListener('click', (event) => {
    event.stopPropagation();
    toggleMenu();
  });

  goBtn.addEventListener('mousedown', (event) => event.preventDefault());
  goBtn.addEventListener('click', () => {
    state.addressDirty = false;
    navigateFromInput(addressEl.value);
  });

  addressEl.addEventListener('input', () => {
    state.addressDirty = true;
  });
  addressEl.addEventListener('focus', () => {
    setTimeout(() => {
      if (document.activeElement === addressEl) addressEl.select();
    }, 0);
  });
  addressEl.addEventListener('blur', () => {
    if (state.addressDirty) {
      state.addressDirty = false;
      syncAddress(true);
    }
  });
  addressEl.addEventListener('keydown', (event) => {
    if (event.key === 'Enter') {
      event.preventDefault();
      state.addressDirty = false;
      addressEl.blur();
      navigateFromInput(addressEl.value);
    } else if (event.key === 'Escape') {
      event.preventDefault();
      state.addressDirty = false;
      syncAddress(true);
      addressEl.blur();
    }
  });

  starBtn.addEventListener('click', toggleBookmarkActive);

  findInput.addEventListener('input', () => {
    state.find.query = findInput.value;
    if (findDebounce) clearTimeout(findDebounce);
    findDebounce = setTimeout(() => {
      findDebounce = null;
      runFind(false);
    }, 160);
  });
  findInput.addEventListener('keydown', (event) => {
    if (event.key === 'Enter') {
      event.preventDefault();
      if (findDebounce) {
        clearTimeout(findDebounce);
        findDebounce = null;
      }
      findStep(event.shiftKey ? -1 : 1);
    } else if (event.key === 'Escape') {
      event.preventDefault();
      closeFind();
    }
  });
  findNextBtn.addEventListener('click', () => findStep(1));
  findPrevBtn.addEventListener('click', () => findStep(-1));
  findCloseBtn.addEventListener('click', () => closeFind());

  document.addEventListener('pointerdown', (event) => {
    if (!state.menuOpen) return;
    if (menuPopEl.contains(event.target) || menuBtn.contains(event.target)) return;
    closeMenu();
  });

  tabstripEl.addEventListener('dblclick', (event) => {
    if (event.target === tabstripEl) addTab('psm://newtab', { focusAddress: true });
  });

  window.addEventListener('resize', () => {
    if (state.menuOpen) positionMenu();
  });

  window.addEventListener('keydown', (event) => {
    if (event.key === 'Escape' && !event.defaultPrevented) {
      handleEscape();
    }
  });
}

function registerListeners() {
  api.onShortcut((payload) => {
    if (!payload || typeof payload !== 'object') return;
    runAction(payload.action, payload.arg);
  });

  api.onOpenUrlNewTab((payload) => {
    if (!payload || typeof payload !== 'object') return;
    const url = payload.url;
    if (!isWebUrl(url)) return;
    addTab(url, {
      activate: payload.foreground !== false,
      focusPage: payload.foreground !== false
    });
  });

  api.onSettingsChanged((settings) => {
    if (!settings || typeof settings !== 'object') return;
    state.settings = { ...state.settings, ...settings };
    applyUgliness();
    updateChrome();
    if (isActiveInternal('psm://settings')) renderInternal();
    else if (isActiveInternal('psm://newtab')) renderInternal();
  });

  api.onBookmarksChanged((list) => {
    if (Array.isArray(list)) state.bookmarks = list;
    updateChrome();
    if (isActiveInternal('psm://bookmarks') || isActiveInternal('psm://newtab')) renderInternal();
  });

  api.onHistoryChanged((list) => {
    if (Array.isArray(list)) state.history = list;
    if (isActiveInternal('psm://history')) renderInternal();
  });

  api.onDownloadsChanged((list) => {
    if (Array.isArray(list)) state.downloads = list;
    if (isActiveInternal('psm://downloads')) renderInternal();
  });

  api.onStorageCleared(() => {
    for (const tab of state.tabs) {
      if (tab.internal || !tab.webview) continue;
      try { tab.webview.reload(); } catch (_) {}
    }
  });
}

/* ---------------- BOOT ---------------- */

async function init() {
  bindUi();
  registerListeners();

  let boot;
  try {
    boot = await api.bootstrap();
  } catch (err) {
    document.body.textContent = 'ERREUR';
    return;
  }

  state.windowId = boot.windowId;
  state.isPrimary = Boolean(boot.isPrimary);
  state.settings = boot.settings || state.settings;
  state.engines = boot.searchEngines || {};
  state.bookmarks = Array.isArray(boot.bookmarks) ? boot.bookmarks : [];
  state.history = Array.isArray(boot.history) ? boot.history : [];
  state.downloads = Array.isArray(boot.downloads) ? boot.downloads : [];
  applyUgliness();

  const startup = state.isPrimary ? state.settings.startup : 'newtab';
  const session = boot.session;

  if (startup === 'restore' && session && Array.isArray(session.tabs) && session.tabs.length) {
    restoreSession(session);
  } else if (startup === 'homepage') {
    const raw = (state.settings.homepage || '').trim() || 'psm://newtab';
    const parsed = parseInput(raw);
    if (parsed.kind === 'external') {
      api.openExternal(parsed.url).catch(() => {});
      addTab('psm://newtab', { focusAddress: true });
    } else {
      addTab(parsed.url, { activate: true, focusPage: parsed.kind === 'url', focusAddress: parsed.kind === 'internal' });
    }
  } else {
    addTab('psm://newtab', { focusAddress: true });
  }
}

init();
