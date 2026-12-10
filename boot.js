'use strict';
// Entry point. Starts the newest intact copy of the program: the one installed here, or a newer one the updater
// saved in the user's data folder (update/current.json names it, and its sha256 is checked before it is used).
// A saved copy that fails to start twice in a row is left alone and the installed one runs instead.
const { app } = require('electron');
const path = require('path');
const fs = require('original-fs');
const crypto = require('crypto');

function newer(a, b) {
  const x = String(a).split('.').map(Number), y = String(b).split('.').map(Number);
  for (let i = 0; i < 3; i++) { if ((x[i] || 0) !== (y[i] || 0)) return (x[i] || 0) > (y[i] || 0); }
  return false;
}
let entry = './main.js';
try {
  const dir = path.join(app.getPath('userData'), 'update'), note = path.join(dir, 'current.json');
  const cur = JSON.parse(fs.readFileSync(note, 'utf8'));
  const file = path.join(dir, path.basename(String(cur.file || '')));
  if (!cur.bad && /\.asar$/.test(file) && newer(cur.version, require('./package.json').version)) {
    const tries = Number(cur.tries) || 0;
    const sum = tries < 2 ? crypto.createHash('sha256').update(fs.readFileSync(file)).digest('hex') : '';
    if (tries >= 2 || sum !== cur.sha256) { cur.bad = true; fs.writeFileSync(note, JSON.stringify(cur)); }
    else { cur.tries = tries + 1; fs.writeFileSync(note, JSON.stringify(cur)); entry = path.join(file, 'main.js'); }
  }
} catch (e) { entry = './main.js'; }
require(entry);
