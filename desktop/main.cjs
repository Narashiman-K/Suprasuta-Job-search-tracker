// Suprasuta Job Search: desktop shell. Runs the local helper inside this app and shows it in its own window.
const { app, BrowserWindow, shell, ipcMain, Menu, dialog } = require('electron');
const path = require('node:path'); const http = require('node:http'); const { pathToFileURL } = require('node:url');
const PORT = Number(process.env.SUPRASUTA_PORT || 4783);
process.env.SUPRASUTA_NO_OPEN = '1'; process.env.SUPRASUTA_DESKTOP = '1'; process.env.SUPRASUTA_PORT = String(PORT);
const core = app.isPackaged ? path.join(process.resourcesPath, 'core') : path.join(__dirname, 'core');
let win = null;
const ping = () => new Promise((ok) => { const r = http.get({ host: '127.0.0.1', port: PORT, path: '/ping', timeout: 800 }, (res) => { res.resume(); ok(res.statusCode === 200); }); r.on('error', () => ok(false)); r.on('timeout', () => { r.destroy(); ok(false); }); });
if (!app.requestSingleInstanceLock()) app.quit();
app.on('second-instance', () => { if (win) { if (win.isMinimized()) win.restore(); win.focus(); } });
ipcMain.handle('open-external', (_e, url) => { if (/^https:\/\//.test(String(url))) shell.openExternal(url); });
const isLocal = (u) => new RegExp(`^http://(localhost|127\\.0\\.0\\.1):${PORT}(/|$)`).test(u);
// The helper runs in this process and calls this to save a CV or letter as PDF.
globalThis.suprasutaPdf = async (html) => {
  const w = new BrowserWindow({ show: false, webPreferences: { sandbox: true, contextIsolation: true, javascript: false } });
  try { await w.loadURL('data:text/html;charset=utf-8,' + encodeURIComponent(html)); return await w.webContents.printToPDF({ pageSize: 'A4', margins: { top: 0.67, bottom: 0.67, left: 0.71, right: 0.71 } }); }
  finally { w.destroy(); }
};
async function start() {
  if (await ping()) { dialog.showErrorBox('Suprasuta Job Search', 'Another copy of the Suprasuta helper is already running on this computer. Close it (or restart the computer) and open this app again.'); app.quit(); return; }
  try { await import(pathToFileURL(path.join(core, 'helper', 'src', 'server.js')).href); }
  catch (e) { dialog.showErrorBox('Suprasuta Job Search', 'The app could not start: ' + (e && e.message)); app.quit(); return; }
  for (let i = 0; i < 40 && !(await ping()); i++) await new Promise((r) => setTimeout(r, 150));
  Menu.setApplicationMenu(null);
  win = new BrowserWindow({ width: 1320, height: 880, minWidth: 900, minHeight: 600, title: 'Suprasuta Job Search', icon: path.join(__dirname, 'build', 'icon.ico'), backgroundColor: '#ffffff', webPreferences: { preload: path.join(__dirname, 'preload.cjs'), contextIsolation: true, nodeIntegration: false, sandbox: true } });
  win.webContents.setWindowOpenHandler(({ url }) => { if (/^https?:\/\//.test(url) && !isLocal(url)) shell.openExternal(url); return { action: 'deny' }; });
  win.webContents.on('will-navigate', (e, url) => { if (!isLocal(url)) { e.preventDefault(); if (/^https?:\/\//.test(url)) shell.openExternal(url); } });
  win.on('closed', () => { win = null; });
  win.loadURL(`http://localhost:${PORT}/`);
}
app.whenReady().then(start);
app.on('window-all-closed', () => app.quit());
