'use strict';
const { app, BrowserWindow, ipcMain, dialog, shell, Menu, Notification, powerSaveBlocker, nativeTheme } = require('electron');
const fs = require('fs'), path = require('path');
const E = require('./engine'), F = require('./formats');

if (app.isPackaged) E.setBinDir(path.join(process.resourcesPath, 'bin'));
const COPYRIGHT = '© 2026 HOOMANA MEDIA\nFait avec passion en Polynésie';
let win, blocker = null, pending = [];
const infos = new Map(), jobs = new Map();
const store = () => path.join(app.getPath('userData'), 'reglages.json');
const readStore = () => { try { return JSON.parse(fs.readFileSync(store(), 'utf8')); } catch { return {}; } };

function send(ch, d) { if (win && !win.isDestroyed()) win.webContents.send(ch, d); }
function openPaths(list) { if (win && !win.webContents.isLoading()) { send('add', list); win.show(); } else pending.push(...list); }
const argFiles = (argv) => argv.slice(app.isPackaged ? 1 : 2).filter((a) => !a.startsWith('-') && path.isAbsolute(a) && fs.statSync(a, { throwIfNoEntry: false })?.isFile());

function create() {
  win = new BrowserWindow({
    width: 1240, height: 800, minWidth: 940, minHeight: 620, title: 'Huri Flow', show: false,
    backgroundColor: nativeTheme.shouldUseDarkColors ? '#0c1f2e' : '#dce6ea',
    icon: process.platform === 'linux' ? path.join(__dirname, '..', 'build', 'icon.png') : undefined,
    webPreferences: { preload: path.join(__dirname, 'preload.js'), contextIsolation: true, sandbox: true, nodeIntegration: false },
  });
  win.once('ready-to-show', () => win.show());
  win.webContents.setWindowOpenHandler(() => ({ action: 'deny' }));
  win.webContents.on('will-navigate', (e) => e.preventDefault());
  win.on('close', (e) => {
    if (!jobs.size) return;
    const r = dialog.showMessageBoxSync(win, { type: 'question', buttons: ['Continuer les conversions', 'Arrêter et quitter'], defaultId: 0, cancelId: 0, message: 'Des conversions sont en cours.', detail: 'Si vous quittez, les fichiers inachevés seront supprimés.' });
    if (r === 0) e.preventDefault(); else jobs.forEach((c) => c.abort());
  });
  win.on('closed', () => { win = null; });
  win.loadFile(path.join(__dirname, 'ui', 'index.html'));
}

function about() { dialog.showMessageBox(win, { type: 'none', title: 'À propos', message: `Huri Flow ${app.getVersion()}`, detail: `Convertisseur vidéo tout-en-un.\n\n${COPYRIGHT}\n\nConversion assurée par FFmpeg (licence GPL).`, icon: path.join(__dirname, 'ui', 'logo.png'), buttons: ['Fermer'] }); }
function menu() {
  const add = { label: 'Ajouter des fichiers…', accelerator: 'CmdOrCtrl+O', click: async () => { const l = await pickFiles(); if (l.length) send('add', l); } };
  const edit = { label: 'Édition', submenu: [{ role: 'undo', label: 'Annuler' }, { role: 'redo', label: 'Rétablir' }, { type: 'separator' }, { role: 'cut', label: 'Couper' }, { role: 'copy', label: 'Copier' }, { role: 'paste', label: 'Coller' }, { role: 'selectAll', label: 'Tout sélectionner' }] };
  if (process.platform !== 'darwin') {
    Menu.setApplicationMenu(Menu.buildFromTemplate([{ label: 'Fichier', submenu: [add, { type: 'separator' }, { role: 'quit', label: 'Quitter' }] }, edit, { label: 'Aide', submenu: [{ label: 'À propos de Huri Flow', click: about }] }]));
  } else {
    Menu.setApplicationMenu(Menu.buildFromTemplate([
      { label: 'Huri Flow', submenu: [{ role: 'about', label: 'À propos de Huri Flow' }, { type: 'separator' }, { role: 'hide', label: 'Masquer Huri Flow' }, { role: 'hideOthers', label: 'Masquer les autres' }, { type: 'separator' }, { role: 'quit', label: 'Quitter Huri Flow' }] },
      { label: 'Fichier', submenu: [add, { role: 'close', label: 'Fermer la fenêtre' }] }, edit,
      { label: 'Fenêtre', submenu: [{ role: 'minimize', label: 'Réduire' }, { role: 'zoom', label: 'Agrandir' }, { role: 'togglefullscreen', label: 'Plein écran' }] }]));
  }
}
async function pickFiles() {
  const r = await dialog.showOpenDialog(win, { title: 'Ajouter des fichiers', properties: ['openFile', 'multiSelections'], filters: [{ name: 'Vidéo et audio', extensions: F.INPUT_EXT }, { name: 'Tous les fichiers', extensions: ['*'] }] });
  return r.canceled ? [] : r.filePaths;
}

