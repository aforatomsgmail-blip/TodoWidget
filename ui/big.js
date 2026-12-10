// The big screen (computer). The widget's column stays on the left; beside it is a workspace with three views of the
// same list: ผังงาน (a Work, its projects as cards you can drag tasks between), แผนที่สาย (every project is a line, every
// task a station, and a train waits at the next one) and Notepad (the whole list as plain text, edited and saved back).
// Everything here reads and changes the same items as the list, then asks the list to redraw; a watcher on the list
// redraws this side, so the two can never disagree.
(function (init) {
  if (window.TW) init(); else document.addEventListener('tw-ready', init);
})(function () {
  'use strict';
  const T = window.TW, $ = T.$, el = T.el, W = T.W;
  if (T.ANDROID || !W || !W.big || !T.isP || !$('miniBtn') || !$('board')) return;
  const root = document.documentElement, NS = 'http://www.w3.org/2000/svg';
  const LINES = ['#ff3347', '#ffc400', '#22e06b', '#49a1ff', '#a56bff', '#ff9a1f', '#19d3c5', '#ff6bd6'];
  const CHECK = '<svg viewBox="0 0 14 14" aria-hidden="true"><path d="M2.5 7.5l3 3 6-7"/></svg>';
  const TEMPLATES = [
    ['แผนสัปดาห์', [['จันทร์', []], ['อังคาร', []], ['พุธ', []], ['พฤหัส', []], ['ศุกร์', []]]],
    ['โปรเจกต์เกม', [['ออกแบบ', ['เขียนไอเดียหลัก', 'ร่างระบบที่ต้องมี']], ['ทำระบบ', ['ระบบแรก', 'ทดสอบกับผู้เล่น']], ['ปล่อยเกม', ['ไล่เก็บบั๊ก', 'อัปขึ้นให้เล่น']]]],
    ['งานลูกค้า', [['รับบรีฟ', ['คุยรายละเอียด', 'สรุปงานและราคา']], ['ลงมือทำ', ['ส่งร่างแรก', 'แก้ตามคอมเมนต์']], ['ส่งงาน', ['ส่งไฟล์', 'เก็บเงิน']]]]
  ];
  let on = false, view = ['flow', 'map', 'note', 'guide'].indexOf(T.prefs.bigView) >= 0 ? T.prefs.bigView : 'flow', side = T.prefs.bigSide === true;
  const cam = { flow: { x: 28, y: 18, z: 1 }, map: { x: 28, y: 18, z: 1 } }, size = { w: 0, h: 0 };
  let noteText = '', noteDirty = false, drag = null, trainAt = {}, pop = null, fitted = {};

  /* ----- the list as a tree ----- */
  const items = () => T.items();
  const byNew = (a, b) => (a.created || 0) - (b.created || 0);
  // Group work (the list's "งาน Group" mode) is shown the same way: the group is the Work, each person a card or a line
  function gmode() { return !!(T.group && T.group.on()); }
  function groupTree(v, doneFirst) {
    const ps = v.sections.filter((sec) => sec.tasks.length || (v.can && !v.wait)).map((sec) => {
      const ts = sec.tasks.map((t) => Object.assign({ g: v.gid }, t));
      if (doneFirst) ts.sort((a, b) => (b.done - a.done) || ((a.doneAt || 0) - (b.doneAt || 0)));
      return { p: { id: null, name: sec.label, who: sec.who, g: v.gid, can: v.can }, ts: ts };
    });
    return [{ w: { id: null, name: v.name, g: v.gid, role: v.role, wait: v.wait }, ps: ps }];
  }
  function tree(doneFirst) {
    if (gmode()) { const v = T.group.view(); return v ? groupTree(v, doneFirst) : []; }
    const all = items(), works = all.filter(T.isW).sort(byNew), projs = all.filter(T.isP).sort(byNew), tasks = all.filter(T.isT), ofP = {}, known = {};
    projs.forEach((p) => { known[p.id] = 1; });
    tasks.forEach((t) => { if (t.project && known[t.project]) (ofP[t.project] = ofP[t.project] || []).push(t); });
    const order = (list) => {
      const open = list.filter((t) => !t.done).sort(byNew), done = list.filter((t) => t.done).sort((a, b) => (a.doneAt || 0) - (b.doneAt || 0));
      return doneFirst ? done.concat(open) : open.concat(done);
    };
    const out = works.map((w) => ({ w: w, ps: projs.filter((p) => p.work === w.id).map((p) => ({ p: p, ts: order(ofP[p.id] || []) })) }));
    const stray = projs.filter((p) => !works.some((w) => w.id === p.work)), loose = tasks.filter((t) => !t.project || !known[t.project]);
    if (stray.length) out.push({ w: { id: null, name: 'อื่นๆ' }, ps: stray.map((p) => ({ p: p, ts: order(ofP[p.id] || []) })) });
    if (loose.length) out.unshift({ w: { id: null, name: 'ทั่วไป' }, ps: [{ p: { id: null, name: 'ทั่วไป' }, ts: order(loose) }] });
    return out;
  }
  function commit() { T.save(); T.render(true); }
  function toggle(t) {
    if (t.g) {   // group work: a member sends once, the head (or whoever assigned it) can untick
      if (t.mayUntick) { T.group.untick(t.g, t.id); return; }
      if (!t.mayTick) { T.toast(t.done ? 'ส่งงานแล้ว ยกเลิกเองไม่ได้' : 'งานนี้สั่งให้คนอื่น'); return; }
      T.toast('ส่งงานนี้? ติ๊กได้ครั้งเดียว', () => { flash = t.id; T.group.tick(t.g, t.id); }, 'ส่งงาน', 8000);
      return;
    }
    t.done = !t.done; t.doneAt = t.done ? Date.now() : null; flash = t.done ? t.id : null; commit();
  }
  let flash = null, enter = true, refit = false;
  const calm = () => root.classList.contains('lowram') || !!(window.matchMedia && matchMedia('(prefers-reduced-motion:reduce)').matches);
  function addWork(name, projects) {
    const now = Date.now(), all = items(), w = { id: T.uid('w'), type: 'work', name: name, created: now, collapsed: false };
    all.push(w);
    (projects || []).forEach((pr, i) => {
      const p = { id: T.uid('p'), type: 'project', name: pr[0], created: now + 1 + i * 20, collapsed: false, work: w.id };
      all.push(p);
      pr[1].forEach((text, j) => { all.push({ id: T.uid('t'), text: text, done: false, created: now + 2 + i * 20 + j, doneAt: null, project: p.id }); });
    });
    commit();
  }
  // a name or a task's words, edited where they stand
  function edit(node, value, save) {
    const inp = el('input', 'fb-edit'); inp.type = 'text'; inp.value = value; inp.maxLength = 300;
    let over = false;
    const end = (keep) => { if (over) return; over = true; const v = inp.value.trim(); if (keep && v && v !== value) { save(v); commit(); } else { draw(); } };
    inp.onkeydown = (e) => { if (e.key === 'Enter') end(true); else if (e.key === 'Escape') end(false); e.stopPropagation(); };
    inp.onblur = () => end(true);
    inp.onpointerdown = (e) => e.stopPropagation();
    node.replaceWith(inp); inp.focus(); inp.select();
  }

  /* ----- the frame: tabs, numbers, tools, stage ----- */
  const pane = el('section'); pane.id = 'xbig'; pane.setAttribute('aria-label', 'จอใหญ่');
  const head = el('div', 'bg-head'), tabs = el('div', 'bg-tabs'), tools = el('div', 'bg-tools'), sum = el('div', 'bg-sum'), stage = el('div', 'bg-stage');
  tabs.setAttribute('role', 'tablist');
  head.append(tabs, tools); pane.append(head, sum, stage); document.body.append(pane);
  const btn = el('button'); btn.type = 'button'; btn.id = 'xbigBtn'; btn.title = 'จอใหญ่: ผังงาน แผนที่สาย Notepad'; btn.setAttribute('aria-label', 'จอใหญ่ ผังงาน แผนที่สาย และ Notepad'); btn.setAttribute('aria-pressed', 'false');
  btn.innerHTML = '<svg viewBox="0 0 14 14" aria-hidden="true"><path d="M1.5 2.5h11v9h-11zM5.5 2.5v9"/></svg>';
  ($('xlockBtn') || $('miniBtn')).before(btn);
  function tool(label, title, run, cls) { const b = el('button', 'bg-btn' + (cls ? ' ' + cls : '')); b.type = 'button'; b.innerHTML = label; b.title = title; b.setAttribute('aria-label', title); b.onclick = run; return b; }
  function sep() { return el('span', 'bg-sep'); }
  function drawHead() {
    tabs.replaceChildren.apply(tabs, [['flow', 'ผังงาน'], ['map', 'แผนที่สาย'], ['note', 'Notepad'], ['guide', 'วิธีใช้']].map((v) => {
      const b = el('button', 'bg-tab', v[1]); b.type = 'button'; b.setAttribute('role', 'tab'); b.setAttribute('aria-selected', view === v[0] ? 'true' : 'false');
      b.onclick = () => { if (view === v[0]) return; view = v[0]; T.setPref('bigView', view); closePop(); enter = true; draw(); if (cam[view] && !fitted[view]) { fitted[view] = 1; fitAll(.6); } };
      return b;
    }));
    const c = cam[view], list = [], gm = gmode();
    if (T.group && T.group.has()) {   // the same two modes as above the list
      const mk = (label, sel, m) => { const b = el('button', 'bg-mode', label); b.type = 'button'; b.setAttribute('aria-pressed', sel ? 'true' : 'false'); b.onclick = () => { if (sel) return; enter = true; refit = true; T.group.setMode(m); }; return b; };
      list.push(mk('งานส่วนตัว', !gm, 'me'), mk('งาน Group', gm, 'group'), sep());
    }
    if (c) {
      list.push(tool('−', 'ซูมออก', () => zoomBy(1 / 1.2)), tool(Math.round(c.z * 100) + '%', 'กลับเป็น 100%', () => { c.z = 1; place(); drawHead(); }), tool('+', 'ซูมเข้า', () => zoomBy(1.2)), tool('พอดีจอ', 'ย่อให้เห็นทั้งหมด', () => fitAll()));
      if (view === 'flow' && !gm) {
        list.push(sep(), tool(side ? 'เรียงลงล่าง' : 'เรียงแผ่ข้าง', 'สลับการจัดเรียงการ์ด', () => { side = !side; T.setPref('bigSide', side); off = {}; saveOff(); draw(); fitAll(.6); }));
        if (Object.keys(off).length) list.push(tool('จัดเรียงใหม่', 'คืนการ์ดที่ลากไว้กลับเข้าแถว', tidy));
      }
      list.push(sep());
    }
    const u = tool('↶', 'เลิกทำ (Ctrl+Z)', () => step(-1)), r = tool('↷', 'ทำซ้ำ (Ctrl+Y)', () => step(1));
    u.disabled = hi <= 0; r.disabled = hi >= hist.length - 1;
    if (!gm) list.push(u, r, sep(), tool('+ Work', 'Work ใหม่ หรือเริ่มจากแม่แบบ', openPop, 'red'));
    list.push(tool('ย่อกลับ', 'กลับเป็นวิดเจ็ตข้างจอ', () => set(false)));
    tools.replaceChildren.apply(tools, list);
  }
  function closePop() { if (pop) { pop.remove(); pop = null; } }
  function openPop() {
    if (pop) { closePop(); return; }
    pop = el('div', 'bg-pop');
    const mk = (label, run) => { const b = el('button', null, label); b.type = 'button'; b.onclick = () => { closePop(); run(); }; return b; };
    pop.append(mk('Work เปล่า', () => addWork('Work ' + (items().filter(T.isW).length + 1), [['Project 1', []]])), el('small', null, 'เริ่มจากแม่แบบ'));
    const say = (s) => (window.TWI ? window.TWI.t(s) : s);
    TEMPLATES.forEach((tp) => pop.append(mk(tp[0], () => addWork(say(tp[0]), tp[1].map((pr) => [say(pr[0]), pr[1].map(say)])))));
    pane.append(pop);
  }
  function drawSum() {
    const now = Date.now(), day = new Date(); day.setHours(0, 0, 0, 0);
    let ts, late = 0, next;
    if (gmode()) {
      const v = T.group.view(); ts = [];
      (v ? v.sections : []).forEach((sec) => sec.tasks.forEach((t) => ts.push(Object.assign({ g: v.gid }, t))));
      next = ts.filter((t) => t.mayTick)[0] || ts.filter((t) => !t.done)[0];
    } else {
      ts = items().filter(T.isT); late = ts.filter((t) => !t.done && t.due > 0 && t.due < now).length;
      next = ts.filter((t) => !t.done).sort((x, y) => ((x.due > 0 ? x.due : Infinity) - (y.due > 0 ? y.due : Infinity)) || byNew(x, y))[0];
    }
    const done = ts.filter((t) => t.done).length, today = ts.filter((t) => t.done && t.doneAt >= day.getTime()).length, pct = ts.length ? Math.round(done / ts.length * 100) : 0;
    const vals = { pct: pct, left: ts.length - done, today: today, late: late };
    const tile = (key, text, label, cls) => {
      const d = el('div', 'bg-tile' + (cls ? ' ' + cls : '')), num = el('b', null, text); d.append(num, el('span', null, label));
      const was = sumWas[key], to = vals[key];
      if (was != null && was !== to && !calm()) {   // the number runs from the old value to the new one, and the tile pops
        const t0 = performance.now(), run = (t) => { const k = Math.min(1, (t - t0) / 520), v = Math.round(was + (to - was) * (1 - Math.pow(1 - k, 3))); num.textContent = key === 'pct' ? v + '%' : String(v); if (k < 1 && num.isConnected) requestAnimationFrame(run); };
        requestAnimationFrame(run);
        T.tween(d, [{ transform: 'scale(1.14)' }, { transform: 'scale(1)' }], { duration: 420, easing: T.BACK });
      }
      return d;
    };
    const meter = el('div', 'bg-meter'), nx = el('div', 'bg-next'), bar = el('span', 'bg-bar'), fill = el('i');
    nx.append(el('i', null, next ? 'ถัดไป' : 'ครบแล้ว'), el('span', null, next ? next.text : (ts.length ? 'เคลียร์ครบทุกงานแล้ว' : 'ยังไม่มีงาน เพิ่มได้จากปุ่ม + Work')));
    if (next && (!next.g || next.mayTick)) { const ok = el('button'); ok.type = 'button'; ok.innerHTML = CHECK; ok.title = 'ติ๊กงานนี้ว่าเสร็จ'; ok.setAttribute('aria-label', 'ติ๊กว่าเสร็จ: ' + next.text); ok.onclick = () => toggle(next); nx.append(ok); }
    fill.style.width = (sumWas.pct || 0) + '%'; bar.append(fill); meter.append(nx, bar);
    sum.replaceChildren(tile('pct', pct + '%', 'เสร็จแล้ว ' + done + ' จาก ' + ts.length, pct === 100 && ts.length ? 'ok' : ''), tile('left', String(ts.length - done), 'งานที่เหลือ'), tile('today', String(today), 'เสร็จวันนี้'), tile('late', String(late), 'เลยกำหนด', late ? 'hot' : ''), meter);
    requestAnimationFrame(() => { fill.style.width = pct + '%'; }); sumWas = vals;
  }
  let sumWas = {};

  /* ----- moving around the stage ----- */
  function canvas() { return stage.querySelector('.bg-canvas'); }
  function place() { const c = cam[view], cv = canvas(); if (c && cv) cv.style.transform = 'translate(' + Math.round(c.x) + 'px,' + Math.round(c.y) + 'px) scale(' + c.z + ')'; }
  function zoomBy(f, px, py) {
    const c = cam[view]; if (!c) return;
    const r = stage.getBoundingClientRect(), x = px == null ? r.width / 2 : px, y = py == null ? r.height / 2 : py, z = Math.max(.25, Math.min(2, c.z * f));
    c.x = x - (x - c.x) * (z / c.z); c.y = y - (y - c.y) * (z / c.z); c.z = z; place(); drawHead();
  }
  function fitAll(least) {
    const c = cam[view]; if (!c || !size.w) return;
    const r = stage.getBoundingClientRect(), z = Math.max(typeof least === 'number' ? least : .25, Math.min(1, (r.width - 56) / size.w, (r.height - 56) / size.h));
    c.z = z; c.x = Math.max(28, (r.width - size.w * z) / 2) - (size.ox || 0) * z; c.y = Math.max(18, (r.height - size.h * z) / 2) - (size.oy || 0) * z; place(); drawHead();
  }
  stage.addEventListener('wheel', (e) => {
    if (!cam[view]) return;
    // a long list inside a card scrolls with the wheel; at its end (or with Ctrl) the wheel zooms as before
    const box = !e.ctrlKey && e.target.closest && e.target.closest('.fb-list');
    if (box && box.scrollHeight > box.clientHeight + 1 && (e.deltaY < 0 ? box.scrollTop > 0 : box.scrollTop + box.clientHeight < box.scrollHeight - 1)) return;
    e.preventDefault();
    const r = stage.getBoundingClientRect();
    if (e.ctrlKey || !e.shiftKey) zoomBy(e.deltaY < 0 ? 1.12 : 1 / 1.12, e.clientX - r.left, e.clientY - r.top); else { cam[view].x -= e.deltaY; place(); }
  }, { passive: false });
  // moving the view: hold the middle mouse button and drag (or Alt + left drag, for a laptop without a middle button)
  let panning = null;
  stage.addEventListener('pointerdown', (e) => {
    if (!cam[view] || !(e.button === 1 || (e.button === 0 && e.altKey))) return;
    e.preventDefault();
    panning = { x: e.clientX, y: e.clientY, cx: cam[view].x, cy: cam[view].y }; stage.classList.add('pan'); stage.setPointerCapture(e.pointerId); closePop();
  });
  stage.addEventListener('mousedown', (e) => { if (e.button === 1) e.preventDefault(); });   // no auto-scroll mark on a middle press
  stage.addEventListener('auxclick', (e) => { if (e.button === 1) e.preventDefault(); });
  stage.addEventListener('pointermove', (e) => { if (!panning) return; cam[view].x = panning.cx + e.clientX - panning.x; cam[view].y = panning.cy + e.clientY - panning.y; place(); });
  const endPan = () => { panning = null; stage.classList.remove('pan'); };
  stage.addEventListener('pointerup', endPan); stage.addEventListener('pointercancel', endPan);

  /* ----- ผังงาน ----- */
  function taskRow(t) {
    const row = el('div', 'fb-task' + (t.done ? ' done' : '')), tick = el('button', 'fb-tick'), text = el('span', null, t.text);
    tick.type = 'button'; tick.innerHTML = CHECK; tick.setAttribute('role', 'checkbox'); tick.setAttribute('aria-checked', t.done ? 'true' : 'false'); tick.setAttribute('aria-label', t.text);
    tick.onclick = () => toggle(t);
    if (t.g) tick.disabled = !t.mayTick && !t.mayUntick;
    else { text.title = 'ดับเบิลคลิกเพื่อแก้ · ลากไปวางที่โปรเจกต์อื่นได้ · คลิกขวาเพื่อใส่ลิงก์หรือรูป'; text.ondblclick = () => edit(text, t.text, (v) => { t.text = v; }); }
    if (flash === t.id && t.done) row.classList.add('flash');
    row.append(tick, text);
    const X = window.TWX;
    if (!t.g && X && X.pins) {
      X.pins(t).forEach((n) => row.append(n));
      row.oncontextmenu = (e) => {
        e.preventDefault(); e.stopPropagation();
        T.music.menu(e.clientX, e.clientY, [{ head: clip(t.text, 30) },
          { label: t.link ? 'แก้ลิงก์…' : 'ใส่ลิงก์…', run: () => edit(text, t.link || 'https://', (v) => { const u = X.cleanLink(v); if (u) t.link = u; else T.toast('ลิงก์นี้ใช้ไม่ได้ ลองวางลิงก์ที่ขึ้นต้นด้วย https://'); }) },
          t.link ? { label: 'ลบลิงก์', run: () => { delete t.link; commit(); } } : null,
          T.W && T.W.pic ? { label: t.img ? 'เปลี่ยนรูป…' : 'ใส่รูป…', run: () => X.pickPic((n) => { t.img = n; commit(); }) } : null,
          t.img ? { label: 'ลบรูป', run: () => { delete t.img; commit(); } } : null].filter(Boolean));
      };
    }
    if (!t.done && t.due > 0) { const d = new Date(t.due), tag = el('em', t.due < Date.now() ? 'late' : null, d.getDate() + '/' + (d.getMonth() + 1)); row.append(tag); }
    if (t.g) return row;
    row.draggable = true;
    row.ondragstart = (e) => { drag = { t: t }; row.classList.add('fb-drag'); e.dataTransfer.effectAllowed = 'move'; e.dataTransfer.setData('text/plain', t.text); e.stopPropagation(); };
    row.ondragend = () => { drag = null; row.classList.remove('fb-drag'); };
    return row;
  }
  function card(o) {
    const p = o.p, c = el('div', 'fb-card'), n = o.ts.length, d = o.ts.filter((t) => t.done).length;
    if (n && d === n) c.classList.add('ok');
    const h = el('div', 'fb-head'), name = el('b', null, p.name), prog = el('span', 'fb-prog'), fill = el('i');
    h.append(name, el('i', null, d + '/' + n)); fill.style.width = (n ? d / n * 100 : 0) + '%'; prog.append(fill); c.append(h, prog);
    const list = el('div', 'fb-list'); o.ts.forEach((t) => list.append(taskRow(t))); c.append(list);
    if (p.id) {
      name.title = 'ดับเบิลคลิกเพื่อเปลี่ยนชื่อ · ลากหัวการ์ดเพื่อย้ายที่ หรือวางบน Work อื่นเพื่อย้ายโปรเจกต์';
      name.ondblclick = () => edit(name, p.name, (v) => { p.name = v; });
      grab(h, c, p.id, p);
      h.oncontextmenu = (e) => { e.preventDefault(); e.stopPropagation(); T.music.menu(e.clientX, e.clientY, [{ head: clip(p.name, 30) },
        { label: 'เปลี่ยนชื่อ', run: () => edit(name, p.name, (v) => { p.name = v; }) },
        { label: 'ลบโปรเจกต์นี้', run: () => dropAll(p.name, (x) => x.id === p.id || (T.isT(x) && x.project === p.id)) }]); };
      const inp = el('input', 'fb-new'); inp.type = 'text'; inp.maxLength = 300; inp.placeholder = '+ เพิ่มงาน แล้วกด Enter'; inp.setAttribute('aria-label', 'เพิ่มงานใน ' + p.name);
      inp.onkeydown = (e) => {
        e.stopPropagation();
        if (e.key !== 'Enter') return;
        const v = inp.value.trim(); if (!v) return;
        items().push({ id: T.uid('t'), text: v, done: false, created: Date.now(), doneAt: null, project: p.id }); refocus = p.id; commit();
      };
      inp.dataset.p = p.id; c.append(inp);
    } else if (p.g && p.can) {
      const gi = el('input', 'fb-new'); gi.type = 'text'; gi.maxLength = 300; gi.placeholder = '+ สั่งงาน แล้วกด Enter'; gi.setAttribute('aria-label', 'สั่งงาน: ' + p.name);
      gi.onkeydown = (e) => { e.stopPropagation(); if (e.key !== 'Enter') return; const v = gi.value.trim(); if (!v) return; gi.value = ''; T.group.add(p.g, v, p.who); };
      c.append(gi);
    }
    if (p.g) return c;
    c.ondragover = (e) => { if (drag && drag.t && (drag.t.project || null) !== p.id) { e.preventDefault(); c.classList.add('over'); } };
    c.ondragleave = () => c.classList.remove('over');
    c.ondrop = (e) => { e.preventDefault(); c.classList.remove('over'); if (!drag || !drag.t) return; const t = drag.t; drag = null; if (p.id) t.project = p.id; else delete t.project; commit(); };
    return c;
  }
  let refocus = null;
  // deletes a Work or a project with everything in it; the toast offers undo
  function dropAll(label, gone) {
    const all = items(), before = JSON.stringify(all);
    for (let i = all.length - 1; i >= 0; i--) if (gone(all[i])) all.splice(i, 1);
    commit(); T.toast('ลบ “' + clip(label, 24) + '” แล้ว', () => { restore(before); draw(); }, 'เลิกทำ', 9000);
  }
  // Where the person dragged things, kept as an offset from the tidy layout: a Work carries its whole group, a Project card moves alone.
  let off = (T.prefs.bigOff && typeof T.prefs.bigOff === 'object' && !Array.isArray(T.prefs.bigOff)) ? T.prefs.bigOff : {}, parts = null, mv = null;
  const offOf = (id) => { const o = id && off[id]; return Array.isArray(o) ? o : [0, 0]; };
  function saveOff() {
    const live = {}; items().forEach((x) => { live[x.id] = 1; });
    Object.keys(off).forEach((k) => { const o = off[k]; if ((!live[k] && k[0] !== '~') || !Array.isArray(o) || (!o[0] && !o[1])) delete off[k]; });
    T.setPref('bigOff', off);
  }
  function tidy() {
    const was = JSON.stringify(off); off = {}; saveOff(); draw(); fitAll(.6);
    T.toast('จัดเรียงใหม่แล้ว', () => { try { off = JSON.parse(was); } catch (e) { off = {}; } saveOff(); draw(); }, 'เลิกทำ', 7000);
  }
  // left drag: on a Work it moves the Work with its cards, on a card's header it moves that card (dropped on another Work, the project joins it)
  function grab(handle, node, id, p) {
    handle.addEventListener('pointerdown', (e) => {
      if (e.button !== 0 || e.altKey || !id || e.target.closest('input,button,textarea')) return;
      const o = offOf(id); mv = { id: id, node: node, p: p, x: e.clientX, y: e.clientY, ox: o[0], oy: o[1], go: false, over: null };
    });
  }
  window.addEventListener('pointermove', (e) => {
    if (!mv) return;
    const dx = e.clientX - mv.x, dy = e.clientY - mv.y;
    if (!mv.go) { if (Math.abs(dx) + Math.abs(dy) < 5) return; mv.go = true; mv.node.classList.add('fb-moving'); stage.classList.add('moving'); closePop(); }
    const z = cam.flow.z || 1; off[mv.id] = [Math.round(mv.ox + dx / z), Math.round(mv.oy + dy / z)]; layoutFlow();
    if (!mv.p) return;
    const under = document.elementFromPoint(e.clientX, e.clientY), wn = under && under.closest ? under.closest('.fb-work') : null, to = wn && wn.dataset.w && wn.dataset.w !== mv.p.work ? wn : null;
    if (mv.over !== to) { if (mv.over) mv.over.classList.remove('over'); if (to) to.classList.add('over'); mv.over = to; }
  });
  const dropMove = () => {
    const m = mv; mv = null; if (!m || !m.go) return;
    m.node.classList.remove('fb-moving'); stage.classList.remove('moving');
    if (m.over && m.p) { m.over.classList.remove('over'); m.p.work = m.over.dataset.w; delete off[m.id]; saveOff(); commit(); return; }
    saveOff(); drawHead();
  };
  window.addEventListener('pointerup', dropMove); window.addEventListener('pointercancel', dropMove);

  function drawFlow() {
    const tr = tree(false), cv = el('div', 'bg-canvas'), wires = document.createElementNS(NS, 'svg'); wires.setAttribute('class', 'fb-wires');
    const wire = document.createElementNS(NS, 'path'); wires.append(wire);
    cv.append(wires); stage.replaceChildren(cv); stage.classList.remove('text');
    parts = { wire: wire, groups: tr.map((g) => {
      const w = g.w, wn = el('div', 'fb-work'), name = el('b', null, w.name), all = g.ps.reduce((a, o) => a + o.ts.length, 0), done = g.ps.reduce((a, o) => a + o.ts.filter((t) => t.done).length, 0);
      wn.append(name, el('i', null, w.g ? (w.role ? w.role + ' · ' : '') + done + '/' + all + ' งาน' : g.ps.length + ' โปรเจกต์ · ' + done + '/' + all + ' งาน')); cv.append(wn);
      if (w.id) {
        wn.dataset.w = w.id;
        name.title = 'ดับเบิลคลิกเพื่อเปลี่ยนชื่อ · ลากเพื่อย้ายทั้งกลุ่ม'; name.ondblclick = () => edit(name, w.name, (v) => { w.name = v; });
        wn.oncontextmenu = (e) => { e.preventDefault(); e.stopPropagation(); const pids = {}; g.ps.forEach((o) => { if (o.p.id) pids[o.p.id] = 1; });
          T.music.menu(e.clientX, e.clientY, [{ head: clip(w.name, 30) },
            { label: 'เปลี่ยนชื่อ', run: () => edit(name, w.name, (v) => { w.name = v; }) },
            { label: '+ โปรเจกต์', run: () => add && add.click() },
            { label: 'ลบ Work นี้ทั้งหมด', run: () => dropAll(w.name, (x) => x.id === w.id || (T.isP(x) && pids[x.id]) || (T.isT(x) && pids[x.project])) }]); };
      }
      const key = w.id || (w.g ? null : '~' + w.name);
      if (key) { wn.title = 'ลากเพื่อย้าย Work พร้อมการ์ดทั้งกลุ่ม'; grab(wn, wn, key, null); }
      const cards = g.ps.map((o) => ({ o: o, c: card(o) }));
      cards.forEach((k) => cv.append(k.c));
      let add = null;
      if (w.id) {
        add = el('button', 'fb-add', '+ โปรเจกต์'); add.type = 'button';
        add.onclick = () => { const p = { id: T.uid('p'), type: 'project', name: 'Project ' + (g.ps.length + 1), created: Date.now(), collapsed: false, work: w.id }; items().push(p); refocus = p.id; commit(); };
        cv.append(add);
      }
      return { w: w, key: key, wn: wn, cards: cards, add: add };
    }) };
    layoutFlow();
    if (!tr.length) stage.append(empty('ยังไม่มีงาน', 'กด + Work มุมขวาบน เพื่อเริ่ม Work แรก หรือเลือกจากแม่แบบ'));
    else if (tr[0].w.g && !tr[0].ps.length) stage.append(empty('ยังไม่มีงาน', tr[0].w.wait ? 'กำลังรอข้อมูลของ Group จากสมาชิกที่ออนไลน์' : 'ยังไม่มีงานใน Group นี้ รอ Head สั่งงาน'));
    stage.append(el('div', 'bg-hint', gmode() ? 'กดเมาส์กลางค้างแล้วลากเพื่อเลื่อน (หรือ Alt + ลาก) · ล้อเมาส์เพื่อซูม' : 'กดเมาส์กลางค้างแล้วลากเพื่อเลื่อน (หรือ Alt + ลาก) · ล้อเมาส์เพื่อซูม · ลาก Work หรือหัวการ์ดเพื่อย้ายที่ · ดับเบิลคลิกเพื่อแก้ชื่อ'));
    place();
    if (refocus) { const f = cv.querySelector('.fb-new[data-p="' + refocus + '"]'); refocus = null; if (f) f.focus({ preventScroll: true }); }
  }
  // puts every Work and card at its place and draws the wires. The tidy layout is worked out first; what the person dragged is added on top.
  function layoutFlow() {
    if (!parts || view !== 'flow') return;
    let y = 20, path = '', x0 = 0, y0 = 0, x1 = 200, y1 = 60;
    const put = (n, x, yy, w) => { x = Math.round(x); yy = Math.round(yy); n.style.left = x + 'px'; n.style.top = yy + 'px'; if (w) { x0 = Math.min(x0, x); y0 = Math.min(y0, yy); x1 = Math.max(x1, x + w); y1 = Math.max(y1, yy + n.offsetHeight); } };
    parts.groups.forEach((g) => {
      const w = g.w, wn = g.wn, go = offOf(g.key), gx = go[0], gy = go[1], wh = wn.offsetHeight;
      put(wn, gx, y + gy, 200);
      let bottom = y + wh;
      if (side) {
        // rows of four under the Work; one trunk runs down its left side and feeds a bus above each row
        let rowY = y + wh + 30, tall = 0;
        g.cards.forEach((k, i) => {
          const c = k.c, po = offOf(k.o.p.id);
          if (i && i % 4 === 0) { rowY += tall + 34; tall = 0; }
          const x = 26 + (i % 4) * 312, ax = x + gx + po[0], ay = rowY + gy + po[1];
          put(c, ax, ay, 290); c.classList.toggle('fb-own', !!(po[0] || po[1])); tall = Math.max(tall, c.offsetHeight);
          path += 'M' + (22 + gx) + ' ' + (y + wh + gy) + 'V' + (ay - 18) + 'H' + (ax + 14) + 'l12 12V' + ay;
        });
        bottom = rowY + tall;
      } else {
        // columns beside the Work, each filled to about one screen; a bus above the columns feeds the later ones
        let x = 262, cy = y, col = 0;
        const from = y + wh / 2 + gy;
        g.cards.forEach((k) => {
          const c = k.c, po = offOf(k.o.p.id), h = c.offsetHeight, moved = !!(po[0] || po[1]);
          if (cy > y && cy + h - y > 700) { x += 312; cy = y; col++; }
          const ax = x + gx + po[0], ay = cy + gy + po[1], ty = ay + 20;
          put(c, ax, ay, 290); c.classList.toggle('fb-own', moved);
          if (!col || moved) path += 'M' + (204 + gx) + ' ' + from + 'H' + (228 + gx) + (Math.abs(ty - from) > 14 ? 'V' + (ty - 12 * Math.sign(ty - from)) + 'l12 ' + (12 * Math.sign(ty - from)) : 'L' + (240 + gx) + ' ' + ty) + 'H' + ax;
          else path += 'M' + (204 + gx) + ' ' + from + 'H' + (228 + gx) + 'V' + (y - 14 + gy) + 'H' + (ax - 24) + 'V' + (ty - 12) + 'l12 12H' + ax;
          bottom = Math.max(bottom, cy + h); cy += h + 16;
        });
      }
      if (g.add) { if (side) put(g.add, 214 + gx, y + 8 + gy); else { put(g.add, 8 + gx, y + wh + 8 + gy); bottom = Math.max(bottom, y + wh + 34); } }
      y = bottom + 46;
    });
    parts.wire.setAttribute('d', path || 'M0 0');
    size.ox = x0; size.oy = y0; size.w = Math.max(x1 - x0, 200); size.h = Math.max(y1 - y0, 60);
  }
  function empty(a, b) { const d = el('div', 'bg-empty'); d.append(el('b', null, a), el('span', null, b)); return d; }

  /* ----- แผนที่สาย ----- */
  function S(tag, attrs, text) { const n = document.createElementNS(NS, tag); Object.keys(attrs || {}).forEach((k) => n.setAttribute(k, attrs[k])); if (text != null) n.textContent = text; return n; }
  function clip(s, n) { s = String(s); return s.length > n ? s.slice(0, n - 1) + '…' : s; }
  function drawMap() {
    const tr = tree(true).map((g) => ({ w: g.w, ps: g.ps.filter((o) => o.ts.length) })).filter((g) => g.ps.length), cv = el('div', 'bg-canvas'), svg = S('svg', { class: 'mp' }), GAP = 62, ROW = 108;
    cv.append(svg); stage.replaceChildren(cv); stage.classList.remove('text');
    let y = 70, maxX = 300, li = 0; const seen = {};
    tr.forEach((g) => {
      const n = Math.max(g.ps.length, 1), top = y, hubY = top + (n - 1) * ROW / 2, X0 = 196 + n * 9 + 44;
      const all = g.ps.reduce((a, o) => a + o.ts.length, 0), done = g.ps.reduce((a, o) => a + o.ts.filter((t) => t.done).length, 0);
      g.ps.forEach((o, i) => {
        const col = LINES[li++ % LINES.length], ly = top + i * ROW, ts = o.ts, k = ts.filter((t) => t.done).length, xt = 196 + i * 9, sgn = Math.sign(ly - hubY);
        const xe = X0 + Math.max(ts.length - 1, 0) * GAP + 34, lead = 'M168 ' + hubY + 'H' + xt + (sgn ? 'V' + (ly - 14 * sgn) + 'l14 ' + (14 * sgn) : '') + 'H';
        const xk = k >= ts.length ? xe : X0 + k * GAP;
        svg.append(S('path', { class: 'mp-line mp-rest', d: lead + xe, stroke: col }), S('path', { class: 'mp-line', d: lead + (k ? X0 + (Math.min(k, ts.length) - 1) * GAP : xt + 14 * Math.abs(sgn)), stroke: col }));
        svg.append(S('text', { class: 'mp-name', x: xe + 26, y: ly + 1, fill: col }, clip(o.p.name, 30)), S('text', { class: k >= ts.length ? 'mp-count mp-flag' : 'mp-count', x: xe + 26, y: ly + 18 }, k >= ts.length ? 'เคลียร์ครบ ' + ts.length + ' สถานี' : k + ' / ' + ts.length + ' สถานี'));
        ts.forEach((t, j) => {
          const x = X0 + j * GAP, st = S('g', { class: 'mp-st' + (t.done ? ' done' : ''), transform: 'translate(' + x + ' ' + ly + ')', tabindex: '0', role: 'checkbox', 'aria-checked': t.done ? 'true' : 'false', 'aria-label': t.text });
          if (flash === t.id && t.done && !calm()) st.append(S('circle', { class: 'mp-ping', r: 8, stroke: col }));
          st.append(S('title', null, t.text + (t.done ? ' (เสร็จแล้ว คลิกเพื่อยกเลิก)' : ' (คลิกเพื่อติ๊กว่าเสร็จ)')), S('circle', { r: 8, fill: t.done ? col : '#0b0b0c', stroke: col }), S('text', { x: 6, y: -16, transform: 'rotate(-36 6 -16)' }, clip(t.text, 17)));
          st.onclick = () => toggle(t);
          st.onkeydown = (e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); toggle(t); } };
          svg.append(st);
        });
        if (ts.length) {
          const id = o.p.g ? 'g' + o.p.who : (o.p.id || '-'), from = trainAt[id], tn = S('g', { class: 'mp-train' });
          tn.append(S('circle', { class: 'ring', r: 15, stroke: col }), S('polygon', { points: '-15,-9 17,-9 13,9 -19,9', stroke: col }));
          tn.style.transform = 'translate(' + (from == null ? xk : from.x) + 'px,' + (from == null ? ly : from.y) + 'px)';
          svg.append(tn); seen[id] = { x: xk, y: ly };
          if (from != null && (from.x !== xk || from.y !== ly)) requestAnimationFrame(() => requestAnimationFrame(() => { tn.style.transform = 'translate(' + xk + 'px,' + ly + 'px)'; }));
        }
        maxX = Math.max(maxX, xe + 300);
      });
      const hub = S('g', { class: 'mp-hub', transform: 'translate(0 ' + (hubY - 22) + ')' });
      hub.append(S('rect', { x: 6, y: 0, width: 164, height: 44, transform: 'skewX(-10)' }), S('text', { x: 14, y: 20 }, clip(g.w.name, 15)), S('text', { class: 'n', x: 14, y: 36 }, done + ' / ' + all + ' สถานี'));
      svg.append(hub);
      y = top + n * ROW + 40;
    });
    trainAt = seen;
    size.ox = 0; size.oy = 0; size.w = maxX; size.h = Math.max(y - 40, 80); svg.setAttribute('width', size.w); svg.setAttribute('height', size.h);
    if (!tr.length) stage.append(empty('ยังไม่มีสายให้วิ่ง', 'เพิ่มงานในโปรเจกต์ก่อน แต่ละโปรเจกต์ที่มีงานจะเป็นหนึ่งสาย งานแต่ละข้อเป็นหนึ่งสถานี'));
    stage.append(el('div', 'bg-hint', 'คลิกสถานีเพื่อติ๊กงาน รถจะวิ่งไปสถานีถัดไป · กดเมาส์กลางค้างแล้วลากเพื่อเลื่อน (หรือ Alt + ลาก) · ล้อเมาส์เพื่อซูม'));
    place();
  }

  /* ----- Notepad ----- */
  function toText() {
    const out = [];
    tree(false).forEach((g) => {
      if (g.w.id) out.push('# ' + g.w.name);
      g.ps.forEach((o) => {
        if (o.p.id) out.push('## ' + o.p.name);
        o.ts.forEach((t) => out.push('- [' + (t.done ? 'x' : ' ') + '] ' + t.text + (t.link ? ' 🔗 ' + t.link : '') + (t.img ? ' 🖼 ' + t.img : '')));
        out.push('');
      });
    });
    return out.join('\n').replace(/\n+$/, '\n');
  }
  function parse(text) {
    const rows = [];
    String(text).split(/\r?\n/).forEach((line) => {
      let s = line.trim(); if (!s || /^#+$/.test(s)) return;
      let m;
      if ((m = /^##\s*(.+)$/.exec(s))) { rows.push({ k: 'p', name: m[1].trim().slice(0, 200) }); return; }
      if ((m = /^#\s*(.+)$/.exec(s))) { rows.push({ k: 'w', name: m[1].trim().slice(0, 200) }); return; }
      let done = false;
      if ((m = /^[-*•]\s*\[( |x|X|✓|✔)?\]\s*(.*)$/.exec(s))) { done = !!m[1] && m[1] !== ' '; s = m[2]; }
      else { s = s.replace(/^[-*•]\s*/, ''); }
      // a link (🔗 or <…> in front of it) and a picture (🖼 and its file name) pinned to the task
      let link = null, img = null;
      s = s.replace(/\s*🖼\uFE0F?\s*(task-[a-z0-9]+\.(?:png|gif|webp|jpg))/gi, (m0, n) => { if (!img) img = n.toLowerCase(); return ''; });
      s = s.replace(/\s*(?:🔗\s*|<)(https?:\/\/[^\s<>]+)>?/gi, (m0, u) => { if (!link) link = u.slice(0, 500); return ''; });
      if (/(✅|☑️?|✔️?)\s*$/.test(s)) { done = true; s = s.replace(/\s*(✅|☑️?|✔️?)\s*$/, ''); }
      s = s.replace(/\s*(⏳|⌛)\s*$/, '').trim().slice(0, 300);
      if (s) rows.push({ k: 't', text: s, done: done, link: link, img: img });
    });
    return rows;
  }
  const notePics = [];
  function saveNote() {
    const rows = parse(noteText);
    if (!rows.length && !items().some((x) => T.isT(x) || T.isP(x) || T.isW(x))) { T.toast('ยังไม่มีอะไรให้บันทึก พิมพ์งานขึ้นต้นด้วย - ก่อน'); return; }
    const all = items(), before = JSON.stringify(all), now = Date.now(), keep = new Set(), known = {};
    all.filter(T.isP).forEach((p) => { known[p.id] = 1; });
    let w = null, p = null, n = 0, add = 0, tick = 0, pin = 0;
    const pics = {}; all.forEach((x) => { if (x.img) pics[x.img] = 1; }); notePics.forEach((x) => { pics[x] = 1; });   // a picture name must be one the program already keeps
    const find = (ok) => all.find((x) => !keep.has(x) && ok(x)), mk = (x) => { all.push(x); return x; };
    rows.forEach((r) => {
      if (r.k === 'w') { w = find((x) => T.isW(x) && String(x.name).trim() === r.name) || mk({ id: T.uid('w'), type: 'work', name: r.name, created: now + n++, collapsed: false }); keep.add(w); p = null; }
      else if (r.k === 'p') {
        if (!w) { w = find((x) => T.isW(x)) || mk({ id: T.uid('w'), type: 'work', name: 'Work 1', created: now + n++, collapsed: false }); keep.add(w); }
        p = find((x) => T.isP(x) && x.work === w.id && String(x.name).trim() === r.name) || mk({ id: T.uid('p'), type: 'project', name: r.name, created: now + n++, collapsed: false, work: w.id }); keep.add(p);
      } else {
        const pid = p ? p.id : null;
        let t = find((x) => T.isT(x) && String(x.text).trim() === r.text && (pid ? x.project === pid : (!x.project || !known[x.project])));
        if (!t) { t = mk({ id: T.uid('t'), text: r.text, done: r.done, created: now + n++, doneAt: r.done ? now : null }); if (pid) t.project = pid; add++; }
        else if (!!t.done !== r.done) { t.done = r.done; t.doneAt = r.done ? now : null; tick++; }
        const im = r.img && pics[r.img] ? r.img : null;
        if ((t.link || null) !== r.link) { if (r.link) t.link = r.link; else delete t.link; pin++; }
        if ((t.img || null) !== im) { if (im) t.img = im; else delete t.img; pin++; }
        keep.add(t);
      }
    });
    let gone = 0;
    for (let i = all.length - 1; i >= 0; i--) { const x = all[i]; if ((T.isT(x) || T.isP(x) || T.isW(x)) && !keep.has(x)) { all.splice(i, 1); gone++; } }
    noteDirty = false; commit(); draw();
    T.toast('บันทึกแล้ว: เพิ่ม ' + add + ' · ติ๊กเปลี่ยน ' + tick + ' · ลบ ' + gone + (pin ? ' · ลิงก์/รูป ' + pin : ''), () => { restore(before); noteDirty = false; }, 'เลิกทำ', 9000);
  }
  function drawNote() {
    if (gmode()) {
      const d = empty('Notepad ใช้กับงานส่วนตัว', 'งานของ Group สั่งและส่งกันทีละข้อ กดปุ่ม งานส่วนตัว ด้านบนเพื่อพิมพ์รายการของตัวเอง');
      stage.replaceChildren(d); stage.classList.add('text'); return;
    }
    const wrap = el('div', 'np'), ta = el('textarea', 'np-text'), sideBox = el('div', 'np-side'), state = el('span');
    if (!noteDirty) noteText = toText();
    ta.value = noteText; ta.spellcheck = false; ta.setAttribute('aria-label', 'รายการงานทั้งหมดเป็นข้อความ');
    const mark = () => { state.textContent = noteDirty ? 'มีการแก้ที่ยังไม่ได้บันทึก' : 'ตรงกับรายการแล้ว'; state.className = noteDirty ? 'np-dirty' : ''; };
    ta.oninput = () => { noteText = ta.value; noteDirty = true; mark(); };
    ta.onkeydown = (e) => {
      e.stopPropagation();
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 's') { e.preventDefault(); saveNote(); }
      else if (e.key === 'Tab') { e.preventDefault(); ta.setRangeText('  ', ta.selectionStart, ta.selectionEnd, 'end'); ta.oninput(); }
    };
    // + Work / + Project / + Note: write the line for you at the cursor, with its name selected so typing replaces it
    const en = !!(window.TWI && window.TWI.en);
    const addLine = (pre, name, gap) => {
      const v = ta.value, at = ta.selectionStart, ls = v.lastIndexOf('\n', at - 1) + 1, e = v.indexOf('\n', at), le = e < 0 ? v.length : e;
      const blank = !v.slice(ls, le).trim(), a = blank ? ls : le, b = blank ? le : a, before = v.slice(0, a);   // an empty line is used as it is, otherwise the new line goes below
      const text = (blank ? '' : '\n') + (gap && before.trim() && !(blank && /(^|\n)[ \t]*\n$/.test(before)) ? '\n' : '') + pre + name;
      ta.focus(); ta.setSelectionRange(a, b);
      if (!document.execCommand('insertText', false, text)) ta.setRangeText(text, a, b, 'end');
      const s = a + text.length - name.length; ta.setSelectionRange(s, s + name.length); ta.oninput();
      // keep the new line in sight: the end of the text goes to the bottom, anything else is brought near the middle when it is outside
      const lh = parseFloat(getComputedStyle(ta).lineHeight) || 24, y = (ta.value.slice(0, s).split('\n').length - 1) * lh;
      if (!ta.value.slice(s + name.length).trim()) ta.scrollTop = ta.scrollHeight;
      else if (y < ta.scrollTop + lh || y > ta.scrollTop + ta.clientHeight - lh * 3) ta.scrollTop = Math.max(0, y - ta.clientHeight / 2);
    };
    const pinLine = (text, pick) => {   // text goes to the end of the cursor's line; the last `pick` letters are left selected
      const v = ta.value, at = ta.selectionStart, ls = v.lastIndexOf('\n', at - 1) + 1, e = v.indexOf('\n', at), le = e < 0 ? v.length : e, cur = v.slice(ls, le).trim();
      if (!cur || /^#/.test(cur)) { T.toast('วางเคอร์เซอร์บนบรรทัดงานก่อน แล้วกดอีกครั้ง'); ta.focus(); return; }
      ta.focus(); ta.setSelectionRange(le, le);
      if (!document.execCommand('insertText', false, text)) ta.setRangeText(text, le, le, 'end');
      ta.setSelectionRange(le + text.length - pick, le + text.length); ta.oninput();
    };
    const adds = el('div', 'np-add');
    adds.append(tool('+ Work', 'เพิ่มบรรทัด Work ใหม่ตรงที่เคอร์เซอร์อยู่', () => addLine('# ', en ? 'New Work' : 'Work ใหม่', true)),
      tool('+ Project', 'เพิ่มบรรทัดโปรเจกต์ใหม่ตรงที่เคอร์เซอร์อยู่', () => addLine('## ', en ? 'New project' : 'โปรเจกต์ใหม่', true)),
      tool('+ Note', 'เพิ่มบรรทัดงานใหม่ตรงที่เคอร์เซอร์อยู่', () => addLine('- [ ] ', en ? 'New task' : 'งานใหม่', false)),
      tool('+ Link', 'ใส่ลิงก์ให้งานในบรรทัดที่เคอร์เซอร์อยู่', () => pinLine(' 🔗 https://', 8)));
    if (T.W && T.W.pic && window.TWX && window.TWX.pickPic) adds.append(tool('+ รูป', 'ใส่รูปให้งานในบรรทัดที่เคอร์เซอร์อยู่', () => {
      const v = ta.value, at = ta.selectionStart, cur = v.slice(v.lastIndexOf('\n', at - 1) + 1, v.indexOf('\n', at) < 0 ? v.length : v.indexOf('\n', at)).trim();
      if (!cur || /^#/.test(cur)) { T.toast('วางเคอร์เซอร์บนบรรทัดงานก่อน แล้วกดอีกครั้ง'); ta.focus(); return; }
      window.TWX.pickPic((name) => { notePics.push(name); pinLine(' 🖼 ' + name, 0); });
    }));
    const save = tool('บันทึกเป็นงาน', 'เขียนข้อความนี้กลับเป็นรายการงาน (Ctrl+S)', saveNote, 'red'), reload = tool('ดึงจากรายการใหม่', 'ทิ้งที่พิมพ์ไว้ แล้วเขียนข้อความใหม่จากรายการงานตอนนี้', () => { noteDirty = false; draw(); });
    const how = document.createElement('code'); how.textContent = '# ชื่อ Work\n## ชื่อโปรเจกต์\n- [ ] งานที่ยังไม่เสร็จ\n- [x] งานที่เสร็จแล้ว\n- งานใหม่ พิมพ์แค่นี้ก็ได้\n- [ ] งาน 🔗 ลิงก์ 🖼 รูป';
    sideBox.append(el('b', null, 'Notepad'), adds, el('span', null, 'พิมพ์ทั้งรายการเป็นข้อความ แล้วกดบันทึก งานที่ลบออกจากข้อความจะถูกลบจากรายการด้วย (กดเลิกทำได้) ลงท้ายบรรทัดด้วย ✅ ก็นับว่าเสร็จ'), how, save, reload, state);
    wrap.append(ta, sideBox); stage.replaceChildren(wrap); stage.classList.add('text'); mark();
  }

  /* ----- วิธีใช้: the short guide, one card per subject ----- */
  function drawGuide() {
    const data = (window.TW_GUIDE || {})[window.TWI && window.TWI.en ? 'en' : 'th'] || [], wrap = el('div', 'bg-guide');
    data.forEach((sec) => {
      const c = el('article', 'gd-card'), ul = el('ul');
      sec[1].forEach((line) => ul.append(el('li', null, line)));
      c.append(el('h3', null, sec[0]), ul); wrap.append(c);
    });
    stage.replaceChildren(wrap); stage.classList.add('text');
  }

  /* ----- undo and redo: a short history of the whole list ----- */
  let hist = [], hi = -1, quiet = false;
  const bare = (j) => j.replace(/"u":\d+,?/g, '');
  function snap() {
    if (quiet) return;
    const j = JSON.stringify(items());
    if (hi >= 0 && bare(j) === bare(hist[hi])) return;
    hist = hist.slice(0, hi + 1); hist.push(j); if (hist.length > 60) hist.shift(); hi = hist.length - 1;
  }
  function restore(json) {
    let list; try { list = JSON.parse(json); } catch (e) { return; }
    const all = items(); quiet = true; all.length = 0; list.forEach((x) => all.push(x)); commit(); quiet = false;
  }
  function step(d) { const k = hi + d; if (k < 0 || k >= hist.length) return; hi = k; restore(hist[k]); draw(); }
  document.addEventListener('keydown', (e) => {
    if (!on || !(e.ctrlKey || e.metaKey) || /^(INPUT|TEXTAREA)$/.test((e.target && e.target.tagName) || '')) return;
    const k = e.key.toLowerCase();
    if (k === 'z' && !e.shiftKey) { e.preventDefault(); step(-1); } else if (k === 'y' || (k === 'z' && e.shiftKey)) { e.preventDefault(); step(1); }
  });

  /* ----- drawing, and following the list ----- */
  function draw() {
    if (!on) return;
    if (view === 'flow') drawFlow(); else if (view === 'map') drawMap(); else if (view === 'guide') drawGuide(); else drawNote();
    drawHead(); drawSum();
    if (refit && cam[view]) { refit = false; fitAll(.6); }
    if (enter) { enter = false; arrive(); }
    flash = null;
  }
  // The entrance, played when the big screen opens or the view changes (never on an ordinary redraw):
  // cards and stops come in one after another, and the wires and lines draw themselves.
  function arrive() {
    if (calm()) return;
    const each = (sel, frames, step, ms) => Array.prototype.forEach.call(stage.querySelectorAll(sel), (n, i) => T.tween(n, frames, { duration: ms || 420, delay: Math.min(i, 22) * step, easing: T.BACK, fill: 'backwards' }));
    each('.fb-work', [{ opacity: 0, transform: 'translateX(-40px) skewX(-8deg)' }, { opacity: 1, transform: 'none' }], 60, 460);
    each('.fb-card,.gd-card', [{ opacity: 0, transform: 'translateY(22px) scale(.94)' }, { opacity: 1, transform: 'none' }], 38, 460);
    each('.np,.bg-empty', [{ opacity: 0 }, { opacity: 1 }], 0, 320);
    Array.prototype.forEach.call(stage.querySelectorAll('.fb-wires path,.mp-line'), (n) => {
      let len = 0; try { len = n.getTotalLength(); } catch (e) { return; }
      if (len) T.tween(n, [{ strokeDasharray: len, strokeDashoffset: len }, { strokeDasharray: len, strokeDashoffset: 0 }], { duration: 760, easing: 'cubic-bezier(.2,.9,.2,1)' });
    });
    each('.mp-st circle:not(.mp-ping)', [{ r: '0px' }, { r: '8px' }], 28, 380);
    each('.mp-st text,.mp-name,.mp-count,.mp-hub', [{ opacity: 0 }, { opacity: 1 }], 24, 360);
    each('.mp-train', [{ opacity: 0 }, { opacity: 1 }], 0, 700);
  }
  let timer = 0;
  new MutationObserver(() => {
    if (!on) return;
    clearTimeout(timer);
    timer = setTimeout(() => { if (!gmode()) snap(); const a = document.activeElement; if (view === 'guide' || (view === 'note' && (noteDirty || (a && a.classList && a.classList.contains('np-text'))))) { drawHead(); drawSum(); return; } if (a && a.classList && a.classList.contains('fb-edit')) return; draw(); }, 60);
  }).observe(document.querySelector('.scroll') || $('board'), { childList: true, subtree: true });
  if ($('gmode')) new MutationObserver(() => { if (on) { clearTimeout(timer); timer = setTimeout(draw, 60); } }).observe($('gmode'), { childList: true, subtree: true });
  function set(v, silent) {
    v = !!v; if (v === on) return;
    on = v; root.classList.toggle('xbig', on); btn.setAttribute('aria-pressed', on ? 'true' : 'false'); W.big(on); closePop();
    if (!silent) T.setPref('big', on);
    if (on) { hist = []; hi = -1; snap(); noteDirty = false; trainAt = {}; fitted = {}; enter = true; draw(); if (!calm()) T.tween(pane, [{ opacity: 0, transform: 'translateX(70px)' }, { opacity: 1, transform: 'none' }], { duration: 460, easing: T.BACK }); setTimeout(() => { if (on && cam[view]) { fitted[view] = 1; fitAll(.6); } }, 260); }
    else { stage.replaceChildren(); if (T.refit) setTimeout(T.refit, 120); }
  }
  btn.onclick = () => set(!on);
  T.openGuide = () => { view = 'guide'; T.setPref('bigView', view); if (on) draw(); else set(true); };
  if (!T.prefs.guideSeen) { T.setPref('guideSeen', true); setTimeout(() => T.toast('มือใหม่? เปิดวิธีใช้ได้เลย', T.openGuide, 'วิธีใช้', 12000), 3000); }
  window.addEventListener('resize', () => { if (on) place(); });
  if (T.prefs.big === true && !root.classList.contains('xlock')) set(true, true);
});
