'use strict';
// Keeps the program current without a reinstall. A small version file on the project's GitHub page names the newest
// app bundle (app-<version>.asar) and its sha256. A newer bundle is downloaded into the user's data folder, checked,
// and boot.js runs it from the next start on. Only the program's own files travel this way, never the Electron runtime.
const { app, net } = require('electron');
const path = require('path');
const fs = require('original-fs');
const crypto = require('crypto');

const HOME = 'https://raw.githubusercontent.com/aforatomsgmail-blip/TodoWidget/main/update/';
// Only the development self test points this somewhere else.
const FEED = (process.env.TW_SMOKE && process.env.TW_UPDATE_BASE) || HOME;

function newer(a, b) {
  const x = String(a).split('.').map(Number), y = String(b).split('.').map(Number);
  for (let i = 0; i < 3; i++) { if ((x[i] || 0) !== (y[i] || 0)) return (x[i] || 0) > (y[i] || 0); }
  return false;
}

module.exports = function (o) {
  const dir = path.join(app.getPath('userData'), 'update'), note = path.join(dir, 'current.json');
  let ready = null, busy = null;
  function current() { try { return JSON.parse(fs.readFileSync(note, 'utf8')); } catch (e) { return null; } }
  // the window is up: this copy works, so its start counter goes back to zero and older bundles are removed
  function started() {
    try {
      const c = current();
      if (c && c.tries) { c.tries = 0; fs.writeFileSync(note, JSON.stringify(c)); }
      const keep = c && !c.bad ? c.file : null;
      (fs.existsSync(dir) ? fs.readdirSync(dir) : []).forEach((n) => { if (/^app-[\d.]+\.asar(\.part)?$/.test(n) && n !== keep) { try { fs.unlinkSync(path.join(dir, n)); } catch (e) { /* in use, next time */ } } });
    } catch (e) { /* tidying only */ }
  }
  async function look() {
    try {
      const r = await net.fetch(FEED + 'version.json', { cache: 'no-store' });
      if (!r.ok) throw new Error('version file ' + r.status);
      const f = await r.json();
      if (!f || !/^\d+\.\d+\.\d+$/.test(f.version) || !/^[a-f0-9]{64}$/.test(f.sha256)) throw new Error('version file unreadable');
      if (!newer(f.version, o.version)) return ready;
      const name = 'app-' + f.version + '.asar', c = current();
      if (c && c.version === f.version) { if (!c.bad && fs.existsSync(path.join(dir, name))) ready = f.version; return ready; }
      const got = await net.fetch(FEED + name, { cache: 'no-store' });
      if (!got.ok) throw new Error('bundle ' + got.status);
      const buf = Buffer.from(await got.arrayBuffer());
      if (buf.length > 40e6 || crypto.createHash('sha256').update(buf).digest('hex') !== f.sha256) throw new Error('bundle does not match its sha256');
      fs.mkdirSync(dir, { recursive: true });
      fs.writeFileSync(path.join(dir, name + '.part'), buf);
      fs.renameSync(path.join(dir, name + '.part'), path.join(dir, name));
      fs.writeFileSync(note, JSON.stringify({ version: f.version, file: name, sha256: f.sha256, tries: 0 }));
      ready = f.version;
      o.log('update: ready', f.version, buf.length);
      o.send('update:ready', { version: f.version, notes: String(f.notes || '').slice(0, 200) });
    } catch (e) { o.log('update: check failed', e && e.message); }
    return ready;
  }
  function check() { if (!busy) busy = look().finally(() => { busy = null; }); return busy; }
  setTimeout(check, Number(process.env.TW_UPDATE_WAIT) || 20000);
  setInterval(check, 6 * 3600 * 1000);
  return { started: started, check: check, ready: () => ready };
};
