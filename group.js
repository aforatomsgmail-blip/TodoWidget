'use strict';
// Group projects: a small team shares one task board. Everyone joins with the same group name and password.
//  - The board travels through free public MQTT relays (two at once). Nothing leaves this computer unencrypted:
//    the password makes the key (PBKDF2 -> AES-256-GCM) and the hidden topic name.
//  - Every member keeps the whole board on disk and merges what arrives; the merge is the same whatever the order,
//    so members who were offline catch up from anyone who is online (or from the relay's kept copy).
//  - Roles: the head and members the head has allowed may give work; everyone else can only tick "sent", once.
//    This program enforces that; it is not proof against a member who rewrites the program.
//  - Attached files stay in this computer's own folder; other members copy them straight from a member who has
//    them (the page does that part), so a file is reachable only while such a member is online.
const { app, ipcMain, dialog, shell, nativeImage } = require('electron');
const fs = require('fs'), path = require('path'), crypto = require('crypto'), zlib = require('zlib');

module.exports = function start(host) {   // host: { mine(event), log(...), send(channel, payload), parent() }
  const RELAYS = (process.env.TW_SMOKE && process.env.TW_RELAYS) ? process.env.TW_RELAYS.split(',') : ['wss://broker.hivemq.com:8884/mqtt', 'wss://broker.emqx.io:8084/mqtt'];
  const DIR = app.getPath('userData'), FILE = path.join(DIR, 'groups.json'), FILES = path.join(DIR, 'group-files');
  const MAX_FILE = 2 * 1024 * 1024 * 1024, MAX_STATE = 180000;
  // files that the system would run rather than show: these are revealed in their folder, never opened
  const SHOWN = /^\.(png|jpe?g|webp|gif|bmp|mp4|mov|mkv|webm|avi|mp3|wav|ogg|m4a|flac|pdf|txt|md|csv|json|zip|rar|7z)$/;

  let db = { me: { id: 'm' + crypto.randomBytes(8).toString('hex'), name: '' }, groups: {} };
  try { const j = JSON.parse(fs.readFileSync(FILE, 'utf8')); if (j && j.me && j.me.id && j.groups) db = j; } catch (e) { /* first run */ }
  const live = {};   // gid -> { memberId: last time heard }, not saved
  let saveT = null;
  function flush() { clearTimeout(saveT); saveT = null; try { fs.mkdirSync(DIR, { recursive: true }); fs.writeFileSync(FILE + '.tmp', JSON.stringify(db, (k, v) => (k === 'pt' || k === 'staged' ? undefined : v))); fs.renameSync(FILE + '.tmp', FILE); } catch (e) { host.log('group: save failed', e.message); } }
  const save = () => { if (!saveT) saveT = setTimeout(flush, 300); };
  app.on('before-quit', () => { if (saveT) flush(); });

  const str = (v, max) => (typeof v === 'string' ? v : '').slice(0, max);
  const num = (v) => (typeof v === 'number' && isFinite(v) ? v : 0);
  const norm = (s) => str(s, 80).trim().normalize('NFC');
  const event = (ev) => host.send('group:event', ev);

  /* ----- key, sealing ----- */
  function keys(name, pass) {
    const key = crypto.pbkdf2Sync(norm(pass), 'tw-group:' + norm(name).toLowerCase(), 120000, 32, 'sha256');
    return { key: key.toString('hex'), topic: 'twg1/' + crypto.createHash('sha256').update(key).update('topic').digest('hex').slice(0, 32) };
  }
  function seal(g, obj) {
    const iv = crypto.randomBytes(12), c = crypto.createCipheriv('aes-256-gcm', Buffer.from(g.key, 'hex'), iv);
    const body = Buffer.concat([c.update(zlib.deflateRawSync(Buffer.from(JSON.stringify(obj)))), c.final()]);
    return Buffer.concat([iv, c.getAuthTag(), body]);
  }
  function unseal(g, buf) {
    try {
      if (buf.length < 29) return null;
      const d = crypto.createDecipheriv('aes-256-gcm', Buffer.from(g.key, 'hex'), buf.subarray(0, 12)); d.setAuthTag(buf.subarray(12, 28));
      return JSON.parse(zlib.inflateRawSync(Buffer.concat([d.update(buf.subarray(28)), d.final()]), { maxOutputLength: 4e6 }).toString());
    } catch (e) { return null; }
  }

  /* ----- the board: shape, rules, merge ----- */
  function files(list) {
    return (Array.isArray(list) ? list : []).slice(0, 12).map((f) => {
      if (!f || typeof f !== 'object') return null;
      if (f.kind === 'link') return /^https:\/\/[^\s]+$/i.test(str(f.url, 500)) ? { id: str(f.id, 40), kind: 'link', name: str(f.name, 120), url: str(f.url, 500) } : null;
      if (!/^f[0-9a-f]{16}$/.test(f.id || '') || !/^[0-9a-f]{64}$/.test(f.sha || '')) return null;
      const thumb = str(f.thumb, 9000);
      return { id: f.id, kind: 'file', name: str(f.name, 120) || 'file', size: num(f.size), sha: f.sha, thumb: /^data:image\/jpeg;base64,[A-Za-z0-9+/=]+$/.test(thumb) ? thumb : '' };
    }).filter(Boolean);
  }
  const done = (t) => !!(t && t.tick && (!t.reopen || t.tick.at > t.reopen.at));
  // one board made valid: unknown fields dropped, and marks made by someone not allowed to make them dropped
  function clean(s) {
    if (!s || typeof s !== 'object' || !s.head) return null;
    const out = { v: 1, name: str(s.name, 80), head: str(s.head, 40), created: num(s.created), members: {}, tasks: {} };
    for (const [id, m] of Object.entries(s.members || {}).slice(0, 80)) {
      if (!m || typeof m !== 'object') continue;
      const granted = m.gby === out.head;
      out.members[str(id, 40)] = { name: str(m.name, 40) || 'สมาชิก', at: num(m.at), can: granted && !!m.can, gat: granted ? num(m.gat) : 0, gby: granted ? out.head : '' };
    }
    if (!out.members[out.head]) out.members[out.head] = { name: 'Head', at: 0, can: false, gat: 0, gby: '' };
    for (const [id, t] of Object.entries(s.tasks || {}).slice(0, 500)) {
      if (!t || typeof t !== 'object' || !/^t[0-9a-f]{12}$/.test(id) || !out.members[t.by]) continue;
      const owner = (x) => x && (x.by === out.head || x.by === t.by);
      if (owner(t.del)) { out.tasks[id] = { id, by: t.by, at: num(t.at), rev: num(t.rev), del: { by: t.del.by, at: num(t.del.at) } }; continue; }
      const o = { id, by: t.by, at: num(t.at), rev: num(t.rev), text: str(t.text, 300), note: str(t.note, 4000), to: t.to && out.members[t.to] ? t.to : null, files: files(t.files) };
      if (t.tick && out.members[t.tick.by] && (!o.to || t.tick.by === o.to)) o.tick = { by: t.tick.by, at: num(t.tick.at), files: files(t.tick.files) };
      if (owner(t.reopen)) o.reopen = { by: t.reopen.by, at: num(t.reopen.at) };
      out.tasks[id] = o;
    }
    return out;
  }
  const newer = (a, b, k) => (!a ? b : !b ? a : num(b[k]) > num(a[k]) ? b : a);
  function merge(a, b) {
    a = clean(a); b = clean(b);
    if (!a || !b) return a || b;
    // two boards under one name and password: the older one is the group, and its head is the head
    const first = a.created < b.created || (a.created === b.created && a.head <= b.head) ? a : b;
    const out = { v: 1, name: first.name, head: first.head, created: first.created, members: {}, tasks: {} };
    for (const id of new Set(Object.keys(a.members).concat(Object.keys(b.members)))) {
      const n = newer(a.members[id], b.members[id], 'at'), g = newer(a.members[id], b.members[id], 'gat');
      out.members[id] = { name: n.name, at: n.at, can: g.can, gat: g.gat, gby: g.gby };
    }
    for (const id of new Set(Object.keys(a.tasks).concat(Object.keys(b.tasks)))) {
      const x = a.tasks[id], y = b.tasks[id], t = Object.assign({}, newer(x, y, 'rev'));
      t.tick = newer(x && x.tick, y && y.tick, 'at');        // a tick never goes away
      t.reopen = newer(x && x.reopen, y && y.reopen, 'at');
      t.del = (x && x.del) || (y && y.del);                  // nor does a removal
      out.tasks[id] = t;
    }
    return clean(out);
  }
  const canon = (o) => JSON.stringify(o, (k, v) => (v && typeof v === 'object' && !Array.isArray(v) ? Object.keys(v).sort().reduce((r, key) => { r[key] = v[key]; return r; }, {}) : v));

  /* ----- relays: a very small MQTT 3.1.1 client over WebSocket (QoS 0 is enough, the board re-syncs itself) ----- */
  const links = RELAYS.map((url) => ({ url, ws: null, up: false, buf: Buffer.alloc(0), wait: 1500, ping: null, t: null }));
  const enc = (s) => { const b = Buffer.from(s); return Buffer.concat([Buffer.from([b.length >> 8, b.length & 255]), b]); };
  function pkt(head, body) { const l = []; let n = body.length; do { let d = n % 128; n = Math.floor(n / 128); if (n) d |= 128; l.push(d); } while (n); return Buffer.concat([Buffer.from([head].concat(l)), body]); }
  const raw = (L, buf) => { try { if (L.ws && L.ws.readyState === 1) L.ws.send(buf); } catch (e) { /* the close handler deals with it */ } };
  function publish(topic, payload, retain, only) { const p = pkt(0x30 | (retain ? 1 : 0), Buffer.concat([enc(topic), payload])); (only ? [only] : links).forEach((L) => { if (L.up) raw(L, p); }); }
  const say = (g, obj, only) => publish(g.topic + '/m', seal(g, Object.assign({ from: db.me.id }, obj)), false, only);
  const upCount = () => links.filter((L) => L.up).length;
  function drop(L) { clearInterval(L.ping); const ws = L.ws; L.ws = null; if (L.up) { L.up = false; event({ t: 'net', up: upCount() }); } try { if (ws) ws.close(); } catch (e) { /* already gone */ } }
  function retry(L) { clearTimeout(L.t); L.t = setTimeout(() => dial(L), L.wait); L.wait = Math.min(L.wait * 2, 60000); }
  function dial(L) {
    if (L.ws || !Object.keys(db.groups).length) return;
    let ws;
    try { ws = new WebSocket(L.url, ['mqtt']); } catch (e) { retry(L); return; }
    L.ws = ws; L.buf = Buffer.alloc(0); ws.binaryType = 'arraybuffer';
    ws.onopen = () => raw(L, pkt(0x10, Buffer.concat([enc('MQTT'), Buffer.from([4, 2, 0, 60]), enc('tw' + crypto.randomBytes(8).toString('hex'))])));
    ws.onmessage = (m) => { if (L.ws !== ws) return; L.buf = Buffer.concat([L.buf, Buffer.from(m.data)]); parse(L); };
    ws.onclose = ws.onerror = () => { if (L.ws !== ws) return; drop(L); retry(L); };
  }
  function parse(L) {
    for (;;) {
      const b = L.buf; if (b.length < 2) return;
      let i = 1, len = 0, mul = 1, d;
      do { if (i >= b.length) return; if (i > 4) { drop(L); retry(L); return; } d = b[i++]; len += (d & 127) * mul; mul *= 128; } while (d & 128);
      if (b.length < i + len) return;
      const body = b.subarray(i, i + len), type = b[0] >> 4; L.buf = b.subarray(i + len);
      if (type === 2) {
        if (body[1] !== 0) { drop(L); retry(L); return; }
        L.up = true; L.wait = 1500; clearInterval(L.ping); L.ping = setInterval(() => raw(L, Buffer.from([0xC0, 0])), 30000);
        host.log('group: relay up', L.url.replace(/^wss?:\/\//, '').split(/[:/]/)[0]);
        Object.values(db.groups).forEach((g) => hello(L, g)); event({ t: 'net', up: upCount() });
      } else if (type === 3 && body.length > 2) { const tl = (body[0] << 8) | body[1]; try { onMessage(body.subarray(2, 2 + tl).toString(), body.subarray(2 + tl)); } catch (e) { host.log('group: bad message', e.message); } }
    }
  }
  // on a fresh connection: listen, then offer my copy of the board unless the relay's copy already says the same
  function hello(L, g) {
    raw(L, pkt(0x82, Buffer.concat([Buffer.from([0, 1]), enc(g.topic + '/s'), Buffer.from([0]), enc(g.topic + '/m'), Buffer.from([0])])));
    say(g, { k: g.state ? 'hi' : 'sync' }, L);
    if (g.state) soon(g, 1500);
  }
  function push(g) { clearTimeout(g.pt); g.pt = null; if (!g.state) return; const sealed = seal(g, g.state); if (sealed.length > MAX_STATE) host.log('group: board is large', sealed.length); publish(g.topic + '/s', sealed, true); }
  function soon(g, ms) { if (!g.pt) g.pt = setTimeout(() => push(g), ms); }
  // my own line in the member list (my name), kept up to date
  function touch(g) {
    const s = g.state, me = db.me.id; if (!s) return false;
    const m = s.members[me];
    if (m && m.name === db.me.name) return false;
    s.members[me] = Object.assign({ can: false, gat: 0, gby: '' }, m, { name: db.me.name || 'สมาชิก', at: Date.now() });
    return true;
  }
  function onMessage(topic, payload) {
    const g = db.groups[topic.slice(5, 37)]; if (!g || !payload.length) return;
    const msg = unseal(g, payload); if (!msg || typeof msg !== 'object') return;
    if (topic.endsWith('/s')) {
      const theirs = clean(msg), merged = merge(g.state, theirs); if (!merged) return;
      const was = g.state ? canon(g.state) : '';
      g.state = merged; const joined = touch(g), now = canon(g.state);
      if (now !== was) { save(); event({ t: 'state', gid: g.gid }); }
      if (now !== canon(theirs)) soon(g, joined ? 200 : 400 + Math.random() * 1200); else { clearTimeout(g.pt); g.pt = null; }
    } else if (typeof msg.from === 'string' && msg.from !== db.me.id) {
      const seen = live[g.gid] = live[g.gid] || {}, fresh = !(Date.now() - (seen[msg.from] || 0) < 90000);
      seen[msg.from] = Date.now();
      if (msg.k === 'sync') soon(g, 300 + Math.random() * 900);
      if (msg.k === 'hi' || msg.k === 'sync') { if (fresh) { event({ t: 'online', gid: g.gid }); say(g, { k: 'hi', re: 1 }); } }
      else if (msg.k === 'bye') { delete seen[msg.from]; event({ t: 'online', gid: g.gid }); }
      else if (!msg.to || msg.to === db.me.id) event({ t: 'msg', gid: g.gid, msg: msg });
    }
  }
  setInterval(() => { Object.values(db.groups).forEach((g) => say(g, { k: 'hi', re: 1 })); }, 40000);
  app.on('before-quit', () => { Object.values(db.groups).forEach((g) => say(g, { k: 'bye' })); });

  /* ----- attached files, kept in this computer's own folder ----- */
  const dirOf = (g) => path.join(FILES, g.gid);
  const extOf = (f) => path.extname(f.name || '').toLowerCase().replace(/[^.a-z0-9]/g, '').slice(0, 10);
  const pathOf = (g, f) => path.join(dirOf(g), f.id + extOf(f));
  function findFile(g, fid) {
    if (g.staged && g.staged[fid]) return g.staged[fid];
    for (const t of Object.values((g.state && g.state.tasks) || {})) for (const f of (t.files || []).concat((t.tick && t.tick.files) || [])) if (f.id === fid && f.kind === 'file') return f;
    return null;
  }
  const sha = (p) => new Promise((res, rej) => { const h = crypto.createHash('sha256'); fs.createReadStream(p).on('data', (d) => h.update(d)).on('end', () => res(h.digest('hex'))).on('error', rej); });
  async function ingest(g, src, name, data) {
    const f = { id: 'f' + crypto.randomBytes(8).toString('hex'), kind: 'file', name: str(name, 120) || 'file', size: 0, sha: '', thumb: '' };
    fs.mkdirSync(dirOf(g), { recursive: true });
    const dst = pathOf(g, f);
    if (data) await fs.promises.writeFile(dst, data); else await fs.promises.copyFile(src, dst);
    f.size = (await fs.promises.stat(dst)).size; f.sha = await sha(dst);
    if (/^\.(png|jpe?g|webp|gif|bmp)$/.test(extOf(f))) {
      try { const img = nativeImage.createFromPath(dst); if (!img.isEmpty()) { const t = 'data:image/jpeg;base64,' + img.resize({ width: 96, quality: 'good' }).toJPEG(55).toString('base64'); if (t.length <= 9000) f.thumb = t; } } catch (e) { /* no preview */ }
    }
    (g.staged = g.staged || {})[f.id] = f;
    return f;
  }

  /* ----- what the page may ask for ----- */
  const H = (name, fn) => ipcMain.handle('group:' + name, (e, ...a) => (host.mine(e) ? fn(...a) : null));
  const view = (g) => ({ gid: g.gid, name: (g.state && g.state.name) || g.name, state: g.state, online: Object.keys(live[g.gid] || {}).filter((id) => Date.now() - live[g.gid][id] < 90000) });
  const until = (test, ms) => new Promise((res) => { const t0 = Date.now(), iv = setInterval(() => { if (test() || Date.now() - t0 > ms) { clearInterval(iv); res(!!test()); } }, 120); });
  H('list', () => ({ me: db.me, up: upCount(), groups: Object.values(db.groups).map(view) }));
  // create a group (I become its head) or join one. The same name and password always lead to the same group.
  H('enter', async (o) => {
    const name = norm(o && o.name), pass = norm(o && o.pass), mine = str(o && o.me, 40).trim();
    if (name.length < 2 || pass.length < 6 || !mine) return { error: 'ใส่ชื่อของท่าน ชื่อ Group (2 ตัวขึ้นไป) และรหัสผ่าน (6 ตัวขึ้นไป)' };
    const k = keys(name, pass), gid = k.topic.slice(5), had = !!db.groups[gid];
    db.me.name = mine;
    const g = db.groups[gid] = db.groups[gid] || { gid: gid, name: name, key: k.key, topic: k.topic, state: null };
    links.forEach((L) => { if (L.up) hello(L, g); else { clearTimeout(L.t); L.wait = 1500; dial(L); } });
    if (!(await until(() => upCount() > 0, 8000))) { if (!had) delete db.groups[gid]; return { error: 'ต่อตัวกลางไม่ได้ เช็กอินเทอร์เน็ตแล้วลองอีกครั้ง' }; }
    const found = await until(() => !!g.state, o && o.create ? 3500 : 5000);
    if (!found && o && o.create) {
      const now = Date.now();
      g.state = { v: 1, name: name, head: db.me.id, created: now, members: { [db.me.id]: { name: mine, at: now, can: false, gat: 0, gby: '' } }, tasks: {} };
      push(g);
    } else if (found && touch(g)) push(g);
    save(); event({ t: 'state', gid: gid }); host.log('group: entered', Object.keys(db.groups).length, g.state ? (g.state.head === db.me.id ? 'head' : 'member') : 'waiting');
    return { gid: gid, head: !!g.state && g.state.head === db.me.id, existed: found && !!(o && o.create), waiting: !g.state };
  });
  H('leave', (gid) => { const g = db.groups[gid]; if (!g) return false; say(g, { k: 'bye' }); clearTimeout(g.pt); delete db.groups[gid]; delete live[gid]; save(); host.log('group: left', Object.keys(db.groups).length); return true; });
  H('act', (gid, a) => {
    const g = db.groups[gid], s = g && g.state, me = db.me.id, now = Date.now();
    if (!s || !a || typeof a !== 'object') return { error: 'ยังไม่ได้ข้อมูลของ Group นี้' };
    const head = s.head === me, can = head || !!(s.members[me] && s.members[me].can), t = typeof a.id === 'string' ? s.tasks[a.id] : null;
    if (a.type === 'task') {
      const text = str(a.text, 300).trim();
      if (!can) return { error: 'สั่งงานได้เฉพาะ Head และคนที่ Head ให้สิทธิ์' };
      if (!text) return { error: 'พิมพ์งานที่จะสั่งก่อน' };
      const id = 't' + crypto.randomBytes(6).toString('hex');
      s.tasks[id] = { id: id, by: me, at: now, rev: now, text: text, note: str(a.note, 4000).trim(), to: a.to && s.members[a.to] ? a.to : null, files: files(a.files) };
    } else if (a.type === 'tick') {
      if (!t || t.del) return { error: 'ไม่พบงานนี้' };
      if (done(t)) return { error: 'งานนี้ส่งแล้ว ยกเลิกไม่ได้' };
      if (t.to && t.to !== me) return { error: 'งานนี้สั่งให้คนอื่น' };
      t.tick = { by: me, at: now, files: files(a.files) };
    } else if (a.type === 'del' || a.type === 'reopen') {
      if (!t || t.del) return { error: 'ไม่พบงานนี้' };
      if (!(head || t.by === me)) return { error: 'ทำได้เฉพาะ Head หรือคนที่สั่งงานนี้' };
      if (a.type === 'del') s.tasks[t.id] = { id: t.id, by: t.by, at: t.at, rev: t.rev, del: { by: me, at: now } }; else t.reopen = { by: me, at: now };
    } else if (a.type === 'grant') {
      if (!head || a.mid === me || !s.members[a.mid]) return { error: 'ให้สิทธิ์ได้เฉพาะ Head' };
      Object.assign(s.members[a.mid], { can: !!a.on, gat: now, gby: me });
    } else return { error: 'ไม่รู้จักคำสั่งนี้' };
    g.state = clean(s); save(); push(g); event({ t: 'state', gid: gid });
    return { ok: true };
  });
  H('name', (name) => { const n = str(name, 40).trim(); if (!n) return false; db.me.name = n; Object.values(db.groups).forEach((g) => { if (touch(g)) { push(g); event({ t: 'state', gid: g.gid }); } }); save(); return true; });
  H('pick', async (gid) => {
    const g = db.groups[gid]; if (!g) return [];
    const r = await dialog.showOpenDialog(host.parent(), { title: 'แนบไฟล์ในโน้ตงาน', properties: ['openFile', 'multiSelections'] });
    const out = [];
    for (const p of (r.canceled ? [] : r.filePaths).slice(0, 8)) {
      try { if (fs.statSync(p).size > MAX_FILE) { out.push({ error: path.basename(p) + ' ใหญ่เกิน 2GB' }); continue; } out.push(await ingest(g, p, path.basename(p))); } catch (e) { host.log('group: attach failed', e.message); }
    }
    return out;
  });
  H('put', async (gid, name, bytes) => { const g = db.groups[gid]; if (!g || !bytes || !bytes.byteLength || bytes.byteLength > 3e7) return null; try { return await ingest(g, null, str(name, 120) || 'image.png', Buffer.from(bytes)); } catch (e) { return null; } });
  H('has', (gid, fid) => { const g = db.groups[gid], f = g && findFile(g, fid); return !!(f && fs.existsSync(pathOf(g, f))); });
  H('open', async (gid, fid) => {
    const g = db.groups[gid], f = g && findFile(g, fid); if (!f) return false;
    const p = pathOf(g, f); if (!fs.existsSync(p)) return false;
    if (SHOWN.test(extOf(f))) { const err = await shell.openPath(p); if (!err) return true; }
    shell.showItemInFolder(p); return true;
  });
  // copying a file between members: the page moves the bytes, this side reads and writes them
  H('read', async (gid, fid, off, len) => {
    const g = db.groups[gid], f = g && findFile(g, fid); if (!f) return null;
    let fh; try { fh = await fs.promises.open(pathOf(g, f), 'r'); const b = Buffer.alloc(Math.max(1, Math.min(num(len), 262144))); const r = await fh.read(b, 0, b.length, num(off)); return b.subarray(0, r.bytesRead); } catch (e) { return null; } finally { if (fh) await fh.close(); }
  });
  H('write', async (gid, fid, off, bytes) => {
    const g = db.groups[gid], f = g && findFile(g, fid); off = num(off);
    if (!f || !bytes || off < 0 || off + bytes.byteLength > f.size) return false;
    let fh; try { fs.mkdirSync(dirOf(g), { recursive: true }); fh = await fs.promises.open(pathOf(g, f) + '.part', off ? 'r+' : 'w'); await fh.write(Buffer.from(bytes), 0, bytes.byteLength, off); return true; } catch (e) { return false; } finally { if (fh) await fh.close(); }
  });
  H('finish', async (gid, fid) => {
    const g = db.groups[gid], f = g && findFile(g, fid); if (!f) return false;
    const part = pathOf(g, f) + '.part';
    try { if ((await fs.promises.stat(part)).size === f.size && (await sha(part)) === f.sha) { await fs.promises.rename(part, pathOf(g, f)); return true; } } catch (e) { /* falls through */ }
    try { await fs.promises.unlink(part); } catch (e) { /* nothing to remove */ }
    return false;
  });
  ipcMain.on('group:signal', (e, gid, msg) => { const g = db.groups[gid]; if (!host.mine(e) || !g || !msg || typeof msg !== 'object') return; try { if (JSON.stringify(msg).length < 60000) say(g, msg); } catch (err) { /* not sendable */ } });

  links.forEach(dial);
  host.log('group: ready', Object.keys(db.groups).length);
};
