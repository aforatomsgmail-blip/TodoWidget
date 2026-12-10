// Due dates, priority and sub-tasks for every task; on the computer also the filter chips, the
// next-task strip and the reminders. (The phone-only parts further down stay asleep on the computer.)
// Loaded before the main script: the main script calls TWX.row for each task row it draws
// and TWX.sort to order the unfinished ones. Everything else waits for the main script (window.TW).
(function () {
  'use strict';
  var DAY = 864e5, openId = null;
  var DAYS = ['อา.', 'จ.', 'อ.', 'พ.', 'พฤ.', 'ศ.', 'ส.'];
  var MONTHS = ['ม.ค.', 'ก.พ.', 'มี.ค.', 'เม.ย.', 'พ.ค.', 'มิ.ย.', 'ก.ค.', 'ส.ค.', 'ก.ย.', 'ต.ค.', 'พ.ย.', 'ธ.ค.'];
  var SVG_DOTS = '<svg viewBox="0 0 14 14" aria-hidden="true"><path d="M1.5 5.5h3v3h-3zM5.5 5.5h3v3h-3zM9.5 5.5h3v3h-3z"/></svg>';
  var SVG_CHECK = '<svg viewBox="0 0 14 14" aria-hidden="true"><path d="M2.5 7.4l3 3 6-7"/></svg>';
  var SVG_X = '<svg viewBox="0 0 14 14" aria-hidden="true"><path d="M3 3l8 8M11 3l-8 8"/></svg>';

  // colour themes: the default red one plus four that only swap the inks (settings → ธีมสี)
  var THEMES = [['red', 'แดงจัด'], ['ink', 'หมึกดำ'], ['blue', 'น้ำเงินไฟฟ้า'], ['violet', 'ม่วงราตรี'], ['amber', 'ส้มอำพัน']];
  var theme = 'red';
  function setTheme(name) {
    theme = THEMES.some(function (t) { return t[0] === name; }) ? name : 'red';
    if (theme === 'red') document.documentElement.removeAttribute('data-theme'); else document.documentElement.setAttribute('data-theme', theme);
    try { localStorage.setItem('tw.theme', theme); } catch (e) { /* the saved setting still remembers it */ }
  }
  try { setTheme(localStorage.getItem('tw.theme') || 'red'); } catch (e) { /* set again once the settings are loaded */ }

  function el(tag, cls, text) { var e = document.createElement(tag); if (cls) e.className = cls; if (text != null) e.textContent = text; return e; }
  function two(n) { return (n < 10 ? '0' : '') + n; }
  function dayStart(ms) { var d = new Date(ms); d.setHours(0, 0, 0, 0); return d.getTime(); }
  function dayEnd(ms) { return dayStart(ms) + DAY - 1000; }
  function priOf(t) { return Math.max(0, Math.min(2, t.pri | 0)); }
  function subsOf(t) { return Array.isArray(t.subs) ? t.subs : []; }

  // "วันนี้ 18:00", "พรุ่งนี้", "เลย 2 วัน": the phone's notifications use the same words
  function dueLabel(due, day, now) {
    if (!(due > 0)) return '';
    var d = new Date(due), time = day ? '' : ' ' + two(d.getHours()) + ':' + two(d.getMinutes());
    var days = Math.round((dayStart(due) - dayStart(now)) / DAY);
    if (due < now) return days === 0 ? 'เลยกำหนด' + time : 'เลย ' + (-days) + ' วัน';
    if (days === 0) return 'วันนี้' + time;
    if (days === 1) return 'พรุ่งนี้' + time;
    if (days < 7) return DAYS[d.getDay()] + time;
    return d.getDate() + ' ' + MONTHS[d.getMonth()] + time;
  }
  // when a task wants to be announced; a task due on a day (no time) speaks up at nine in the morning
  function remindAt(t) {
    if (!(t.due > 0) || t.done || (t.rem | 0) < 0) return 0;
    return t.dueDay ? dayStart(t.due) + 9 * 36e5 : t.due - (t.rem | 0) * 6e4;
  }
  // unfinished tasks: the urgent first, then the nearest due, then the oldest
  function sort(a, b) {
    var pa = priOf(a), pb = priOf(b);
    if (pa !== pb) return pb - pa;
    var da = a.due > 0 ? a.due : Infinity, db = b.due > 0 ? b.due : Infinity;
    if (da !== db) return da - db;
    return (a.created || 0) - (b.created || 0);
  }
  function commit(t) { var T = window.TW; if (!T) return; T.save(t); T.render(true); }
  function chip(label, on, run) {
    var b = el('button', 'chip' + (on ? ' on' : ''), label); b.type = 'button';
    b.setAttribute('aria-pressed', on ? 'true' : 'false'); b.onclick = run; return b;
  }
  function line(label, nodes) {
    var r = el('div', 'xline'); r.append(el('span', 'xlabel', label));
    nodes.forEach(function (n) { if (n) r.append(n); });
    return r;
  }
  function setDue(t, ms, day) {
    if (ms > 0) { t.due = ms; t.dueDay = !!day; if (t.rem == null) t.rem = 0; } else { delete t.due; delete t.dueDay; delete t.rem; }
    commit(t);
  }
  function dateValue(ms) { var d = new Date(ms); return d.getFullYear() + '-' + two(d.getMonth() + 1) + '-' + two(d.getDate()); }

  /* ----- a link and a picture pinned to a task (the picture file is kept by the program, on the computer) ----- */
  var SVG_LINK = '<svg viewBox="0 0 14 14" aria-hidden="true"><path d="M6 8l2-2M5.6 4.4l1.3-1.3a2.5 2.5 0 013.5 3.5L9.1 7.9M8.4 9.6l-1.3 1.3a2.5 2.5 0 01-3.5-3.5L4.9 6.1"/></svg>';
  function say(text) { var T = window.TW; if (T) T.toast(text, null, null, 6000); }
  function cleanLink(v) {   // '' = no link, null = not a link
    v = String(v || '').trim(); if (!v) return '';
    if (!/^https?:\/\//i.test(v)) v = 'https://' + v;
    return /^https?:\/\/[^\s<>"]{3,}$/i.test(v) ? v.slice(0, 500) : null;
  }
  function hostOf(u) { try { return new URL(u).hostname.replace(/^www\./, ''); } catch (e) { return 'ลิงก์'; } }
  function picUrl(n) { return '/user/pic/' + encodeURIComponent(n); }
  function showPic(n) {
    var v = el('div', 'xview'), i = el('img'); i.src = picUrl(n); i.alt = ''; v.append(i); v.title = 'คลิกเพื่อปิด';
    var esc = function (e) { if (e.key === 'Escape') shut(); }, shut = function () { v.remove(); document.removeEventListener('keydown', esc, true); };
    v.onclick = shut; document.addEventListener('keydown', esc, true); document.body.append(v);
  }
  function pickPic(done) {
    var T = window.TW, W = T && T.W;
    if (!(W && W.pic)) { say('ปิดแล้วเปิดโปรแกรมใหม่หนึ่งรอบก่อน ถึงจะใส่รูปได้'); return; }
    var inp = el('input'); inp.type = 'file'; inp.accept = 'image/png,image/gif,image/webp,image/jpeg';
    inp.onchange = function () {
      var f = inp.files && inp.files[0]; if (!f) return;
      if (f.size > 8 * 1024 * 1024) { say('รูปใหญ่เกิน 8 MB ลองรูปที่เล็กกว่านี้'); return; }
      f.arrayBuffer().then(function (b) { return W.pic.add('task', new Uint8Array(b)); }).then(function (r) {
        if (!r || r.error) { say(r && r.error === 'size' ? 'รูปใหญ่เกิน 8 MB ลองรูปที่เล็กกว่านี้' : 'ใช้ไฟล์นี้ไม่ได้ เลือกรูป PNG GIF WebP หรือ JPG'); return; }
        done(r.name);
      }, function () { say('อ่านไฟล์รูปไม่ได้ ลองอีกครั้ง'); });
    };
    inp.click();
  }
  // the small marks beside a task: its link (opens in the browser) and its picture (opens large)
  function pins(t) {
    var out = [];
    if (t.link) {
      var a = el('button', 'xpin'); a.type = 'button'; a.title = t.link; a.setAttribute('aria-label', 'เปิดลิงก์: ' + t.link); a.innerHTML = SVG_LINK; a.append(el('span', null, hostOf(t.link)));
      a.onclick = function (e) { e.stopPropagation(); window.open(t.link, '_blank'); }; out.push(a);
    }
    if (t.img) {
      var b = el('button', 'xpin xthumb'); b.type = 'button'; b.title = 'ดูรูป'; b.setAttribute('aria-label', 'ดูรูปของ ' + t.text);
      var i = el('img'); i.alt = ''; i.draggable = false; i.onerror = function () { b.remove(); }; i.src = picUrl(t.img); b.append(i);
      b.onclick = function (e) { e.stopPropagation(); showPic(t.img); }; out.push(b);
    }
    return out;
  }

  function subRow(t, s) {
    var li = el('li', 'xsub' + (s.done ? ' xdone' : ''));
    var c = el('button', 'check'); c.type = 'button'; c.innerHTML = SVG_CHECK; c.dataset.k = 'xc' + s.id;
    c.setAttribute('role', 'checkbox'); c.setAttribute('aria-checked', s.done ? 'true' : 'false');
    c.setAttribute('aria-label', (s.done ? 'ยกเลิกติ๊ก: ' : 'ติ๊กว่าเสร็จ: ') + s.text);
    c.onclick = function () { s.done = !s.done; commit(t); };
    var tx = el('button', 'xstext', s.text); tx.type = 'button'; tx.title = 'คลิกเพื่อแก้ไข';
    tx.onclick = function () {
      var e = el('input', 'xin xsedit'); e.type = 'text'; e.maxLength = 200; e.value = s.text; e.setAttribute('aria-label', 'แก้ไขงานย่อย');
      var over = false;
      function finish(keep) { if (over) return; over = true; var v = e.value.trim(); if (keep && v) s.text = v; e.value = ''; commit(t); }
      e.onkeydown = function (ev) { if (ev.key === 'Enter') { ev.preventDefault(); finish(true); } else if (ev.key === 'Escape') finish(false); };
      e.onblur = function () { finish(true); };
      tx.replaceWith(e); e.focus(); e.select();
    };
    var d = el('button', 'xsdel'); d.type = 'button'; d.innerHTML = SVG_X; d.setAttribute('aria-label', 'ลบงานย่อย: ' + s.text);
    d.onclick = function () { t.subs = subsOf(t).filter(function (x) { return x !== s; }); if (!t.subs.length) delete t.subs; commit(t); };
    li.append(c, tx, d); return li;
  }

  function drawer(t) {
    var d = el('div', 'xdrawer'), pri = priOf(t), now = Date.now(), has = t.due > 0;
    function pick(p) { return function () { if (p) t.pri = p; else delete t.pri; commit(t); }; }
    d.append(line('ความสำคัญ', [chip('ปกติ', pri === 0, pick(0)), chip('สำคัญ', pri === 1, pick(1)), chip('ด่วน', pri === 2, pick(2))]));

    var date = el('input', 'xin xpick'); date.type = 'date'; date.setAttribute('aria-label', 'วันครบกำหนด'); if (has) date.value = dateValue(t.due);
    var time = el('input', 'xin xpick'); time.type = 'time'; time.setAttribute('aria-label', 'เวลาครบกำหนด');
    if (has && !t.dueDay) { var dd = new Date(t.due); time.value = two(dd.getHours()) + ':' + two(dd.getMinutes()); }
    function fromInputs() {
      if (!date.value && !time.value) { setDue(t, 0); return; }
      var base = date.value ? new Date(date.value + 'T00:00:00') : new Date(dayStart(has ? t.due : Date.now()));
      if (isNaN(base.getTime())) return;
      if (time.value) { var p = time.value.split(':'); base.setHours(+p[0] || 0, +p[1] || 0, 0, 0); setDue(t, base.getTime(), false); }
      else setDue(t, dayEnd(base.getTime()), true);
    }
    date.onchange = fromInputs; time.onchange = fromInputs;
    function quick(days) { return function () { setDue(t, dayEnd(Date.now() + days * DAY), true); }; }
    d.append(line('กำหนดส่ง', [
      chip('วันนี้', has && t.dueDay && dayStart(t.due) === dayStart(now), quick(0)),
      chip('พรุ่งนี้', has && t.dueDay && dayStart(t.due) === dayStart(now + DAY), quick(1)),
      chip('อีก 7 วัน', false, quick(7)),
      has ? chip('ล้าง', false, function () { setDue(t, 0); }) : null,
      date, time,
      el('span', 'xhint w', 'เลือกวันและเวลาเองได้ในหน้าแอป')
    ]));
    if (has) {
      var rem = t.rem | 0;
      var remind = function (v) { return function () { t.rem = v; commit(t); }; };
      d.append(line('เตือน', t.dueDay
        ? [chip('09:00 ของวันนั้น', rem >= 0, remind(0)), chip('ไม่เตือน', rem < 0, remind(-1))]
        : [chip('ตรงเวลา', rem === 0, remind(0)), chip('ก่อน 10 นาที', rem === 10, remind(10)), chip('ก่อน 1 ชม.', rem === 60, remind(60)),
           chip('ก่อน 1 วัน', rem === 1440, remind(1440)), chip('ไม่เตือน', rem < 0, remind(-1))]));
    }

    var lin = el('input', 'xin xurl'); lin.type = 'text'; lin.maxLength = 500; lin.autocomplete = 'off'; lin.spellcheck = false; lin.placeholder = 'วางลิงก์ แล้วกด Enter';
    lin.value = t.link || ''; lin.setAttribute('aria-label', 'ลิงก์ของ ' + t.text); lin.dataset.k = 'xl' + t.id;
    lin.onchange = function () {
      var v = cleanLink(lin.value);
      if (v === null) { say('ลิงก์นี้ใช้ไม่ได้ ลองวางลิงก์ที่ขึ้นต้นด้วย https://'); return; }
      if (v) t.link = v; else delete t.link; commit(t);
    };
    lin.onkeydown = function (ev) { if (ev.key === 'Enter') { ev.preventDefault(); lin.blur(); } };
    d.append(line('ลิงก์', [lin, t.link ? chip('เปิดลิงก์', false, function () { window.open(t.link, '_blank'); }) : null, t.link ? chip('ล้าง', false, function () { delete t.link; commit(t); }) : null]));
    if (window.TW && window.TW.W && window.TW.W.pic) d.append(line('รูปภาพ', [
      chip(t.img ? 'เปลี่ยนรูป…' : 'ใส่รูป…', false, function () { pickPic(function (n) { t.img = n; commit(t); }); }),
      t.img ? chip('ดูรูป', false, function () { showPic(t.img); }) : null,
      t.img ? chip('ล้าง', false, function () { delete t.img; commit(t); }) : null]));

    var subs = subsOf(t), ul = el('ul', 'xsubs'); ul.setAttribute('aria-label', 'งานย่อยของ ' + t.text);
    subs.forEach(function (s) { ul.append(subRow(t, s)); });
    var f = el('form', 'xsadd'), inp = el('input', 'xin'); inp.type = 'text'; inp.maxLength = 200; inp.autocomplete = 'off';
    inp.placeholder = '+ เพิ่มงานย่อย แล้วกด Enter'; inp.setAttribute('aria-label', 'เพิ่มงานย่อยใน ' + t.text); inp.dataset.k = 'xs' + t.id;
    f.onsubmit = function (ev) {
      ev.preventDefault(); var v = inp.value.trim(); if (!v) return;
      var T = window.TW, id = T && T.uid ? T.uid('s') : 's' + Date.now().toString(36);
      t.subs = subsOf(t).concat([{ id: id, text: v, done: false }]); inp.value = ''; commit(t);
    };
    f.append(inp);
    var sl = line('งานย่อย', [subs.length ? el('span', 'xhint', subs.filter(function (s) { return s.done; }).length + '/' + subs.length + ' เสร็จแล้ว') : null]);
    d.append(sl, ul, f);
    return d;
  }

  // called by the main script for each task row, after it has put the tick box, the text and the delete button in
  function row(li, t) {
    var pri = priOf(t), subs = subsOf(t), now = Date.now(), late = !t.done && t.due > 0 && t.due < now;
    if (pri) li.classList.add('xp' + pri);
    var more = el('button', 'xmore'); more.type = 'button'; more.innerHTML = SVG_DOTS; more.dataset.k = 'xm' + t.id;
    more.title = 'กำหนดส่ง ความสำคัญ ลิงก์ รูป งานย่อย';
    more.setAttribute('aria-label', 'รายละเอียดของ ' + t.text); more.setAttribute('aria-expanded', openId === t.id ? 'true' : 'false');
    more.onclick = function () { openId = openId === t.id ? null : t.id; var T = window.TW; if (T) T.render(true); };
    li.insertBefore(more, li.lastChild);
    var meta = el('div', 'xmeta');
    if (pri) meta.append(el('span', 'xtag xt' + pri, pri === 2 ? 'ด่วน' : 'สำคัญ'));
    if (t.due > 0) meta.append(el('span', 'xtag' + (late ? ' xlate' : ''), dueLabel(t.due, !!t.dueDay, now)));
    if (subs.length) {
      var n = subs.filter(function (s) { return s.done; }).length;
      meta.append(el('span', 'xtag' + (n === subs.length ? ' xfull' : ''), 'งานย่อย ' + n + '/' + subs.length));
    }
    pins(t).forEach(function (n) { meta.append(n); });
    if (meta.childNodes.length) li.append(meta);
    if (openId === t.id) { li.classList.add('xopen'); li.append(drawer(t)); }
  }
  window.TWX = { row: row, sort: sort, dueLabel: dueLabel, remindAt: remindAt, pins: pins, pickPic: pickPic, cleanLink: cleanLink };

  var LONG_DAYS = ['อาทิตย์', 'จันทร์', 'อังคาร', 'พุธ', 'พฤหัสบดี', 'ศุกร์', 'เสาร์'];
  var LONG_MONTHS = ['มกราคม', 'กุมภาพันธ์', 'มีนาคม', 'เมษายน', 'พฤษภาคม', 'มิถุนายน', 'กรกฎาคม', 'สิงหาคม', 'กันยายน', 'ตุลาคม', 'พฤศจิกายน', 'ธันวาคม'];
  function shards(x, y) {
    var fx = document.getElementById('fx'); if (!fx || !fx.animate) return;
    if (window.matchMedia && matchMedia('(prefers-reduced-motion:reduce)').matches) return;
    var colors = ['#e60022', '#fff', '#ff3347', '#ffc400'];
    for (var i = 0; i < 12; i++) {
      var s = el('i', 'shard'), a = Math.random() * Math.PI * 2, r = 44 * (.5 + Math.random()), w = 6 + Math.random() * 10;
      s.style.cssText = 'left:' + x + 'px;top:' + y + 'px;width:' + w + 'px;height:' + (w * .42) + 'px;background:' + colors[i % 4];
      fx.append(s);
      var an = s.animate([{ transform: 'translate(-50%,-50%) skewX(-20deg)', opacity: 1 },
        { transform: 'translate(calc(-50% + ' + (Math.cos(a) * r).toFixed(1) + 'px),calc(-50% + ' + (Math.sin(a) * r).toFixed(1) + 'px)) rotate(' + Math.round(Math.random() * 540 - 270) + 'deg) skewX(-20deg) scale(.3)', opacity: 0 }],
        { duration: 520 + Math.random() * 300, easing: 'cubic-bezier(.1,.8,.3,1)', fill: 'forwards' });
      an.onfinish = (function (n) { return function () { n.remove(); }; })(s);
    }
  }

  // The phone app is four pages with a row of icon buttons at the bottom, instead of one long scroll:
  // tasks, music, clock and settings. The floating widget and the computer program keep the single page.
  function pages(T) {
    var root = document.documentElement, shell = T.$('shell'); if (!shell) return;
    var ICON = {
      tasks: '<path d="M4.5 4.5h15v15h-15z"/><path d="M8 12.4l3 3 5.2-6.6"/>',
      music: '<circle cx="12" cy="12" r="8.2"/><circle cx="12" cy="12" r="2.3"/>',
      clock: '<circle cx="12" cy="12" r="8.2"/><path d="M12 7.2v5.3l3.6 2.1"/>',
      set: '<path d="M4 8h8M17 8h3M4 16h3M12 16h8"/><path d="M12.5 5.5h4v5h-4zM7.5 13.5h4v5h-4z"/>'
    };
    var NAMES = [['tasks', 'งาน'], ['music', 'เพลง'], ['clock', 'นาฬิกา'], ['set', 'ตั้งค่า']];
    var PANEL = { clock: ['tools', 'clockBtn'], set: ['settings', 'gearBtn'] };
    var nav = el('nav', 'xnav'); nav.setAttribute('aria-label', 'หน้าของแอป');
    var btns = {}, page = null, inside = false, badge = el('b', 'xnav-n');
    NAMES.forEach(function (n) {
      var b = el('button', 'xnav-b'); b.type = 'button'; b.dataset.k = 'xn' + n[0];
      b.innerHTML = '<svg viewBox="0 0 24 24" aria-hidden="true">' + ICON[n[0]] + '</svg>';
      b.append(el('span', null, n[1]));
      if (n[0] === 'tasks') b.append(badge);
      b.onclick = function () { go(n[0]); };
      btns[n[0]] = b; nav.append(b);
    });
    document.body.append(nav);
    var wipe = el('div', 'xwipe'); wipe.setAttribute('aria-hidden', 'true'); wipe.append(el('i'), el('i'), el('i'));
    var word = el('div', 'xword'); word.setAttribute('aria-hidden', 'true');
    document.body.append(wipe); document.body.insertBefore(word, document.body.firstChild);
    var WORDS = { tasks: 'TASK', music: 'PLAY', clock: 'TIME', set: 'SET' };
    window.TWX.onLeft = function (n) { badge.textContent = n > 99 ? '99+' : String(n); badge.hidden = !n; };

    // the clock and settings panels belong to the main script; its own buttons open them
    function ensure(name) {
      var p = PANEL[name]; if (!p || page !== name) return;
      var box = T.$(p[0]), btn = T.$(p[1]);
      if (box && btn && box.hidden) { inside = true; try { btn.click(); } finally { inside = false; } }
    }
    function go(name, quiet) {
      if (!ICON[name]) name = 'tasks';
      var from = NAMES.findIndex(function (n) { return n[0] === page; }), to = NAMES.findIndex(function (n) { return n[0] === name; });
      NAMES.forEach(function (n) { root.classList.toggle('xp-' + n[0], n[0] === name); btns[n[0]].setAttribute('aria-current', n[0] === name ? 'page' : 'false'); });
      var changed = page !== name; page = name;
      word.textContent = WORDS[name] || '';
      ensure(name); setTimeout(function () { ensure(name); }, 240);
      if (!changed) return;
      if (name === 'tasks' || name === 'music') T.setPref('page', name);
      window.scrollTo(0, 0); if (document.body) document.body.scrollTop = 0;
      if (!quiet) {
        root.style.setProperty('--xdir', to < from ? '-1' : '1');
        root.classList.remove('xp-in'); void root.offsetWidth; root.classList.add('xp-in');
        setTimeout(function () { root.classList.remove('xp-in'); }, 620);
      }
    }
    // the header's own clock and settings buttons lead to those pages while the app is showing as pages
    document.addEventListener('click', function (e) {
      if (inside || !root.classList.contains('page')) return;
      var b = e.target && e.target.closest ? e.target.closest('#gearBtn,#clockBtn,#searchBtn') : null; if (!b) return;
      if (b.id === 'searchBtn') { if (page !== 'tasks') go('tasks'); return; }
      e.stopPropagation(); e.preventDefault(); go(b.id === 'gearBtn' ? 'set' : 'clock');
    }, true);
    // the row of buttons steps aside while the keyboard is up
    document.addEventListener('focusin', function (e) { var t = e.target; if (t && t.tagName === 'INPUT' && /^(text|search|number|tel|url|)$/.test(t.type || '')) root.classList.add('xkb'); });
    document.addEventListener('focusout', function () { root.classList.remove('xkb'); });
    go(T.prefs.page === 'music' ? 'music' : 'tasks', true);
  }

  var audio = null;
  function beep() {
    try {
      var C = window.AudioContext || window.webkitAudioContext; if (!C) return;
      audio = audio || new C(); var t0 = audio.currentTime;
      [0, .2, .4].forEach(function (d, i) {
        var o = audio.createOscillator(), g = audio.createGain(); o.type = 'square'; o.frequency.value = i === 2 ? 1175 : 880;
        g.gain.setValueAtTime(.0001, t0 + d); g.gain.exponentialRampToValueAtTime(.14, t0 + d + .02); g.gain.exponentialRampToValueAtTime(.0001, t0 + d + .16);
        o.connect(g); g.connect(audio.destination); o.start(t0 + d); o.stop(t0 + d + .18);
      });
    } catch (e) { /* no sound device: the toast still shows */ }
  }
  // a task has come due (computer): sound, a toast with a finish button, the mascot, and a Windows notification
  function announce(T, x) {
    var text = 'ถึงกำหนด: ' + x.text;
    beep();
    T.toast(text, function () { if (!x.done) { x.done = true; x.doneAt = Date.now(); commit(x); } }, 'เสร็จแล้ว', 60000);
    if (T.mascotSay) T.mascotSay(text);
    try { if (window.Notification && Notification.permission === 'granted') new Notification('TodoWidget · ถึงกำหนด', { body: x.text, silent: true }); } catch (e) { /* the toast is enough */ }
  }

  // Locked In (computer): nothing but the song and its previous / play-stop / next buttons, as a strip
  // that the program keeps at the bottom-right corner of the screen, above everything else.
  function lockin(T) {
    var root = document.documentElement, W = T.W, l1 = document.querySelector('.deck .l1'), mini = T.$('miniBtn'); if (!l1 || !mini) return;
    var out = el('button', 'dbtn sm xunlock'); out.type = 'button'; out.title = 'ออกจาก Locked In';
    out.setAttribute('aria-label', 'ออกจาก Locked In กลับเป็นวิดเจ็ตเต็ม');
    out.innerHTML = '<svg viewBox="0 0 14 14" aria-hidden="true"><path d="M8 2h4v4M12 2L7.5 6.5M6 12H2V8M2 12l4.5-4.5"/></svg>';
    l1.append(out);
    var btn = el('button'); btn.type = 'button'; btn.id = 'xlockBtn'; btn.title = 'Locked In: เหลือแค่เพลงกับปุ่ม ที่มุมขวาล่างของจอ';
    btn.setAttribute('aria-label', 'Locked In เหลือแค่เพลงกับปุ่มควบคุม ที่มุมขวาล่างของจอ');
    btn.innerHTML = '<svg viewBox="0 0 14 14" aria-hidden="true"><path d="M3.5 6.5h7V12h-7zM5 6.5V4.4a2 2 0 0 1 4 0v2.1"/></svg>';
    mini.parentNode.insertBefore(btn, mini);
    // Tasks only: the list by itself with a small bar on top. It is what "งาน" gives on both buttons:
    // docked at the corner (Locked In → งาน) or as a small window where the widget was (shrink → งาน).
    var tbar = el('div', 'xtbar'), tcount = el('span', 'count'), tout = el('button', 'dbtn sm'), top = document.querySelector('.top'), count = T.$('count');
    tout.type = 'button'; tout.innerHTML = out.innerHTML; tbar.append(el('b', null, 'งาน'), tcount, tout);
    if (top && top.parentNode) top.parentNode.insertBefore(tbar, top.nextSibling);
    if (count && window.MutationObserver) { var mirror = function () { tcount.textContent = count.textContent; }; new MutationObserver(mirror).observe(count, { childList: true, characterData: true, subtree: true }); mirror(); }
    function tasksMode(m) {
      root.classList.toggle('xtonly', !!m); root.classList.toggle('xlockt', m === 'lock');
      tout.title = m === 'lock' ? 'ออกจาก Locked In' : 'ขยายกลับเต็ม'; tout.setAttribute('aria-label', tout.title);
    }
    function miniTasks(on) { T.setPref('miniTasks', !!on); tasksMode(on ? 'mini' : null); if (T.refit) setTimeout(T.refit, 60); }
    T.miniTasks = miniTasks;
    tout.onclick = function () { if (root.classList.contains('xlockt')) set(false); else miniTasks(false); };
    function set(on, quiet, kind) {
      if (on && !(W && W.lockin)) { T.toast('ปิดแล้วเปิดโปรแกรมใหม่หนึ่งรอบก่อน ถึงจะใช้ Locked In ได้', null, null, 6000); return; }
      kind = on ? (kind || (T.prefs.lockKind === 'tasks' ? 'tasks' : 'music')) : null;
      if (on && T.prefs.lockKind !== kind) T.setPref('lockKind', kind);
      root.classList.toggle('xlock', kind === 'music');
      tasksMode(kind === 'tasks' ? 'lock' : (!on && T.prefs.miniTasks === true ? 'mini' : null));
      if (W && W.lockin) W.lockin(!!on);
      if (!quiet) T.setPref('lockin', !!on);
      if (!on && T.refit) setTimeout(T.refit, 120);
    }
    // the padlock asks what to keep at the corner
    btn.onclick = function () {
      var r = btn.getBoundingClientRect();
      T.music.menu(r.left - 60, r.bottom + 6, [{ head: 'Locked In ที่มุมจอ' }, { label: 'เพลง', run: function () { set(true, false, 'music'); } }, { label: 'งาน', run: function () { if (T.prefs.miniTasks === true) T.setPref('miniTasks', false); set(true, false, 'tasks'); } }]);
    };
    out.onclick = function () { set(false); };
    // the song's video, as a small picture sitting on the strip (the program places it); this button hides or shows it
    var vid = el('button', 'mode xvid'), rep = T.$('repBtn'); vid.type = 'button';
    vid.innerHTML = '<svg viewBox="0 0 14 14" aria-hidden="true"><path d="M1.5 3.5h8v7h-8zM9.5 6l3-1.8v5.6l-3-1.8"/></svg>';
    function vidShow() { var on = T.prefs.lockVideo !== false; vid.setAttribute('aria-pressed', on ? 'true' : 'false'); vid.title = on ? 'ซ่อนวิดีโอของเพลง' : 'แสดงวิดีโอของเพลง'; vid.setAttribute('aria-label', vid.title); }
    vid.onclick = function () { T.setPref('lockVideo', T.prefs.lockVideo === false); vidShow(); };
    if (rep) { rep.after(vid); vidShow(); }
    if (T.prefs.lockin === true) set(true, true); else if (T.prefs.miniTasks === true && T.prefs.mini !== true) tasksMode('mini');
  }

  // Two small buttons under the top bar fold the music part or the task part away, each on its own (computer).
  function folds(T) {
    var root = document.documentElement, deck = T.$('deck'), bar = el('div', 'xfold'); if (!deck) return;
    bar.setAttribute('role', 'group');
    function part(key, label, sel) {
      var b = el('button', 'chip', label); b.type = 'button';
      function show(move) {
        var hid = T.prefs[key] === true;
        root.classList.toggle('x' + key, hid); b.classList.toggle('on', !hid); b.setAttribute('aria-pressed', hid ? 'false' : 'true'); b.title = (hid ? 'กาง' : 'ย่อ') + label;
        if (move && !hid) Array.prototype.forEach.call(document.querySelectorAll(sel), function (n, i) { T.tween(n, [{ opacity: 0, transform: 'translateY(-12px) scale(.97)' }, { opacity: 1, transform: 'none' }], { duration: 340, delay: i * 45, easing: T.BACK, fill: 'backwards' }); });
      }
      b.onclick = function () { T.setPref(key, T.prefs[key] !== true); show(true); };
      show(false); return b;
    }
    bar.append(part('foldMusic', 'เพลง', '#deck,#linkForm,#plist'), part('foldTasks', 'งาน', '#gmode,.xbar,.scroll,#foot'));
    deck.parentNode.insertBefore(bar, deck);
    // The shrink button on the top bar asks which part to keep: music only (the small player) or tasks only (the list by itself).
    var mini = T.$('miniBtn'), musicOnly = mini && mini.onclick;
    if (!mini || !musicOnly) return;
    mini.title = 'ย่อ: เลือกเหลือแค่เพลง หรือเหลือแค่งาน'; mini.setAttribute('aria-label', mini.title);
    mini.onclick = function () {
      var r = mini.getBoundingClientRect();
      T.music.menu(r.left - 60, r.bottom + 6, [{ head: 'ย่อวิดเจ็ต' }, { label: 'เหลือแค่เพลง', run: function () { if (T.prefs.miniTasks === true && T.miniTasks) T.miniTasks(false); musicOnly.call(mini); } }, { label: 'เหลือแค่งาน', run: function () { if (T.miniTasks) T.miniTasks(true); } }]);
    };
  }

  // Song search (computer): type a song name in the link box and press Enter. The program reads YouTube's
  // own results; each one can be played straight away ("Play") or kept in a playlist ("+ Playlist").
  function songs(T) {
    var W = T.W, M = T.music, form = T.$('linkForm'), box = T.$('link');
    if (!form || !box || !M || !(W && W.yt && W.yt.search)) return;
    box.placeholder = 'พิมพ์ชื่อเพลง หรือวางลิงก์ YouTube แล้วกด Enter'; box.setAttribute('aria-label', 'ชื่อเพลง หรือลิงก์เพลง');
    var send = form.querySelector('button[type=submit]');
    if (send) { send.title = 'ค้นหาเพลง หรือเล่นลิงก์นี้'; send.setAttribute('aria-label', send.title); }
    var panel = el('section', 'xfind'); panel.id = 'xfind'; panel.hidden = true; panel.setAttribute('aria-label', 'ผลค้นหาเพลง');
    form.parentNode.insertBefore(panel, form.nextSibling);
    var turn = 0, nowId = null, last = [], lastQ = '';
    // a link keeps going to the player as before; anything else is a song name
    function isLink(s) { return !/\s/.test(s) && (/:\/\//.test(s) || /^www\./i.test(s) || /^[\w-]+(\.[\w-]+)+\//.test(s) || /^(?:m\.|music\.)?(?:youtube\.com|youtu\.be)$/i.test(s)); }
    function close() { turn++; panel.hidden = true; panel.replaceChildren(); }
    function head(text) { var h = el('div', 'xf-head'); h.append(el('span', 'xf-q', text), T.chip('ปิด', false, close)); return h; }
    function say(text) { panel.replaceChildren(head(text)); panel.hidden = false; }
    function time(s) { s = Math.floor(s); var h = Math.floor(s / 3600), m = Math.floor(s / 60) % 60, ss = ('0' + s % 60).slice(-2); return h ? h + ':' + ('0' + m).slice(-2) + ':' + ss : m + ':' + ss; }
    function addTo(v, id) { var r = M.add(v, id); T.toast(r.isNew ? 'เพิ่มไปที่ “' + r.name + '” แล้ว' : 'มีเพลงนี้ใน “' + r.name + '” อยู่แล้ว', null, null, 2600); }
    function rowFor(v) {
      var li = el('li', 'xf-row' + (v.id === nowId ? ' now' : '')), th = el('span', 'xf-th'), img = new Image(), meta = el('div', 'xf-m');
      img.alt = ''; img.draggable = false; img.onerror = function () { img.remove(); }; img.src = 'https://i.ytimg.com/vi/' + v.id + '/default.jpg'; th.append(img);
      var play = T.chip('Play', v.id === nowId, function () { nowId = v.id; M.play(v); draw(); });
      var put = T.chip('+ Playlist', false, function () {
        var lists = M.lists(), r = put.getBoundingClientRect();
        if (lists.length < 2) { addTo(v, lists[0] && lists[0].id); return; }
        M.menu(r.left, r.bottom + 4, [{ head: 'เพิ่มไปที่' }].concat(lists.map(function (l) { return { label: l.name, run: function () { addTo(v, l.id); } }; })));
      });
      play.title = 'เล่นเพลงนี้เลย โดยยังไม่เก็บเข้าเพลย์ลิสต์'; put.title = 'เก็บเพลงนี้เข้าเพลย์ลิสต์';
      play.setAttribute('aria-label', 'เล่น ' + v.title); put.setAttribute('aria-label', 'เก็บเข้าเพลย์ลิสต์: ' + v.title);
      meta.append(el('i', null, (v.author ? v.author + ' · ' : '') + time(v.dur)), play, put);
      li.append(th, el('b', 'xf-t', v.title || 'ไม่มีชื่อ'), meta); li.title = v.title || '';
      return li;
    }
    function draw() {
      var ul = el('ul', 'xf-list'), old = panel.querySelector('.xf-list'), top = old ? old.scrollTop : 0;
      last.forEach(function (v) { ul.append(rowFor(v)); });
      panel.replaceChildren(head('ผลค้นหา “' + lastQ + '”'), ul); panel.hidden = false; ul.scrollTop = top;
    }
    box.addEventListener('keydown', function (e) { if (e.key === 'Escape' && !panel.hidden) { e.stopPropagation(); close(); } });
    window.TWX.songSearch = function (raw) {
      var q = String(raw || '').trim(); if (!q || isLink(q)) return false;
      var mine = ++turn; lastQ = q.length > 40 ? q.slice(0, 40) + '…' : q;
      say('กำลังค้นหา “' + lastQ + '”…');
      W.yt.search(q).then(function (list) {
        if (mine !== turn) return;
        if (!Array.isArray(list)) { say('ค้นหาไม่ได้ เช็กอินเทอร์เน็ตแล้วลองอีกครั้ง'); return; }
        last = list.slice(0, 10);
        if (!last.length) { say('ไม่พบเพลงชื่อ “' + lastQ + '”'); return; }
        draw();
      }, function () { if (mine === turn) say('ค้นหาไม่ได้ ลองอีกครั้ง'); });
      return true;
    };
  }

  // The computer widget: chips that narrow the list (today, late, important) and a strip with the next task.
  function desk(T, find) {
    var scroll = document.querySelector('.scroll'), board = T.$('board'); if (!scroll || !board) return;
    var filter = 'all', nextId = null, timer = 0;
    var TESTS = {
      today: function (t, now) { return t.due > 0 && dayStart(t.due) === dayStart(now); },
      late: function (t, now) { return t.due > 0 && t.due < now; },
      pri: function (t) { return priOf(t) > 0; }
    };
    var LABEL = { all: 'ทั้งหมด', today: 'วันนี้', late: 'เลยกำหนด', pri: 'สำคัญ' };
    window.TWX.filtering = function () { return filter !== 'all'; };
    window.TWX.pass = function (t) { return !t.done && (!TESTS[filter] || TESTS[filter](t, Date.now())); };
    var bar = el('div', 'xbar'), fil = el('div', 'xfil'), nx = el('div', 'xnext');
    fil.setAttribute('role', 'group'); fil.setAttribute('aria-label', 'กรองงาน');
    var lab = el('span', 'xh-lab'), text = el('button', 'xh-text'), when = el('span', 'xh-when'), tick = el('button', 'xh-tick');
    text.type = 'button'; tick.type = 'button'; tick.innerHTML = SVG_CHECK; nx.append(lab, text, when, tick);
    bar.append(fil, nx); scroll.parentNode.insertBefore(bar, scroll);
    function pick(k) { return function () { filter = filter === k ? 'all' : k; T.render(true); draw(); }; }
    function draw() {
      var now = Date.now(), done = {}, open = [], n = { all: 0, today: 0, late: 0, pri: 0 };
      T.items().forEach(function (x) { if (x && x.type === 'project' && x.done) done[x.id] = 1; });
      T.items().forEach(function (x) { if (x && T.isT(x) && !x.done && !done[x.project]) open.push(x); });
      open.sort(sort);
      open.forEach(function (t) { n.all++; Object.keys(TESTS).forEach(function (k) { if (TESTS[k](t, now)) n[k]++; }); });
      if (filter !== 'all' && !n[filter]) { filter = 'all'; T.render(true); }
      fil.replaceChildren();
      ['all', 'today', 'late', 'pri'].forEach(function (k) {
        if (k !== 'all' && !n[k]) return;
        var b = el('button', 'chip' + (filter === k ? ' on' : '') + (k === 'late' ? ' xwarn' : ''), LABEL[k]); b.type = 'button'; b.dataset.k = 'xf' + k;
        b.setAttribute('aria-pressed', filter === k ? 'true' : 'false'); b.append(el('b', null, String(n[k]))); b.onclick = pick(k); fil.append(b);
      });
      fil.hidden = fil.childNodes.length < 2;
      var t = open[0] || null; nextId = t ? t.id : null; nx.hidden = !t; bar.hidden = !t;
      if (t) {
        var pri = priOf(t), w = dueLabel(t.due, !!t.dueDay, now);
        lab.textContent = pri === 2 ? 'ด่วน' : pri === 1 ? 'สำคัญ' : 'ถัดไป'; lab.className = 'xh-lab' + (pri ? ' x' + pri : '');
        text.textContent = t.text; text.title = t.text;
        when.textContent = w; when.hidden = !w; when.className = 'xh-when' + (t.due > 0 && t.due < now ? ' xlate' : '');
        tick.setAttribute('aria-label', 'ติ๊กว่าเสร็จ: ' + t.text);
      }
    }
    tick.onclick = function () {
      var t = nextId && find(nextId); if (!t || t.done) return;
      var r = tick.getBoundingClientRect(); shards(r.left + r.width / 2, r.top + r.height / 2);
      t.done = true; t.doneAt = Date.now(); commit(t);
    };
    text.onclick = function () {
      var node = nextId && document.querySelector('[data-id="t' + nextId + '"]');
      if (!node) { T.toast('งานนี้อยู่ในหัวข้อที่พับไว้'); return; }
      node.scrollIntoView({ block: 'center', behavior: 'smooth' });
      node.classList.remove('xping'); void node.offsetWidth; node.classList.add('xping');
    };
    function soon() { clearTimeout(timer); timer = setTimeout(draw, 40); }
    if (window.MutationObserver) new MutationObserver(soon).observe(board, { childList: true, subtree: true });
    setInterval(draw, 60000);
    draw();
  }

  // A stamp that lands where a task has just been ticked.
  function stamp(x, y) {
    var fx = document.getElementById('fx'); if (!fx || !fx.animate) return;
    if (window.matchMedia && matchMedia('(prefers-reduced-motion:reduce)').matches) return;
    var s = el('b', 'xstamp', 'เสร็จ!'); s.style.left = Math.max(70, Math.min(window.innerWidth - 70, x + 60)) + 'px'; s.style.top = y + 'px';
    fx.append(s);
    var an = s.animate([{ transform: 'translate(-50%,-50%) rotate(-24deg) scale(2.6)', opacity: 0 }, { transform: 'translate(-50%,-50%) rotate(-9deg) scale(1)', opacity: 1, offset: .28 },
      { transform: 'translate(-50%,-50%) rotate(-9deg) scale(1)', opacity: 1, offset: .72 }, { transform: 'translate(-50%,-70%) rotate(-6deg) scale(.9)', opacity: 0 }], { duration: 820, easing: 'cubic-bezier(.2,.9,.2,1)' });
    an.onfinish = function () { s.remove(); };
  }
  document.addEventListener('click', function (e) {
    var c = e.target && e.target.closest ? e.target.closest('.item > .check, .xh-tick') : null; if (!c) return;
    if (c.classList.contains('check') && c.getAttribute('aria-checked') === 'true') return;   // that click unticks
    var r = c.getBoundingClientRect(); stamp(r.left + r.width / 2, r.top + r.height / 2);
  }, true);

  // One panel at the top of the phone app: how much is left today and the single next thing to do.
  function glance(T, find) {
    var deck = T.$('deck'), board = T.$('board'); if (!deck || !board) return;
    var bg = el('div', 'xbg'); bg.setAttribute('aria-hidden', 'true'); bg.append(el('i', 'xbg-slab'), el('i', 'xbg-dots'));
    document.body.insertBefore(bg, document.body.firstChild);

    var box = el('section', 'xhero'); box.setAttribute('aria-label', 'สรุปงานวันนี้');
    var num = el('div', 'xh-num', '0'), date = el('span', 'xh-date'), line = el('span', 'xh-line'), chips = el('span', 'xh-chips');
    var bar = el('i'), barBox = el('span', 'xh-bar'); barBox.append(bar);
    var side = el('div', 'xh-side'); side.append(date, line, chips, barBox);
    var pct = el('div', 'xh-pct');
    var top = el('div', 'xh-top'); top.append(num, side, pct);
    var next = el('div', 'xh-next'), lab = el('span', 'xh-lab', 'ถัดไป'), text = el('button', 'xh-text'), when = el('span', 'xh-when');
    var tick = el('button', 'xh-tick'); tick.type = 'button'; text.type = 'button'; tick.innerHTML = SVG_CHECK;
    next.append(lab, text, when, tick);
    var clear = el('div', 'xh-clear'); clear.append(el('span', 'xh-stamp', 'ALL CLEAR'), el('span', 'xh-rest', 'ไม่มีงานค้าง พักได้เลย'));
    box.append(top, next, clear);
    deck.parentNode.insertBefore(box, deck);

    var nextId = null, lastLeft = null;
    function draw() {
      var now = Date.now(), items = T.items(), done = {}, open = [], all = 0, fin = 0;
      items.forEach(function (x) { if (x && x.type === 'project' && x.done) done[x.id] = 1; });
      items.forEach(function (x) {
        if (!x || !T.isT(x)) return;
        all++; if (x.done) { fin++; return; }
        if (!done[x.project]) open.push(x);
      });
      open.sort(sort);
      var late = 0, today = 0, t0 = dayStart(now), t1 = t0 + DAY;
      open.forEach(function (x) { if (x.due > 0 && x.due < now) late++; else if (x.due >= t0 && x.due < t1) today++; });
      var d = new Date(now), left = open.length;
      num.textContent = String(left);
      if (lastLeft !== null && lastLeft !== left && num.animate) num.animate([{ transform: 'scale(1.35) rotate(-6deg)' }, { transform: 'none' }], { duration: 420, easing: 'cubic-bezier(.34,1.56,.64,1)' });
      lastLeft = left;
      if (window.TWX.onLeft) window.TWX.onLeft(left);
      date.textContent = 'วัน' + LONG_DAYS[d.getDay()] + 'ที่ ' + d.getDate() + ' ' + LONG_MONTHS[d.getMonth()];
      line.textContent = !all ? 'ยังไม่มีงาน เพิ่มงานแรกได้เลย' : left ? 'งานที่ยังค้าง' : 'เสร็จครบทุกงาน';
      chips.replaceChildren();
      if (late) chips.append(el('span', 'xtag xlate', 'เลยกำหนด ' + late));
      if (today) chips.append(el('span', 'xtag', 'ครบกำหนดวันนี้ ' + today));
      var p = all ? Math.round(fin / all * 100) : 0;
      bar.style.width = p + '%'; pct.textContent = all ? p + '%' : '';
      var t = open[0] || null; nextId = t ? t.id : null;
      next.hidden = !t; clear.hidden = !!t || !all;
      if (t) {
        text.textContent = t.text; text.title = t.text;
        var pri = priOf(t), w = dueLabel(t.due, !!t.dueDay, now);
        lab.textContent = pri === 2 ? 'ด่วน' : pri === 1 ? 'สำคัญ' : 'ถัดไป'; lab.className = 'xh-lab' + (pri ? ' x' + pri : '');
        when.textContent = w; when.hidden = !w; when.className = 'xh-when' + (t.due > 0 && t.due < now ? ' xlate' : '');
        tick.setAttribute('aria-label', 'ติ๊กว่าเสร็จ: ' + t.text);
      }
    }
    tick.onclick = function () {
      var t = nextId && find(nextId); if (!t || t.done) return;
      var r = tick.getBoundingClientRect(); shards(r.left + r.width / 2, r.top + r.height / 2);
      t.done = true; t.doneAt = Date.now(); commit(t);
    };
    text.onclick = function () {
      var node = nextId && document.querySelector('[data-id="t' + nextId + '"]');
      if (!node) { T.toast('งานนี้อยู่ในโปรเจกต์ที่พับไว้'); return; }
      node.scrollIntoView({ block: 'center', behavior: 'smooth' });
      node.classList.remove('xping'); void node.offsetWidth; node.classList.add('xping');
    };
    var timer = 0;
    function soon() { clearTimeout(timer); timer = setTimeout(draw, 40); }
    if (window.MutationObserver) new MutationObserver(soon).observe(board, { childList: true, subtree: true });
    setInterval(draw, 60000);
    draw();
  }

  function init() {
    var T = window.TW, B = window.AndroidBridge;
    if (typeof T.prefs.theme === 'string') setTheme(T.prefs.theme);
    function find(id) { var hit = null; T.items().forEach(function (x) { if (x && x.id === id && T.isT(x)) hit = x; }); return hit; }
    // buttons pressed outside the page (a reminder, the task note) while the page is alive
    window.__finishTask = function (id) { var t = find(id); if (t && !t.done) { t.done = true; t.doneAt = Date.now(); commit(t); } };
    window.__setDue = function (id, ms) { var t = find(id); if (t) { t.due = Number(ms) || 0; t.dueDay = false; t.rem = 0; commit(t); } };
    window.__addTask = function (text) {
      text = String(text || '').trim().slice(0, 300); if (!text) return;
      var t = { id: T.uid('t'), text: text, done: false, created: Date.now(), doneAt: null };
      T.items().push(t); commit(t);
    };

    // the words on the rows ("วันนี้", "เลยกำหนด") move with the clock
    setInterval(function () {
      var any = false; T.items().forEach(function (x) { if (x && !x.done && x.due > 0) any = true; });
      if (any) T.render();
    }, 60000);

    // on the computer nothing else announces a task, so the page does it while it is open
    if (!T.ANDROID) {
      var seen = Date.now();
      setInterval(function () {
        if (T.prefs.remind === false) return;
        var now = Date.now();
        T.items().forEach(function (x) {
          if (!x || !T.isT(x)) return;
          var at = remindAt(x);
          if (at > seen && at <= now) announce(T, x);
        });
        seen = now;
      }, 20000);
    }

    // ----- the phone app's own screen: a backdrop, and the day at a glance above everything else -----
    if (T.ANDROID) { pages(T); glance(T, find); } else { desk(T, find); lockin(T); songs(T); folds(T); }

    // the phone's own switches, added to the settings panel each time the main script redraws it
    var box = T.$('settings');
    function extra() {
      if (!box || box.querySelector('.xset')) return;
      var rows = [], remind = T.prefs.remind !== false;
      rows.push(T.setRow('ธีมสี', THEMES.map(function (th) {
        return T.chip(th[1], theme === th[0], function () { T.setPref('theme', th[0]); setTheme(th[0]); again(); });
      })));
      function again() { Array.prototype.slice.call(box.querySelectorAll('.xset')).forEach(function (n) { n.remove(); }); extra(); }
      if (T.ANDROID && B && B.canOverlay && B.lockPreview) {
        var on = T.prefs.lockBoard === true && !!B.canOverlay();
        rows.push(T.setRow('หน้า Lock ของแอป', [
          T.chip('เปิด', on, function () {
            if (!B.canOverlay()) {
              T.toast('อนุญาต “แสดงทับแอปอื่น” ให้ TodoWidget ก่อน แล้วกลับมากดเปิดอีกครั้ง', null, null, 7000);
              if (T.W && T.W.ask) T.W.ask('overlay');
              return;
            }
            T.setPref('lockBoard', true); again();
            T.toast('เปิดแล้ว ลองล็อกจอแล้วเปิดจอขึ้นมาใหม่', null, null, 5000);
          }),
          T.chip('ปิด', !on, function () { T.setPref('lockBoard', false); again(); }),
          T.chip('ดูตัวอย่าง', false, function () { B.lockPreview(); })
        ]));
      }
      rows.push(T.setRow('เตือนเมื่องานถึงกำหนด', [
        T.chip('เตือน', remind, function () { T.setPref('remind', true); again(); }),
        T.chip('ไม่เตือน', !remind, function () { T.setPref('remind', false); again(); })
      ]));
      if (T.ANDROID) rows.push(el('p', 'setnote', 'หน้า Lock ของแอปแสดงนาฬิกา งานค้าง และปุ่มเพลงทับหน้าล็อกของเครื่อง ติ๊กงานได้โดยไม่ต้องปลดล็อก ถ้าไม่ขึ้น ให้กด “ไม่จำกัดแบตเตอรี่” ด้านบน และอนุญาตให้แอปเปิดเองอัตโนมัติในตั้งค่าของเครื่อง'));
      var last = box.lastElementChild;
      rows.forEach(function (r) { r.classList.add('xset'); if (last) box.insertBefore(r, last); else box.append(r); });
    }
    if (box && window.MutationObserver) { new MutationObserver(extra).observe(box, { childList: true }); extra(); }
  }
  if (window.TW) init(); else document.addEventListener('tw-ready', init);
})();
