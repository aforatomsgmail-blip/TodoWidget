'use strict';
const { app, BrowserWindow, Menu, globalShortcut, ipcMain, net, session, screen, shell } = require('electron');
const path = require('path');
const fs = require('fs');
const http = require('http');
const os = require('os');

// Group projects copy attached files straight between members' computers; inside one home network that only works
// when the two programs may tell each other their local addresses (sent encrypted, to group members only).
// one switch holds every feature that is turned off (a second appendSwitch would replace the first);
// the spare renderer is an idle extra process this small program never needs
app.commandLine.appendSwitch('disable-features', 'WebRtcHideLocalIpsWithMdns,SpareRendererForSitePerProcess');
// Low RAM mode (a setting) is read before the program is ready, because switching off graphics acceleration has to happen that early
let lowAtStart = false;
try { lowAtStart = JSON.parse(fs.readFileSync(path.join(app.getPath('userData'), 'todo-data.json'), 'utf8')).prefs.lowRam === true; } catch (e) { /* first start, or no settings yet */ }
if (lowAtStart) app.disableHardwareAcceleration();
function lowRam() { return state.prefs.lowRam === true; }
const VERSION = (() => { try { return require('./package.json').version; } catch (e) { return app.getVersion(); } })();
let update = null;

const WIDTH = 400;
const DOCK_WIDTH = 340;   // Locked In: a narrow strip at the bottom-right of the screen
let docked = false;
let dockPos = null;       // Locked In: where the person dragged the strip to (forgotten when Locked In is left)
let big = false;          // the big screen: a normal large window in the middle of the display, not kept on top
const UI_DIR = path.join(__dirname, 'ui');
const TYPES = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8', '.png': 'image/png', '.gif': 'image/gif', '.webp': 'image/webp', '.jpg': 'image/jpeg', '.woff2': 'font/woff2' };

let win = null;
let port = 0;
let saveTimer = null;
const state = { items: [], prefs: {}, bounds: null };

// Small diagnostic log next to the program (or in the user data folder when run from source).
const APP_DIR = app.isPackaged ? path.dirname(process.execPath) : app.getPath('userData');
const LOG_FILE = path.join(APP_DIR, 'player-log.txt');
const PHONE_LOG = path.join(APP_DIR, 'phone-log.txt');
function log(...parts) {
  try {
    fs.appendFileSync(LOG_FILE, new Date().toISOString() + ' ' + parts.map((x) => (typeof x === 'string' ? x : JSON.stringify(x))).join(' ') + '\n');
  } catch (e) { /* logging is best effort */ }
}
function trimLog() {
  try { if (fs.statSync(LOG_FILE).size > 200000) fs.writeFileSync(LOG_FILE, ''); } catch (e) { /* no log yet */ }
}

// YouTube's embedded player is picky about unusual browsers: present as plain Chrome.
app.userAgentFallback = app.userAgentFallback.replace(/\s(?:Electron|TodoWidget|todo-widget)\/\S+/gi, '');

function dataFile() { return path.join(app.getPath('userData'), 'todo-data.json'); }

function readState(file) {
  const s = JSON.parse(fs.readFileSync(file, 'utf8'));
  if (!s || typeof s !== 'object') throw new Error('bad data file');
  state.items = Array.isArray(s.items) ? s.items : [];
  state.prefs = s.prefs && typeof s.prefs === 'object' ? s.prefs : {};
  state.bounds = s.bounds && typeof s.bounds === 'object' ? s.bounds : null;
}
function load() {
  try { readState(dataFile()); }
  catch (e) { try { readState(dataFile() + '.bak'); } catch (e2) { /* first run */ } }
}
function flush() {
  clearTimeout(saveTimer); saveTimer = null;
  try {
    const file = dataFile(), tmp = file + '.tmp';
    fs.mkdirSync(path.dirname(file), { recursive: true });
    fs.writeFileSync(tmp, JSON.stringify(state));
    try { if (fs.existsSync(file)) fs.copyFileSync(file, file + '.bak'); } catch (e) { /* keep going */ }
    fs.renameSync(tmp, file);
  } catch (e) { console.error('save failed:', e.message); }
}
function persist() { if (!saveTimer) saveTimer = setTimeout(flush, 300); }

// The page is served from 127.0.0.1 (not file://) so the YouTube player gets a normal web origin.
function serve() {
  return new Promise((resolve, reject) => {
    const server = http.createServer((req, res) => {
      if (req.method !== 'GET') { res.writeHead(405); return res.end(); }
      let p = '/';
      try { p = decodeURIComponent((req.url || '/').split('?')[0]); } catch (e) { /* use root */ }
      if (p === '/') p = '/index.html';
      if (p === '/user/mascot') {
        const mf = mascotFile();
        if (!mf) { res.writeHead(404); return res.end(); }
        return fs.readFile(mf, (err, buf) => {
          if (err) { res.writeHead(404); return res.end(); }
          res.writeHead(200, { 'Content-Type': TYPES[path.extname(mf)] || 'application/octet-stream', 'Cache-Control': 'no-store' });
          res.end(buf);
        });
      }
      if (p.startsWith('/user/pic/')) {
        const pf = picPath(p.slice(10));
        if (!pf) { res.writeHead(404); return res.end(); }
        return fs.readFile(pf, (err, buf) => {
          if (err) { res.writeHead(404); return res.end(); }
          res.writeHead(200, { 'Content-Type': TYPES[path.extname(pf)] || 'application/octet-stream', 'Cache-Control': 'max-age=86400' });
          res.end(buf);
        });
      }
      const file = path.normalize(path.join(UI_DIR, p));
      if (!file.startsWith(UI_DIR + path.sep)) { res.writeHead(403); return res.end(); }
      fs.readFile(file, (err, buf) => {
        if (err) { res.writeHead(404); return res.end(); }
        res.writeHead(200, { 'Content-Type': TYPES[path.extname(file)] || 'application/octet-stream', 'Cache-Control': 'no-store' });
        res.end(buf);
      });
    });
    server.on('error', reject);
    server.listen(0, '127.0.0.1', () => resolve(server.address().port));
  });
}

function startPosition() {
  const b = state.bounds;
  if (b && Number.isFinite(b.x) && Number.isFinite(b.y)) {
    const ok = screen.getAllDisplays().some((d) => {
      const a = d.workArea;
      return b.x >= a.x - WIDTH + 80 && b.x <= a.x + a.width - 80 && b.y >= a.y && b.y <= a.y + a.height - 80;
    });
    if (ok) return { x: Math.round(b.x), y: Math.round(b.y) };
  }
  const a = screen.getPrimaryDisplay().workArea;
  return { x: a.x + a.width - WIDTH - 24, y: a.y + 24 };
}
function rememberPosition() {
  if (!win || win.isDestroyed() || win.isMinimized() || docked || big) return;
  const b = win.getBounds();
  state.bounds = { x: b.x, y: b.y };
  persist();
}

