// On the phone, the app provides "AndroidBridge". This file gives the page the same "widget" interface the computer program has.
(function () {
  var B = window.AndroidBridge;
  if (!B) return;
  var cbs = {}, seq = 0, stateCb = null, mediaCb = null;
  function call(fn) { return new Promise(function (res) { var id = 'c' + (++seq); cbs[id] = res; fn(id); }); }
  window.__cb = function (id, data) { var f = cbs[id]; delete cbs[id]; if (f) f(data); };
  window.__ytState = function (s) { if (stateCb) stateCb(s); };
  window.__media = function (k) { if (mediaCb) mediaCb(k); };
  window.__toggleTask = function (id) { document.dispatchEvent(new CustomEvent('tw-toggle', { detail: id })); };
  window.widget = {
    android: true,
    overlay: !!B.isOverlay(),
    load: function () { return Promise.resolve(JSON.parse(B.load())); },
    saveItems: function (items) { B.saveItems(JSON.stringify(items)); },
    setPref: function (k, v) { B.setPref(String(k), JSON.stringify(v === undefined ? null : v)); },
    size: function (h) { B.size(Number(h) || 0); },
    close: function () { B.close(); },
    onMedia: function (cb) { mediaCb = cb; },
    np: function (o) { B.np(JSON.stringify(o || {})); },
    logs: function () { return String(B.logs() || ''); },
    float: function (on) { B.overlay(!!on); },
    alarms: function (list) { B.alarms(JSON.stringify(list || [])); },
    timer: function (at, label) { B.timer(Number(at) || 0, String(label || '')); },
    http: function (method, url, body) { return call(function (id) { B.http(String(method), String(url), body == null ? '' : JSON.stringify(body), id); }); },
    keyboard: function (what) { B.keyboard(String(what || 'enable')); },
    ask: function (what) { B.ask(String(what)); },
    yt: {
      load: function (id, vol) { B.ytLoad(String(id), Number(vol) || 0); },
      cmd: function (name, arg) { B.ytCmd(String(name), arg == null ? '' : String(arg)); },
      onState: function (cb) { stateCb = cb; },
      info: function (id) { return call(function (cb) { B.ytInfo(String(id), cb); }); },
      playlist: function (id) { return call(function (cb) { B.ytPlaylist(String(id), cb); }); }
    }
  };
  // a floating window only takes the keyboard while one of its text boxes is in use
  document.addEventListener('focusin', function (e) { var t = e.target; if (t && t.tagName === 'INPUT' && t.type !== 'range' && t.type !== 'file') B.focus(true); });
  document.addEventListener('focusout', function (e) { var t = e.target; if (t && t.tagName === 'INPUT') B.focus(false); });
  // the app waits for this before it sends lock-screen or widget button presses
  document.addEventListener('tw-ready', function () { B.ready(); });
  window.addEventListener('error', function (e) { try { B.note('page error: ' + (e && e.message) + ' @' + (e && e.filename || '').split('/').pop() + ':' + (e && e.lineno)); } catch (x) { /* nothing to do */ } });
})();
