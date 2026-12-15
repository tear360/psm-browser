'use strict';

const {
  app, BrowserWindow, Menu, ipcMain, session, shell, clipboard, nativeImage, webContents
} = require('electron');
const path = require('node:path');
const fs = require('node:fs');
const crypto = require('node:crypto');
const { pathToFileURL } = require('node:url');

const APP_NAME = 'PSM Browser';
app.setName(APP_NAME);

if (process.env.PSM_USER_DATA) {
  app.setPath('userData', process.env.PSM_USER_DATA);
}

const SEARCH_ENGINES = {
  brave: { name: 'Brave', url: 'https://search.brave.com/search?q=' },
  duckduckgo: { name: 'DuckDuckGo', url: 'https://duckduckgo.com/?q=' },
  google: { name: 'Google', url: 'https://www.google.com/search?q=' },
  startpage: { name: 'Startpage', url: 'https://www.startpage.com/sp/search?query=' },
  ecosia: { name: 'Ecosia', url: 'https://www.ecosia.org/search?q=' },
  qwant: { name: 'Qwant', url: 'https://www.qwant.com/?q=' }
};

const DEFAULT_SETTINGS = {
  searchEngine: 'brave',
  homepage: 'psm://newtab',
  startup: 'newtab',
  ugliness: 'atroce'
};

const INTERNAL_URLS = new Set([
  'psm://newtab',
  'psm://settings',
  'psm://bookmarks',
  'psm://history',
  'psm://downloads',
  'psm://introuvable'
]);

const STARTUP_VALUES = new Set(['newtab', 'homepage', 'restore']);
const UGLINESS_VALUES = new Set(['moche', 'tres-moche', 'atroce']);
const GROUP_COLORS = new Set([
  '#ff00c8', '#c8ff00', '#00f0ff', '#fff200',
  '#ff7a00', '#7a00ff', '#ff002b', '#00e08a'
]);