// 'screen-saver' is the highest level: above the taskbar and borderless-fullscreen windows.
// Windows sometimes drops a window out of the topmost band, so this is re-asserted.
let topMark = '';
function keepOnTop() {
  if (!win || win.isDestroyed()) return;
  const pinned = !big && (docked || state.prefs.pin !== false);
  if (big && win.isAlwaysOnTop()) win.setAlwaysOnTop(false);
  if (pinned && !win.isMinimized() && win.isVisible()) {
    win.setAlwaysOnTop(true, 'screen-saver');
    // Raise above other always-on-top windows too, without taking the keyboard.
    if (!win.isFocused()) win.moveTop();
  }
  const mark = [pinned, win.isAlwaysOnTop(), win.isVisible(), win.isMinimized()].join('|');
  if (mark !== topMark) { topMark = mark; log('top', { pinned: pinned, onTop: win.isAlwaysOnTop(), visible: win.isVisible(), minimized: win.isMinimized() }); }
}

const ZOOMS = [0.85, 1, 1.15];
function zoomNow() { const z = Number(state.prefs.zoom); return ZOOMS.includes(z) ? z : 1; }

/* ---------- backups: copies of the data file kept next to the program ---------- */
const BACKUP_DIR = path.join(APP_DIR, 'backups');
function backup(tag) {
  try {
    fs.mkdirSync(BACKUP_DIR, { recursive: true });
    const stamp = new Date().toISOString().replace(/[:T]/g, '-').slice(0, 19);
    const file = path.join(BACKUP_DIR, 'todo-' + stamp + '-' + tag + '.json');
    fs.writeFileSync(file, JSON.stringify(state));
    const all = fs.readdirSync(BACKUP_DIR).filter((f) => /^todo-.*\.json$/.test(f)).sort();
    while (all.length > 12) { try { fs.unlinkSync(path.join(BACKUP_DIR, all.shift())); } catch (e) { break; } }
    return file;
  } catch (e) { log('backup failed', e.message); return null; }
}
function autoBackup() {
  const music = state.prefs.music;
  if (!state.items.length && !(music && Array.isArray(music.lists) && music.lists.some((l) => l && l.songs && l.songs.length))) return;
  try {
    const newest = fs.readdirSync(BACKUP_DIR).filter((f) => /-auto\.json$/.test(f)).sort().pop();
    if (newest && Date.now() - fs.statSync(path.join(BACKUP_DIR, newest)).mtimeMs < 6 * 3600 * 1000) return;
  } catch (e) { /* no backups yet */ }
  backup('auto');
}

