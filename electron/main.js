'use strict';
const { app, BrowserWindow, session, Menu, shell } = require('electron');
const path = require('path');

if (!app.requestSingleInstanceLock()) app.quit();
app.setAppUserModelId('com.alphascanner.app');   // lets Windows show notification toasts

function createWindow() {
  // The app is a local page that reads Bybit's public market data. Allow that one host cross-origin.
  session.defaultSession.webRequest.onHeadersReceived({ urls: ['https://api.bybit.com/*', 'https://api.bytick.com/*'] }, (d, cb) => {
    const h = Object.assign({}, d.responseHeaders);
    for (const k of Object.keys(h)) if (k.toLowerCase().startsWith('access-control-')) delete h[k];
    h['Access-Control-Allow-Origin'] = ['*'];
    cb({ responseHeaders: h });
  });
  const win = new BrowserWindow({
    width: 1200, height: 860, minWidth: 360, minHeight: 600, backgroundColor: '#0a0d10', title: 'Alpha Scanner', autoHideMenuBar: true,
    webPreferences: { contextIsolation: true, nodeIntegration: false, sandbox: true, backgroundThrottling: false },
  });
  Menu.setApplicationMenu(null);
  win.loadFile(path.join(__dirname, '..', 'www', 'index.html'));
  win.webContents.setWindowOpenHandler(({ url }) => { shell.openExternal(url); return { action: 'deny' }; });
}
app.whenReady().then(createWindow);
app.on('window-all-closed', () => app.quit());
