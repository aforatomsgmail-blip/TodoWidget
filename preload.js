'use strict';
const { contextBridge, ipcRenderer } = require('electron');

contextBridge.exposeInMainWorld('widget', {
  load: () => ipcRenderer.invoke('data:get'),
  saveItems: (items) => ipcRenderer.send('data:items', items),
  onImport: (cb) => { ipcRenderer.on('data:import', (e, items) => cb(items)); },
  setPref: (key, value) => ipcRenderer.send('prefs:set', key, value),
  size: (height) => ipcRenderer.send('win:size', height),
  grow: (height) => ipcRenderer.sendSync('win:grow', height),
  pin: (on) => ipcRenderer.send('win:pin', !!on),
  lockin: (on) => ipcRenderer.send('win:lockin', !!on),
  big: (on) => ipcRenderer.send('win:big', !!on),
  minimize: () => ipcRenderer.send('win:min'),
  close: () => ipcRenderer.send('win:close'),
  zoom: (factor) => ipcRenderer.send('win:zoom', factor),
  autostart: (set) => ipcRenderer.invoke('app:autostart', set),
  backup: () => ipcRenderer.invoke('app:backup'),
  mascot: {
    set: (bytes) => ipcRenderer.invoke('mascot:set', bytes),
    clear: () => ipcRenderer.invoke('mascot:clear')
  },
  mascotSide: (say) => ipcRenderer.send('mascot:side', say),
  pic: {
    add: (kind, bytes) => ipcRenderer.invoke('pic:add', kind, bytes),
    drop: (name) => ipcRenderer.invoke('pic:drop', name)
  },
  update: {
    state: () => ipcRenderer.invoke('update:state'),
    check: () => ipcRenderer.invoke('update:check'),
    restart: () => ipcRenderer.send('update:restart'),
    onReady: (cb) => { ipcRenderer.on('update:ready', (e, u) => cb(u)); }
  },
  media: (on) => ipcRenderer.send('media:use', !!on),
  onMedia: (cb) => { ipcRenderer.on('media:key', (e, key) => cb(key)); },
  sync: {
    info: () => ipcRenderer.invoke('sync:info'),
    set: (on) => ipcRenderer.invoke('sync:set', !!on),
    onIn: (cb) => { ipcRenderer.on('sync:in', (e, id, payload) => cb(id, payload)); },
    out: (id, merged) => ipcRenderer.send('sync:out', id, merged)
  },
  group: {
    list: () => ipcRenderer.invoke('group:list'),
    enter: (o) => ipcRenderer.invoke('group:enter', o),
    leave: (gid) => ipcRenderer.invoke('group:leave', gid),
    act: (gid, action) => ipcRenderer.invoke('group:act', gid, action),
    name: (name) => ipcRenderer.invoke('group:name', name),
    pick: (gid) => ipcRenderer.invoke('group:pick', gid),
    put: (gid, name, bytes) => ipcRenderer.invoke('group:put', gid, name, bytes),
    has: (gid, fid) => ipcRenderer.invoke('group:has', gid, fid),
    open: (gid, fid) => ipcRenderer.invoke('group:open', gid, fid),
    read: (gid, fid, off, len) => ipcRenderer.invoke('group:read', gid, fid, off, len),
    write: (gid, fid, off, bytes) => ipcRenderer.invoke('group:write', gid, fid, off, bytes),
    finish: (gid, fid) => ipcRenderer.invoke('group:finish', gid, fid),
    signal: (gid, msg) => ipcRenderer.send('group:signal', gid, msg),
    on: (cb) => { ipcRenderer.on('group:event', (e, ev) => cb(ev)); }
  },
  yt: {
    load: (id, volume, at) => ipcRenderer.send('yt:load', id, volume, at),
    cmd: (name, arg) => ipcRenderer.send('yt:cmd', name, arg),
    info: (id) => ipcRenderer.invoke('yt:info', id),
    search: (text) => ipcRenderer.invoke('yt:search', text),
    playlist: (id) => ipcRenderer.invoke('yt:playlist', id),
    onState: (cb) => { ipcRenderer.on('yt:state', (e, s) => cb(s)); }
  }
});
