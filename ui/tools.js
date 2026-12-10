// Clock, stopwatch, countdown and alarms. Runs after the main script is ready.
(function (init) {
  // the main script may finish before or after this file loads
  if (window.TW) init(); else document.addEventListener('tw-ready', init);
})(function () {
  'use strict';
  var T = window.TW, $ = T.$, el = T.el, W = T.W, prefs = T.prefs;
  var btn = $('clockBtn'), box = $('tools');
  function two(n) { return (n < 10 ? '0' : '') + n; }
  function hms(ms, tenths) {
    var s = Math.max(0, Math.floor(ms / 1000)), h = Math.floor(s / 3600), m = Math.floor(s / 60) % 60;
    return (h ? h + ':' + two(m) : String(m)) + ':' + two(s % 60) + (tenths ? '.' + Math.floor((ms % 1000) / 100) : '');
  }
  var DAYS = ['อาทิตย์', 'จันทร์', 'อังคาร', 'พุธ', 'พฤหัสบดี', 'ศุกร์', 'เสาร์'];
  var MONTHS = ['ม.ค.', 'ก.พ.', 'มี.ค.', 'เม.ย.', 'พ.ค.', 'มิ.ย.', 'ก.ค.', 'ส.ค.', 'ก.ย.', 'ต.ค.', 'พ.ย.', 'ธ.ค.'];

  /* ----- state (kept between runs) ----- */
  var sw = prefs.stopwatch && typeof prefs.stopwatch === 'object' ? prefs.stopwatch : { run: false, base: 0, acc: 0, laps: [] };
  if (!Array.isArray(sw.laps)) sw.laps = [];
  var cd = prefs.countdown && typeof prefs.countdown === 'object' ? prefs.countdown : { end: 0, mins: 25 };
  var alarms = Array.isArray(prefs.alarms) ? prefs.alarms : [];
  var rung = {}, ringing = null, audio = null, ringT = 0;
  function saveAlarms() { T.setPref('alarms', alarms); if (W && W.alarms) W.alarms(alarms); }
  function nextAt(h, m) { var d = new Date(); d.setHours(h, m, 0, 0); if (d.getTime() <= Date.now()) d.setDate(d.getDate() + 1); return d.getTime(); }

  /* ----- ringing (computer only; the phone rings from the system) ----- */
  function beep() {
    try {
      audio = audio || new (window.AudioContext || window.webkitAudioContext)();
      [0, 0.22, 0.44].forEach(function (at) {
        var o = audio.createOscillator(), g = audio.createGain();
        o.type = 'square'; o.frequency.value = 880; g.gain.value = 0.12;
        o.connect(g); g.connect(audio.destination);
        o.start(audio.currentTime + at); o.stop(audio.currentTime + at + 0.14);
      });
    } catch (e) { /* no sound available */ }
  }
  function stopRing() { clearInterval(ringT); ringT = 0; ringing = null; T.hideToast(); }
  function ring(text) {
    if (T.ANDROID) return;
    ringing = text; clearInterval(ringT); beep(); ringT = setInterval(beep, 1400);
    T.toast(text, stopRing, 'ปิดเสียง', 120000);
    T.mascotSay(text);
    setTimeout(function () { if (ringing === text) stopRing(); }, 120000);
  }

  /* ----- the panel ----- */
  var clockEl, dateEl, swEl, cdEl;
  function alarmRow(a) {
    var r = el('div', 'setrow alarm' + (a.on ? '' : ' off'));
    var left = el('span', 'atime', two(a.h) + ':' + two(a.m));
    var lab = el('span', 'alabel', (a.label || 'ปลุก') + (a.daily ? ' · ทุกวัน' : ' · ครั้งเดียว'));
    var chips = el('span', 'setchips');
    chips.append(
      T.chip(a.on ? 'เปิดอยู่' : 'ปิดอยู่', !!a.on, function () { a.on = !a.on; if (a.on && !a.daily) a.once = nextAt(a.h, a.m); saveAlarms(); render(); }),
      T.chip('ลบ', false, function () { alarms = alarms.filter(function (x) { return x !== a; }); saveAlarms(); render(); })
    );
    r.append(left, lab, chips); return r;
  }
  function render() {
    var rows = [];
    var head = el('div', 'clockrow'); clockEl = el('span', 'bigclock'); dateEl = el('span', 'bigdate'); head.append(clockEl, dateEl); rows.push(head);

    swEl = el('span', 'tnum');
    rows.push(T.setRow('จับเวลา', [swEl,
      T.chip(sw.run ? 'หยุด' : 'เริ่ม', sw.run, function () { if (sw.run) { sw.acc += Date.now() - sw.base; sw.run = false; } else { sw.base = Date.now(); sw.run = true; } T.setPref('stopwatch', sw); render(); }),
      T.chip('รอบ', false, function () { if (!sw.run && !sw.acc) return; sw.laps.unshift((sw.run ? Date.now() - sw.base : 0) + sw.acc); sw.laps = sw.laps.slice(0, 5); T.setPref('stopwatch', sw); render(); }),
      T.chip('ล้าง', false, function () { sw = { run: false, base: 0, acc: 0, laps: [] }; T.setPref('stopwatch', sw); render(); })]));
    if (sw.laps.length) rows.push(el('p', 'setnote', 'รอบ: ' + sw.laps.map(function (x) { return hms(x, true); }).join(' · ')));

    cdEl = el('span', 'tnum');
    var running = cd.end > Date.now();
    var cdChips = [cdEl];
    if (running) {
      cdChips.push(T.chip('ยกเลิก', false, function () { cd.end = 0; T.setPref('countdown', cd); if (W && W.timer) W.timer(0, ''); render(); }));
    } else {
      [5, 10, 25, 50].forEach(function (m) { cdChips.push(T.chip(m + ' น.', cd.mins === m, function () { startCountdown(m); })); });
      var custom = el('input', 'setin mins'); custom.type = 'text'; custom.inputMode = 'numeric'; custom.maxLength = 3; custom.placeholder = 'นาที'; custom.setAttribute('aria-label', 'นับถอยหลังกี่นาที');
      custom.onkeydown = function (ev) { if (ev.key === 'Enter') { ev.preventDefault(); var n = parseInt(custom.value, 10); if (n > 0 && n <= 600) startCountdown(n); } };
      cdChips.push(custom);
    }
    rows.push(T.setRow('นับถอยหลัง', cdChips));

    alarms.forEach(function (a) { rows.push(alarmRow(a)); });
    var tin = el('input', 'setin time'); tin.setAttribute('aria-label', 'เวลาปลุก');
    // the phone's floating widget cannot open the system time picker, so the time is typed there
    if (T.ANDROID) { tin.type = 'text'; tin.inputMode = 'numeric'; tin.maxLength = 5; tin.placeholder = '07:30'; } else { tin.type = 'time'; }
    var d = new Date(Date.now() + 3600000); tin.value = two(d.getHours()) + ':' + two(d.getMinutes());
    var lin = el('input', 'setin aname'); lin.type = 'text'; lin.maxLength = 30; lin.placeholder = 'ชื่อ (ไม่ใส่ก็ได้)'; lin.setAttribute('aria-label', 'ชื่อการปลุก');
    var daily = false, dchip = T.chip('ครั้งเดียว', false, function () { daily = !daily; dchip.textContent = daily ? 'ทุกวัน' : 'ครั้งเดียว'; dchip.classList.toggle('on', daily); });
    rows.push(T.setRow('ตั้งปลุก', [tin, lin, dchip, T.chip('เพิ่ม', false, function () {
      var m = /^(\d{1,2})[:.\s]?(\d{2})/.exec((tin.value || '').trim()); if (!m || +m[1] > 23 || +m[2] > 59) { T.toast(T.ANDROID ? 'พิมพ์เวลาแบบ 07:30' : 'เลือกเวลาก่อน'); return; }
      var a = { id: 'a' + Date.now().toString(36), h: +m[1], m: +m[2], label: lin.value.trim(), daily: daily, on: true };
      if (!daily) a.once = nextAt(a.h, a.m);
      alarms.push(a); alarms.sort(function (x, y) { return x.h * 60 + x.m - (y.h * 60 + y.m); }); saveAlarms(); render();
      T.toast('ตั้งปลุก ' + two(a.h) + ':' + two(a.m) + ' แล้ว');
    })]));
    if (!T.ANDROID) rows.push(el('p', 'setnote', 'บนคอม ปลุกและนับถอยหลังจะดังเฉพาะตอนเปิดโปรแกรมนี้อยู่'));
    box.replaceChildren.apply(box, rows);
    paint(new Date());
  }
  function startCountdown(mins) {
    cd = { end: Date.now() + mins * 60000, mins: mins }; T.setPref('countdown', cd);
    if (W && W.timer) W.timer(cd.end, 'ครบ ' + mins + ' นาทีแล้ว');
    rung.cd = false; render();
  }
  function paint(d) {
    if (clockEl) { clockEl.textContent = two(d.getHours()) + ':' + two(d.getMinutes()) + ':' + two(d.getSeconds()); dateEl.textContent = 'วัน' + DAYS[d.getDay()] + ' ' + d.getDate() + ' ' + MONTHS[d.getMonth()] + ' ' + (d.getFullYear() + (window.TWI && TWI.en ? 0 : 543)); }
    if (swEl) swEl.textContent = hms((sw.run ? Date.now() - sw.base : 0) + sw.acc, true);
    if (cdEl) cdEl.textContent = cd.end > Date.now() ? hms(cd.end - Date.now()) : '0:00';
  }

  /* ----- ticking ----- */
  function tick() {
    var d = new Date(), now = d.getTime();
    var hm = two(d.getHours()) + ':' + two(d.getMinutes());
    if (btn.textContent !== hm) btn.textContent = hm;
    if (!box.hidden) paint(d);
    if (cd.end && now >= cd.end) {
      var mins = cd.mins; cd.end = 0; T.setPref('countdown', cd);
      ring('ครบ ' + mins + ' นาทีแล้ว'); if (!box.hidden) render();
    }
    var changed = false, today = d.toDateString();
    alarms.forEach(function (a) {
      if (!a.on) return;
      var hit = false;
      if (a.daily) { hit = d.getHours() === a.h && d.getMinutes() === a.m && rung[a.id] !== today; if (hit) rung[a.id] = today; }
      else if (a.once && now >= a.once) { hit = now - a.once < 5 * 60000; a.on = false; changed = true; }
      if (hit) ring('ถึงเวลา ' + two(a.h) + ':' + two(a.m) + (a.label ? ' · ' + a.label : ''));
    });
    if (changed) { T.setPref('alarms', alarms); if (!box.hidden) render(); }
  }
  setInterval(tick, 250); tick();
  if (W && W.alarms) W.alarms(alarms);
  // phone: the system rang a one-time alarm, so it is switched off here too
  window.__alarmFired = function (id) {
    var hit = false;
    alarms.forEach(function (a) { if (a.id === id && !a.daily && a.on) { a.on = false; hit = true; } });
    if (hit) { T.setPref('alarms', alarms); if (!box.hidden) render(); }
  };

  /* ----- open and close ----- */
  function close() {
    btn.setAttribute('aria-pressed', 'false');
    if (box.hidden) return;
    var a = T.tween(box, [{ opacity: 1, transform: 'none' }, { opacity: 0, transform: 'translateY(-10px) scaleY(.5)' }], { duration: 170, easing: 'ease-in' });
    if (a) { a.onfinish = function () { box.hidden = true; }; } else { box.hidden = true; }
  }
  btn.onclick = function () {
    if (!box.hidden) { close(); return; }
    T.closeSettings(); render(); box.hidden = false; btn.setAttribute('aria-pressed', 'true');
    T.tween(box, [{ opacity: 0, transform: 'translateY(-14px) scaleY(.4)' }, { opacity: 1, transform: 'none' }], { duration: 360, easing: T.BACK });
  };
  document.addEventListener('tw-panel', close);
});
