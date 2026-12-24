/* ============================================================
   拾星 · ASTERISM — application
   A quiet, daylight star chart for collecting inspiration.
   Vanilla JS · IndexedDB (or a tiny local Node server) · no build step
   ============================================================ */
(() => {
  'use strict';

  /* ───────────────────────── tiny helpers ───────────────────────── */
  const $ = (s, r = document) => r.querySelector(s);
  const $$ = (s, r = document) => Array.from(r.querySelectorAll(s));
  const clamp = (v, a, b) => Math.min(b, Math.max(a, v));
  const sleep = ms => new Promise(r => setTimeout(r, ms));
  const uid = () => 's' + Date.now().toString(36) + Math.random().toString(36).slice(2, 8);
  const pad2 = n => String(n).padStart(2, '0');
  const KEYWORD_CATS = ['色调', '光影', '质感', '构图', '气质'];
  const ACCENTS = ['#DE5227', '#E9A93A', '#7E9A6C', '#6E9FB8', '#D98D7B'];
  const MAX_FULL = 1600;
  const MAX_THUMB = 640;
  const IMAGE_EXT = /\.(png|jpe?g|webp|gif|bmp|avif|heic|heif)$/i;

  function nowLocalInput() {
    const d = new Date();
    return `${d.getFullYear()}-${pad2(d.getMonth() + 1)}-${pad2(d.getDate())}T${pad2(d.getHours())}:${pad2(d.getMinutes())}`;
  }
  function esc(s = '') {
    return String(s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  }
  function hash32(str) {
    let h = 2166136261 >>> 0;
    for (let i = 0; i < str.length; i++) { h ^= str.charCodeAt(i); h = Math.imul(h, 16777619); }
    return h >>> 0;
  }
  function mulberry32(a) {
    return function () {
      a |= 0; a = a + 0x6D2B79F5 | 0;
      let t = Math.imul(a ^ a >>> 15, 1 | a);
      t = t + Math.imul(t ^ t >>> 7, 61 | t) ^ t;
      return ((t ^ t >>> 14) >>> 0) / 4294967296;
    };
  }
  function hexToRgb(hex) {
    let h = String(hex || '').replace('#', '');
    if (h.length === 3) h = h.split('').map(c => c + c).join('');
    if (!/^[0-9a-fA-F]{6}$/.test(h)) return { r: 34, g: 27, b: 20 };
    return { r: parseInt(h.slice(0, 2), 16), g: parseInt(h.slice(2, 4), 16), b: parseInt(h.slice(4, 6), 16) };
  }
  function accentFor(item) { return item.accent || ACCENTS[hash32(item.id) % ACCENTS.length]; }
  function accent2For(item) { return ACCENTS[(hash32(item.id + '~2') + 2) % ACCENTS.length]; }
  function safeHttpUrl(u) {
    try {
      const url = new URL(String(u));
      if (url.protocol === 'http:' || url.protocol === 'https:') return url.href;
    } catch (e) { /* ignore */ }
    return '';
  }
  function hostOf(url) {
    try { return new URL(url).hostname; } catch (e) { return ''; }
  }
  function pathOf(url) {
    try {
      const u = new URL(url);
      const p = (u.pathname === '/' ? '' : u.pathname) + (u.search || '');
      return p.length > 48 ? p.slice(0, 47) + '…' : p;
    } catch (e) { return ''; }
  }
  function looksLikeUrl(t) {
    if (/^https?:\/\/\S+$/i.test(t)) return true;
    return /^(?:www\.)?(?:[a-z0-9-]+\.)+[a-z]{2,}(?::\d+)?(?:[/?#]\S*)?$/i.test(t);
  }
  function classifyText(text) {
    const t = String(text || '').trim();
    if (!t) return null;
    if (!/\s/.test(t) && looksLikeUrl(t)) {
      let u = t;
      if (!/^https?:\/\//i.test(u)) u = 'https://' + u;
      const safe = safeHttpUrl(u);
      if (safe) return { kind: 'link', url: safe };
    }
    return { kind: 'note', note: t };
  }
  function fmtBytes(n) {
    if (!Number.isFinite(n)) return '—';
    const units = ['B', 'KB', 'MB', 'GB'];
    let i = 0;
    while (n >= 1024 && i < units.length - 1) { n /= 1024; i++; }
    return `${n.toFixed(i > 0 && n < 10 ? 1 : 0)} ${units[i]}`;
  }
  function debounce(fn, ms) {
    let t = null;
    const wrapped = (...args) => {
      if (t) clearTimeout(t);
      t = setTimeout(() => { t = null; fn(...args); }, ms);
    };
    wrapped.cancel = () => { if (t) { clearTimeout(t); t = null; } };
    return wrapped;
  }

  /* ───────────────────────── elements ───────────────────────── */
  const els = {
    count: $('#count'), btnSettings: $('#btnSettings'), btnAddTop: $('#btnAddTop'), fab: $('#fab'),
    sky: $('#sky'), field: $('#field'), empty: $('#empty'),
    emptyAdd: $('#emptyAdd'), emptyPick: $('#emptyPick'), emptyCompose: $('#emptyCompose'),
    dropVeil: $('#dropVeil'),
    composer: $('#composer'), composerPick: $('#composerPick'), composerForm: $('#composerForm'),
    composerText: $('#composerText'), composerSubmit: $('#composerSubmit'),
    detail: $('#detail'), detailShell: $('#detailShell'), dVisual: $('#dVisual'), dStage: $('#dStage'),
    dScanLabel: $('#dScanLabel'), dInfo: $('#dInfo'), dEyebrow: $('#dEyebrow'), dTitle: $('#dTitle'),
    dNoteLabel: $('#dNoteLabel'), dNote: $('#dNote'), dBirthDate: $('#dBirthDate'), dBirthStory: $('#dBirthStory'),
    dAnalysis: $('#dAnalysis'), dDelete: $('#dDelete'), dAnalyze: $('#dAnalyze'), dAnalyzeText: $('#dAnalyzeText'),
    settings: $('#settings'), setBase: $('#setBase'), setModel: $('#setModel'), setKey: $('#setKey'),
    setSave: $('#setSave'), setClearAi: $('#setClearAi'), setExport: $('#setExport'), setImport: $('#setImport'),
    setWipe: $('#setWipe'), aiStatusTag: $('#aiStatusTag'), modeTag: $('#modeTag'), modeDesc: $('#modeDesc'),
    storageInfo: $('#storageInfo'), toasts: $('#toasts'), filePicker: $('#filePicker'), importPicker: $('#importPicker'),
  };

  /* ───────────────────────── settings ───────────────────────── */
  const SETTINGS_KEY = 'shixing.settings.v1';
  const defaultSettings = () => ({ ai: { baseUrl: '', apiKey: '', model: '' } });
  let settings = loadSettings();
  function loadSettings() {
    try {
      const raw = localStorage.getItem(SETTINGS_KEY);
      if (raw) {
        const parsed = JSON.parse(raw);
        return { ai: { ...defaultSettings().ai, ...(parsed && parsed.ai ? parsed.ai : {}) } };
      }
    } catch (e) { /* ignore */ }
    return defaultSettings();
  }
  function saveSettings() {
    try { localStorage.setItem(SETTINGS_KEY, JSON.stringify(settings)); } catch (e) { /* ignore */ }
  }
  function aiConfigured() {
    const a = settings.ai;
    return !!(a && a.baseUrl.trim() && a.model.trim());
  }

  /* ───────────────────────── state ───────────────────────── */
  const state = {
    mode: 'local',      // 'local' | 'server'
    localBroken: false, // IndexedDB unavailable → memory only
    items: [],
    seq: 1,
    detailId: null,
    analyzing: false,
    booted: false,
    lastSignature: ''
  };
  const dirtyIds = new Set();
  let saveTimer = null;
  let deleteArmed = 0;
  let wipeArmed = 0;
  let dragDepth = 0;

  /* ───────────────────────── IndexedDB ───────────────────────── */
  const DB_NAME = 'shixing';
  let dbPromise = null;
  function openDB() {
    if (!dbPromise) {
      dbPromise = new Promise((resolve, reject) => {
        if (!('indexedDB' in window)) return reject(new Error('IndexedDB unavailable'));
        const req = indexedDB.open(DB_NAME, 1);
        req.onupgradeneeded = () => {
          const db = req.result;
          if (!db.objectStoreNames.contains('items')) db.createObjectStore('items', { keyPath: 'id' });
          if (!db.objectStoreNames.contains('images')) db.createObjectStore('images', { keyPath: 'id' });
        };
        req.onsuccess = () => resolve(req.result);
        req.onerror = () => reject(req.error || new Error('IndexedDB open failed'));
        req.onblocked = () => reject(new Error('IndexedDB blocked'));
      });
    }
    return dbPromise;
  }
  function idbTx(storeName, mode, fn) {
    return openDB().then(db => new Promise((resolve, reject) => {
      const tx = db.transaction(storeName, mode);
      const store = tx.objectStore(storeName);
      let result;
      const req = fn(store);
      if (req) req.onsuccess = () => { result = req.result; };
      tx.oncomplete = () => resolve(result);
      tx.onerror = () => reject(tx.error || new Error('IndexedDB tx failed'));
      tx.onabort = () => reject(tx.error || new Error('IndexedDB tx aborted'));
    }));
  }
  const idbGetAll = name => idbTx(name, 'readonly', store => store.getAll());
  const idbPut = (name, value) => idbTx(name, 'readwrite', store => store.put(value));
  const idbDel = (name, key) => idbTx(name, 'readwrite', store => store.delete(key));

  /* ───────────────────────── persistence layers ───────────────────────── */
  function toMeta(item) {
    const meta = {};
    for (const k of Object.keys(item)) {
      if (k.startsWith('_')) continue;
      meta[k] = item[k];
    }
    return meta;
  }

  function applyPendingBlobs(item) {
    if (!item._pendingUpload) return;
    const { fullBlob, thumbBlob } = item._pendingUpload;
    if (item._fullUrl) URL.revokeObjectURL(item._fullUrl);
    if (item._thumbUrl) URL.revokeObjectURL(item._thumbUrl);
    item._fullUrl = fullBlob ? URL.createObjectURL(fullBlob) : '';
    item._thumbUrl = thumbBlob ? URL.createObjectURL(thumbBlob) : '';
    delete item._pendingUpload;
    item.hasImage = true;
  }

  const localStore = {
    async load() {
      const metas = await idbGetAll('items');
      const images = await idbGetAll('images');
      const map = new Map(images.map(rec => [rec.id, rec]));
      return metas.map(meta => {
        const item = fixItem({ ...meta });
        const rec = map.get(item.id);
        if (rec) {
          if (rec.full) item._fullUrl = URL.createObjectURL(rec.full);
          if (rec.thumb) item._thumbUrl = URL.createObjectURL(rec.thumb);
          if (rec.full || rec.thumb) item.hasImage = true;
        }
        return item;
      });
    },
    async upsert(item) {
      await idbPut('items', toMeta(item));
      if (item._pendingUpload) {
        const { fullBlob, thumbBlob } = item._pendingUpload;
        await idbPut('images', { id: item.id, full: fullBlob, thumb: thumbBlob });
        applyPendingBlobs(item);
      }
      return item;
    },
    async remove(id) {
      await idbDel('items', id);
      await idbDel('images', id);
    }
  };

  const memoryStore = {
    async load() { return []; },
    async upsert(item) {
      if (item._pendingUpload) applyPendingBlobs(item);
      return item;
    },
    async remove(id) { /* nothing persisted */ }
  };

  async function api(path, opts = {}) {
    const res = await fetch(path, {
      cache: 'no-store',
      ...opts,
      headers: { 'Content-Type': 'application/json', ...(opts.headers || {}) }
    });
    if (!res.ok) throw new Error('HTTP ' + res.status);
    return res.json();
  }
  function applyServerItem(item, s) {
    if (!s) return item;
    const meta = { ...s };
    const full = meta.imageUrl;
    const thumb = meta.thumbUrl;
    delete meta.imageUrl;
    delete meta.thumbUrl;
    Object.assign(item, meta);
    if (full) item._fullUrl = full;
    if (thumb) item._thumbUrl = thumb;
    return item;
  }
  const serverStore = {
    async upsert(item) {
      const body = { item: toMeta(item) };
      if (item._pendingUpload) {
        const { fullBlob, thumbBlob } = item._pendingUpload;
        if (fullBlob) body.imageData = await blobToDataURL(fullBlob);
        if (thumbBlob) body.thumbData = await blobToDataURL(thumbBlob);
      }
      const data = await api('./api/items', { method: 'POST', body: JSON.stringify(body) });
      applyServerItem(item, data && data.item);
      delete item._pendingUpload;
      return item;
    },
    async remove(id) {
      await api('./api/items/' + encodeURIComponent(id), { method: 'DELETE' });
    }
  };

  let store = localStore;

  /* ───────────────────────── item helpers ───────────────────────── */
  function fixItem(raw) {
    const item = { ...raw };
    item.id = String(item.id || uid());
    item.kind = ['image', 'note', 'link'].includes(item.kind) ? item.kind : 'note';
    if (typeof item.note !== 'string') item.note = '';
    if (typeof item.title !== 'string') item.title = '';
    if (typeof item.url !== 'string') item.url = '';
    if (typeof item.birthStory !== 'string') item.birthStory = '';
    if (!item.birthDate) item.birthDate = nowLocalInput();
    if (typeof item.summary !== 'string') item.summary = '';
    if (typeof item.analysisSrc !== 'string') item.analysisSrc = '';
    item.keywords = (Array.isArray(item.keywords) ? item.keywords : [])
      .filter(k => k && typeof k.zh === 'string' && k.zh.trim())
      .map(k => ({
        zh: String(k.zh).slice(0, 16),
        en: typeof k.en === 'string' ? k.en.slice(0, 48) : '',
        category: KEYWORD_CATS.includes(k.category) ? k.category : '气质',
        why: typeof k.why === 'string' ? k.why.slice(0, 60) : ''
      }))
      .slice(0, 10);
    item.palette = (Array.isArray(item.palette) ? item.palette : [])
      .filter(p => p && /^#[0-9a-f]{6}$/i.test(p.hex))
      .map(p => ({ hex: p.hex.toLowerCase(), ratio: clamp(Number(p.ratio) || 0, 0, 1) }))
      .slice(0, 8);
    if (!item.accent || !/^#[0-9a-f]{6}$/i.test(item.accent)) {
      item.accent = ACCENTS[hash32(item.id) % ACCENTS.length];
    }
    if (!Number.isFinite(item.createdAt)) item.createdAt = Date.now();
    if (!Number.isFinite(item.updatedAt)) item.updatedAt = item.createdAt;
    if (!item.metrics || typeof item.metrics !== 'object') item.metrics = null;
    item.hasImage = !!item.hasImage;
    if (item._fullUrl || item._thumbUrl) item.hasImage = true;
    return item;
  }
  function newItem(kind, extra = {}) {
    const id = uid();
    const now = Date.now();
    const base = {
      id, kind, seq: state.seq++, createdAt: now, updatedAt: now,
      birthDate: nowLocalInput(), accent: ACCENTS[hash32(id) % ACCENTS.length],
      note: '', title: '', url: '', birthStory: '',
      keywords: [], palette: [], metrics: null, summary: '', analysisSrc: '',
      hasImage: false
    };
    Object.assign(base, extra);
    return fixItem(base);
  }
  function getItem(id) { return state.items.find(i => i.id === id) || null; }
  function ensureSeq(items) {
    let max = 0;
    for (const it of items) if (Number.isFinite(it.seq)) max = Math.max(max, it.seq);
    for (const it of items) if (!Number.isFinite(it.seq)) it.seq = ++max;
    state.seq = max + 1;
  }
  function signature() {
    return state.items.slice().sort((a, b) => (a.seq || 0) - (b.seq || 0)).map(i => `${i.id}:${i.updatedAt}`).join('|');
  }

  /* ───────────────────────── toasts & modals ───────────────────────── */
  function toast(msg, ms = 2400) {
    if (!els.toasts) return;
    const el = document.createElement('div');
    el.className = 'toast';
    el.textContent = msg;
    els.toasts.appendChild(el);
    while (els.toasts.children.length > 3) els.toasts.firstElementChild.remove();
    setTimeout(() => {
      el.classList.add('is-out');
      setTimeout(() => el.remove(), 340);
    }, ms);
  }
  function anyModalOpen() {
    return !els.detail.hidden || !els.composer.hidden || !els.settings.hidden;
  }
  function syncBodyLock() {
    document.body.classList.toggle('modal-open', anyModalOpen());
  }
  function closeComposer() {
    if (els.composer.hidden) return;
    els.composer.hidden = true;
    syncBodyLock();
  }
  function openComposer(focusText) {
    els.composerText.value = '';
    els.composer.hidden = false;
    syncBodyLock();
    if (focusText) setTimeout(() => els.composerText.focus(), 130);
  }
  function closeSettings() {
    if (els.settings.hidden) return;
    els.settings.hidden = true;
    syncBodyLock();
  }
  async function openSettings() {
    els.setBase.value = settings.ai.baseUrl || '';
    els.setModel.value = settings.ai.model || '';
    els.setKey.value = settings.ai.apiKey || '';
    updateSettingsUI();
    els.settings.hidden = false;
    syncBodyLock();
    refreshStorageInfo();
  }

  /* ───────────────────────── layout & rendering ───────────────────────── */
  function minFieldHeight() {
    const compact = (els.field.clientWidth || window.innerWidth) < 760;
    return compact ? Math.max(400, window.innerHeight - 260) : Math.max(420, window.innerHeight - 300);
  }
  function computeLayout(items, W) {
    const compact = W < 760;
    const minCell = compact ? 142 : 212;
    let cols = Math.max(2, Math.floor(W / minCell));
    const maxCols = W >= 1500 ? 7 : 6;
    cols = Math.min(cols, maxCols, Math.max(1, items.length));
    const cellW = Math.min(W / cols, compact ? 226 : 282);
    const cellH = cellW * (compact ? 1.03 : 0.95);
    const gridW = cols * cellW;
    const offsetX = (W - gridW) / 2;
    const rows = Math.ceil(items.length / cols);
    const contentH = rows * cellH + 14;
    const H = Math.max(minFieldHeight(), contentH);
    const offsetY = (H - contentH) / 2;

    const positions = items.map((item, i) => {
      const rnd = mulberry32(hash32(item.id));
      const r = [rnd(), rnd(), rnd(), rnd(), rnd(), rnd(), rnd()];
      const col = i % cols, row = Math.floor(i / cols);
      const jx = (r[0] - 0.5) * cellW * 0.24;
      const jy = (r[1] - 0.5) * cellH * 0.24;
      const size = cellW * (0.56 + r[2] * 0.22);
      const w = cellW * (0.76 + r[3] * 0.08);
      let cx = offsetX + col * cellW + cellW / 2 + jx;
      let cy = offsetY + row * cellH + cellH / 2 + jy + 6;
      const half = (item.kind === 'image' ? size : w) / 2;
      cx = clamp(cx, Math.min(half + 4, W / 2), W - Math.min(half + 4, W / 2));
      cy = clamp(cy, 26, H - 26);
      return {
        cx, cy, size, w,
        rot: (r[4] - 0.5) * 9,
        dur: 9 + r[5] * 7,
        delay: -(r[6] * 12)
      };
    });
    return { height: H, positions };
  }

  function renderAll(newIds = []) {
    updateCount();
    renderSky(newIds);
  }

  function renderSky(newIds = []) {
    const field = els.field;
    const items = state.items.slice().sort((a, b) => (a.seq || 0) - (b.seq || 0));
    $$('.star', field).forEach(n => n.remove());
    els.empty.hidden = items.length > 0;
    if (!items.length) {
      field.style.height = '';
      return;
    }
    const W = field.clientWidth || els.sky.clientWidth || 320;
    const layout = computeLayout(items, W);
    field.style.height = Math.round(layout.height) + 'px';
    const frag = document.createDocumentFragment();
    items.forEach((item, i) => {
      const node = createStar(item, layout.positions[i]);
      item._node = node;
      frag.appendChild(node);
    });
    field.appendChild(frag);

    if (newIds && newIds.length) {
      const first = items.find(it => newIds.includes(it.id));
      if (first && first._node) {
        setTimeout(() => {
          try { first._node.scrollIntoView({ behavior: 'smooth', block: 'center' }); } catch (e) { /* ignore */ }
        }, 180);
      }
    }
  }

  function createStar(item, pos) {
    const btn = document.createElement('button');
    btn.type = 'button';
    btn.className = `star star--${item.kind}`;
    btn.dataset.id = item.id;
    const accent = accentFor(item);
    const rgb = hexToRgb(accent);
    const rgb2 = hexToRgb(accent2For(item));
    const style = [
      `left:${pos.cx.toFixed(1)}px`, `top:${pos.cy.toFixed(1)}px`,
      `--s:${pos.size.toFixed(1)}px`, `--w:${pos.w.toFixed(1)}px`,
      `--rot:${pos.rot.toFixed(2)}deg`, `--dur:${pos.dur.toFixed(2)}s`,
      `--delay:${pos.delay.toFixed(2)}s`, `--accent:${accent}`,
      `--accent-rgb:${rgb.r},${rgb.g},${rgb.b}`,
      `--accent2-rgb:${rgb2.r},${rgb2.g},${rgb2.b}`
    ].join(';');
    btn.style.cssText = style;
    btn.setAttribute('aria-label', starLabel(item));

    let inner = '';
    if (item.kind === 'image') {
      const src = item._thumbUrl || item._fullUrl || '';
      inner = `<span class="halo"></span>` +
        (src
          ? `<span class="star-card"><img src="${esc(src)}" alt="" loading="lazy" decoding="async" draggable="false"></span>`
          : `<span class="star-card star-card--missing"><span class="star-missing">图片未找到</span></span>`) +
        sparkFor(item);
    } else if (item.kind === 'note') {
      inner = `<span class="halo"></span><span class="star-card">` +
        `<span class="note-mark">“</span>` +
        `<span class="note-text">${esc(item.note || '……')}</span>` +
        `<span class="note-foot"><svg class="icon" viewBox="0 0 24 24" aria-hidden="true"><use href="#i-sparkle"/></svg>念头</span>` +
        `</span>`;
    } else {
      const host = hostOf(item.url) || 'link';
      const bare = host.replace(/^www\./, '');
      inner = `<span class="halo"></span><span class="star-card">` +
        `<span class="link-badge">${esc((bare[0] || '↗').toUpperCase())}</span>` +
        `<span class="link-meta"><span class="link-host">${esc(bare)}</span>` +
        `<span class="link-title">${esc(item.title || pathOf(item.url) || '一段灵感')}</span></span>` +
        `<svg class="icon link-arrow" viewBox="0 0 24 24" aria-hidden="true"><use href="#i-arrow"/></svg></span>`;
    }
    btn.innerHTML = inner;
    attachStar(btn, item);
    return btn;
  }

  function sparkFor(item) {
    return (hash32(item.id) % 3 === 1)
      ? '<svg class="icon star-spark" viewBox="0 0 24 24" aria-hidden="true"><use href="#i-sparkle"/></svg>'
      : '';
  }

  function starLabel(item) {
    if (item.kind === 'image') return `图像星屑${item.note ? '：' + item.note.slice(0, 24) : ''}。点击展开，长按拆解风格`;
    if (item.kind === 'note') return `念头：${(item.note || '未填写').slice(0, 32)}`;
    return `链接线索：${item.title || hostOf(item.url) || '未命名链接'}`;
  }

  function updateStarContent(item) {
    const node = item._node;
    if (!node || !node.isConnected) return;
    if (item.kind === 'note') {
      const t = node.querySelector('.note-text');
      if (t) t.textContent = item.note || '……';
    } else if (item.kind === 'link') {
      const host = (hostOf(item.url) || 'link').replace(/^www\./, '');
      const hostEl = node.querySelector('.link-host');
      if (hostEl) hostEl.textContent = host;
      const titleEl = node.querySelector('.link-title');
      if (titleEl) titleEl.textContent = item.title || pathOf(item.url) || '一段灵感';
      const badge = node.querySelector('.link-badge');
      if (badge) badge.textContent = (host[0] || '↗').toUpperCase();
    }
    node.setAttribute('aria-label', starLabel(item));
  }

  function updateCount() {
    const n = state.items.length;
    if (!n) { els.count.textContent = ''; return; }
    const img = state.items.filter(i => i.kind === 'image').length;
    const other = n - img;
    els.count.textContent = window.innerWidth < 560
      ? `${n} 颗星`
      : `${n} 颗星 · ${img} 张图片 · ${other} 条灵感`;
  }

  /* ───────────────────────── stardust backdrop ───────────────────────── */
  function paintNebula() {
    const canvas = document.getElementById('nebula');
    if (!canvas) return;
    const W = Math.max(320, window.innerWidth);
    const H = Math.max(320, window.innerHeight);
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    canvas.width = Math.round(W * dpr);
    canvas.height = Math.round(H * dpr);
    const ctx = canvas.getContext('2d');
    if (!ctx) return;
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.clearRect(0, 0, W, H);

    const S = Math.min(W, H);
    const compact = W < 760;
    const rnd = mulberry32(0xC0FFEE ^ Math.round(W * 13 + H * 7));
    const gauss = () => (rnd() + rnd() + rnd() + rnd() - 2) * 1.7320508;

    const PAL = {
      warm: [[255, 150, 92], [255, 186, 108], [255, 112, 84], [255, 206, 132], [255, 128, 150]],
      cool: [[132, 154, 255], [168, 145, 255], [112, 196, 255], [196, 170, 255], [120, 225, 210]],
      mint: [[130, 226, 190], [86, 200, 180], [180, 240, 210], [120, 210, 235]],
      rose: [[255, 138, 168], [255, 112, 140], [255, 180, 190], [242, 130, 190]],
      violet: [[150, 120, 255], [190, 140, 255], [120, 110, 240], [220, 180, 255]]
    };

    const clouds = compact ? [
      { x: .90, y: .16, r: .58 * S, pal: 'warm', n: 12000 },
      { x: .04, y: .80, r: .52 * S, pal: 'cool', n: 10000 },
      { x: .84, y: .98, r: .36 * S, pal: 'rose', n: 5500 },
      { x: .08, y: .10, r: .28 * S, pal: 'mint', n: 4000 }
    ] : [
      { x: .85, y: .30, r: .46 * S, pal: 'warm', n: 24000 },
      { x: .08, y: .80, r: .44 * S, pal: 'cool', n: 20000 },
      { x: .12, y: .12, r: .24 * S, pal: 'mint', n: 7000 },
      { x: .86, y: .94, r: .30 * S, pal: 'violet', n: 10000 },
      { x: .50, y: .02, r: .20 * S, pal: 'rose', n: 6000 }
    ];

    ctx.globalCompositeOperation = 'lighter';

    /* soft round dust sprites — tinted once per colour, reused for every speck */
    const spriteCache = new Map();
    function softSprite(r, g, b) {
      const key = `${r},${g},${b}`;
      let sp = spriteCache.get(key);
      if (sp) return sp;
      sp = document.createElement('canvas');
      sp.width = 16; sp.height = 16;
      const sctx = sp.getContext('2d');
      const grad = sctx.createRadialGradient(8, 8, 0, 8, 8, 8);
      grad.addColorStop(0, `rgba(${r},${g},${b},1)`);
      grad.addColorStop(0.35, `rgba(${r},${g},${b},0.86)`);
      grad.addColorStop(0.7, `rgba(${r},${g},${b},0.34)`);
      grad.addColorStop(1, `rgba(${r},${g},${b},0)`);
      sctx.fillStyle = grad;
      sctx.fillRect(0, 0, 16, 16);
      spriteCache.set(key, sp);
      return sp;
    }

    for (const c of clouds) {
      const colors = PAL[c.pal];
      const cx = c.x * W, cy = c.y * H;
      let ar = 0, ag = 0, ab = 0;
      for (const col of colors) { ar += col[0]; ag += col[1]; ab += col[2]; }
      ar = Math.round(ar / colors.length);
      ag = Math.round(ag / colors.length);
      ab = Math.round(ab / colors.length);

      const haze = ctx.createRadialGradient(cx, cy, 0, cx, cy, c.r);
      haze.addColorStop(0, `rgba(${ar},${ag},${ab},0.46)`);
      haze.addColorStop(0.35, `rgba(${ar},${ag},${ab},0.28)`);
      haze.addColorStop(0.65, `rgba(${ar},${ag},${ab},0.10)`);
      haze.addColorStop(1, 'rgba(0,0,0,0)');
      ctx.fillStyle = haze;
      ctx.fillRect(cx - c.r, cy - c.r, c.r * 2, c.r * 2);

      const sigma = c.r * 0.37;
      for (let i = 0; i < c.n; i++) {
        const angle = rnd() * Math.PI * 2;
        const rad = Math.abs(gauss()) * sigma;
        const x = cx + Math.cos(angle) * rad;
        const y = cy + Math.sin(angle) * rad * 0.80;
        if (x < -10 || x > W + 10 || y < -10 || y > H + 10) continue;
        const col = colors[(rnd() * colors.length) | 0];
        const white = rnd() < 0.075;
        const j = 0.80 + rnd() * 0.42;
        const r = white ? 255 : (clamp(col[0] * j, 0, 255) | 0);
        const g = white ? 246 : (clamp(col[1] * j, 0, 255) | 0);
        const b = white ? 232 : (clamp(col[2] * j, 0, 255) | 0);
        let alpha = white ? 0.30 + rnd() * 0.42 : 0.24 + rnd() * 0.46;
        let size = 0.9 + rnd() * 1.5;
        if (rnd() < 0.03) size += 1.0;
        if (rnd() < 0.07) { size *= 2.4; alpha *= 0.45; }
        ctx.globalAlpha = alpha;
        ctx.drawImage(softSprite(r, g, b), x - size / 2, y - size / 2, size, size);
      }
    }
    ctx.globalAlpha = 1;

    /* soft luminous orbs — little moons inside the dust */
    const orbs = compact ? [
      { x: .93, y: .10, r: .050, c: [255, 198, 100] },
      { x: .84, y: .19, r: .032, c: [255, 120, 96] },
      { x: .07, y: .74, r: .045, c: [142, 164, 255] },
      { x: .78, y: .94, r: .036, c: [255, 150, 175] }
    ] : [
      { x: .89, y: .19, r: .048, c: [255, 196, 98] },
      { x: .80, y: .25, r: .028, c: [255, 118, 94] },
      { x: .94, y: .36, r: .026, c: [142, 170, 255] },
      { x: .10, y: .68, r: .045, c: [138, 150, 255] },
      { x: .035, y: .82, r: .030, c: [255, 168, 120] },
      { x: .80, y: .90, r: .034, c: [255, 140, 170] },
      { x: .22, y: .10, r: .022, c: [150, 235, 205] }
    ];
    for (const o of orbs) {
      const R = o.r * S;
      const x = o.x * W, y = o.y * H;
      const [r, g, b] = o.c;
      const halo = ctx.createRadialGradient(x, y, 0, x, y, R * 2.6);
      halo.addColorStop(0, `rgba(${r},${g},${b},0.20)`);
      halo.addColorStop(1, 'rgba(0,0,0,0)');
      ctx.fillStyle = halo;
      ctx.beginPath(); ctx.arc(x, y, R * 2.6, 0, Math.PI * 2); ctx.fill();
      const ball = ctx.createRadialGradient(x - R * .22, y - R * .26, R * .05, x, y, R);
      ball.addColorStop(0, 'rgba(255,248,234,0.92)');
      ball.addColorStop(0.32, `rgba(${r},${g},${b},0.88)`);
      ball.addColorStop(0.78, `rgba(${r},${g},${b},0.34)`);
      ball.addColorStop(1, 'rgba(0,0,0,0)');
      ctx.fillStyle = ball;
      ctx.beginPath(); ctx.arc(x, y, R, 0, Math.PI * 2); ctx.fill();
    }

    /* orbital sparkle rings */
    function ring(cx, cy, rx, ry, rot, colors, count) {
      const cos = Math.cos(rot), sin = Math.sin(rot);
      for (let i = 0; i < count; i++) {
        const t = rnd() * Math.PI * 2;
        const rr = 1 + (rnd() - 0.5) * 0.035;
        const ex = Math.cos(t) * rx * rr;
        const ey = Math.sin(t) * ry * rr;
        const x = cx + ex * cos - ey * sin;
        const y = cy + ex * sin + ey * cos + (rnd() - 0.5) * 3;
        const col = colors[(rnd() * colors.length) | 0];
        const a = 0.10 + rnd() * 0.42;
        const size = 0.5 + rnd() * 1.0;
        ctx.fillStyle = `rgba(${col[0]},${col[1]},${col[2]},${a.toFixed(3)})`;
        ctx.fillRect(x, y, size, size);
      }
    }
    if (compact) {
      ring(W * .06, H * .79, S * .44, S * .17, -0.34, [[255, 205, 120], [246, 236, 214], [130, 226, 190]], 420);
    } else {
      ring(W * .09, H * .79, S * .43, S * .16, -0.32, [[255, 205, 120], [246, 236, 214], [130, 226, 190]], 760);
      ring(W * .86, H * .29, S * .39, S * .15, 0.42, [[255, 190, 130], [255, 150, 160], [246, 236, 214]], 620);
    }

    /* distant stars */
    const starCount = compact ? 260 : 480;
    for (let i = 0; i < starCount; i++) {
      const x = rnd() * W, y = rnd() * H;
      const big = rnd() < 0.06;
      const a = 0.10 + rnd() * 0.55;
      const size = big ? 1.6 + rnd() * 1.4 : 0.4 + rnd() * 0.9;
      const warmTint = rnd() < 0.18;
      const r = warmTint ? 255 : 246;
      const g = warmTint ? 214 : 238;
      const b = warmTint ? 180 : 218;
      ctx.fillStyle = `rgba(${r},${g},${b},${a.toFixed(3)})`;
      ctx.fillRect(x, y, size, size);
    }

    ctx.globalCompositeOperation = 'source-over';
  }

  /* ───────────────────────── star interactions ───────────────────────── */
  function attachStar(btn, item) {
    let timer = null, sx = 0, sy = 0;
    const clear = () => { if (timer) { clearTimeout(timer); timer = null; } };
    btn.addEventListener('pointerdown', e => {
      if (e.pointerType === 'mouse' && e.button !== 0) return;
      sx = e.clientX; sy = e.clientY;
      clear();
      timer = setTimeout(() => {
        timer = null;
        btn.dataset.longpress = '1';
        setTimeout(() => { if (btn.dataset.longpress) delete btn.dataset.longpress; }, 1400);
        if (navigator.vibrate) { try { navigator.vibrate(12); } catch (e) { /* ignore */ } }
        openDetail(item.id, { analyze: item.kind === 'image' });
      }, 480);
    });
    btn.addEventListener('pointermove', e => {
      if (timer && Math.hypot(e.clientX - sx, e.clientY - sy) > 9) clear();
    });
    btn.addEventListener('pointerup', clear);
    btn.addEventListener('pointercancel', clear);
    btn.addEventListener('pointerleave', clear);
    btn.addEventListener('click', e => {
      if (btn.dataset.longpress) { e.preventDefault(); return; }
      openDetail(item.id);
    });
    btn.addEventListener('contextmenu', e => {
      e.preventDefault();
      if (btn.dataset.longpress) return;
      openDetail(item.id, { analyze: item.kind === 'image' });
    });
  }

  /* ───────────────────────── detail ───────────────────────── */
  function eyebrowOf(kind) {
    if (kind === 'image') return 'IMAGE STAR · 图像星屑';
    if (kind === 'note') return 'THOUGHT · 念头';
    return 'LINK · 线索';
  }
  function visualMarkup(item) {
    if (item.kind === 'image') {
      const src = item._fullUrl || item._thumbUrl || '';
      if (!src) return `<div class="visual-missing">图片未找到</div>`;
      return `<img src="${esc(src)}" alt="${esc((item.note || '灵感图片').slice(0, 60))}" draggable="false" decoding="async">`;
    }
    if (item.kind === 'note') {
      return `<blockquote class="detail-quote">${esc(item.note || '……')}</blockquote>`;
    }
    const host = hostOf(item.url) || '未命名链接';
    const bare = host.replace(/^www\./, '');
    const url = safeHttpUrl(item.url);
    return `<div class="detail-linkcard">` +
      `<span class="link-badge">${esc((bare[0] || '↗').toUpperCase())}</span>` +
      `<div><p class="dl-host">${esc(bare)}</p><p class="dl-path">${esc(item.title || pathOf(item.url) || '一段灵感')}</p></div>` +
      (url ? `<a class="dl-go" href="${esc(url)}" target="_blank" rel="noopener noreferrer"><svg class="icon" viewBox="0 0 24 24" aria-hidden="true"><use href="#i-arrow"/></svg>打开链接</a>` : '') +
      `</div>`;
  }
  function autosize(el) {
    if (!el) return;
    el.style.height = 'auto';
    el.style.height = Math.max(el.scrollHeight, 40) + 'px';
  }
  function renderDetail(item) {
    const accent = accentFor(item);
    const rgb = hexToRgb(accent);
    const rgb2 = hexToRgb(accent2For(item));
    els.detailShell.style.setProperty('--accent', accent);
    els.detailShell.style.setProperty('--accent-rgb', `${rgb.r},${rgb.g},${rgb.b}`);
    els.detailShell.style.setProperty('--accent2-rgb', `${rgb2.r},${rgb2.g},${rgb2.b}`);
    els.dVisual.className = `detail-visual detail-visual--${item.kind}`;
    els.dVisual.classList.remove('is-scanning');
    els.dStage.innerHTML = visualMarkup(item);
    els.dEyebrow.textContent = eyebrowOf(item.kind);
    els.dTitle.hidden = item.kind !== 'link';
    els.dTitle.value = item.title || '';
    els.dNoteLabel.textContent = item.kind === 'note' ? '念头' : '注释';
    els.dNote.value = item.note || '';
    els.dNote.placeholder = item.kind === 'note' ? '把念头写完整…' : item.kind === 'link' ? '为什么值得收藏？' : '它哪里打动你？';
    els.dBirthDate.value = item.birthDate || nowLocalInput();
    els.dBirthStory.value = item.birthStory || '';
    els.dAnalyze.hidden = item.kind !== 'image';
    els.dAnalyze.disabled = false;
    els.dAnalyze.classList.remove('is-busy');
    els.dAnalysis.hidden = item.kind !== 'image';
    els.dInfo.scrollTop = 0;

    if (item.kind === 'image') {
      renderAnalysis(item, { reveal: false });
      els.dAnalyzeText.textContent = (item.keywords && item.keywords.length) ? '重新拆解' : '拆解风格';
    } else {
      els.dAnalysis.innerHTML = '';
      els.dAnalysis.classList.remove('is-revealed');
    }

    els.dDelete.textContent = '移出星图';
    els.dDelete.classList.remove('is-confirming');
    if (deleteArmed) { clearTimeout(deleteArmed); deleteArmed = 0; }
    autosize(els.dNote);
    autosize(els.dBirthStory);
  }

  function openDetail(id, opts = {}) {
    const item = getItem(id);
    if (!item) return;
    if (state.detailId && state.detailId !== id) saveNow(state.detailId);
    if (state.detailId === id && !els.detail.hidden) {
      if (opts.analyze) runAnalysis(item);
      return;
    }
    state.detailId = id;
    els.detail.hidden = false;
    renderDetail(item);
    syncBodyLock();
    if (opts.analyze && item.kind === 'image') {
      setTimeout(() => {
        const cur = getItem(id);
        if (cur && state.detailId === id && !els.detail.hidden) runAnalysis(cur);
      }, 300);
    }
  }

  function closeDetail(skipSave) {
    if (els.detail.hidden) return;
    if (!skipSave && state.detailId) saveNow(state.detailId);
    els.detail.hidden = true;
    els.dVisual.classList.remove('is-scanning');
    state.detailId = null;
    syncBodyLock();
    if (state.mode === 'server') pollServer();
  }

  /* ───────────────────────── saving ───────────────────────── */
  function scheduleSave(item) {
    item.updatedAt = Date.now();
    dirtyIds.add(item.id);
    if (saveTimer) clearTimeout(saveTimer);
    saveTimer = setTimeout(commitDirty, 380);
  }
  function touch(item) {
    scheduleSave(item);
    updateStarContent(item);
  }
  async function commitDirty() {
    saveTimer = null;
    if (!dirtyIds.size) return;
    const ids = Array.from(dirtyIds);
    dirtyIds.clear();
    for (const id of ids) {
      const it = getItem(id);
      if (!it) continue;
      try { await store.upsert(it); }
      catch (e) { console.warn('保存失败', e); toast('保存失败，请检查浏览器的存储权限'); }
    }
    state.lastSignature = signature();
    if (state.mode === 'server') pollServer();
  }
  function saveNow(id) {
    if (!id || !dirtyIds.has(id)) return;
    if (saveTimer) { clearTimeout(saveTimer); saveTimer = null; }
    commitDirty();
  }

  function onDetailInput(e) {
    const item = getItem(state.detailId);
    if (!item) return;
    item.note = els.dNote.value;
    if (item.kind === 'link') item.title = els.dTitle.value;
    item.birthDate = els.dBirthDate.value;
    item.birthStory = els.dBirthStory.value;
    if (item.kind === 'note') {
      const q = els.dStage.querySelector('.detail-quote');
      if (q) q.textContent = item.note || '……';
    } else if (item.kind === 'link') {
      const p = els.dStage.querySelector('.dl-path');
      if (p) p.textContent = item.title || pathOf(item.url) || '一段灵感';
    }
    touch(item);
    const id = e && e.target ? e.target.id : '';
    if (id === 'dNote') autosize(els.dNote);
    if (id === 'dBirthStory') autosize(els.dBirthStory);
  }

  /* ───────────────────────── analysis UI ───────────────────────── */
  function renderAnalysis(item, { reveal = false } = {}) {
    const box = els.dAnalysis;
    if (!item.keywords || !item.keywords.length) {
      box.classList.remove('is-revealed');
      box.innerHTML = `<div class="analysis-empty"><svg class="icon" viewBox="0 0 24 24" aria-hidden="true"><use href="#i-sparkle"/></svg><span>还没有拆解过。长按星屑（电脑上也可右键），或点下方按钮，读取它的色彩与气质。</span></div>`;
      return;
    }
    const groups = groupKeywords(item.keywords);
    const isAI = item.analysisSrc === 'ai+local' || item.analysisSrc === 'ai';
    const sourceLabel = isAI ? 'AI 视觉解读' : '本地视觉解析';
    let html = `<div class="analysis-head"><p class="eyebrow">STYLE · 风格拆解</p>` +
      `<span class="analysis-src ${isAI ? 'is-ai' : ''}">${sourceLabel}</span></div>` +
      `<div class="kw-groups">${groups}</div>`;
    if (item.summary) html += `<p class="analysis-summary">${esc(item.summary)}</p>`;
    if (item.palette && item.palette.length) {
      html += `<div class="analysis-sub"><span>色板</span><em>点击复制色值</em></div><div class="palette">` +
        item.palette.slice(0, 6).map(p =>
          `<button type="button" class="swatch" data-hex="${esc(p.hex)}" title="复制 ${esc(p.hex)}">` +
          `<span class="swatch-color" style="background:${esc(p.hex)}"></span>` +
          `<span class="swatch-hex">${esc(p.hex.toUpperCase())}</span></button>`
        ).join('') + `</div>`;
    }
    if (item.metrics) html += metricsMarkup(item.metrics);
    box.innerHTML = html;
    box.classList.toggle('is-revealed', !!reveal);
  }

  function groupKeywords(keywords) {
    const map = new Map(KEYWORD_CATS.map(c => [c, []]));
    for (const k of keywords) {
      const cat = map.has(k.category) ? k.category : '气质';
      map.get(cat).push(k);
    }
    let i = 0;
    let html = '';
    for (const cat of KEYWORD_CATS) {
      const arr = map.get(cat);
      if (!arr.length) continue;
      html += `<div class="kw-group"><span class="kw-cat">${cat}</span>` +
        arr.map(k => `<span class="chip" data-cat="${cat}" title="${esc(k.why || '')}" style="--i:${i++}"><b>${esc(k.zh)}</b><i>${esc(k.en || '')}</i></span>`).join('') +
        `</div>`;
    }
    return html;
  }

  function metricsMarkup(m) {
    const N = (v, d = 0) => Number.isFinite(Number(v)) ? Number(v) : d;
    const ratio = (v, max) => clamp(N(v) / max, 0, 1);
    const pct = v => Math.round(clamp(N(v), 0, 1) * 100) + '%';
    const bars = [
      ['明度', ratio(m.brightness, 1), pct(m.brightness)],
      ['对比', ratio(m.contrast, 0.32), pct(ratio(m.contrast, 0.32))],
      ['饱和', ratio(m.saturation, 1), pct(m.saturation)],
      ['颗粒', ratio(m.grain, 0.03), pct(ratio(m.grain, 0.03))],
      ['锐度', ratio(m.acutance, 0.45), pct(ratio(m.acutance, 0.45))],
      ['结构', ratio(m.detail, 0.15), pct(ratio(m.detail, 0.15))]
    ];
    const warmth = N(m.warmth, 0);
    const tempLabel = warmth > 0.035 ? '偏暖' : warmth < -0.03 ? '偏冷' : '中性';
    const tempPos = clamp((warmth + 0.18) / 0.36, 0.04, 0.96) * 100;
    return `<div class="analysis-sub"><span>视觉数据</span><em>由画面像素测得</em></div>` +
      `<div class="metrics">` +
      bars.map(([label, v, text]) =>
        `<div class="metric"><div class="metric-top"><span>${label}</span><b>${text}</b></div>` +
        `<div class="metric-bar" style="--v:${v.toFixed(3)}"><i></i></div></div>`
      ).join('') +
      `<div class="metric metric--wide metric--temp"><div class="metric-top"><span>色温</span><b>${tempLabel}</b></div>` +
      `<div class="temp-track"><i style="--t:${tempPos.toFixed(1)}%"></i></div>` +
      `<div class="temp-labels"><span>冷</span><span>中性</span><span>暖</span></div></div>` +
      `</div>`;
  }

  function skeletonMarkup() {
    return `<div class="analysis-head"><p class="eyebrow">STYLE · 风格拆解</p><span class="analysis-src">读取中…</span></div>` +
      `<div class="analysis-skeleton"><span class="skel"></span><span class="skel"></span><span class="skel"></span><span class="skel"></span><span class="skel"></span></div>`;
  }

  function loadImage(url) {
    return new Promise((resolve, reject) => {
      const img = new Image();
      img.decoding = 'async';
      img.onload = () => resolve(img);
      img.onerror = () => reject(new Error('图片加载失败'));
      img.src = url;
    });
  }

  const AI_PROMPT = `你是一位资深的视觉艺术指导与摄影师，擅长用专业而精炼的语言描述画面风格。请仔细分析这张图片，只输出 JSON（不要 markdown 代码块、不要多余文字）：
{
  "keywords": [
    { "zh": "关键词（2-6 个汉字）", "en": "English term", "category": "色调|光影|质感|构图|气质", "why": "不超过 22 字的依据" }
  ],
  "summary": "不超过 60 字，点出这张图的气质与可借鉴之处"
}
要求：给出 6 到 8 个关键词；category 只能是给定的五类；不要空泛、不要堆砌形容词，尽量具体（例如「低饱和莫兰迪」「高反差戏剧光」「胶片颗粒」「大留白」）。`;

  function parseJsonLoose(text) {
    let t = String(text).trim();
    t = t.replace(/^```(?:json)?\s*/i, '').replace(/```\s*$/i, '');
    const start = t.indexOf('{');
    const end = t.lastIndexOf('}');
    if (start === -1 || end === -1 || end <= start) return null;
    t = t.slice(start, end + 1);
    try { return JSON.parse(t); } catch (e) {
      try { return JSON.parse(t.replace(/,\s*([}\]])/g, '$1')); } catch (e2) { return null; }
    }
  }

  async function aiAnalyze(item) {
    const a = settings.ai;
    const base = a.baseUrl.trim().replace(/\/+$/, '');
    const url = /\/chat\/completions$/.test(base) ? base : base + '/chat/completions';
    const thumb = await blobFromUrl(item._thumbUrl || item._fullUrl);
    const dataUrl = await blobToDataURL(thumb);
    const body = {
      model: a.model.trim(),
      messages: [
        { role: 'system', content: '你是一位资深的视觉艺术指导与摄影师，回答直接、专业、克制。' },
        {
          role: 'user',
          content: [
            { type: 'text', text: AI_PROMPT },
            { type: 'image_url', image_url: { url: dataUrl } }
          ]
        }
      ],
      temperature: 0.4,
      max_tokens: 800
    };
    const headers = { 'Content-Type': 'application/json' };
    if (a.apiKey.trim()) headers.Authorization = 'Bearer ' + a.apiKey.trim();
    const res = await fetch(url, { method: 'POST', headers, body: JSON.stringify(body) });
    if (!res.ok) {
      const txt = await res.text().catch(() => '');
      throw new Error(`AI ${res.status} ${txt.slice(0, 160)}`);
    }
    const data = await res.json();
    let content = data && data.choices && data.choices[0] && data.choices[0].message
      ? data.choices[0].message.content : null;
    if (Array.isArray(content)) {
      content = content.map(p => (typeof p === 'string' ? p : (p && p.text) || '')).join('');
    }
    if (typeof content !== 'string') throw new Error('AI 返回格式异常');
    const parsed = parseJsonLoose(content);
    if (!parsed || !Array.isArray(parsed.keywords)) throw new Error('AI 返回内容无法解析');
    const keywords = parsed.keywords
      .filter(k => k && typeof k.zh === 'string' && k.zh.trim())
      .map(k => ({
        zh: String(k.zh).trim().slice(0, 16),
        en: typeof k.en === 'string' ? k.en.trim().slice(0, 48) : '',
        category: KEYWORD_CATS.includes(k.category) ? k.category : '气质',
        why: typeof k.why === 'string' ? k.why.trim().slice(0, 60) : ''
      }))
      .slice(0, 8);
    return { keywords, summary: typeof parsed.summary === 'string' ? parsed.summary.trim().slice(0, 140) : '' };
  }

  async function runAnalysis(item) {
    if (!item || item.kind !== 'image') return;
    if (state.analyzing) { toast('上一张还在拆解，稍等一下'); return; }
    if (!item._fullUrl && !item._thumbUrl) { toast('图片还没准备好'); return; }
    state.analyzing = true;
    const isOpen = () => !els.detail.hidden && state.detailId === item.id;
    const useAI = aiConfigured();

    els.dVisual.classList.add('is-scanning');
    if (isOpen()) {
      els.dScanLabel.textContent = useAI ? '读取色彩、光线与纹理…随后请 AI 观星' : '读取色彩、光线与纹理…';
      els.dAnalyze.disabled = true;
      els.dAnalyze.classList.add('is-busy');
      els.dAnalyzeText.textContent = '拆解中…';
      els.dAnalysis.classList.remove('is-revealed');
      els.dAnalysis.innerHTML = skeletonMarkup();
    }

    try {
      const [img] = await Promise.all([loadImage(item._fullUrl || item._thumbUrl), sleep(1150)]);
      if (!state.items.includes(item)) return;
      const local = StyleLens.analyze(img);
      item.metrics = local.metrics;
      item.palette = local.palette;
      item.keywords = local.keywords;
      item.analysisSrc = 'local';
      item.summary = '';
      item.analyzedAt = Date.now();
      item.updatedAt = Date.now();
      if (local.accent) item.accent = local.accent;
      try { await store.upsert(item); } catch (e) { console.warn(e); toast('解析结果暂时没能保存'); }
      state.lastSignature = signature();
      if (isOpen()) {
        renderAnalysis(item, { reveal: true });
        els.dAnalyzeText.textContent = '重新拆解';
      }

      if (useAI) {
        if (!state.items.includes(item)) return;
        if (isOpen()) {
          els.dScanLabel.textContent = 'AI 正在观星…';
          els.dAnalyzeText.textContent = 'AI 观星中…';
        }
        try {
          const ai = await aiAnalyze(item);
          if (ai.keywords.length && state.items.includes(item)) {
            item.keywords = ai.keywords;
            item.summary = ai.summary || '';
            item.analysisSrc = 'ai+local';
            item.analyzedAt = Date.now();
            item.updatedAt = Date.now();
            try { await store.upsert(item); } catch (e) { console.warn(e); }
            state.lastSignature = signature();
            if (isOpen()) renderAnalysis(item, { reveal: true });
          }
        } catch (e) {
          console.warn('[AI 解读]', e);
          toast('AI 解读没成功，已保留本地解析');
        }
      }
    } catch (e) {
      console.warn('解析失败', e);
      toast('这张图没能拆解成功，换一张试试');
      if (isOpen()) renderAnalysis(item, { reveal: false });
    } finally {
      state.analyzing = false;
      if (isOpen()) {
        els.dVisual.classList.remove('is-scanning');
        els.dAnalyze.disabled = false;
        els.dAnalyze.classList.remove('is-busy');
        els.dAnalyzeText.textContent = (item.keywords && item.keywords.length) ? '重新拆解' : '拆解风格';
      }
    }
  }

  /* ───────────────────────── images ───────────────────────── */
  function scaleToCanvas(source, maxSide) {
    const sw = source.width || source.naturalWidth;
    const sh = source.height || source.naturalHeight;
    const k = Math.min(1, maxSide / Math.max(sw, sh));
    const w = Math.max(1, Math.round(sw * k));
    const h = Math.max(1, Math.round(sh * k));
    const c = document.createElement('canvas');
    c.width = w; c.height = h;
    const ctx = c.getContext('2d');
    ctx.imageSmoothingEnabled = true;
    ctx.imageSmoothingQuality = 'high';
    ctx.drawImage(source, 0, 0, w, h);
    return c;
  }
  async function encodeCanvas(canvas, quality) {
    let blob = await new Promise(res => canvas.toBlob(res, 'image/webp', quality));
    if (!blob || blob.type !== 'image/webp') {
      const jpeg = await new Promise(res => canvas.toBlob(res, 'image/jpeg', quality));
      if (jpeg) blob = jpeg;
    }
    if (!blob) throw new Error('图片编码失败');
    return blob;
  }
  async function decodeImage(blob) {
    if ('createImageBitmap' in window) {
      try { return await createImageBitmap(blob, { imageOrientation: 'from-image' }); }
      catch (e) { /* fall through */ }
    }
    const url = URL.createObjectURL(blob);
    try {
      return await new Promise((resolve, reject) => {
        const img = new Image();
        img.onload = () => resolve(img);
        img.onerror = () => reject(new Error('图片解码失败'));
        img.src = url;
      });
    } finally {
      setTimeout(() => URL.revokeObjectURL(url), 2500);
    }
  }
  function blobToDataURL(blob) {
    return new Promise((resolve, reject) => {
      const r = new FileReader();
      r.onload = () => resolve(r.result);
      r.onerror = () => reject(r.error || new Error('读取失败'));
      r.readAsDataURL(blob);
    });
  }
  function dataUrlToBlob(dataUrl) {
    const parts = String(dataUrl).split(',');
    if (parts.length < 2) throw new Error('无效的数据');
    const mimeMatch = /data:([^;]+)/.exec(parts[0]);
    const bin = atob(parts[1]);
    const len = bin.length;
    const arr = new Uint8Array(len);
    for (let i = 0; i < len; i++) arr[i] = bin.charCodeAt(i);
    return new Blob([arr], { type: mimeMatch ? mimeMatch[1] : 'application/octet-stream' });
  }
  async function blobFromUrl(url) {
    const res = await fetch(url);
    if (!res.ok) throw new Error('图片读取失败 ' + res.status);
    return res.blob();
  }
  async function processImageSource(blob) {
    const bmp = await decodeImage(blob);
    const srcW = bmp.width || bmp.naturalWidth;
    const srcH = bmp.height || bmp.naturalHeight;
    const fullCanvas = scaleToCanvas(bmp, MAX_FULL);
    const thumbCanvas = scaleToCanvas(bmp, MAX_THUMB);
    const fullBlob = await encodeCanvas(fullCanvas, 0.85);
    const thumbBlob = await encodeCanvas(thumbCanvas, 0.8);
    if (bmp.close) { try { bmp.close(); } catch (e) { /* ignore */ } }
    let look = { palette: [], accent: '' };
    try { look = StyleLens.quickLook(thumbCanvas); } catch (e) { console.warn('quickLook failed', e); }
    return { fullBlob, thumbBlob, width: srcW, height: srcH, palette: look.palette, accent: look.accent };
  }

  async function addImages(files) {
    const list = Array.from(files).filter(f => f && (f.type.startsWith('image/') || IMAGE_EXT.test(f.name || '')));
    if (!list.length) { toast('没有找到图片文件'); return []; }
    const added = [];
    for (const file of list) {
      try {
        const p = await processImageSource(file);
        const item = newItem('image', {
          width: p.width, height: p.height,
          palette: p.palette || [],
          hasImage: true
        });
        if (p.accent) item.accent = p.accent;
        item._pendingUpload = { fullBlob: p.fullBlob, thumbBlob: p.thumbBlob };
        await store.upsert(item);
        state.items.push(item);
        added.push(item);
      } catch (e) {
        console.warn('单张图片处理失败', e);
      }
    }
    if (!added.length) { toast('这些图片没能读取，换一种格式试试'); return []; }
    state.lastSignature = signature();
    if (!els.composer.hidden) closeComposer();
    renderAll(added.map(i => i.id));
    toast(`已放入 ${added.length} 颗星`);
    if (!localStorage.getItem('shixing.hinted')) {
      try { localStorage.setItem('shixing.hinted', '1'); } catch (e) { /* ignore */ }
      setTimeout(() => toast('小提示：长按星屑，可以拆解它的风格 ✦', 4200), 1600);
    }
    return added;
  }

  async function addTextItem(text) {
    const c = classifyText(text);
    if (!c) return false;
    const item = newItem(c.kind, c.kind === 'link' ? { url: c.url } : { note: c.note });
    try { await store.upsert(item); }
    catch (e) { console.warn(e); toast('没能收下这条灵感，再试一次'); return false; }
    state.items.push(item);
    state.lastSignature = signature();
    renderAll([item.id]);
    toast(c.kind === 'link' ? '已收作一条链接线索' : '已收下一枚念头');
    return true;
  }

  async function deleteItem(id) {
    const item = getItem(id);
    if (!item) return;
    try { await store.remove(id); }
    catch (e) { console.warn(e); toast('没能移出，稍后再试'); return; }
    state.items = state.items.filter(i => i.id !== id);
    dirtyIds.delete(id);
    if (item._fullUrl) { try { URL.revokeObjectURL(item._fullUrl); } catch (e) { /* ignore */ } }
    if (item._thumbUrl) { try { URL.revokeObjectURL(item._thumbUrl); } catch (e) { /* ignore */ } }
    state.lastSignature = signature();
    closeDetail(true);
    renderAll();
    toast('已移出星图');
  }

  /* ───────────────────────── backup ───────────────────────── */
  async function exportBackup() {
    if (!state.items.length) { toast('星图还是空的，没什么可导出'); return; }
    toast('正在打包备份…');
    const items = [];
    for (const item of state.items.slice().sort((a, b) => (a.seq || 0) - (b.seq || 0))) {
      const meta = toMeta(item);
      if (item.kind === 'image' && item._fullUrl) {
        try {
          const blob = await blobFromUrl(item._fullUrl);
          meta.imageData = await blobToDataURL(blob);
        } catch (e) { console.warn('导出图片失败', e); }
      }
      items.push(meta);
    }
    const payload = { app: 'shixing', version: 1, exportedAt: new Date().toISOString(), items };
    const blob = new Blob([JSON.stringify(payload)], { type: 'application/json' });
    const a = document.createElement('a');
    a.href = URL.createObjectURL(blob);
    a.download = `拾星备份-${new Date().toISOString().slice(0, 10)}.json`;
    document.body.appendChild(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(a.href), 5000);
    toast(`已导出 ${items.length} 颗星`);
  }

  async function importBackup(file) {
    let data;
    try { data = JSON.parse(await file.text()); }
    catch (e) { toast('这个文件不是拾星备份'); return; }
    const list = Array.isArray(data) ? data : (data && data.items);
    if (!Array.isArray(list)) { toast('这个文件不是拾星备份'); return; }
    let count = 0;
    for (const raw of list) {
      if (!raw || !raw.id || !raw.kind) continue;
      if (getItem(String(raw.id))) continue;
      const { imageData, ...rest } = raw;
      const item = fixItem({ ...rest });
      item.seq = state.seq++;
      if (imageData) {
        try {
          const p = await processImageSource(dataUrlToBlob(imageData));
          item._pendingUpload = { fullBlob: p.fullBlob, thumbBlob: p.thumbBlob };
          item.hasImage = true;
          item.width = p.width;
          item.height = p.height;
          if (p.accent && (!rest.accent)) item.accent = p.accent;
          if (!item.palette.length) item.palette = p.palette || [];
        } catch (e) {
          console.warn('导入图片失败', e);
          continue;
        }
      }
      try {
        await store.upsert(item);
        state.items.push(item);
        count++;
      } catch (e) { console.warn('导入错误', e); }
    }
    if (!count) { toast('没有新的星可导入'); return; }
    state.lastSignature = signature();
    renderAll();
    toast(`已导入 ${count} 颗星`);
    if (!els.settings.hidden) closeSettings();
  }

  /* ───────────────────────── server sync ───────────────────────── */
  function fromServer(s) {
    const item = { ...s };
    if (s.imageUrl) item._fullUrl = s.imageUrl;
    if (s.thumbUrl) item._thumbUrl = s.thumbUrl;
    delete item.imageUrl;
    delete item.thumbUrl;
    return fixItem(item);
  }
  async function pollServer() {
    if (document.hidden) return;
    if (state.mode !== 'server' || state.analyzing || anyModalOpen() || dirtyIds.size) return;
    try {
      const data = await api('./api/state');
      if (!data || !Array.isArray(data.items)) return;
      const sig = data.items.map(i => `${i.id}:${i.updatedAt}`).join('|');
      if (sig === state.lastSignature) return;
      state.items = data.items.map(fromServer);
      ensureSeq(state.items);
      state.items.sort((a, b) => (a.seq || 0) - (b.seq || 0));
      state.lastSignature = signature();
      renderAll();
      if (!els.settings.hidden) updateSettingsUI();
    } catch (e) { /* server not reachable right now */ }
  }

  /* ───────────────────────── drop / paste ───────────────────────── */
  function hasFileDrag(e) {
    return !!(e.dataTransfer && Array.from(e.dataTransfer.types || []).includes('Files'));
  }
  function isEditableTarget(target) {
    return !!(target && target.closest && target.closest('input, textarea, [contenteditable="true"]'));
  }

  function bindDrop() {
    window.addEventListener('dragenter', e => {
      if (!hasFileDrag(e)) return;
      dragDepth++;
      els.dropVeil.hidden = false;
    });
    window.addEventListener('dragover', e => {
      const types = Array.from((e.dataTransfer && e.dataTransfer.types) || []);
      const relevant = types.includes('Files') || types.includes('text/uri-list');
      if (!relevant) return;
      if (e.target && e.target.closest && e.target.closest('input, textarea')) return;
      e.preventDefault();
      if (e.dataTransfer) e.dataTransfer.dropEffect = 'copy';
    });
    window.addEventListener('dragleave', e => {
      if (!hasFileDrag(e)) return;
      dragDepth = Math.max(0, dragDepth - 1);
      if (dragDepth === 0) els.dropVeil.hidden = true;
    });
    window.addEventListener('drop', async e => {
      const types = Array.from((e.dataTransfer && e.dataTransfer.types) || []);
      const relevant = types.includes('Files') || types.includes('text/uri-list');
      if (!relevant) return;
      e.preventDefault();
      dragDepth = 0;
      els.dropVeil.hidden = true;
      const dt = e.dataTransfer;
      if (!dt) return;

      if (dt.files && dt.files.length) {
        const files = Array.from(dt.files);
        const images = files.filter(f => (f.type && f.type.startsWith('image/')) || IMAGE_EXT.test(f.name || ''));
        const json = files.find(f => /\.json$/i.test(f.name || '') || f.type === 'application/json');
        if (images.length) {
          if (!els.composer.hidden) closeComposer();
          if (!els.detail.hidden) closeDetail();
          await addImages(images);
        } else if (json) {
          await importBackup(json);
        } else if (files.length) {
          toast('目前只收图片和 JSON 备份');
        }
        return;
      }
      if (isEditableTarget(e.target)) return;
      let text = '';
      try { text = dt.getData('text/uri-list') || dt.getData('text/plain'); } catch (err) { text = ''; }
      text = String(text || '').split(/\r?\n/).find(l => l && !l.startsWith('#')) || '';
      if (text) {
        if (!els.composer.hidden) closeComposer();
        if (!els.detail.hidden) closeDetail();
        await addTextItem(text);
      }
    });
  }

  function bindPaste() {
    window.addEventListener('paste', async e => {
      const editable = isEditableTarget(e.target);
      const cd = e.clipboardData;
      if (!cd) return;
      const files = [];
      for (const it of Array.from(cd.items || [])) {
        if (it.kind === 'file') {
          const f = it.getAsFile();
          if (f && f.type && f.type.startsWith('image/')) files.push(f);
        }
      }
      if (files.length) {
        e.preventDefault();
        if (!els.composer.hidden) closeComposer();
        if (!els.detail.hidden) closeDetail();
        await addImages(files);
        return;
      }
      if (editable) return;
      const text = cd.getData('text/plain');
      if (text && text.trim()) {
        e.preventDefault();
        if (!els.composer.hidden) closeComposer();
        if (!els.detail.hidden) closeDetail();
        await addTextItem(text);
      }
    });
  }

  /* ───────────────────────── settings UI ───────────────────────── */
  function updateSettingsUI() {
    const ai = aiConfigured();
    if (els.aiStatusTag) {
      els.aiStatusTag.textContent = ai ? 'AI 已开启' : '本地算法';
      els.aiStatusTag.classList.toggle('is-ai', ai);
    }
    if (els.modeTag) {
      els.modeTag.textContent = state.mode === 'server' ? '本地共享服务' : (state.localBroken ? '临时内存' : '本设备存储');
      els.modeTag.classList.toggle('is-live', state.mode === 'server');
    }
    if (els.modeDesc) {
      els.modeDesc.textContent = state.mode === 'server'
        ? '数据保存在运行服务的电脑上的 data/ 文件夹里，同一 Wi-Fi 下的手机与电脑实时共享。'
        : state.localBroken
          ? '当前浏览器不允许本地存储，数据只保存在这个页面里，刷新会丢失。建议换用 Chrome / Edge，或部署到静态托管。'
          : '图片与文字保存在这台设备的浏览器里。换设备时，用备份文件搬家。';
    }
  }
  async function refreshStorageInfo() {
    let text = `共 ${state.items.length} 颗星`;
    if (state.mode === 'server') {
      if (els.storageInfo) els.storageInfo.textContent = text + ' · 数据保存在 data/ 文件夹';
      return;
    }
    try {
      if (navigator.storage && navigator.storage.estimate) {
        const est = await navigator.storage.estimate();
        text += ` · 本机占用约 ${fmtBytes(est.usage)}（配额约 ${fmtBytes(est.quota)}）`;
      }
    } catch (e) { /* ignore */ }
    if (els.storageInfo) els.storageInfo.textContent = text;
  }

  /* ───────────────────────── events ───────────────────────── */
  function bindEvents() {
    els.btnSettings.addEventListener('click', openSettings);
    els.btnAddTop.addEventListener('click', () => openComposer(false));
    els.fab.addEventListener('click', () => openComposer(false));
    els.emptyAdd.addEventListener('click', () => els.filePicker.click());
    els.emptyPick.addEventListener('click', () => els.filePicker.click());
    els.emptyCompose.addEventListener('click', () => openComposer(true));
    els.composerPick.addEventListener('click', () => els.filePicker.click());

    els.filePicker.addEventListener('change', async () => {
      const files = Array.from(els.filePicker.files || []);
      els.filePicker.value = '';
      if (!files.length) return;
      await addImages(files);
    });

    els.composerForm.addEventListener('submit', async e => {
      e.preventDefault();
      const text = els.composerText.value.trim();
      if (!text) { els.composerText.focus(); toast('写点什么，或粘贴一个链接'); return; }
      const ok = await addTextItem(text);
      if (ok) closeComposer();
    });
    els.composerText.addEventListener('keydown', e => {
      if (e.key === 'Enter' && !e.shiftKey && !e.isComposing && e.keyCode !== 229) {
        e.preventDefault();
        els.composerForm.requestSubmit();
      }
    });

    document.addEventListener('click', e => {
      const t = e.target.closest && e.target.closest('[data-close]');
      if (!t) return;
      const name = t.dataset.close;
      if (name === 'detail') closeDetail();
      else if (name === 'composer') closeComposer();
      else if (name === 'settings') closeSettings();
    });

    window.addEventListener('keydown', e => {
      if (e.key !== 'Escape') return;
      if (!els.detail.hidden) closeDetail();
      else if (!els.composer.hidden) closeComposer();
      else if (!els.settings.hidden) closeSettings();
    });

    ['input', 'change'].forEach(ev => {
      els.dNote.addEventListener(ev, onDetailInput);
      els.dTitle.addEventListener(ev, onDetailInput);
      els.dBirthDate.addEventListener(ev, onDetailInput);
      els.dBirthStory.addEventListener(ev, onDetailInput);
    });

    els.dAnalyze.addEventListener('click', () => {
      const item = getItem(state.detailId);
      if (item) runAnalysis(item);
    });

    els.dDelete.addEventListener('click', () => {
      if (!state.detailId) return;
      if (deleteArmed) {
        clearTimeout(deleteArmed);
        deleteArmed = 0;
        deleteItem(state.detailId);
        return;
      }
      els.dDelete.textContent = '再点一次，确认移出';
      els.dDelete.classList.add('is-confirming');
      deleteArmed = setTimeout(() => {
        deleteArmed = 0;
        els.dDelete.textContent = '移出星图';
        els.dDelete.classList.remove('is-confirming');
      }, 2800);
    });

    els.dAnalysis.addEventListener('click', async e => {
      const sw = e.target.closest && e.target.closest('.swatch');
      if (!sw) return;
      e.preventDefault();
      const hex = sw.dataset.hex || '';
      try {
        await navigator.clipboard.writeText(hex);
        toast(`已复制 ${hex.toUpperCase()}`);
      } catch (err) {
        try {
          const ta = document.createElement('textarea');
          ta.value = hex; ta.style.position = 'fixed'; ta.style.opacity = '0';
          document.body.appendChild(ta); ta.select();
          document.execCommand('copy'); ta.remove();
          toast(`已复制 ${hex.toUpperCase()}`);
        } catch (err2) { toast('复制失败，可手动选择色值'); }
      }
    });

    /* long-press on the big image inside detail → re-analyze */
    let vTimer = null, vStart = null;
    const clearVTimer = () => { if (vTimer) { clearTimeout(vTimer); vTimer = null; } };
    els.dVisual.addEventListener('pointerdown', e => {
      const item = getItem(state.detailId);
      if (!item || item.kind !== 'image') return;
      if (e.pointerType === 'mouse' && e.button !== 0) return;
      vStart = { x: e.clientX, y: e.clientY };
      clearVTimer();
      vTimer = setTimeout(() => {
        vTimer = null;
        const cur = getItem(state.detailId);
        if (cur && cur.kind === 'image') {
          if (navigator.vibrate) { try { navigator.vibrate(10); } catch (err) { /* ignore */ } }
          runAnalysis(cur);
        }
      }, 620);
    });
    els.dVisual.addEventListener('pointermove', e => {
      if (vTimer && vStart && Math.hypot(e.clientX - vStart.x, e.clientY - vStart.y) > 10) clearVTimer();
    });
    ['pointerup', 'pointercancel', 'pointerleave'].forEach(ev => els.dVisual.addEventListener(ev, clearVTimer));
    els.dVisual.addEventListener('contextmenu', e => {
      const item = getItem(state.detailId);
      if (item && item.kind === 'image') {
        e.preventDefault();
        runAnalysis(item);
      }
    });

    /* settings */
    els.setSave.addEventListener('click', () => {
      const base = els.setBase.value.trim();
      const model = els.setModel.value.trim();
      const key = els.setKey.value.trim();
      if (base && !/^https?:\/\//i.test(base)) { toast('接口地址需要以 http:// 或 https:// 开头'); return; }
      if (base && !model) { toast('再填一个模型名，例如 gpt-4o-mini'); return; }
      if (!base && model) { toast('还需要填接口地址'); return; }
      settings.ai = { baseUrl: base, apiKey: key, model };
      saveSettings();
      updateSettingsUI();
      toast(base ? 'AI 风格解读已开启' : '已保存 · 未填接口，将使用本地算法');
    });
    els.setClearAi.addEventListener('click', () => {
      settings.ai = { baseUrl: '', apiKey: '', model: '' };
      saveSettings();
      els.setBase.value = ''; els.setModel.value = ''; els.setKey.value = '';
      updateSettingsUI();
      toast('已停用 AI 解读，使用本地算法');
    });
    els.setExport.addEventListener('click', exportBackup);
    els.setImport.addEventListener('click', () => els.importPicker.click());
    els.importPicker.addEventListener('change', async () => {
      const f = els.importPicker.files && els.importPicker.files[0];
      els.importPicker.value = '';
      if (f) await importBackup(f);
    });
    els.setWipe.addEventListener('click', async () => {
      if (wipeArmed) {
        clearTimeout(wipeArmed);
        wipeArmed = 0;
        els.setWipe.textContent = '清空星图';
        els.setWipe.classList.remove('is-confirming');
        await wipeAll();
        return;
      }
      els.setWipe.textContent = '再点一次，清空全部';
      els.setWipe.classList.add('is-confirming');
      wipeArmed = setTimeout(() => {
        wipeArmed = 0;
        els.setWipe.textContent = '清空星图';
        els.setWipe.classList.remove('is-confirming');
      }, 2800);
    });

    bindDrop();
    bindPaste();

    let lastWinW = window.innerWidth, lastWinH = window.innerHeight;
    const onResize = debounce(() => {
      const w = window.innerWidth, h = window.innerHeight;
      const widthChanged = w !== lastWinW;
      const heightChanged = Math.abs(h - lastWinH) > 160;
      if (!widthChanged && !heightChanged) return;
      lastWinW = w;
      lastWinH = h;
      paintNebula();
      if (state.items.length) renderSky();
      updateCount();
    }, 180);
    window.addEventListener('resize', onResize);
    window.addEventListener('orientationchange', () => setTimeout(onResize, 200));

    document.addEventListener('visibilitychange', () => {
      if (document.hidden) {
        if (dirtyIds.size) { if (saveTimer) { clearTimeout(saveTimer); saveTimer = null; } commitDirty(); }
      } else {
        pollServer();
      }
    });
  }

  async function wipeAll() {
    try {
      for (const item of state.items.slice()) {
        await store.remove(item.id);
        if (item._fullUrl) { try { URL.revokeObjectURL(item._fullUrl); } catch (e) { /* ignore */ } }
        if (item._thumbUrl) { try { URL.revokeObjectURL(item._thumbUrl); } catch (e) { /* ignore */ } }
      }
    } catch (e) { console.warn(e); toast('清空时出了点问题'); return; }
    state.items = [];
    state.seq = 1;
    dirtyIds.clear();
    if (saveTimer) { clearTimeout(saveTimer); saveTimer = null; }
    state.lastSignature = signature();
    renderAll();
    if (!els.settings.hidden) closeSettings();
    toast('星图已清空');
  }

  /* ───────────────────────── boot ───────────────────────── */
  async function boot() {
    paintNebula();
    let serverItems = null;
    if (/^https?:$/.test(location.protocol)) {
      try {
        const res = await fetch('./api/state', { cache: 'no-store' });
        if (res.ok) {
          const data = await res.json();
          if (data && Array.isArray(data.items)) {
            state.mode = 'server';
            serverItems = data.items;
            store = serverStore;
          }
        }
      } catch (e) { /* not served by our server — static mode */ }
    }

    if (state.mode === 'server') {
      state.items = serverItems.map(fromServer);
    } else {
      try {
        state.items = await localStore.load();
        store = localStore;
      } catch (e) {
        console.warn('本地存储不可用，改用内存模式', e);
        state.localBroken = true;
        state.items = [];
        store = memoryStore;
      }
    }

    state.items = state.items.map(fixItem);
    ensureSeq(state.items);
    state.items.sort((a, b) => (a.seq || 0) - (b.seq || 0));
    state.lastSignature = signature();

    bindEvents();
    renderAll();
    updateSettingsUI();

    if (state.mode === 'local' && !state.localBroken && navigator.storage && navigator.storage.persist) {
      try { await navigator.storage.persist(); } catch (e) { /* ignore */ }
    }
    if (state.mode === 'server') setInterval(pollServer, 8000);
    state.booted = true;

    if (state.localBroken) {
      setTimeout(() => toast('本地存储不可用，当前为临时模式：刷新后数据会丢失', 4200), 700);
    }

    requestAnimationFrame(() => document.body.classList.remove('is-booting'));
  }

  boot().catch(err => {
    console.error('启动失败', err);
    document.body.classList.remove('is-booting');
    try { toast('星图启动时出了点问题，刷新一下试试'); } catch (e) { /* ignore */ }
  });
})();