const WEB_PROTOCOL = /^(https?:|about:blank(?:$|[?#]))/i;
const EXTERNAL_PROTOCOL = /^(mailto:|tel:)/i;

let store = null;
let primaryWindow = null;
let sessionSaveTimer = null;
let downloadNotifyTimer = null;

function uniqueId() {
  return crypto.randomUUID();
}

function asString(value, fallback = '') {
  return typeof value === 'string' ? value : fallback;
}

function trimText(value, max) {
  return asString(value).trim().slice(0, max);
}

function isWebUrl(url) {
  return typeof url === 'string' && WEB_PROTOCOL.test(url);
}

function isHttpUrl(url) {
  return typeof url === 'string' && /^https?:\/\//i.test(url);
}

function safeFavicon(value) {
  if (typeof value !== 'string') return '';
  if (/^(https?:\/\/|data:image\/)/i.test(value)) return value.slice(0, 4096);
  return '';
}

function normalizeSettings(raw) {
  const input = raw && typeof raw === 'object' ? raw : {};
  const settings = { ...DEFAULT_SETTINGS };
  if (Object.prototype.hasOwnProperty.call(SEARCH_ENGINES, input.searchEngine)) {
    settings.searchEngine = input.searchEngine;
  }
  if (typeof input.homepage === 'string' && input.homepage.trim()) {
    settings.homepage = input.homepage.trim().slice(0, 2048);
  }
  if (STARTUP_VALUES.has(input.startup)) settings.startup = input.startup;
  if (UGLINESS_VALUES.has(input.ugliness)) settings.ugliness = input.ugliness;
  return settings;
}

function normalizeSession(raw) {
  if (!raw || typeof raw !== 'object') return null;
  const usedGroupIds = new Set();
  const groups = [];
  if (Array.isArray(raw.groups)) {
    for (const item of raw.groups.slice(0, 60)) {
      if (!item || typeof item !== 'object') continue;
      let id = trimText(item.id, 80);
      if (!id || usedGroupIds.has(id)) id = 'g-' + uniqueId();
      usedGroupIds.add(id);
      groups.push({
        id,
        name: trimText(item.name, 24) || 'Groupe',
        color: GROUP_COLORS.has(item.color) ? item.color : '#ff00c8',
        collapsed: Boolean(item.collapsed)
      });
    }
  }
  const usedTabIds = new Set();
  const tabs = [];
  if (Array.isArray(raw.tabs)) {
    for (const item of raw.tabs.slice(0, 100)) {
      if (!item || typeof item !== 'object') continue;
      let url = asString(item.url).trim().slice(0, 4096);
      if (/^psm:\/\//i.test(url)) {
        url = url.toLowerCase().replace(/\/+$/, '');
        if (!INTERNAL_URLS.has(url)) url = 'psm://introuvable';
      } else if (!isWebUrl(url)) {
        url = 'psm://newtab';
      }
      let id = trimText(item.id, 80);
      if (!id || usedTabIds.has(id)) id = 't-' + uniqueId();
      usedTabIds.add(id);
      const zoom = Number(item.zoom);
      tabs.push({
        id,
        url,
        title: trimText(item.title, 300) || 'Nouvel onglet',
        favicon: safeFavicon(item.favicon),
        groupId: usedGroupIds.has(item.groupId) ? item.groupId : null,
        zoom: Number.isFinite(zoom) ? Math.min(5, Math.max(0.25, zoom)) : 1
      });
    }
  }
  if (!tabs.length) return null;
  const activeTabId = usedTabIds.has(raw.activeTabId) ? raw.activeTabId : tabs[0].id;
  return { groups, tabs, activeTabId };
}

function normalizeBookmarks(list) {
  if (!Array.isArray(list)) return [];
  const out = [];
  const seen = new Set();
  for (const item of list.slice(0, 800)) {
    if (!item || typeof item !== 'object' || !isHttpUrl(item.url) || seen.has(item.url)) continue;
    seen.add(item.url);
    out.push({
      id: trimText(item.id, 80) || uniqueId(),
      url: item.url.slice(0, 4096),
      title: trimText(item.title, 300) || item.url,
      favicon: safeFavicon(item.favicon),
      addedAt: Number(item.addedAt) || Date.now()
    });
  }
  return out;
}

function normalizeHistory(list) {
  if (!Array.isArray(list)) return [];
  const out = [];
  for (const item of list.slice(0, 1000)) {
    if (!item || typeof item !== 'object' || !isHttpUrl(item.url)) continue;
    out.push({
      id: trimText(item.id, 80) || uniqueId(),
      url: item.url.slice(0, 4096),
      title: trimText(item.title, 300) || item.url,
      visitedAt: Number(item.visitedAt) || Date.now()
    });
  }
  return out;
}

function normalizeDownloads(list) {
  if (!Array.isArray(list)) return [];
  const out = [];
  for (const item of list.slice(0, 100)) {
    if (!item || typeof item !== 'object') continue;
    out.push({
      id: trimText(item.id, 80) || uniqueId(),
      filename: trimText(item.filename, 300) || 'telechargement',
      url: asString(item.url).slice(0, 4096),
      state: ['progress', 'paused', 'completed', 'cancelled', 'interrupted'].includes(item.state)
        ? item.state : 'interrupted',
      receivedBytes: Math.max(0, Number(item.receivedBytes) || 0),
      totalBytes: Math.max(0, Number(item.totalBytes) || 0),
      savePath: asString(item.savePath).slice(0, 4096),
      startedAt: Number(item.startedAt) || Date.now()
    });
  }
  return out;
}

function loadStore() {
  const file = path.join(app.getPath('userData'), 'psm-data.json');
  let raw = {};
  try {
    raw = JSON.parse(fs.readFileSync(file, 'utf8'));
  } catch (_) {
    raw = {};
  }
  store = {
    file,
    data: {
      settings: normalizeSettings(raw.settings),
      bookmarks: normalizeBookmarks(raw.bookmarks),
      history: normalizeHistory(raw.history),
      downloads: normalizeDownloads(raw.downloads),
      session: normalizeSession(raw.session)
    }
  };
}

function saveStore() {
  if (!store) return;
  try {
    fs.mkdirSync(path.dirname(store.file), { recursive: true });
    const tmp = store.file + '.tmp';
    fs.writeFileSync(tmp, JSON.stringify(store.data), 'utf8');
    fs.renameSync(tmp, store.file);
  } catch (err) {
    console.error('[PSM] store write failed:', err.message);
  }
}

function saveSessionSoon() {
  if (sessionSaveTimer) return;
  sessionSaveTimer = setTimeout(() => {
    sessionSaveTimer = null;
    saveStore();
  }, 200);
}

function flushStore() {
  if (sessionSaveTimer) {
    clearTimeout(sessionSaveTimer);
    sessionSaveTimer = null;
    saveStore();
  }
}

function broadcast(channel, ...args) {
  for (const win of BrowserWindow.getAllWindows()) {
    if (!win.isDestroyed() && !win.webContents.isDestroyed()) {
      win.webContents.send(channel, ...args);
    }
  }
}

function windowFromSender(event) {
  return BrowserWindow.fromWebContents(event.sender);
}

function createWindow(isPrimary) {
  const iconPath = path.join(__dirname, 'assets', 'icon.png');
  const win = new BrowserWindow({
    width: 1180,
    height: 800,
    minWidth: 680,
    minHeight: 460,
    title: APP_NAME,
    backgroundColor: '#ff00c8',
    autoHideMenuBar: true,
    icon: fs.existsSync(iconPath) ? nativeImage.createFromPath(iconPath) : undefined,
    webPreferences: {
      preload: path.join(__dirname, 'preload.js'),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true,
      webviewTag: true,
      spellcheck: false
    }
  });

  if (isPrimary) primaryWindow = win;

  const indexFile = path.join(__dirname, 'index.html');
  const indexUrl = pathToFileURL(indexFile).href;

  win.webContents.on('will-attach-webview', (event, webPreferences, params) => {
    delete webPreferences.preload;
    webPreferences.nodeIntegration = false;
    webPreferences.contextIsolation = true;
    webPreferences.webSecurity = true;
    webPreferences.allowRunningInsecureContent = false;
    if (!isWebUrl(params.src || '')) event.preventDefault();
  });

  win.webContents.on('will-navigate', (event, url) => {
    if (!url.startsWith(indexUrl)) {
      event.preventDefault();
      if (isHttpUrl(url)) {
        win.webContents.send('open-url-new-tab', { url, foreground: true });
      }
    }
  });

  win.webContents.setWindowOpenHandler(({ url }) => {
    if (isHttpUrl(url)) {
      win.webContents.send('open-url-new-tab', { url, foreground: true });
    } else if (EXTERNAL_PROTOCOL.test(url)) {
      shell.openExternal(url).catch(() => {});
    }
    return { action: 'deny' };
  });

  win.on('closed', () => {
    if (primaryWindow === win) primaryWindow = null;
  });

  win.loadFile(indexFile, { query: { primary: isPrimary ? '1' : '0' } });
  return win;
}

function focusedWindow() {
  const win = BrowserWindow.getFocusedWindow();
  if (win && !win.isDestroyed()) return win;
  if (primaryWindow && !primaryWindow.isDestroyed()) return primaryWindow;
  return BrowserWindow.getAllWindows()[0] || null;
}

function sendShortcut(action, arg) {
  const win = focusedWindow();
  if (win && !win.webContents.isDestroyed()) {
    win.webContents.send('shortcut', { action, arg });
  }
}

function shortcut(action, arg) {
  return () => sendShortcut(action, arg);
}

function buildMenu() {
  const template = [
    {
      label: 'Fichier',
      submenu: [
        { label: 'Nouvelle fenêtre', accelerator: 'CmdOrCtrl+N', click: () => createWindow(false) },
        { label: 'Nouvel onglet', accelerator: 'CmdOrCtrl+T', click: shortcut('new-tab') },
        { label: "Fermer l'onglet", accelerator: 'CmdOrCtrl+W', click: shortcut('close-tab') },
        { label: "Rouvrir l'onglet", accelerator: 'CmdOrCtrl+Shift+T', click: shortcut('reopen-tab') },
        { type: 'separator' },
        {
          label: 'Fermer la fenêtre',
          accelerator: 'CmdOrCtrl+Shift+W',
          click: () => {
            const win = focusedWindow();
            if (win) win.close();
          }
        },
        {
          label: 'Quitter',
          role: 'quit',
          accelerator: process.platform === 'linux' ? 'Ctrl+Q' : undefined
        }
      ]
    },
    {
      label: 'Navigation',
      submenu: [
        { label: 'Précédent', accelerator: 'Alt+Left', click: shortcut('back') },
        { label: 'Avancer', accelerator: 'Alt+Right', click: shortcut('forward') },
        { label: 'Recharger', accelerator: 'CmdOrCtrl+R', click: shortcut('reload') },
        { label: 'Forcer le rechargement', accelerator: 'CmdOrCtrl+Shift+R', click: shortcut('hard-reload') },
        { label: 'Arrêter', accelerator: 'Escape', click: shortcut('escape') },
        { label: 'Accueil', accelerator: 'Alt+Home', click: shortcut('home') },
        { type: 'separator' },
        { label: "Barre d'adresse", accelerator: 'CmdOrCtrl+L', click: shortcut('focus-address') },
        { label: 'Rechercher', accelerator: 'CmdOrCtrl+F', click: shortcut('find') },
        { label: 'Résultat suivant', accelerator: 'F3', click: shortcut('find-next') },
        { label: 'Résultat précédent', accelerator: 'Shift+F3', click: shortcut('find-prev') },
        { type: 'separator' },
        { label: 'Onglet suivant', accelerator: 'Control+Tab', click: shortcut('next-tab') },
        { label: 'Onglet précédent', accelerator: 'Control+Shift+Tab', click: shortcut('prev-tab') },
        {
          label: 'Aller à l’onglet',
          submenu: [1, 2, 3, 4, 5, 6, 7, 8, 9].map((n) => ({
            label: n === 9 ? 'Dernier onglet' : `Onglet ${n}`,
            accelerator: `CmdOrCtrl+${n}`,
            click: shortcut('select-tab', n)
          }))
        },
        { label: 'Recharger (F5)', accelerator: 'F5', visible: false, click: shortcut('reload') },
        { label: "Barre d'adresse (Alt+D)", accelerator: 'Alt+D', visible: false, click: shortcut('focus-address') },
        { label: "Barre d'adresse (F6)", accelerator: 'F6', visible: false, click: shortcut('focus-address') }
      ]
    },
    {
      label: 'Données',
      submenu: [
        { label: 'Ajouter aux favoris', accelerator: 'CmdOrCtrl+D', click: shortcut('bookmark') },
        { label: 'Favoris', accelerator: 'CmdOrCtrl+Shift+O', click: shortcut('open-bookmarks') },
        { label: 'Historique', accelerator: 'CmdOrCtrl+H', click: shortcut('open-history') },
        { label: 'Téléchargements', accelerator: 'CmdOrCtrl+J', click: shortcut('open-downloads') },
        { label: 'Paramètres', accelerator: 'CmdOrCtrl+,', click: shortcut('open-settings') }
      ]
    },
    {
      label: 'Affichage',
      submenu: [
        { label: 'Zoom avant', accelerator: 'CmdOrCtrl+=', click: shortcut('zoom-in') },
        { label: 'Zoom arrière', accelerator: 'CmdOrCtrl+-', click: shortcut('zoom-out') },
        { label: 'Zoom 100 %', accelerator: 'CmdOrCtrl+0', click: shortcut('zoom-reset') },
        { type: 'separator' },
        {
          label: 'Plein écran',
          accelerator: 'F11',
          click: () => {
            const win = focusedWindow();
            if (win) win.setFullScreen(!win.isFullScreen());
          }
        },
        {
          label: 'Outils de développement',
          accelerator: 'F12',
          click: shortcut('devtools')
        },
        { label: 'Outils de développement (Ctrl+Maj+I)', accelerator: 'CmdOrCtrl+Shift+I', visible: false, click: shortcut('devtools') },
        { label: 'Imprimer', accelerator: 'CmdOrCtrl+P', click: shortcut('print') }
      ]
    }
  ];

  Menu.setApplicationMenu(Menu.buildFromTemplate(template));
}

function showWebviewContextMenu(contents, params) {
  const host = contents.hostWebContents
    ? BrowserWindow.fromWebContents(contents.hostWebContents)
    : primaryWindow;
  const targetWindow = host && !host.isDestroyed() ? host : focusedWindow();
  const template = [];
  const nav = contents.navigationHistory;

  const openInNewTab = (url) => {
    if (!isHttpUrl(url)) return;
    const win = targetWindow && !winIsDestroyed(targetWindow) ? targetWindow : primaryWindow;
    if (win) win.webContents.send('open-url-new-tab', { url, foreground: true });
  };

  if (params.linkURL) {
    if (isHttpUrl(params.linkURL)) {
      template.push({ label: 'Ouvrir dans un nouvel onglet', click: () => openInNewTab(params.linkURL) });
    }
    template.push({
      label: "Copier l'adresse du lien",
      click: () => clipboard.writeText(params.linkURL)
    });
    template.push({ type: 'separator' });
  }

  if (params.isEditable) {
    const flags = params.editFlags || {};
    template.push(
      { label: 'Annuler', enabled: Boolean(flags.canUndo), click: () => contents.undo() },
      { label: 'Rétablir', enabled: Boolean(flags.canRedo), click: () => contents.redo() },
      { type: 'separator' },
      { label: 'Couper', enabled: Boolean(flags.canCut), click: () => contents.cut() },
      { label: 'Copier', enabled: Boolean(flags.canCopy), click: () => contents.copy() },
      { label: 'Coller', enabled: Boolean(flags.canPaste), click: () => contents.paste() },
      { label: 'Tout sélectionner', enabled: Boolean(flags.canSelectAll), click: () => contents.selectAll() },
      { type: 'separator' }
    );
  } else if (params.selectionText) {
    template.push({
      label: 'Copier',
      click: () => clipboard.writeText(params.selectionText)
    });
    template.push({ type: 'separator' });
  }

  if (params.srcURL) {
    template.push({
      label: "Copier l'adresse de l'image",
      click: () => clipboard.writeText(params.srcURL)
    });
    if (isHttpUrl(params.srcURL)) {
      template.push({
        label: "Ouvrir l'image dans un nouvel onglet",
        click: () => openInNewTab(params.srcURL)
      });
    }
    template.push({ type: 'separator' });
  }

  let canGoBack = false;
  let canGoForward = false;
  try {
    if (nav) {
      const index = nav.getActiveIndex();
      const length = nav.length();
      canGoBack = index > 0;
      canGoForward = index < length - 1;
    }
  } catch (_) {}

  template.push(
    { label: 'Précédent', enabled: canGoBack, click: () => { if (canGoBack) nav.goToOffset(-1); } },
    { label: 'Avancer', enabled: canGoForward, click: () => { if (canGoForward) nav.goToOffset(1); } },
    { label: 'Recharger', click: () => contents.reload() },
    { type: 'separator' },
    { label: 'Inspecter', click: () => contents.openDevTools({ mode: 'detach' }) }
  );

  Menu.buildFromTemplate(template).popup({ window: targetWindow || undefined });
}

function winIsDestroyed(win) {
  return !win || win.isDestroyed();
}

function attachWebContentsGuards() {
  app.on('web-contents-created', (_event, contents) => {
    const type = contents.getType();
    if (type !== 'webview') return;

    contents.setWindowOpenHandler((details) => {
      const url = details.url || '';
      if (isHttpUrl(url) || /^about:blank/i.test(url)) {
        const host = contents.hostWebContents
          ? BrowserWindow.fromWebContents(contents.hostWebContents)
          : primaryWindow;
        const target = host && !host.isDestroyed() ? host : (primaryWindow || focusedWindow());
        if (target) {
          target.webContents.send('open-url-new-tab', {
            url,
            foreground: details.disposition !== 'background-tab'
          });
        }
      } else if (EXTERNAL_PROTOCOL.test(url)) {
        shell.openExternal(url).catch(() => {});
      }
      return { action: 'deny' };
    });

    contents.on('will-navigate', (event, url) => {
      if (isWebUrl(url)) return;
      event.preventDefault();
      if (EXTERNAL_PROTOCOL.test(url)) shell.openExternal(url).catch(() => {});
    });

    contents.on('context-menu', (_event, params) => {
      showWebviewContextMenu(contents, params);
    });
  });
}

function uniqueDownloadPath(dir, filename) {
  const safeName = path.basename(filename || 'telechargement').replace(/[<>:"/\\|?*\x00-\x1f]/g, '_') || 'telechargement';
  const ext = path.extname(safeName);
  const base = ext ? safeName.slice(0, -ext.length) : safeName;
  let candidate = path.join(dir, safeName);
  let i = 1;
  while (fs.existsSync(candidate)) {
    candidate = path.join(dir, `${base} (${i})${ext}`);
    i += 1;
  }
  return candidate;
}

function ownedWebview(event, id) {
  const numericId = Number(id);
  if (!Number.isInteger(numericId) || numericId <= 0) return null;
  const contents = webContents.fromId(numericId);
  if (!contents || contents.isDestroyed() || contents.getType() !== 'webview') return null;
  if (contents.hostWebContents !== event.sender) return null;
  return contents;
}

function notifyDownloadsSoon() {
  if (downloadNotifyTimer) return;
  downloadNotifyTimer = setTimeout(() => {
    downloadNotifyTimer = null;
    broadcast('downloads-changed', store.data.downloads);
  }, 150);
}

function setupSession() {
  const ses = session.defaultSession;

  const platformToken = process.platform === 'win32'
    ? 'Windows NT 10.0; Win64; x64'
    : process.platform === 'darwin'
      ? 'Macintosh; Intel Mac OS X 10_15_7'
      : 'X11; Linux x86_64';
  ses.setUserAgent(
    `Mozilla/5.0 (${platformToken}) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/${process.versions.chrome} Safari/537.36`
  );

  ses.setPermissionRequestHandler((_webContents, permission, callback) => {
    callback(permission === 'fullscreen' || permission === 'clipboard-sanitized-write');
  });
  ses.setPermissionCheckHandler((_webContents, permission) => {
    return permission === 'fullscreen' || permission === 'clipboard-sanitized-write';
  });

  ses.on('will-download', (_event, item) => {
    const id = uniqueId();
    const dir = process.env.PSM_DOWNLOAD_DIR || app.getPath('downloads');
    let savePath = '';
    try {
      fs.mkdirSync(dir, { recursive: true });
      savePath = uniqueDownloadPath(dir, item.getFilename());
      item.setSavePath(savePath);
    } catch (_) {
      savePath = '';
    }

    const entry = {
      id,
      filename: path.basename(savePath) || item.getFilename() || 'telechargement',
      url: item.getURL(),
      state: 'progress',
      receivedBytes: 0,
      totalBytes: Math.max(0, item.getTotalBytes()),
      savePath,
      startedAt: Date.now()
    };
    store.data.downloads.unshift(entry);
    store.data.downloads = store.data.downloads.slice(0, 100);
    saveStore();
    broadcast('downloads-changed', store.data.downloads);

    item.on('updated', (_e, state) => {
      entry.receivedBytes = Math.max(0, item.getReceivedBytes());
      entry.totalBytes = Math.max(0, item.getTotalBytes());
      if (state === 'interrupted') {
        entry.state = item.isPaused() ? 'paused' : 'interrupted';
      } else {
        entry.state = 'progress';
      }
      notifyDownloadsSoon();
    });

    item.once('done', (_e, state) => {
      if (state === 'completed') entry.state = 'completed';
      else if (state === 'cancelled') entry.state = 'cancelled';
      else entry.state = 'interrupted';
      entry.receivedBytes = Math.max(0, item.getReceivedBytes());
      entry.totalBytes = Math.max(0, item.getTotalBytes());
      try {
        const finalPath = item.getSavePath();
        if (finalPath) entry.savePath = finalPath;
      } catch (_) {}
      if (entry.savePath) entry.filename = path.basename(entry.savePath);
      saveStore();
      broadcast('downloads-changed', store.data.downloads);
    });
  });
}

function registerIpc() {
  ipcMain.handle('app:bootstrap', (event) => {
    const win = windowFromSender(event);
    return {
      windowId: win ? win.id : 0,
      isPrimary: Boolean(win && win === primaryWindow),
      settings: store.data.settings,
      bookmarks: store.data.bookmarks,
      history: store.data.history,
      downloads: store.data.downloads,
      searchEngines: SEARCH_ENGINES,
      session: win && win === primaryWindow ? store.data.session : null,
      platform: process.platform,
      version: app.getVersion()
    };
  });

  ipcMain.handle('settings:save', (_event, raw) => {
    store.data.settings = normalizeSettings(raw);
    saveStore();
    broadcast('settings-changed', store.data.settings);
    return store.data.settings;
  });

  ipcMain.handle('session:save', (event, raw) => {
    const win = windowFromSender(event);
    if (!win || win !== primaryWindow) return false;
    store.data.session = normalizeSession(raw);
    saveSessionSoon();
    return true;
  });

  ipcMain.handle('bookmarks:toggle', (_event, raw) => {
    const url = asString(raw && raw.url);
    if (!isHttpUrl(url)) return store.data.bookmarks;
    const existing = store.data.bookmarks.findIndex((item) => item.url === url);
    if (existing >= 0) {
      store.data.bookmarks.splice(existing, 1);
    } else {
      store.data.bookmarks.unshift({
        id: uniqueId(),
        url: url.slice(0, 4096),
        title: trimText(raw.title, 300) || url,
        favicon: safeFavicon(raw.favicon),
        addedAt: Date.now()
      });
      store.data.bookmarks = store.data.bookmarks.slice(0, 500);
    }
    saveStore();
    broadcast('bookmarks-changed', store.data.bookmarks);
    return store.data.bookmarks;
  });

  ipcMain.handle('bookmarks:remove', (_event, id) => {
    store.data.bookmarks = store.data.bookmarks.filter((item) => item.id !== id);
    saveStore();
    broadcast('bookmarks-changed', store.data.bookmarks);
    return store.data.bookmarks;
  });

  ipcMain.handle('bookmarks:clear', () => {
    store.data.bookmarks = [];
    saveStore();
    broadcast('bookmarks-changed', store.data.bookmarks);
    return store.data.bookmarks;
  });

  ipcMain.handle('history:visit', (_event, raw) => {
    const url = asString(raw && raw.url);
    if (!isHttpUrl(url)) return store.data.history;
    const title = trimText(raw.title, 300) || url;
    const first = store.data.history[0];
    if (first && first.url === url) {
      first.title = title;
      first.visitedAt = Date.now();
      store.data.history.splice(0, 1, first);
    } else {
      store.data.history.unshift({
        id: uniqueId(),
        url: url.slice(0, 4096),
        title,
        visitedAt: Date.now()
      });
      store.data.history = store.data.history.slice(0, 1000);
    }
    saveStore();
    broadcast('history-changed', store.data.history);
    return store.data.history;
  });

  ipcMain.handle('history:remove', (_event, id) => {
    store.data.history = store.data.history.filter((item) => item.id !== id);
    saveStore();
    broadcast('history-changed', store.data.history);
    return store.data.history;
  });

  ipcMain.handle('history:clear', () => {
    store.data.history = [];
    saveStore();
    broadcast('history-changed', store.data.history);
    return store.data.history;
  });

  ipcMain.handle('downloads:open', async (_event, id) => {
    const entry = store.data.downloads.find((item) => item.id === id);
    if (!entry || !entry.savePath) return 'Fichier introuvable';
    if (!fs.existsSync(entry.savePath)) return 'Fichier introuvable';
    const error = await shell.openPath(entry.savePath);
    return error || '';
  });

  ipcMain.handle('downloads:folder', (_event, id) => {
    const entry = store.data.downloads.find((item) => item.id === id);
    if (!entry || !entry.savePath) return 'Fichier introuvable';
    if (fs.existsSync(entry.savePath)) {
      shell.showItemInFolder(entry.savePath);
      return '';
    }
    if (fs.existsSync(path.dirname(entry.savePath))) {
      shell.openPath(path.dirname(entry.savePath)).catch(() => {});
      return '';
    }
    return 'Fichier introuvable';
  });

  ipcMain.handle('data:clear-storage', async () => {
    const ses = session.defaultSession;
    await ses.clearStorageData();
    await ses.clearCache();
    await ses.clearAuthCache();
    broadcast('storage-cleared');
    return true;
  });

  ipcMain.handle('app:open-external', async (_event, url) => {
    if (typeof url !== 'string' || !EXTERNAL_PROTOCOL.test(url) || url.length > 2048) return false;
    try {
      await shell.openExternal(url);
      return true;
    } catch (_) {
      return false;
    }
  });

  ipcMain.handle('app:host-devtools', (event) => {
    const wc = event.sender;
    if (wc.isDevToolsOpened()) wc.closeDevTools();
    else wc.openDevTools({ mode: 'detach' });
    return true;
  });

  ipcMain.handle('window:new', () => {
    createWindow(false);
    return true;
  });

  ipcMain.handle('window:toggle-fullscreen', (event) => {
    const win = windowFromSender(event);
    if (!win) return false;
    win.setFullScreen(!win.isFullScreen());
    return win.isFullScreen();
  });

  ipcMain.handle('webview:nav-state', (event, id) => {
    const contents = ownedWebview(event, id);
    if (!contents) return { canGoBack: false, canGoForward: false };
    try {
      const nav = contents.navigationHistory;
      const index = nav.getActiveIndex();
      const length = nav.length();
      return { canGoBack: index > 0, canGoForward: index < length - 1 };
    } catch (_) {
      return { canGoBack: false, canGoForward: false };
    }
  });

  ipcMain.handle('webview:navigate', (event, payload) => {
    const id = payload && payload.id;
    const action = payload && payload.action;
    const contents = ownedWebview(event, id);
    if (!contents) return false;
    try {
      const nav = contents.navigationHistory;
      const index = nav.getActiveIndex();
      const length = nav.length();
      if (action === 'back' && index > 0) nav.goToOffset(-1);
      else if (action === 'forward' && index < length - 1) nav.goToOffset(1);
      else return false;
      return true;
    } catch (_) {
      return false;
    }
  });
}

const gotLock = app.requestSingleInstanceLock();

if (!gotLock) {
  app.quit();
} else {
  app.on('second-instance', () => {
    if (primaryWindow && !primaryWindow.isDestroyed()) {
      if (primaryWindow.isMinimized()) primaryWindow.restore();
      primaryWindow.show();
      primaryWindow.focus();
    }
  });

  app.whenReady().then(() => {
    loadStore();
    setupSession();
    attachWebContentsGuards();
    registerIpc();
    buildMenu();
    createWindow(true);

    app.on('activate', () => {
      if (BrowserWindow.getAllWindows().length === 0) createWindow(true);
    });
  });

  app.on('before-quit', () => {
    flushStore();
  });

  app.on('window-all-closed', () => {
    app.quit();
  });
}