// Les erreurs traversent l'IPC sous forme de données, pour garder un message propre.
const handle = (n, fn) => ipcMain.handle(n, async (_e, ...a) => { try { return { ok: await fn(...a) }; } catch (e) { return { error: e.message, aborted: !!e.aborted, log: e.log }; } });
async function info(p) { if (!infos.has(p)) infos.set(p, await E.probe(p)); return infos.get(p); }

handle('init', async () => {
  const hw = await E.detectHardware(); const first = pending; pending = [];
  return { formats: { VIDEO: F.VIDEO, AUDIO: F.AUDIO, CODECS: F.CODECS, PRESETS: F.PRESETS }, hw, saved: readStore(), outDir: path.join(app.getPath('videos'), 'Huri Flow'), files: first, version: app.getVersion() };
});
handle('pickFiles', pickFiles);
handle('pickFolder', async (cur) => { const r = await dialog.showOpenDialog(win, { title: 'Dossier de destination', defaultPath: cur, properties: ['openDirectory', 'createDirectory'] }); return r.canceled ? null : r.filePaths[0]; });
handle('pickSubtitle', async () => { const r = await dialog.showOpenDialog(win, { title: 'Choisir un fichier de sous-titres', properties: ['openFile'], filters: [{ name: 'Sous-titres', extensions: ['srt', 'ass', 'ssa', 'vtt'] }] }); return r.canceled ? null : r.filePaths[0]; });
handle('expand', async (list) => {
  const res = [], ext = new Set(F.INPUT_EXT);
  const walk = (p, depth) => {
    const st = fs.statSync(p);
    if (!st.isDirectory()) { if (!depth || ext.has(path.extname(p).slice(1).toLowerCase())) res.push(p); return; }
    if (depth > 6) return;
    for (const n of fs.readdirSync(p).sort((a, b) => a.localeCompare(b, 'fr', { numeric: true }))) if (!n.startsWith('.')) try { walk(path.join(p, n), depth + 1); } catch { /* illisible */ }
  };
  list.forEach((p) => walk(p, 0)); return res.slice(0, 1000);
});
handle('probe', (p) => { infos.delete(p); return info(p); });
handle('thumbs', async (p) => E.thumbs(await info(p)));
handle('frame', async (p, t, edits) => E.frame(await info(p), t, 400, edits));
handle('start', async ({ id, items, settings, outDir }) => {
  const c = new AbortController(); jobs.set(id, c);
  if (blocker === null) blocker = powerSaveBlocker.start('prevent-app-suspension');
  try {
    const list = await Promise.all(items.map(async (i) => ({ info: await info(i.path), edits: i.edits })));
    return await E.convert(list, settings, outDir || path.dirname(items[0].path), { signal: c.signal, onProgress: (p) => send('progress', { id, ...p }) });
  } finally { jobs.delete(id); if (!jobs.size && blocker !== null) { powerSaveBlocker.stop(blocker); blocker = null; } }
});
handle('cancel', (id) => { jobs.get(id)?.abort(); });
handle('reveal', (p) => shell.showItemInFolder(p));
handle('open', (p) => shell.openPath(p));
handle('save', (d) => fs.writeFileSync(store(), JSON.stringify(d)));
handle('overall', (r) => { win?.setProgressBar(r); });
handle('done', (body) => { if (win && !win.isFocused()) { win.flashFrame?.(true); if (Notification.isSupported()) new Notification({ title: 'Huri Flow', body }).show(); } });

if (!app.requestSingleInstanceLock()) app.quit();
else {
  app.setAppUserModelId('com.hoomanamedia.huriflow');
  app.on('second-instance', (_e, argv) => { if (win) { if (win.isMinimized()) win.restore(); win.focus(); } openPaths(argFiles(argv)); });
  app.on('open-file', (e, p) => { e.preventDefault(); openPaths([p]); });
  app.setAboutPanelOptions({ applicationName: 'Huri Flow', applicationVersion: app.getVersion(), copyright: COPYRIGHT, iconPath: path.join(__dirname, 'ui', 'logo.png') });
  app.whenReady().then(() => { pending.push(...argFiles(process.argv)); menu(); create(); app.on('activate', () => { if (!win) create(); }); });
  app.on('window-all-closed', () => { if (process.platform !== 'darwin') app.quit(); });
  app.on('before-quit', () => { /* la fenêtre demande confirmation dans « close » */ });
}