function createWindow() {
  const pos = startPosition();
  const pinned = state.prefs.pin !== false;
  win = new BrowserWindow({
    x: pos.x, y: pos.y, width: Math.round(WIDTH * zoomNow()), height: 560,
    frame: false, transparent: true, backgroundColor: '#00000000', hasShadow: false,
    resizable: false, maximizable: false, fullscreenable: false,
    alwaysOnTop: pinned, show: false, title: 'TodoWidget',
    icon: path.join(__dirname, 'icon.png'),
    webPreferences: {
      preload: path.join(__dirname, 'preload.js'),
      contextIsolation: true, nodeIntegration: false, sandbox: true,
      autoplayPolicy: 'no-user-gesture-required', backgroundThrottling: false, spellcheck: false
    }
  });
  keepOnTop();
  win.on('show', keepOnTop);
  win.on('restore', keepOnTop);
  win.on('blur', () => setTimeout(keepOnTop, 60));
  setInterval(keepOnTop, 1500);
  const home = 'http://127.0.0.1:' + port + '/';
  masBase = home;
  win.loadURL(home);
  win.once('ready-to-show', () => { win.show(); if (update) update.started(); });
  ['minimize', 'restore', 'hide', 'show'].forEach((ev) => win.on(ev, () => ytPlace(ytLastS)));
  win.webContents.on('did-finish-load', () => { try { win.webContents.setZoomFactor(zoomNow()); } catch (e) { /* keep default */ } });
  win.on('moved', rememberPosition);
  win.on('move', dockMoved);
  win.on('moved', dockMoved);
  win.on('close', () => { rememberPosition(); flush(); });
  win.on('closed', () => { win = null; rendererReady = false; ytDestroy(); masDestroy(); });
  win.on('move', masPlace);
  ['minimize', 'hide'].forEach((ev) => win.on(ev, () => masShow(null)));
  win.webContents.setWindowOpenHandler(({ url }) => {
    if (/^https?:\/\//i.test(url)) shell.openExternal(url);
    return { action: 'deny' };
  });
  win.webContents.on('will-navigate', (e, url) => { if (!url.startsWith(home)) e.preventDefault(); });
  win.webContents.on('did-start-loading', () => { rendererReady = false; });
  if (process.env.TW_SMOKE) { try { require('./smoke.js')(win, state, dataFile, flush, () => yt, LOG_FILE, IMPORT_FILE); } catch (e) { console.error('smoke:', e); } }
}

function mine(e) { return win && !win.isDestroyed() && e.sender === win.webContents; }

/* ---------- import: an import.json placed next to the program adds projects and tasks ----------
   Shape: {"projects":[{"name":"...","collapsed":true,"tasks":["...", "..."]}]}. The file is removed once read. */
const IMPORT_FILE = path.join(APP_DIR, 'import.json');
let rendererReady = false, importTimer = null, importTries = 0;
function newId(prefix, n) { return prefix + n.toString(36) + Math.random().toString(36).slice(2, 7); }
function readImport() {
  let raw;
  try { raw = fs.readFileSync(IMPORT_FILE, 'utf8'); } catch (e) { return null; }
  let data;
  try { data = JSON.parse(raw.replace(/^\uFEFF/, '')); } catch (e) { return 'retry'; }
  try { fs.unlinkSync(IMPORT_FILE); }
  catch (e) { try { fs.renameSync(IMPORT_FILE, IMPORT_FILE + '.done'); } catch (e2) { log('import: cannot remove the file, skipped'); return null; } }
  const out = [];
  let t = Date.now();
  const projects = Array.isArray(data && data.projects) ? data.projects.slice(0, 100) : [];
  // Optional "work": the folder these projects go in (found by name, or created).
  let workId = null;
  if (data && typeof data.work === 'string' && data.work.trim()) {
    const wname = data.work.trim().slice(0, 300);
    const found = state.items.find((x) => x && x.type === 'work' && x.name === wname);
    if (found) workId = found.id;
    else { workId = newId('w', t); out.push({ id: workId, type: 'work', name: wname, created: t++, collapsed: false }); }
  }
  for (const p of projects) {
    if (!p || typeof p.name !== 'string' || !p.name.trim()) continue;
    const pid = newId('p', t);
    const proj = { id: pid, type: 'project', name: p.name.trim().slice(0, 300), created: t++, collapsed: !!p.collapsed };
    if (workId) proj.work = workId;
    out.push(proj);
    for (const task of (Array.isArray(p.tasks) ? p.tasks.slice(0, 300) : [])) {
      const text = typeof task === 'string' ? task : (task && task.text);
      if (typeof text !== 'string' || !text.trim()) continue;
      out.push({ id: newId('t', t), text: text.trim().slice(0, 300), done: false, created: t++, doneAt: null, project: pid });
    }
  }
  log('import', { projects: out.filter((x) => x.type === 'project').length, tasks: out.filter((x) => x.type !== 'project').length });
  return out;
}
function runImport() {
  const added = readImport();
  if (added === 'retry') { if (++importTries <= 5) { clearTimeout(importTimer); importTimer = setTimeout(runImport, 600); } return; }
  importTries = 0;
  if (!added || !added.length) return;
  // While the page is open it owns the list, so hand the new items to it; before that, add them directly.
  if (rendererReady && win && !win.isDestroyed()) win.webContents.send('data:import', added);
  else { state.items = state.items.concat(added); persist(); }
}
function watchImport() {
  try {
    fs.watch(APP_DIR, (event, name) => {
      if (!name || String(name).toLowerCase() !== 'import.json') return;
      clearTimeout(importTimer); importTimer = setTimeout(runImport, 400);
    });
  } catch (e) { log('import: cannot watch the folder'); }
}

ipcMain.handle('data:get', (e) => {
  if (!mine(e)) return { items: [], prefs: {} };
  rendererReady = true;
  let area = 0;
  try { area = screen.getDisplayMatching(win.getBounds()).workAreaSize.height; } catch (err) { /* unknown */ }
  return { items: state.items, prefs: state.prefs, area: area };
});
ipcMain.on('data:items', (e, items) => {
  if (!mine(e) || !Array.isArray(items)) return;
  try { if (JSON.stringify(items).length > 8e6) return; } catch (err) { return; }
  state.items = items; persist();
});
ipcMain.on('prefs:set', (e, key, value) => {
  if (!mine(e) || typeof key !== 'string' || key.length > 40) return;
  state.prefs[key] = value; persist();
  if (key === 'lockVideo' || key === 'lowRam' || key === 'lockKind') ytPlace(ytLastS);
});
function sizeTo(h) {
  h = Math.round(Number(h));
  if (!(h > 0) || !win || win.isDestroyed() || big) return;
  if (docked) { dockNow(Math.round(h * zoomNow())); return; }
  const b = win.getBounds();
  const area = screen.getDisplayMatching(b).workAreaSize;
  const z = zoomNow(), width = Math.round(WIDTH * z);
  h = Math.max(120, Math.min(Math.round(h * z), area.height - 20));
  if (b.height === h && b.width === width) return;
  win.setBounds({ x: b.x, y: b.y, width: width, height: h });
}
ipcMain.on('win:size', (e, h) => { if (mine(e)) sizeTo(h); });
// growing: the page waits for this answer, so the window is already tall enough when the new rows are painted
ipcMain.on('win:grow', (e, h) => { try { if (mine(e)) sizeTo(h); } catch (err) { /* keep the old size */ } finally { e.returnValue = true; } });
// Locked In: the window becomes a narrow strip that sits at the bottom-right corner, above everything.
function dockNow(height) {
  if (!win || win.isDestroyed()) return;
  let a;
  try { a = screen.getDisplayMatching(win.getBounds()).workArea; } catch (err) { a = screen.getPrimaryDisplay().workArea; }
  const width = Math.round(DOCK_WIDTH * zoomNow());
  const h = Math.max(40, Math.min(Math.round(height) || 64, a.height - 20));
  // the usual spot is the bottom-right corner; after a drag the strip stays where it was put
  const x = dockPos ? Math.max(a.x, Math.min(dockPos.x, a.x + a.width - width)) : a.x + a.width - width - 10;
  const y = dockPos ? Math.max(a.y, Math.min(dockPos.y, a.y + a.height - h)) : a.y + a.height - h - 10;
  dockSet = { x: x, y: y };
  win.setBounds({ x: x, y: y, width: width, height: h });
  ytPlace(ytLastS);
}
let dockSet = null;
function dockMoved() {
  if (!docked || !win || win.isDestroyed()) return;
  const b = win.getBounds();
  if (dockSet && (b.x !== dockSet.x || b.y !== dockSet.y)) { dockPos = { x: b.x, y: b.y }; dockSet = { x: b.x, y: b.y }; }
  ytPlace(ytLastS);
}
// The big screen: the widget's column on the left and a workspace beside it (the page draws it; this sizes the window).
ipcMain.on('win:big', (e, on) => {
  if (!mine(e) || !win || win.isDestroyed()) return;
  masShow(null);
  on = !!on;
  if (on === big) return;
  if (on) {
    rememberPosition();
    docked = false; big = true;
    let a;
    try { a = screen.getDisplayMatching(win.getBounds()).workArea; } catch (err) { a = screen.getPrimaryDisplay().workArea; }
    const w = Math.min(a.width - 24, 1500), h = Math.min(a.height - 24, 920);
    win.setAlwaysOnTop(false);
    win.setBounds({ x: a.x + Math.round((a.width - w) / 2), y: a.y + Math.round((a.height - h) / 2), width: w, height: h });
  } else {
    big = false;
    const pos = startPosition();
    win.setBounds({ x: pos.x, y: pos.y, width: Math.round(WIDTH * zoomNow()), height: 560 });
    if (state.prefs.pin !== false) { win.setAlwaysOnTop(true, 'screen-saver'); win.moveTop(); }
  }
  ytPlace(ytLastS);
  log('big', on);
});
ipcMain.on('win:lockin', (e, on) => {
  if (mine(e)) masShow(null);
  if (!mine(e) || !win || win.isDestroyed()) return;
  on = !!on;
  if (on === docked) return;
  if (on) {
    rememberPosition();
    docked = true; dockPos = null;
    win.setAlwaysOnTop(true, 'screen-saver');
    dockNow(64);
    win.moveTop();
  } else {
    docked = false;
    const pos = startPosition(), b = win.getBounds();
    win.setBounds({ x: pos.x, y: pos.y, width: Math.round(WIDTH * zoomNow()), height: b.height });
    if (state.prefs.pin === false) win.setAlwaysOnTop(false);
  }
  ytPlace(ytLastS);
  log('lockin', on);
});
ipcMain.on('win:zoom', (e, z) => {
  if (!mine(e)) return;
  z = Number(z);
  if (!ZOOMS.includes(z)) return;
  state.prefs.zoom = z; persist();
  try { win.webContents.setZoomFactor(z); } catch (err) { /* keep going */ }
  const b = win.getBounds();
  if (big) return;
  if (docked) { dockNow(b.height); return; }
  win.setBounds({ x: b.x, y: b.y, width: Math.round(WIDTH * z), height: b.height });
});
ipcMain.handle('app:autostart', (e, set) => {
  if (!mine(e)) return false;
  try {
    if (typeof set === 'boolean') app.setLoginItemSettings({ openAtLogin: set });
    return !!app.getLoginItemSettings().openAtLogin;
  } catch (err) { return false; }
});
ipcMain.handle('app:backup', (e) => { if (!mine(e)) return null; flush(); return backup('manual'); });

/* ---------- sync with the phone app over the home Wi-Fi ----------
   Off until switched on in settings. The phone posts its data with the 6-digit code; the page merges and answers. */
const SYNC_PORT = 47822;
let syncServer = null, syncSeq = 0, syncFails = 0, syncLockedUntil = 0;
const syncWaiting = new Map();
function lanIps() {
  const out = [];
  const nets = os.networkInterfaces();
  for (const name of Object.keys(nets)) for (const n of nets[name] || []) if (n && n.family === 'IPv4' && !n.internal) out.push(n.address);
  return out;
}
function syncCode() {
  if (!/^\d{6}$/.test(String(state.prefs.syncPin || ''))) { state.prefs.syncPin = String(Math.floor(100000 + Math.random() * 900000)); persist(); }
  return state.prefs.syncPin;
}
function syncInfo() { return { on: !!syncServer, ips: lanIps(), port: SYNC_PORT, code: syncCode() }; }
function syncReply(res, status, body) {
  const text = JSON.stringify(body);
  res.writeHead(status, { 'Content-Type': 'application/json; charset=utf-8', 'Content-Length': Buffer.byteLength(text) });
  res.end(text);
}
function syncHandle(req, res) {
  let url;
  try { url = new URL(req.url, 'http://x'); } catch (e) { return syncReply(res, 400, { error: 'bad request' }); }
  if (Date.now() < syncLockedUntil) return syncReply(res, 429, { error: 'locked' });
  if (url.searchParams.get('code') !== syncCode()) {
    if (++syncFails >= 10) { syncFails = 0; syncLockedUntil = Date.now() + 5 * 60000; log('sync locked after wrong codes'); }
    return syncReply(res, 403, { error: 'wrong code' });
  }
  syncFails = 0;
  if (req.method === 'GET' && url.pathname === '/ping') return syncReply(res, 200, { ok: true, name: os.hostname() });
  // the phone app hands over its own notes so problems on the phone can be read next to this program
  if (req.method === 'POST' && url.pathname === '/log') {
    const parts = []; let got = 0;
    req.on('data', (c) => { got += c.length; if (got > 2e5) { req.destroy(); return; } parts.push(c); });
    req.on('end', () => {
      try {
        const text = String(JSON.parse(Buffer.concat(parts).toString('utf8')).text || '').slice(0, 150000);
        try { if (fs.statSync(PHONE_LOG).size > 400000) fs.writeFileSync(PHONE_LOG, ''); } catch (e) { /* no file yet */ }
        if (text) fs.appendFileSync(PHONE_LOG, text.replace(/\r/g, '') + (text.endsWith('\n') ? '' : '\n'));
      } catch (e) { /* not worth failing a sync over */ }
      syncReply(res, 200, { ok: true });
    });
    return;
  }
  if (req.method !== 'POST' || url.pathname !== '/sync') return syncReply(res, 404, { error: 'not found' });
  const chunks = []; let size = 0;
  req.on('data', (c) => { size += c.length; if (size > 8e6) { req.destroy(); return; } chunks.push(c); });
  req.on('end', () => {
    let payload = null;
    try { payload = JSON.parse(Buffer.concat(chunks).toString('utf8')); } catch (e) { return syncReply(res, 400, { error: 'bad json' }); }
    if (!rendererReady || !win || win.isDestroyed()) return syncReply(res, 503, { error: 'not ready' });
    const id = ++syncSeq;
    const timer = setTimeout(() => { if (syncWaiting.delete(id)) syncReply(res, 504, { error: 'timeout' }); }, 6000);
    syncWaiting.set(id, (merged) => { clearTimeout(timer); if (merged) syncReply(res, 200, merged); else syncReply(res, 500, { error: 'merge failed' }); });
    win.webContents.send('sync:in', id, payload);
  });
}
function syncStart() {
  if (syncServer) return;
  const server = http.createServer(syncHandle);
  server.on('error', (e) => { log('sync server error', e.message); if (syncServer === server) syncServer = null; });
  server.listen(SYNC_PORT, '0.0.0.0', () => log('sync listening', SYNC_PORT));
  syncServer = server;
}
function syncStop() { if (syncServer) { try { syncServer.close(); } catch (e) { /* already closed */ } syncServer = null; } }
ipcMain.on('sync:out', (e, id, merged) => { if (!mine(e)) return; const done = syncWaiting.get(id); if (done) { syncWaiting.delete(id); done(merged); } });
ipcMain.handle('sync:info', (e) => (mine(e) ? syncInfo() : null));
ipcMain.handle('sync:set', (e, on) => {
  if (!mine(e)) return null;
  state.prefs.syncOn = !!on; persist();
  if (on) syncStart(); else syncStop();
  return syncInfo();
});

/* ---------- keyboard media keys, only while the widget has a song loaded ---------- */
const MEDIA = { MediaPlayPause: 'toggle', MediaNextTrack: 'next', MediaPreviousTrack: 'prev', MediaStop: 'stop' };
let mediaOn = false;
ipcMain.on('media:use', (e, on) => {
  if (!mine(e)) return;
  on = !!on;
  if (on === mediaOn) return;
  mediaOn = on;
  for (const key of Object.keys(MEDIA)) {
    try {
      if (on) globalShortcut.register(key, () => { if (win && !win.isDestroyed()) win.webContents.send('media:key', MEDIA[key]); });
      else globalShortcut.unregister(key);
    } catch (err) { /* this key is not available */ }
  }
});
ipcMain.on('win:pin', (e, on) => {
  if (!mine(e)) return;
  state.prefs.pin = !!on; persist();
  if (on) { win.setAlwaysOnTop(true, 'screen-saver'); win.moveTop(); } else { win.setAlwaysOnTop(false); }
});
ipcMain.on('win:min', (e) => { if (mine(e)) win.minimize(); });

/* ---------- YouTube: the real watch page in a hidden window ----------
   The embedded player refuses most music ("owner disabled embedding"), so links are opened
   on youtube.com itself, out of sight, and driven through the page's own player. */
const YT_HOME = /^https:\/\/([a-z0-9-]+\.)?(youtube\.com|google\.com|google\.co\.[a-z]+)\//i;
const YT_STATUS = `(function(){
  try{document.documentElement.classList.toggle('tw-video',!!window.__twVideo)}catch(e){}
  if(!window.__twAds){window.__twAds=setInterval(function(){try{
    var p=document.getElementById('movie_player'),v=document.querySelector('video.html5-main-video')||document.querySelector('video');
    if(!p||!v)return;
    if(p.classList.contains('ad-showing')){
      if(!v.muted){v.muted=true;window.__twMuted=true}
      var bs=p.querySelectorAll('button');
      for(var i=0;i<bs.length;i++){if(/skip/i.test((bs[i].className||'')+' '+(bs[i].id||'')))bs[i].click()}
      if(isFinite(v.duration)&&v.duration>0&&v.currentTime<v.duration-0.2)v.currentTime=v.duration;
      if(v.loop)v.loop=false;
    }else{
      if(window.__twMuted){window.__twMuted=false;v.muted=false;if(p.unMute)p.unMute()}
      var lp=window.__twLoop!==false;
      if(v.loop!==lp)v.loop=lp;
      if(!lp&&!window.__twEnded&&isFinite(v.duration)&&v.duration>1&&(v.ended||v.duration-v.currentTime<0.35)){window.__twEnded=true;v.pause()}
    }
  }catch(e){}},150)}
  var p=document.getElementById('movie_player'),v=document.querySelector('video.html5-main-video')||document.querySelector('video');
  var ad=!!(p&&p.classList&&p.classList.contains('ad-showing'));
  var has=!!v&&(v.readyState>0||!!v.currentSrc);
  var d=null;try{d=p&&p.getVideoData?p.getVideoData():null}catch(e){}
  var st=-1;try{st=p&&p.getPlayerState?p.getPlayerState():-1}catch(e){}
  try{var q=window.__twQ||'auto';if(st>0&&!ad&&p&&p.setPlaybackQualityRange){var qk=q+'|'+(d&&d.video_id||'');if(window.__twQd!==qk){if(q==='auto'){try{localStorage.removeItem('yt-player-quality')}catch(e){}}p.setPlaybackQualityRange(q,q);window.__twQd=qk}}}catch(e){}
  var err='';
  if(document.querySelector('ytd-watch-flexy[player-unavailable]')){
    var r=document.querySelector('yt-playability-error-supported-renderers');
    err=((r&&r.textContent)||'unavailable').replace(/\\s+/g,' ').trim().slice(0,90)||'unavailable';
  }else{
    var pe=document.querySelector('.ytp-error');
    if(pe&&pe.offsetParent!==null)err=(pe.textContent||'error').replace(/\\s+/g,' ').trim().slice(0,90);
  }
  return {has:has,state:st,paused:v?v.paused:true,t:v?v.currentTime||0:0,d:v&&isFinite(v.duration)?v.duration:0,
    id:d&&d.video_id?d.video_id:'',title:d&&d.title?d.title:'',artist:d&&d.author?d.author:'',ad:ad,err:err,ended:!!window.__twEnded,host:location.hostname};
})()`;
function ytJS(body) {
  return `(function(){var p=document.getElementById('movie_player'),v=document.querySelector('video.html5-main-video')||document.querySelector('video');try{${body}}catch(e){}})()`;
}
const YT_PLAY = ytJS("if(p&&p.playVideo){p.playVideo()}else if(v){v.play()}");
const YT_PAUSE = ytJS("if(p&&p.pauseVideo){p.pauseVideo()}else if(v){v.pause()}");

// Only the development self test points this somewhere else.
const YT_WATCH = (process.env.TW_SMOKE && process.env.TW_YT_BASE) || 'https://www.youtube.com/watch?v=';

// What the hidden page never needs is switched off to save memory: comments, the suggestions column, the
// site header and the player's own buttons. With tw-video on <html> the picture alone fills the window.
const YT_CSS = `#secondary,#below,#comments,#related,#masthead-container,ytd-comments,ytd-live-chat-frame,.ytp-ce-element,.ytp-endscreen-content,.ytp-pause-overlay,.ytp-chrome-top,.ytp-gradient-top,.ytp-chrome-bottom,.ytp-gradient-bottom{display:none!important}
html.tw-video,html.tw-video body{overflow:hidden!important;background:#000!important}
html.tw-video #movie_player{position:fixed!important;left:0!important;top:0!important;width:100vw!important;height:100vh!important;z-index:2147483000!important;background:#000!important}
html.tw-video #movie_player .html5-video-container{width:100%!important;height:100%!important}
html.tw-video #movie_player video{width:100%!important;height:100%!important;left:0!important;top:0!important;object-fit:contain!important}`;
// Picture quality is left to YouTube (the sound stays exactly as on the site); only the small Locked In picture asks for 360p.
const YT_IDLE_MS = 10 * 60 * 1000;   // a song left paused this long: the page is closed, and reopened at the same second on play

let yt = null, ytPoll = null, ytBusy = false, ytSesReady = false;
let ytId = null, ytWant = false, ytSeen = false, ytVol = 0.8, ytVolSet = false, ytKick = 0, ytLast = '', ytLoop = true;
let ytLastS = null, ytMode = 'hidden', ytSleep = null, ytIdleAt = 0;

function ytSend(s) { if (win && !win.isDestroyed()) win.webContents.send('yt:state', s); }
function ytRun(js) {
  if (!yt || yt.isDestroyed()) return Promise.resolve(null);
  return yt.webContents.executeJavaScript(js, true).catch(() => null);
}
function ytVolume() {
  const n = Math.round(Math.max(0, Math.min(1, ytVol)) * 100);
  return ytRun(ytJS(`if(p&&p.setVolume){p.setVolume(${n});if(${n}>0&&p.isMuted&&p.isMuted()&&!p.classList.contains('ad-showing'))p.unMute()}else if(v){v.volume=${n}/100;v.muted=false}`));
}
function ytVideoOn() { return docked && !lowRam() && state.prefs.lockKind !== 'tasks' && state.prefs.lockVideo !== false; }
function ytWindow() {
  if (yt && !yt.isDestroyed()) return yt;
  yt = new BrowserWindow({
    show: false, width: 800, height: 520, frame: false, thickFrame: false, hasShadow: false, resizable: false,
    skipTaskbar: true, title: 'TodoWidget player', backgroundColor: '#000000',
    webPreferences: {
      partition: 'persist:youtube', contextIsolation: true, nodeIntegration: false, sandbox: true,
      autoplayPolicy: 'no-user-gesture-required', backgroundThrottling: false, spellcheck: false
    }
  });
  ytMode = 'hidden';
  const ses = yt.webContents.session;
  ses.setPermissionRequestHandler((wc, permission, cb) => cb(false));
  // thumbnails and channel pictures of a page nobody looks at
  if (!ytSesReady) { ytSesReady = true; ses.webRequest.onBeforeRequest({ urls: ['https://i.ytimg.com/*', 'https://yt3.ggpht.com/*'] }, (d, cb) => cb({ cancel: d.resourceType === 'image' })); }
  yt.webContents.setWindowOpenHandler(() => ({ action: 'deny' }));
  yt.webContents.on('will-navigate', (e, url) => { if (!YT_HOME.test(url)) e.preventDefault(); });
  yt.webContents.on('dom-ready', () => { if (yt && !yt.isDestroyed()) yt.webContents.insertCSS(YT_CSS).catch(() => {}); });
  yt.webContents.on('did-fail-load', (e, code, desc, url, isMainFrame) => {
    if (!isMainFrame || code === -3) return;
    log('yt load failed', code, desc);
    ytSend({ fail: desc || String(code), id: ytId });
  });
  yt.on('close', (e) => { if (win && !win.isDestroyed()) { e.preventDefault(); yt.hide(); ytMode = 'hidden'; } });
  yt.on('closed', () => { yt = null; ytMode = 'hidden'; });
  return yt;
}
// Where the player window is: out of sight (normal), a small picture sitting on top of the Locked In strip,
// or a real window in the middle of the screen when YouTube asks the person something (consent, sign-in).
function ytPlace(s) {
  if (!yt || yt.isDestroyed()) { ytMode = 'hidden'; return; }
  const ask = !!(s && /consent\.|accounts\.google/.test(s.host || ''));
  const seen = win && !win.isDestroyed() && win.isVisible() && !win.isMinimized();
  const want = ask ? 'ask' : (ytVideoOn() && ytId && s && s.has && seen ? 'video' : 'hidden');
  try {
    if (want === 'video') {
      const b = win.getBounds(), z = zoomNow();
      const w = Math.max(160, b.width - Math.round(26 * z)), h = Math.round(w * 9 / 16);
      const r = { x: b.x + Math.round(15 * z), y: b.y - h + Math.round(4 * z), width: w, height: h }, c = yt.getBounds();
      if (c.x !== r.x || c.y !== r.y || c.width !== r.width || c.height !== r.height) yt.setBounds(r);
    }
    if (want === ytMode) return;
    if (want === 'ask') {
      log('yt needs attention', s.host);
      yt.setIgnoreMouseEvents(false); yt.setFocusable(true); yt.setAlwaysOnTop(false); yt.setSize(800, 600); yt.center(); yt.show();
    } else if (want === 'video') {
      yt.setIgnoreMouseEvents(true); yt.setFocusable(false); yt.setAlwaysOnTop(true, 'screen-saver'); yt.showInactive();
    } else { yt.hide(); }
    ytMode = want;
  } catch (e) { log('yt place failed', e && e.message); }
}
async function ytTick() {
  if (ytBusy || !ytId || !yt || yt.isDestroyed()) return;
  ytBusy = true;
  let s = null;
  const vid = ytVideoOn();
  try { s = await ytRun('window.__twLoop=' + (ytLoop ? 'true' : 'false') + ';window.__twVideo=' + (vid ? 'true' : 'false') + ';window.__twQ="' + (vid ? 'medium' : 'auto') + '";' + YT_STATUS); } finally { ytBusy = false; }
  if (!s || !ytId || !yt || yt.isDestroyed()) return;
  ytLastS = s; ytPlace(s);
  if (s.has && !ytVolSet) { ytVolSet = true; ytVolume(); }
  if (!s.paused) ytSeen = true;
  else if (ytWant && !ytSeen && s.has && !s.err && Date.now() - ytKick > 1500) { ytKick = Date.now(); ytRun(YT_PLAY); }
  const mark = [s.id, s.state, s.paused, s.ad, s.err, s.has, s.ended].join('|');
  if (mark !== ytLast) { ytLast = mark; log('yt', { id: s.id, state: s.state, paused: s.paused, ad: s.ad, has: s.has, ended: s.ended, err: s.err, title: s.title }); }
  ytSend(s);
  // a song left paused: after a while the page is closed to give the memory back; play opens it again at the same second
  if (s.has && s.paused && !ytWant && !s.ad && !s.err && s.id === ytId && ytMode !== 'ask') {
    if (!ytIdleAt) ytIdleAt = Date.now();
    else if (Date.now() - ytIdleAt > (Number(process.env.TW_YT_IDLE_MS) || (lowRam() ? YT_IDLE_MS / 5 : YT_IDLE_MS))) {
      ytSleep = { id: ytId, t: s.ended ? 0 : (s.t || 0) }; ytIdleAt = 0;
      clearInterval(ytPoll); ytPoll = null;
      if (yt && !yt.isDestroyed()) yt.destroy();
      yt = null; ytMode = 'hidden';
      log('yt nap', ytSleep.id, Math.round(ytSleep.t));
    }
  } else { ytIdleAt = 0; }
}
function ytDestroy() {
  clearInterval(ytPoll); ytPoll = null; ytId = null; ytSleep = null; ytLastS = null; ytIdleAt = 0;
  if (yt && !yt.isDestroyed()) yt.destroy();
  yt = null; ytMode = 'hidden';
}
function ytOpen(id, at) {
  ytId = id; ytWant = true; ytSeen = false; ytVolSet = false; ytKick = 0; ytLast = ''; ytSleep = null; ytIdleAt = 0; ytLastS = null;
  at = Math.floor(Number(at) || 0);
  log('yt open', id, at > 0 ? 'at ' + at + 's' : '');
  ytWindow().loadURL(YT_WATCH + id + (at > 0 ? '&t=' + at + 's' : '')).catch(() => { /* reported by did-fail-load */ });
  if (!ytPoll) ytPoll = setInterval(ytTick, 500);
}
ipcMain.on('yt:load', (e, id, vol, at) => {
  if (!mine(e) || typeof id !== 'string' || !/^[\w-]{11}$/.test(id)) return;
  if (typeof vol === 'number' && vol >= 0 && vol <= 1) ytVol = vol;
  ytOpen(id, at);
});
const YT_LIST = (process.env.TW_SMOKE && process.env.TW_YT_LIST_BASE) || 'https://www.youtube.com/playlist?list=';
const YT_LIST_JS = `(function(){
  var out=[],seen={},title='';
  function text(t){if(!t)return '';if(typeof t==='string')return t;if(t.simpleText)return t.simpleText;if(t.content)return t.content;if(t.runs)return t.runs.map(function(x){return x.text}).join('');return ''}
  function secs(s){var p=String(s||'').split(':').map(Number);if(!p.length||p.some(isNaN))return 0;return p.reduce(function(a,b){return a*60+b},0)}
  function badge(o,depth){
    if(!o||typeof o!=='object'||depth>30)return '';
    if(Array.isArray(o)){for(var i=0;i<o.length;i++){var r=badge(o[i],depth+1);if(r)return r}return ''}
    if(o.thumbnailBadgeViewModel&&/^[0-9:]+$/.test(o.thumbnailBadgeViewModel.text||''))return o.thumbnailBadgeViewModel.text;
    for(var k in o){var r2=badge(o[k],depth+1);if(r2)return r2}
    return '';
  }
  function walk(o,depth){
    if(!o||typeof o!=='object'||depth>60)return;
    if(Array.isArray(o)){for(var i=0;i<o.length;i++)walk(o[i],depth+1);return}
    var r=o.playlistVideoRenderer;
    if(r&&r.videoId&&!seen[r.videoId]){seen[r.videoId]=1;out.push({id:r.videoId,title:text(r.title),author:text(r.shortBylineText),dur:parseInt(r.lengthSeconds,10)||0})}
    var l=o.lockupViewModel;
    if(l&&l.contentId&&/VIDEO/.test(l.contentType||'')&&!seen[l.contentId]){
      seen[l.contentId]=1;var m=l.metadata&&l.metadata.lockupMetadataViewModel,a='';
      try{a=m.metadata.contentMetadataViewModel.metadataRows[0].metadataParts[0].text.content||''}catch(e){}
      out.push({id:l.contentId,title:text(m&&m.title),author:a,dur:secs(badge(l.contentImage,0))});
    }
    for(var k in o){if(k!=='playlistVideoRenderer'&&k!=='lockupViewModel')walk(o[k],depth+1)}
  }
  var d=window.ytInitialData;try{walk(d,0)}catch(e){}
  try{title=d.metadata.playlistMetadataRenderer.title||''}catch(e){}
  if(!title)title=(document.title||'').replace(/ - YouTube$/,'');
  return {title:String(title).slice(0,80),songs:out.slice(0,300),ready:!!d};
})()`;
ipcMain.handle('yt:playlist', async (e, id) => {
  if (!mine(e) || typeof id !== 'string' || !/^[\w-]{10,64}$/.test(id)) return null;
  const w = new BrowserWindow({
    show: false, width: 900, height: 700, skipTaskbar: true,
    webPreferences: { partition: 'persist:youtube', contextIsolation: true, nodeIntegration: false, sandbox: true }
  });
  w.webContents.setAudioMuted(true);
  w.webContents.setWindowOpenHandler(() => ({ action: 'deny' }));
  const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
  try {
    await Promise.race([w.loadURL(YT_LIST + id), sleep(20000)]);
    for (let i = 0; i < 16; i++) {
      const r = await w.webContents.executeJavaScript(YT_LIST_JS, true).catch(() => null);
      if (r && r.songs && r.songs.length) { log('yt playlist', id, r.songs.length); return { title: r.title, songs: r.songs }; }
      if (r && r.ready && i >= 3) break;
      await sleep(500);
    }
    log('yt playlist empty', id);
    return null;
  } catch (err) { log('yt playlist failed', id); return null; }
  finally { if (!w.isDestroyed()) w.destroy(); }
});
ipcMain.handle('yt:info', async (e, id) => {
  if (!mine(e) || typeof id !== 'string' || !/^[\w-]{11}$/.test(id)) return null;
  try {
    const r = await net.fetch('https://www.youtube.com/oembed?format=json&url=' + encodeURIComponent('https://www.youtube.com/watch?v=' + id));
    if (!r.ok) return null;
    const j = await r.json();
    return { title: String(j.title || '').slice(0, 200), author: String(j.author_name || '').slice(0, 120) };
  } catch (err) { return null; }
});
// Song search: YouTube's own results page (videos only), read without opening a window.
function ytSearchParse(html) {
  const m = /var ytInitialData\s*=\s*(\{.+?\});\s*<\/script>/s.exec(html);
  if (!m) return null;
  let data;
  try { data = JSON.parse(m[1]); } catch (e) { return null; }
  const out = [], seen = {};
  const text = (t) => (!t ? '' : typeof t === 'string' ? t : t.simpleText || (t.runs ? t.runs.map((x) => x.text).join('') : ''));
  const secs = (s) => { const p = String(s || '').split(':').map(Number); return !p.length || p.some(isNaN) ? 0 : p.reduce((a, b) => a * 60 + b, 0); };
  (function walk(o, depth) {
    if (!o || typeof o !== 'object' || depth > 40 || out.length >= 12) return;
    if (Array.isArray(o)) { for (const x of o) walk(x, depth + 1); return; }
    const r = o.videoRenderer;
    if (r && typeof r.videoId === 'string' && /^[\w-]{11}$/.test(r.videoId)) {
      const dur = secs(text(r.lengthText));   // no length = a live stream, which the player cannot treat as a song
      if (dur > 0 && !seen[r.videoId]) { seen[r.videoId] = 1; out.push({ id: r.videoId, title: text(r.title).slice(0, 200), author: text(r.ownerText || r.longBylineText).slice(0, 120), dur: dur }); }
      return;
    }
    for (const k in o) walk(o[k], depth + 1);
  })(data, 0);
  return out;
}
ipcMain.handle('yt:search', async (e, q) => {
  if (!mine(e) || typeof q !== 'string') return null;
  q = q.trim().slice(0, 120);
  if (!q) return null;
  try {
    const r = await session.fromPartition('persist:youtube').fetch('https://www.youtube.com/results?search_query=' + encodeURIComponent(q) + '&sp=EgIQAQ%253D%253D', { signal: AbortSignal.timeout(15000) });
    if (!r.ok) { log('yt search http', r.status); return null; }
    const songs = ytSearchParse(await r.text());
    log('yt search', songs ? songs.length : 'unreadable');
    return songs;
  } catch (err) { log('yt search failed'); return null; }
});
ipcMain.on('yt:cmd', (e, name, arg) => {
  if (!mine(e)) return;
  if (name === 'vol') { const v = Number(arg); if (v >= 0 && v <= 1) { ytVol = v; ytVolSet = true; ytVolume(); } return; }
  if (name === 'loop') { ytLoop = !!arg; return; }
  if (name === 'stop') { ytWant = false; ytDestroy(); return; }
  if (ytSleep) {   // the page was closed while paused
    if (name === 'play') { const z = ytSleep; ytOpen(z.id, z.t); ytSend({ reload: true, id: z.id }); }
    else if (name === 'seek') { const t = Number(arg); if (t >= 0) ytSleep.t = t; }
    return;
  }
  if (name === 'play') { ytWant = true; ytRun(YT_PLAY); }
  else if (name === 'pause') { ytWant = false; ytRun(YT_PAUSE); }
  else if (name === 'seek') { const t = Number(arg); if (t >= 0) ytRun(ytJS(`if(p&&p.seekTo){p.seekTo(${t},true)}else if(v){v.currentTime=${t}}`)); }
});

/* ---------- the person's own mascot picture (PNG, GIF, WebP or JPG), kept in the data folder ---------- */
function mascotFile() {
  const n = state.prefs.mascotImg;
  return typeof n === 'string' && /^mascot-\d+\.(png|gif|webp|jpg)$/.test(n) ? path.join(app.getPath('userData'), n) : null;
}
function pictureKind(b) {
  if (b[0] === 0x89 && b[1] === 0x50 && b[2] === 0x4e && b[3] === 0x47) return 'png';
  if (b[0] === 0x47 && b[1] === 0x49 && b[2] === 0x46 && b[3] === 0x38) return 'gif';
  if (b[0] === 0xff && b[1] === 0xd8 && b[2] === 0xff) return 'jpg';
  if (b.toString('latin1', 0, 4) === 'RIFF' && b.toString('latin1', 8, 12) === 'WEBP') return 'webp';
  return null;
}
ipcMain.handle('mascot:set', (e, bytes) => {
  if (!mine(e)) return null;
  let buf;
  try { buf = Buffer.from(bytes); } catch (err) { return { error: 'type' }; }
  if (buf.length < 16) return { error: 'type' };
  if (buf.length > 8 * 1024 * 1024) return { error: 'size' };
  const ext = pictureKind(buf);
  if (!ext) return { error: 'type' };
  const old = mascotFile(), name = 'mascot-' + Date.now() + '.' + ext;
  try { fs.writeFileSync(path.join(app.getPath('userData'), name), buf); } catch (err) { log('mascot: could not save', err.message); return { error: 'save' }; }
  if (old) { try { fs.unlinkSync(old); } catch (err) { /* already gone */ } }
  state.prefs.mascotImg = name; persist();
  log('mascot picture', ext, buf.length);
  return { name: name };
});
ipcMain.handle('mascot:clear', (e) => {
  if (!mine(e)) return false;
  const old = mascotFile();
  if (old) { try { fs.unlinkSync(old); } catch (err) { /* already gone */ } }
  delete state.prefs.mascotImg; persist();
  return true;
});

/* ---------- more pictures of the person's own: the big screen's background, and pictures pinned to tasks ----------
   Kept in a folder of their own in the data folder. A task's picture stays on disk while the program runs (so undo works)
   and is swept away at a later start, once no task points to it. */
const PIC_DIR = path.join(app.getPath('userData'), 'pictures');
function picPath(name) { return typeof name === 'string' && /^(bg|task)-[a-z0-9]{6,16}\.(png|gif|webp|jpg)$/.test(name) ? path.join(PIC_DIR, name) : null; }
ipcMain.handle('pic:add', (e, kind, bytes) => {
  if (!mine(e) || (kind !== 'bg' && kind !== 'task')) return null;
  let buf;
  try { buf = Buffer.from(bytes); } catch (err) { return { error: 'type' }; }
  if (buf.length < 16) return { error: 'type' };
  if (buf.length > 8 * 1024 * 1024) return { error: 'size' };
  const ext = pictureKind(buf);
  if (!ext) return { error: 'type' };
  const name = kind + '-' + Date.now().toString(36) + Math.random().toString(36).slice(2, 5) + '.' + ext;
  try { fs.mkdirSync(PIC_DIR, { recursive: true }); fs.writeFileSync(path.join(PIC_DIR, name), buf); } catch (err) { log('picture: could not save', err.message); return { error: 'save' }; }
  if (kind === 'bg') {
    const old = picPath(state.prefs.bigBg);
    if (old) { try { fs.unlinkSync(old); } catch (err) { /* already gone */ } }
    state.prefs.bigBg = name; persist();
  }
  log('picture', kind, ext, buf.length);
  return { name: name };
});
ipcMain.handle('pic:drop', (e, name) => {   // only the background is removed at once
  if (!mine(e) || name !== state.prefs.bigBg) return false;
  const old = picPath(name);
  if (old) { try { fs.unlinkSync(old); } catch (err) { /* already gone */ } }
  delete state.prefs.bigBg; persist();
  return true;
});
function picSweep() {
  try {
    const items = Array.isArray(state.items) ? state.items : [];
    if (!items.length) return;   // an empty list may be a list that failed to load: keep everything
    const used = new Set(items.map((x) => x && x.img).filter(Boolean)), now = Date.now();
    if (state.prefs.bigBg) used.add(state.prefs.bigBg);
    fs.readdirSync(PIC_DIR).forEach((n) => {
      const f = picPath(n);
      if (f && !used.has(n) && now - fs.statSync(f).mtimeMs > 86400000) fs.unlinkSync(f);
    });
  } catch (err) { /* no pictures yet */ }
}

/* ---------- the mascot at the widget's side ----------
   A small window of its own beside the widget (left side; the right side when there is no room), shown only while the mascot
   speaks. Clicks pass straight through it, so it never covers anything the person wants to press. */
let mas = null, masTimer = 0, masUp = false, masBase = '';
const MAS_W = 250, MAS_H = 150;
function masDestroy() { clearTimeout(masTimer); masUp = false; if (mas && !mas.isDestroyed()) mas.destroy(); mas = null; }
function masPlace() {
  if (!masUp || !mas || mas.isDestroyed() || !win || win.isDestroyed()) return false;
  const z = zoomNow(), b = win.getBounds(), w = Math.round(MAS_W * z), h = Math.round(MAS_H * z), lap = Math.round(13 * z);
  let a;
  try { a = screen.getDisplayMatching(b).workArea; } catch (err) { a = screen.getPrimaryDisplay().workArea; }
  const flip = b.x - w + lap < a.x;
  const r = { x: flip ? b.x + b.width - lap : b.x - w + lap, y: Math.max(a.y, Math.min(b.y + Math.round(26 * z), a.y + a.height - h)), width: w, height: h }, c = mas.getBounds();
  if (c.x !== r.x || c.y !== r.y || c.width !== r.width || c.height !== r.height) mas.setBounds(r);
  return flip;
}
function masShow(p) {
  clearTimeout(masTimer);
  if (!p || !win || win.isDestroyed() || docked || big || win.isMinimized() || !win.isVisible() || !masBase) {
    if (masUp && mas && !mas.isDestroyed()) { masUp = false; mas.webContents.executeJavaScript('window.down&&down()', true).catch(() => {}); masTimer = setTimeout(() => { if (!masUp && mas && !mas.isDestroyed()) mas.hide(); }, 520); }
    return;
  }
  const go = () => {
    if (!mas || mas.isDestroyed()) return;
    masUp = true;
    const flip = masPlace(), z = zoomNow();
    try { mas.webContents.setZoomFactor(z); } catch (err) { /* keep default */ }
    mas.setAlwaysOnTop(state.prefs.pin !== false, 'screen-saver');
    const img = typeof p.img === 'string' && mascotFile() ? '/user/mascot?v=' + encodeURIComponent(p.img) : '';
    mas.webContents.executeJavaScript('say(' + JSON.stringify(String(p.text || '').slice(0, 200)) + ',' + JSON.stringify(img) + ',' + (flip ? 'true' : 'false') + ',' + (p.low ? 'true' : 'false') + ')', true).catch(() => {});
    if (!mas.isVisible()) mas.showInactive();
    masTimer = setTimeout(() => masShow(null), 5200);
  };
  if (mas && !mas.isDestroyed()) return go();
  mas = new BrowserWindow({
    show: false, width: MAS_W, height: MAS_H, frame: false, thickFrame: false, transparent: true, backgroundColor: '#00000000', hasShadow: false,
    resizable: false, movable: false, focusable: false, skipTaskbar: true, minimizable: false, maximizable: false, fullscreenable: false,
    webPreferences: { contextIsolation: true, nodeIntegration: false, sandbox: true, backgroundThrottling: false }
  });
  mas.setIgnoreMouseEvents(true);
  mas.webContents.on('will-navigate', (e) => e.preventDefault());
  mas.webContents.setWindowOpenHandler(() => ({ action: 'deny' }));
  mas.webContents.once('did-finish-load', go);
  mas.on('closed', () => { mas = null; masUp = false; });
  mas.loadURL(masBase + 'mascot.html');
}
ipcMain.on('mascot:side', (e, p) => { if (mine(e)) masShow(p && typeof p === 'object' ? p : null); });

/* ---------- updates and a memory note in the log ---------- */
ipcMain.handle('update:state', (e) => (mine(e) ? { version: VERSION, ready: update ? update.ready() : null } : null));
ipcMain.handle('update:check', async (e) => (mine(e) && update ? { version: VERSION, ready: await update.check() } : null));
ipcMain.on('update:restart', (e) => { if (!mine(e)) return; flush(); app.relaunch(); app.quit(); });
function memLog() {
  try {
    const by = {}; let total = 0;
    const player = yt && !yt.isDestroyed() ? yt.webContents.getOSProcessId() : -1;
    app.getAppMetrics().forEach((m) => {
      const mb = ((m.memory && (m.memory.privateBytes || m.memory.workingSetSize)) || 0) / 1024;
      const k = m.type === 'Tab' ? (m.pid === player ? 'player' : 'page') : m.type;
      total += mb; by[k] = Math.round((by[k] || 0) + mb);
    });
    log('mem MB', Math.round(total), by, lowRam() ? 'low-ram' + (lowAtStart ? ' (no gpu)' : '') : '');
  } catch (e) { /* only a note */ }
}
ipcMain.on('win:close', (e) => { if (mine(e)) win.close(); });

if (!app.requestSingleInstanceLock()) {
  app.quit();
} else {
  app.on('second-instance', () => {
    if (!win) return;
    if (win.isMinimized()) win.restore();
    win.show(); win.focus();
  });
  app.whenReady().then(async () => {
    Menu.setApplicationMenu(null);
    session.defaultSession.setPermissionRequestHandler((wc, permission, cb) => cb(false));
    load();
    // Group projects (a shared team board) live in their own file; a failure there must never stop the widget
    try { require('./group.js')({ mine: mine, log: log, send: (channel, payload) => { if (win && !win.isDestroyed()) win.webContents.send(channel, payload); }, parent: () => win }); } catch (e) { log('group: could not start', e && e.message); }
    // One-time reset: an earlier build could leave always-on-top switched off without it being obvious.
    if (!state.prefs.pinReset1) { state.prefs.pin = true; state.prefs.pinReset1 = true; persist(); }
    trimLog();
    log('start', VERSION, process.versions.electron);
    try { update = require('./update.js')({ version: VERSION, log: log, send: (channel, payload) => { if (win && !win.isDestroyed()) win.webContents.send(channel, payload); } }); } catch (e) { log('update: could not start', e && e.message); }
    setTimeout(memLog, 60000); setInterval(memLog, 30 * 60000);
    autoBackup();
    if (state.prefs.syncOn) syncStart();
    runImport();
    watchImport();
    port = await serve();
    picSweep();
    createWindow();
  });
  app.on('before-quit', flush);
  app.on('will-quit', () => { try { globalShortcut.unregisterAll(); } catch (e) { /* nothing registered */ } });
  app.on('window-all-closed', () => app.quit());
}
