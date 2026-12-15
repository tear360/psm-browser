'use strict';

const { contextBridge, ipcRenderer } = require('electron');

function subscribe(channel, callback) {
  const listener = (_event, ...args) => callback(...args);
  ipcRenderer.on(channel, listener);
  return () => ipcRenderer.removeListener(channel, listener);
}

contextBridge.exposeInMainWorld('psm', {
  bootstrap: () => ipcRenderer.invoke('app:bootstrap'),
  saveSettings: (settings) => ipcRenderer.invoke('settings:save', settings),
  saveSession: (session) => ipcRenderer.invoke('session:save', session),

  toggleBookmark: (bookmark) => ipcRenderer.invoke('bookmarks:toggle', bookmark),
  removeBookmark: (id) => ipcRenderer.invoke('bookmarks:remove', id),
  clearBookmarks: () => ipcRenderer.invoke('bookmarks:clear'),

  historyVisit: (entry) => ipcRenderer.invoke('history:visit', entry),
  removeHistory: (id) => ipcRenderer.invoke('history:remove', id),
  clearHistory: () => ipcRenderer.invoke('history:clear'),

  openDownload: (id) => ipcRenderer.invoke('downloads:open', id),
  showDownloadInFolder: (id) => ipcRenderer.invoke('downloads:folder', id),

  clearStorage: () => ipcRenderer.invoke('data:clear-storage'),
  openExternal: (url) => ipcRenderer.invoke('app:open-external', url),
  hostDevTools: () => ipcRenderer.invoke('app:host-devtools'),
  newWindow: () => ipcRenderer.invoke('window:new'),
  toggleFullscreen: () => ipcRenderer.invoke('window:toggle-fullscreen'),

  webviewNavState: (id) => ipcRenderer.invoke('webview:nav-state', id),
  webviewNavigate: (id, action) => ipcRenderer.invoke('webview:navigate', { id, action }),

  onShortcut: (callback) => subscribe('shortcut', callback),
  onOpenUrlNewTab: (callback) => subscribe('open-url-new-tab', callback),
  onSettingsChanged: (callback) => subscribe('settings-changed', callback),
  onBookmarksChanged: (callback) => subscribe('bookmarks-changed', callback),
  onHistoryChanged: (callback) => subscribe('history-changed', callback),
  onDownloadsChanged: (callback) => subscribe('downloads-changed', callback),
  onStorageCleared: (callback) => subscribe('storage-cleared', callback)
});
