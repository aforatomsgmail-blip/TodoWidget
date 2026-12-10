// Group projects (computer): work shared with a small team. Once a group is joined, two buttons above the list
// switch it between the personal list and the group's work, drawn with the same rows and headers.
// The GROUP button in the header is for joining a group and for its members.
// The program's main side keeps the board, the rules and the relay; this file draws it, and copies
// attached files straight between members' computers (WebRTC) when someone asks for one.
(function (init) {
  if (window.TW) init(); else document.addEventListener('tw-ready', init);
})(function () {
  'use strict';
  const T = window.TW, $ = T.$, el = T.el, W = T.W, G = W && W.group;
  if (T.ANDROID || !G || !$('tools') || !$('clockBtn')) return;
  let data = { me: { id: '', name: '' }, up: 0, groups: [] };
  let cur = typeof T.prefs.groupCur === 'string' ? T.prefs.groupCur : '', mode = T.prefs.listMode === 'group' ? 'group' : 'me', adding = false, busy = '', leaveArm = 0, unread = 0, audio = null;
  const drafts = {};    // group id -> the work being written: { text, note, to, files }
  const sending = {};   // task id -> files chosen to go with a tick, while the "send" bar is open
  const shown = {};     // task id -> its details are open
  const CHECK = '<svg viewBox="0 0 14 14" aria-hidden="true"><path d="M2.5 7.4l3 3 6-7"/></svg>', DOTS = '<svg viewBox="0 0 16 16" aria-hidden="true"><circle cx="3" cy="8" r="1.6"/><circle cx="8" cy="8" r="1.6"/><circle cx="13" cy="8" r="1.6"/></svg>',
    FOLDER = '<svg class="wico" viewBox="0 0 16 14" aria-hidden="true"><path d="M1.5 2.5h4.5l1.5 2h7v7h-13z"/></svg>';
  const local = {};     // file id -> true (on this computer) | false | a number 0..1 while it is being copied
  const prev = {};      // group id -> the board as last seen, to notice what is new

  const two = (n) => (n < 10 ? '0' : '') + n;
  const when = (ms) => { const d = new Date(ms); return d.getDate() + '/' + (d.getMonth() + 1) + ' ' + two(d.getHours()) + ':' + two(d.getMinutes()); };
  const size = (n) => (n >= 1073741824 ? (n / 1073741824).toFixed(1) + ' GB' : n >= 1048576 ? (n / 1048576).toFixed(1) + ' MB' : Math.max(1, Math.round(n / 1024)) + ' KB');
  const chip = (label, on, run) => T.chip(label, !!on, run);
  const line = (cls, nodes) => { const r = el('div', cls); nodes.forEach((n) => { if (n) r.append(n); }); return r; };
  const done = (t) => !!(t.tick && (!t.reopen || t.tick.at > t.reopen.at));
  const group = () => data.groups.find((g) => g.gid === cur) || null;
  const nameOf = (s, id) => (s.members[id] ? s.members[id].name : 'สมาชิกที่ออกไปแล้ว') + (id === data.me.id ? ' (ท่าน)' : '');
  function input(ph, value, cls, type) { const i = el('input', 'setin ' + (cls || '')); i.type = type || 'text'; i.placeholder = ph; i.setAttribute('aria-label', ph); i.value = value || ''; i.autocomplete = 'off'; i.spellcheck = false; return i; }
  function beep() {
    try {
      audio = audio || new AudioContext(); const t0 = audio.currentTime;
      [0, .15].forEach((d, i) => { const o = audio.createOscillator(), g = audio.createGain(); o.type = 'triangle'; o.frequency.value = i ? 1175 : 880; g.gain.setValueAtTime(.0001, t0 + d); g.gain.exponentialRampToValueAtTime(.15, t0 + d + .02); g.gain.exponentialRampToValueAtTime(.0001, t0 + d + .13); o.connect(g); g.connect(audio.destination); o.start(t0 + d); o.stop(t0 + d + .15); });
    } catch (e) { /* the toast still shows */ }
  }
  function tell(text, gid) {
    beep(); T.toast(text, () => { cur = gid; setMode('group'); }, 'ดู', 12000);
    if (mode !== 'group') { unread++; paint(); }
  }

  /* ----- files: copy one from a member who has it ----- */
  const RTC = { iceServers: [{ urls: ['stun:stun.l.google.com:19302', 'stun:stun.cloudflare.com:3478'] }] };
  const waiting = {};   // exchange id -> { have(from), answer(sdp) }
  const gathered = (pc) => new Promise((res) => {
    if (pc.iceGatheringState === 'complete') { res(); return; }
    const t = setTimeout(res, 3000);
    pc.addEventListener('icegatheringstatechange', () => { if (pc.iceGatheringState === 'complete') { clearTimeout(t); res(); } });
  });
  async function fetchFile(gid, f, progress) {
    const x = Math.random().toString(36).slice(2, 12);
    const holder = await new Promise((res) => { waiting[x] = { have: res }; G.signal(gid, { k: 'who', f: f.id, x: x }); setTimeout(() => res(null), 6000); });
    if (!holder) { delete waiting[x]; throw new Error('ยังไม่มีสมาชิกที่มีไฟล์นี้ออนไลน์อยู่'); }
    const pc = new RTCPeerConnection(RTC), dc = pc.createDataChannel('file');
    dc.binaryType = 'arraybuffer';
    let at = 0, chain = Promise.resolve(true);
    const finished = new Promise((res, rej) => {
      const fail = (m) => rej(new Error(m)), timer = setTimeout(() => fail('ต่อกับเครื่องของสมาชิกไม่ได้'), 25000);
      dc.onopen = () => clearTimeout(timer);
      dc.onmessage = (m) => {
        if (typeof m.data === 'string') { chain.then((ok) => (ok ? G.finish(gid, f.id) : false)).then((ok) => (ok ? res() : fail('ไฟล์ที่ได้มาไม่ครบ ลองอีกครั้ง'))); return; }
        const off = at; at += m.data.byteLength;
        chain = chain.then((ok) => ok && G.write(gid, f.id, off, new Uint8Array(m.data)));
        if (progress) progress(Math.min(.99, at / Math.max(1, f.size)));
      };
      dc.onclose = () => setTimeout(() => fail('การส่งไฟล์ถูกตัดกลางทาง'), 4000);
      pc.onconnectionstatechange = () => { if (pc.connectionState === 'failed') fail('ต่อกับเครื่องของสมาชิกไม่ได้'); };
    });
    waiting[x].answer = (sdp) => pc.setRemoteDescription({ type: 'answer', sdp: sdp }).catch(() => {});
    try {
      await pc.setLocalDescription(await pc.createOffer()); await gathered(pc);
      G.signal(gid, { k: 'offer', to: holder, f: f.id, x: x, sdp: pc.localDescription.sdp });
      await finished;
    } finally { delete waiting[x]; setTimeout(() => { try { pc.close(); } catch (e) { /* closed */ } }, 500); }
  }
  async function serve(gid, msg) {
    const pc = new RTCPeerConnection(RTC);
    pc.ondatachannel = (ev) => {
      const dc = ev.channel; dc.binaryType = 'arraybuffer'; dc.bufferedAmountLowThreshold = 1 << 20;
      const run = async () => {
        try {
          for (let off = 0; ;) {
            const b = await G.read(gid, msg.f, off, 60000);
            if (!b || !b.byteLength || dc.readyState !== 'open') break;
            dc.send(b); off += b.byteLength;
            if (dc.bufferedAmount > (4 << 20)) await new Promise((r) => { dc.onbufferedamountlow = r; });
          }
          if (dc.readyState === 'open') dc.send('end');
        } catch (e) { /* the other side reports the failure */ }
        setTimeout(() => { try { pc.close(); } catch (e) { /* closed */ } }, 20000);
      };
      if (dc.readyState === 'open') run(); else dc.onopen = run;
    };
    try {
      await pc.setRemoteDescription({ type: 'offer', sdp: msg.sdp }); await pc.setLocalDescription(await pc.createAnswer()); await gathered(pc);
      G.signal(gid, { k: 'answer', to: msg.from, x: msg.x, sdp: pc.localDescription.sdp });
    } catch (e) { try { pc.close(); } catch (err) { /* closed */ } }
    setTimeout(() => { if (pc.connectionState !== 'connected') { try { pc.close(); } catch (e) { /* closed */ } } }, 40000);
  }
  function onSignal(gid, m) {
    if (m.k === 'who' && typeof m.f === 'string') G.has(gid, m.f).then((yes) => { if (yes) G.signal(gid, { k: 'have', to: m.from, x: m.x }); });
    else if (m.k === 'have' && waiting[m.x] && waiting[m.x].have) { waiting[m.x].have(m.from); waiting[m.x].have = null; }
    else if (m.k === 'offer' && typeof m.sdp === 'string') serve(gid, m);
    else if (m.k === 'answer' && waiting[m.x] && waiting[m.x].answer) waiting[m.x].answer(m.sdp);
  }
  // open a file; if it is not on this computer yet, copy it first
  function openFile(gid, f) {
    if (typeof local[f.id] === 'number') return;
    G.open(gid, f.id).then((ok) => {
      if (ok) { local[f.id] = true; return; }
      local[f.id] = 0; redraw();
      fetchFile(gid, f, (p) => { local[f.id] = p; paintFile(f.id); }).then(() => { local[f.id] = true; redraw(); G.open(gid, f.id); },
        (e) => { local[f.id] = false; redraw(); T.toast(f.name + ': ' + e.message, null, null, 6000); });
    });
  }
  function paintFile(id) { const n = document.querySelector('[data-f="' + id + '"] .gp-fs'); if (n && typeof local[id] === 'number') n.textContent = 'กำลังรับ ' + Math.round(local[id] * 100) + '%'; }
  function fileChip(gid, f, remove) {
    const b = el('button', 'gp-file' + (f.kind === 'link' ? ' link' : '')); b.type = 'button'; b.dataset.f = f.id;
    if (f.thumb) { const im = new Image(); im.alt = ''; im.src = f.thumb; b.append(im); }
    const st = f.kind === 'link' ? 'ลิงก์' : typeof local[f.id] === 'number' ? 'กำลังรับ ' + Math.round(local[f.id] * 100) + '%' : size(f.size) + (local[f.id] === true ? '' : remove ? '' : ' · กดเพื่อรับ');
    b.append(el('b', null, f.name || f.url), el('i', 'gp-fs', st));
    b.title = f.kind === 'link' ? f.url : f.name;
    b.onclick = () => { if (remove) remove(); else if (f.kind === 'link') window.open(f.url); else openFile(gid, f); };
    if (remove) b.append(el('span', 'gp-x', '✕'));
    if (f.kind === 'file' && local[f.id] === undefined && !remove) G.has(gid, f.id).then((yes) => { local[f.id] = yes; if (yes) redraw(); });
    return b;
  }
  // the two attach buttons and what has been attached so far (used when giving work and when sending it)
  function attachRow(gid, list, again) {
    const add = (f) => { if (!f) return; if (f.error) { T.toast(f.error); return; } if (list.length < 12) { list.push(f); if (f.kind === 'file') local[f.id] = true; } };
    const link = input('วางลิงก์ https://… แล้วกด Enter', '', 'gp-grow'); link.hidden = true;
    link.onkeydown = (e) => { if (e.key !== 'Enter') return; e.preventDefault(); const u = link.value.trim(); if (!/^https:\/\/\S+$/i.test(u)) { T.toast('ลิงก์ต้องขึ้นต้นด้วย https://'); return; } add({ id: 'l' + Math.random().toString(36).slice(2, 12), kind: 'link', name: u.replace(/^https:\/\/(www\.)?/, '').slice(0, 60), url: u }); again(); };
    const row = line('gp-line', [chip('+ ไฟล์ / รูป / คลิป', false, () => { T.toast('กำลังเตรียมไฟล์…', null, null, 20000); G.pick(gid).then((fs) => { T.hideToast(); (fs || []).forEach(add); again(); }); }),
      chip('+ ลิงก์', false, () => { link.hidden = !link.hidden; if (!link.hidden) link.focus(); }), link]);
    const wrap = el('div', 'gp-attach'); wrap.append(row);
    if (list.length) wrap.append(line('gp-files', list.map((f) => fileChip(gid, f, () => { list.splice(list.indexOf(f), 1); again(); }))));
    return wrap;
  }
  const act = (gid, a) => G.act(gid, a).then((r) => { if (r && r.error) T.toast(r.error, null, null, 5000); return !!(r && r.ok); });

  /* ----- drawing ----- */
  function formView() {
    const f = el('form', 'gp-form'), me = input('ชื่อของท่านใน Group', data.me.name, 'gp-grow'), name = input('ชื่อ Group', '', 'gp-grow'), pass = input('รหัสผ่าน Group', '', 'gp-grow', 'password');
    me.maxLength = 40; name.maxLength = 60; pass.maxLength = 60;
    const go = (create) => {
      if (busy) return; busy = create ? 'กำลังสร้าง Group…' : 'กำลังเข้า Group…'; render();
      G.enter({ name: name.value, pass: pass.value, me: me.value, create: create }).then((r) => {
        busy = '';
        if (!r || r.error) { T.toast((r && r.error) || 'ทำไม่สำเร็จ', null, null, 6000); render(); return; }
        cur = r.gid; adding = false; mode = 'group'; T.setPref('groupCur', cur); T.setPref('listMode', mode);
        T.toast(r.waiting ? 'ยังไม่พบข้อมูลของ Group นี้ เช็กชื่อกับรหัส หรือรอสมาชิกออนไลน์' : r.existed ? 'Group นี้มีอยู่แล้ว เข้าร่วมให้แล้ว' : r.head ? 'สร้าง Group แล้ว ท่านเป็น Head' : 'เข้า Group แล้ว', null, null, 6000);
        refresh();
      });
    };
    f.onsubmit = (e) => { e.preventDefault(); go(false); };
    f.append(line('gp-line', [me]), line('gp-line', [name]), line('gp-line', [pass]),
      busy ? el('p', 'setnote', busy) : line('gp-line', [chip('เข้า Group', false, () => go(false)), chip('สร้าง Group ใหม่ (เป็น Head)', false, () => go(true)), data.groups.length ? chip('ยกเลิก', false, () => { adding = false; render(); }) : null]),
      el('p', 'setnote', 'ชวนเพื่อนโดยบอกชื่อ Group กับรหัสผ่านเดียวกัน ข้อมูลถูกเข้ารหัสด้วยรหัสผ่านนี้ก่อนออกจากเครื่อง จึงควรตั้งรหัสยาว 8 ตัวขึ้นไป'));
    return [f];
  }
  function membersView(g, s, head) {
    const out = [], ids = Object.keys(s.members).sort((a, b) => (a === s.head ? -1 : b === s.head ? 1 : s.members[a].name.localeCompare(s.members[b].name)));
    ids.forEach((id) => {
      const m = s.members[id], on = id === data.me.id || g.online.indexOf(id) >= 0;
      out.push(line('gp-mem', [el('i', 'gp-dot' + (on ? ' on' : '')), el('b', null, nameOf(s, id)), el('span', 'gp-role' + (id === s.head ? ' head' : ''), id === s.head ? 'Head' : m.can ? 'สั่งงานได้' : 'Participant'),
        head && id !== s.head ? chip(m.can ? 'เลิกให้สั่งงาน' : 'ให้สั่งงานได้', m.can, () => act(g.gid, { type: 'grant', mid: id, on: !m.can })) : null]));
    });
    const mine = input('ชื่อของท่าน', data.me.name, 'gp-grow'); mine.maxLength = 40;
    mine.onchange = () => { if (mine.value.trim()) G.name(mine.value).then(refresh); };
    out.push(line('gp-line', [el('span', 'gp-lab', 'ชื่อของท่าน'), mine]));
    out.push(line('gp-line', [chip(Date.now() - leaveArm < 4000 ? 'กดอีกครั้งเพื่อออก' : 'ออกจาก Group นี้', false, () => {
      if (Date.now() - leaveArm < 4000) { G.leave(g.gid).then(() => { cur = ''; leaveArm = 0; refresh(); }); } else { leaveArm = Date.now(); render(); }
    })]));
    out.push(el('p', 'setnote', 'จุดเขียว = เปิดโปรแกรมอยู่ตอนนี้ · Head ให้สิทธิ์สั่งงานกับใครก็ได้ · Participant ติ๊กส่งงานได้ครั้งเดียว ยกเลิกเองไม่ได้ และลบโน้ตไม่ได้ · Head กับคนสั่งงานติ๊กออกให้ได้'));
    return out;
  }
  function compose(g, s) {
    const d = drafts[g.gid] = drafts[g.gid] || { text: '', note: '', to: null, files: [], more: false }, wrap = el('form', 'gp-new');
    const text = input('+ สั่งงาน แล้วกด Enter', d.text, 'gp-grow'), note = el('textarea', 'setin gp-note');
    text.maxLength = 300; note.rows = 2; note.maxLength = 4000; note.placeholder = 'โน้ต / รายละเอียด (ไม่ใส่ก็ได้) วางรูปด้วย Ctrl+V ได้'; note.setAttribute('aria-label', 'โน้ตงาน'); note.value = d.note;
    text.oninput = () => { d.text = text.value; }; note.oninput = () => { d.note = note.value; };
    note.onpaste = (e) => {
      const file = Array.prototype.find.call((e.clipboardData && e.clipboardData.files) || [], (x) => /^image\//.test(x.type)); if (!file) return;
      e.preventDefault(); file.arrayBuffer().then((buf) => G.put(g.gid, file.name || 'image.png', new Uint8Array(buf))).then((f) => { if (f && d.files.length < 12) { d.files.push(f); local[f.id] = true; paint(); } });
    };
    wrap.onsubmit = (e) => {
      e.preventDefault(); if (!text.value.trim()) { text.focus(); return; }
      act(g.gid, { type: 'task', text: text.value, note: d.more ? note.value : '', to: d.to, files: d.more ? d.files : [] }).then((ok) => { if (ok) { drafts[g.gid] = { text: '', note: '', to: d.to, files: [], more: false }; paint(); } });
    };
    wrap.append(line('gp-line', [text]),
      line('gp-line', [el('span', 'gp-lab', 'ถึง'), chip('ทุกคน', !d.to, () => { d.to = null; paint(); })].concat(Object.keys(s.members).map((id) => chip(s.members[id].name, d.to === id, () => { d.to = id; paint(); })))
        .concat([chip(d.more ? 'ซ่อนโน้ต / ไฟล์' : '+ โน้ต / ไฟล์', d.more, () => { d.more = !d.more; paint(); })])));
    if (d.more) wrap.append(note, attachRow(g.gid, d.files, paint), line('gp-line', [chip('สั่งงาน', true, () => wrap.requestSubmit())]));
    return wrap;
  }
  function taskRow(g, s, t, head) {
    const me = data.me.id, isDone = done(t), mayTick = !isDone && (!t.to || t.to === me), owner = head || t.by === me, untick = isDone && owner;
    const isOpen = !!shown[t.id] || (!!sending[t.id] && mayTick), li = el('li', 'item gp-item' + (isDone ? ' done' : '') + (isOpen ? ' xopen' : ''));
    const c = el('button', 'check'); c.type = 'button'; c.innerHTML = CHECK; c.setAttribute('role', 'checkbox'); c.setAttribute('aria-checked', isDone ? 'true' : 'false');
    c.disabled = !(mayTick || untick);
    c.title = untick ? 'ติ๊กออก ให้ส่งใหม่ได้' : isDone ? 'ส่งงานแล้ว ยกเลิกเองไม่ได้' : mayTick ? 'ติ๊กส่งงาน (ติ๊กได้ครั้งเดียว)' : 'งานนี้สั่งให้คนอื่น';
    c.setAttribute('aria-label', c.title + ': ' + t.text);
    c.onclick = () => {
      if (untick) { act(g.gid, { type: 'reopen', id: t.id }).then((ok) => { if (ok) T.toast('ติ๊กออกแล้ว ' + nameOf(s, t.tick.by) + ' ส่งใหม่ได้', null, null, 3500); }); return; }
      if (sending[t.id]) delete sending[t.id]; else sending[t.id] = [];
      paint();
    };
    const tx = el('button', 'text'), more = el('button', 'xmore'), meta = el('div', 'xmeta'), flip = () => { if (isOpen) { delete shown[t.id]; delete sending[t.id]; } else shown[t.id] = 1; paint(); };
    tx.type = 'button'; tx.title = 'คลิกเพื่อดูรายละเอียด'; tx.append(el('span', null, t.text)); tx.onclick = flip;
    more.type = 'button'; more.innerHTML = DOTS; more.setAttribute('aria-expanded', isOpen ? 'true' : 'false'); more.setAttribute('aria-label', 'รายละเอียด: ' + t.text); more.onclick = flip;
    const tag = (text, cls) => meta.append(el('span', 'xtag' + (cls ? ' ' + cls : ''), text));
    if (isDone) tag('ส่งแล้ว · ' + nameOf(s, t.tick.by) + ' · ' + when(t.tick.at), 'xfull');
    else if (t.reopen && t.tick) tag('ถูกติ๊กออก ส่งใหม่ได้', 'xt1');
    tag('โดย ' + nameOf(s, t.by) + ' · ' + when(t.at));
    if (t.note) tag('มีโน้ต');
    const nf = (t.files || []).length + ((isDone && t.tick.files) || []).length; if (nf) tag('ไฟล์ ' + nf);
    li.append(c, tx, more, meta);
    if (!isOpen) return li;
    const d = el('div', 'xdrawer');
    if (t.note) d.append(el('p', 'gp-text', t.note));
    if (t.files && t.files.length) d.append(line('gp-files', t.files.map((f) => fileChip(g.gid, f))));
    if (isDone && t.tick.files && t.tick.files.length) d.append(el('span', 'gp-lab', 'ไฟล์ที่ส่งมา'), line('gp-files', t.tick.files.map((f) => fileChip(g.gid, f))));
    if (sending[t.id] && mayTick) d.append(attachRow(g.gid, sending[t.id], paint), line('gp-line', [
      chip('ส่งงาน (ติ๊กได้ครั้งเดียว)', true, () => { const fs = sending[t.id] || []; delete sending[t.id]; act(g.gid, { type: 'tick', id: t.id, files: fs }); }),
      chip('ยังไม่ส่ง', false, () => { delete sending[t.id]; paint(); })]));
    if (owner) d.append(line('gp-line gp-own', [chip(sending['del' + t.id] ? 'กดอีกครั้งเพื่อลบ' : 'ลบงานนี้', false, () => {
      if (sending['del' + t.id]) { delete sending['del' + t.id]; act(g.gid, { type: 'del', id: t.id }); } else { sending['del' + t.id] = 1; paint(); setTimeout(() => { delete sending['del' + t.id]; repaint(); }, 4000); }
    })]));
    if (!d.childNodes.length) d.append(el('span', 'gp-lab', 'ไม่มีโน้ตหรือไฟล์แนบ'));
    li.append(d);
    return li;
  }
  // the group's work in the list: the group is the top strip, each person is a section under it
  function boardView(g) {
    const s = g.state, out = [];
    if (data.groups.length > 1) out.push(line('gp-tabs', data.groups.map((x) => chip(x.name, x.gid === g.gid, () => { cur = x.gid; T.setPref('groupCur', cur); paint(); render(); }))));
    if (!s) { out.push(el('p', 'setnote', 'ยังไม่ได้ข้อมูลของ “' + g.name + '” อาจพิมพ์ชื่อหรือรหัสผ่านไม่ตรง หรือยังไม่มีสมาชิกออนไลน์ โปรแกรมจะรอรับให้เอง')); return out; }
    const me = data.me.id, head = s.head === me, can = head || !!(s.members[me] && s.members[me].can), tasks = Object.values(s.tasks).filter((t) => !t.del), doneN = tasks.filter(done).length;
    const sec = el('section', 'work'), wh = el('div', 'whead' + (tasks.length && doneN === tasks.length ? ' ok' : '')), ico = el('span', 'wicon'), body = el('div', 'wbody');
    ico.innerHTML = FOLDER;
    const cnt = el('span', 'wcount', doneN + '/' + tasks.length); cnt.title = 'งานที่ส่งแล้ว';
    wh.append(el('span', 'wbg'), ico, el('span', 'wname', g.name), el('span', 'gp-role' + (head ? ' head' : ''), head ? 'Head' : can ? 'สั่งงานได้' : 'Participant'), cnt);
    if (can) body.append(compose(g, s));
    const order = [me, null].concat(Object.keys(s.members).filter((id) => id !== me).sort((a, b) => s.members[a].name.localeCompare(s.members[b].name)));
    order.forEach((who) => {
      const list = tasks.filter((t) => (t.to || null) === who).sort((a, b) => (done(a) - done(b)) || (done(a) ? b.tick.at - a.tick.at : b.at - a.at));
      if (!list.length) return;
      const n = list.filter(done).length, p = el('section', 'proj'), ph = el('div', 'phead' + (n === list.length ? ' ok' : '')), bg = el('span', 'pbg'), bar = el('i'), ul = el('ul', 'list');
      bar.style.width = (n / list.length * 100) + '%'; bg.append(el('b'), el('s'), bar);
      const label = who === null ? 'ทุกคน' : who === me ? 'งานของฉัน' : s.members[who] ? s.members[who].name : 'สมาชิกที่ออกไปแล้ว';
      ph.append(bg, el('i', 'gp-dot' + (who === null ? ' all' : who === me || g.online.indexOf(who) >= 0 ? ' on' : '')), el('span', 'pname', label), el('span', 'pcount', n + '/' + list.length));
      ul.setAttribute('aria-label', 'งานของ ' + label); list.forEach((t) => ul.append(taskRow(g, s, t, head)));
      p.append(ph, ul); body.append(p);
    });
    if (!tasks.length) body.append(el('p', 'setnote', can ? 'ยังไม่มีงาน พิมพ์สั่งงานด้านบนได้เลย' : 'ยังไม่มีงาน รอ Head สั่งงาน'));
    body.append(el('p', 'setnote', 'ออนไลน์ ' + (1 + g.online.filter((id) => id !== me).length) + '/' + Object.keys(s.members).length + (data.up ? '' : ' · กำลังต่อตัวกลาง…') + ' · ดูสมาชิกและสิทธิ์ที่ปุ่ม GROUP'));
    sec.append(wh, body); out.push(sec);
    return out;
  }
  // the two buttons above the list, and the list itself when it shows group work
  const scrollEl = document.querySelector('.scroll'), gb = el('div', 'board'), modeBar = el('div', 'gp-mode');
  gb.id = 'gboard'; scrollEl.append(gb);
  modeBar.id = 'gmode'; modeBar.hidden = true; modeBar.setAttribute('role', 'group'); modeBar.setAttribute('aria-label', 'เลือกรายการงาน');
  const anchor = document.querySelector('.xbar') || scrollEl; anchor.parentNode.insertBefore(modeBar, anchor);
  function modeTab(label, on, run, n) { const b = el('button', 'gp-mtab', label); b.type = 'button'; b.setAttribute('aria-pressed', on ? 'true' : 'false'); if (n) b.append(el('b', null, String(n))); b.onclick = run; return b; }
  function setMode(m) { mode = m; if (m === 'group') unread = 0; T.setPref('listMode', m); paint(); }
  function paint() {
    const has = data.groups.length > 0, on = has && mode === 'group', g = group() || data.groups[0];
    document.documentElement.classList.toggle('xgroup', on); modeBar.hidden = !has;
    if (unread) btn.dataset.n = String(unread); else delete btn.dataset.n;
    if (!has) { gb.replaceChildren(); return; }
    modeBar.replaceChildren(modeTab('งานส่วนตัว', !on, () => setMode('me')), modeTab('งาน Group', on, () => setMode('group'), on ? 0 : unread));
    if (!on) { gb.replaceChildren(); return; }
    cur = g.gid; gb.replaceChildren.apply(gb, boardView(g)); if (T.snap) T.snap(gb);
  }
  // the big screen draws the same group work: it reads it here, and sends ticks and new work the same way the list does
  T.group = {
    has: () => data.groups.length > 0,
    on: () => data.groups.length > 0 && mode === 'group',
    setMode: setMode,
    view: () => {
      const g = group() || data.groups[0]; if (!g) return null;
      const s = g.state; if (!s) return { gid: g.gid, name: g.name, wait: true, role: '', sections: [] };
      const me = data.me.id, head = s.head === me, can = head || !!(s.members[me] && s.members[me].can), tasks = Object.values(s.tasks).filter((t) => !t.del);
      const order = [me, null].concat(Object.keys(s.members).filter((id) => id !== me).sort((a, b) => s.members[a].name.localeCompare(s.members[b].name)));
      return {
        gid: g.gid, name: g.name, can: can, role: head ? 'Head' : can ? 'สั่งงานได้' : 'Participant',
        sections: order.map((who) => ({
          who: who, label: who === null ? 'ทุกคน' : who === me ? 'งานของฉัน' : s.members[who] ? s.members[who].name : 'สมาชิกที่ออกไปแล้ว',
          tasks: tasks.filter((t) => (t.to || null) === who).sort((a, b) => (done(a) - done(b)) || (done(a) ? b.tick.at - a.tick.at : b.at - a.at))
            .map((t) => ({ id: t.id, text: t.text, done: done(t), doneAt: t.tick ? t.tick.at : 0, mayTick: !done(t) && (!t.to || t.to === me), mayUntick: done(t) && (head || t.by === me) }))
        }))
      };
    },
    tick: (gid, id) => act(gid, { type: 'tick', id: id, files: [] }),
    untick: (gid, id) => act(gid, { type: 'reopen', id: id }),
    add: (gid, text, to) => act(gid, { type: 'task', text: text, note: '', to: to, files: [] })
  };
  // a repaint that never interrupts typing
  function repaint() { const a = document.activeElement; if (a && gb.contains(a) && /^(INPUT|TEXTAREA)$/.test(a.tagName)) return; paint(); }
  function panelView(g) {
    if (g.state) return membersView(g, g.state, g.state.head === data.me.id);
    return [el('p', 'setnote', 'ยังไม่ได้ข้อมูลของ “' + g.name + '” อาจพิมพ์ชื่อหรือรหัสผ่านไม่ตรง หรือยังไม่มีสมาชิกออนไลน์ โปรแกรมจะรอรับให้เอง'),
      line('gp-line', [chip('ออกจาก Group นี้', false, () => G.leave(g.gid).then(() => { cur = ''; refresh(); }))])];
  }
  const box = el('section', 'setpanel gp'); box.id = 'groupbox'; box.hidden = true; box.setAttribute('aria-label', 'Group Project');
  $('tools').parentNode.insertBefore(box, $('tools').nextSibling);
  const btn = el('button', 'clockbtn gp-btn', 'GROUP'); btn.type = 'button'; btn.id = 'groupBtn'; btn.title = 'Group: เข้ากลุ่ม ดูสมาชิก ให้สิทธิ์'; btn.setAttribute('aria-label', 'Group เข้ากลุ่ม ดูสมาชิก ให้สิทธิ์'); btn.setAttribute('aria-pressed', 'false');
  $('clockBtn').parentNode.insertBefore(btn, $('clockBtn'));
  function render() {
    if (box.hidden) return;
    const old = box.querySelector('.gp-body'), top = old ? old.scrollTop : 0, g = group();
    if (!g && data.groups.length && !adding) { cur = data.groups[0].gid; render(); return; }
    const tabs = line('gp-tabs', data.groups.map((x) => chip(x.name, !adding && x.gid === cur, () => { cur = x.gid; adding = false; T.setPref('groupCur', cur); render(); paint(); })).concat([chip('+ Group', adding || !data.groups.length, () => { adding = true; render(); })]));
    const body = el('div', 'gp-body');
    (adding || !g ? formView() : panelView(g)).forEach((n) => body.append(n));
    box.replaceChildren(tabs, body); body.scrollTop = top;
  }
  // a redraw that never interrupts typing
  function redraw() { repaint(); const a = document.activeElement; if (a && box.contains(a) && /^(INPUT|TEXTAREA)$/.test(a.tagName)) return; render(); }
  function notice(g) {
    const s = g.state, old = prev[g.gid], me = data.me.id; prev[g.gid] = s;
    if (!s || !old) return;
    Object.values(s.tasks).forEach((t) => {
      const was = old.tasks[t.id]; if (t.del) return;
      if (!was && t.by !== me && (!t.to || t.to === me)) tell('งานใหม่จาก ' + nameOf(s, t.by) + ': ' + t.text, g.gid);
      else if (was && done(t) && !done(was) && t.tick.by !== me) tell(nameOf(s, t.tick.by) + ' ส่งงานแล้ว: ' + t.text, g.gid);
      else if (was && t.reopen && (!was.reopen || t.reopen.at > was.reopen.at) && t.reopen.by !== me && was.tick && was.tick.by === me) tell('งานถูกตีกลับ: ' + t.text, g.gid);
    });
  }
  function refresh() { return G.list().then((d) => { if (!d) return; data = d; data.groups.forEach(notice); redraw(); }); }
  G.on((ev) => {
    if (!ev) return;
    if (ev.t === 'msg' && ev.msg) onSignal(ev.gid, ev.msg);
    else if (ev.t === 'net') { data.up = ev.up; redraw(); }
    else refresh();
  });
  let mine = false;
  function close() {
    if (mine) return; btn.setAttribute('aria-pressed', 'false'); if (box.hidden) return;
    const a = T.tween(box, [{ opacity: 1, transform: 'none' }, { opacity: 0, transform: 'translateY(-10px) scaleY(.5)' }], { duration: 170, easing: 'ease-in' });
    if (a) a.onfinish = () => { box.hidden = true; }; else box.hidden = true;
  }
  btn.onclick = () => {
    if (!box.hidden) { close(); return; }
    mine = true; T.closeSettings(); document.dispatchEvent(new Event('tw-panel')); mine = false;
    box.hidden = false; btn.setAttribute('aria-pressed', 'true'); render();
    T.tween(box, [{ opacity: 0, transform: 'translateY(-14px) scaleY(.4)' }, { opacity: 1, transform: 'none' }], { duration: 360, easing: T.BACK });
    refresh();
  };
  document.addEventListener('tw-panel', close);
  ['gearBtn', 'clockBtn'].forEach((id) => { const b = $(id); if (b) b.addEventListener('click', close); });
  refresh();
});
