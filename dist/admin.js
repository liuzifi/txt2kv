// TEXT2KV Pro - Frontend (Built)

(function() {
"use strict";


// ===== src/frontend/state.js =====
// TEXT2KV Pro v17.0 — Frontend state management

let docs = [];
let folders = [];
let current = null;
let menuTarget = null;
let currentShareKey = null;
let currentShareOriginalKey = null;
let searchState = { q: '', nq: '', qi: '', has: false };
let renderedList = [];
let virtShown = 60;
let kbdIdx = -1;
let kbdMode = 'list';
let previewMode = false;
let currentFolderFilter = null;
let isDirty = false;
let isLoading = false;
let sharesCache = [];
let sharesPage = 1;
let sharesPageSize = 20;

/* ── LocalStorage helpers ── */
const ls = {
  get: k => { try { return localStorage.getItem(k); } catch { return null; } },
  set: (k, v) => { try { localStorage.setItem(k, v); } catch {} },
  del: k => { try { localStorage.removeItem(k); } catch {} },
};

sharesPageSize = parseInt(ls.get('t2kv_share_ps') || '20', 10);

/* ── Settings ── */
const EXTS = ['txt', 'json', 'md', 'csv', 'xml', 'html', 'js', 'css', 'yaml'];
let defaultExt  = ls.get('t2kv_ext')  || 'txt';
let openMode    = ls.get('t2kv_om')   || 'edit';
let namingMode  = ls.get('t2kv_nm')   || 'auto';
let pageSize    = parseInt(ls.get('t2kv_ps') || '60', 10);
let autosaveMs  = parseInt(ls.get('t2kv_as') || '3000', 10);
let fontSize    = parseInt(ls.get('t2kv_fs') || '14', 10);
let showLineNums = ls.get('t2kv_ln') !== '0';
let historyDays = 30;
let historyMaxVersions = 3;
let historySettingsLoaded = false;
let autosaveTid = null;
virtShown = pageSize;

{
  docs, folders, current, menuTarget, currentShareKey, currentShareOriginalKey,
  searchState, renderedList, virtShown, kbdIdx, kbdMode, previewMode,
  currentFolderFilter, isDirty, isLoading, sharesCache, sharesPage, sharesPageSize,
  ls, EXTS, defaultExt, openMode, namingMode, pageSize, autosaveMs, fontSize,
  showLineNums, historyDays, historyMaxVersions, historySettingsLoaded, autosaveTid,
};

// Mutable state setters
function setDocs(d) { docs = d; }
function setFolders(f) { folders = f; }
function setCurrent(c) { current = c; }
function setMenuTarget(m) { menuTarget = m; }
function setCurrentShareKey(k) { currentShareKey = k; }
function setCurrentShareOriginalKey(k) { currentShareOriginalKey = k; }
function setSearchState(s) { searchState = s; }
function setRenderedList(r) { renderedList = r; }
function setVirtShown(v) { virtShown = v; }
function setKbdIdx(i) { kbdIdx = i; }
function setKbdMode(m) { kbdMode = m; }
function setPreviewMode(p) { previewMode = p; }
function setCurrentFolderFilter(f) { currentFolderFilter = f; }
function setIsDirty(d) { isDirty = d; }
function setIsLoading(l) { isLoading = l; }
function setSharesCache(c) { sharesCache = c; }
function setSharesPage(p) { sharesPage = p; }
function setSharesPageSize(s) { sharesPageSize = s; }
function setDefaultExt(e) { defaultExt = e; }
function setOpenMode(m) { openMode = m; }
function setNamingMode(m) { namingMode = m; }
function setPageSize(s) { pageSize = s; }
function setAutosaveMs(m) { autosaveMs = m; }
function setFontSize(s) { fontSize = s; }
function setShowLineNums(s) { showLineNums = s; }
function setHistoryDays(d) { historyDays = d; }
function setHistoryMaxVersions(v) { historyMaxVersions = v; }
function setHistorySettingsLoaded(l) { historySettingsLoaded = l; }
function setAutosaveTid(t) { autosaveTid = t; }

// Doc index helpers
function patchDoc(f) {
  const i = docs.findIndex(d => d.key === f.key);
  if (i === -1) docs.unshift(idx(f)); else docs[i] = idx({ ...docs[i], ...f });
  docs.sort((a, b) => { if (a.pinned !== b.pinned) return a.pinned ? -1 : 1; return b.ts - a.ts; });
}

function removeDoc(key) {
  // Mutate the docs array in place
  const i = docs.findIndex(d => d.key === key);
  if (i !== -1) docs.splice(i, 1);
}

/* ── Pinyin ── */
const PB = ['啊','芭','擦','搭','蛾','发','噶','哈','击','喀','垃','妈','拿','哦','啪','期','然','撒','塌','挖','昔','压','匝'];
const PI = ['a','b','c','d','e','f','g','h','j','k','l','m','n','o','p','q','r','s','t','w','x','y','z'];
const PC = new Intl.Collator('zh-CN');
const PM = new Map();

function pyi(ch) {
  const cp = ch.codePointAt(0);
  if (cp >= 48 && cp <= 122 && /^[a-zA-Z0-9]$/.test(ch)) return ch.toLowerCase();
  if (cp < 0x4e00 || cp > 0x9fff) return '';
  if (PM.has(ch)) return PM.get(ch);
  let r = '';
  for (let i = PB.length - 1; i >= 0; i--) if (PC.compare(ch, PB[i]) >= 0) { r = PI[i]; break; }
  PM.set(ch, r); return r;
}

function toPyi(s) { let o = ''; for (const c of String(s || '')) o += pyi(c); return o; }

function idx(d) {
  return { ...d, _kl: d.key.toLowerCase(), _sl: (d.summary || '').toLowerCase(), _ki: toPyi(d.key), _si: toPyi(d.summary || ''), _tl: (d.tags || []).join(' ').toLowerCase() };
}

// ===== src/frontend/utils.js =====
// TEXT2KV Pro v17.0 — Frontend utility functions


/* ── Escape (HTML entity encoding) ── */
const AMP = '\x26amp;';
const LT  = '\x26lt;';
const GT  = '\x26gt;';
const QUOT = '\x26quot;';
const APOS = '\x26#39;';

function esc(v) {
  return String(v ?? '')
    .replace(/&/g, AMP)
    .replace(/</g, LT)
    .replace(/>/g, GT)
    .replace(/"/g, QUOT)
    .replace(/'/g, APOS);
}

/* ── Highlight ── */
function hlField(raw, state) {
  if (!state.has) return esc(raw);
  const lo = raw.toLowerCase();
  const ranges = [];
  let p = 0;
  while ((p = lo.indexOf(state.nq, p)) !== -1) { ranges.push([p, p + state.nq.length]); p += state.nq.length || 1; }
  const pinHit = !ranges.length && state.qi && toPyi(raw).includes(state.qi);
  if (!ranges.length && !pinHit) return esc(raw);
  if (!ranges.length && pinHit) return esc(raw) + '<mark class="hl" style="font-size:10px;margin-left:4px;opacity:.7">拼</mark>';
  let out = '', cur = 0;
  for (const [s, e] of ranges) { out += esc(raw.slice(cur, s)) + '<mark class="hl">' + esc(raw.slice(s, e)) + '</mark>'; cur = e; }
  return out + esc(raw.slice(cur));
}

/* ── API ── */
async function api(path, body = null, method = 'GET') {
  if (body && method === 'GET') method = 'POST';
  const res = await fetch('/api/' + path, { method, body: body ? JSON.stringify(body) : null });
  const data = await res.json();
  if (data.error) throw new Error(data.error);
  return data;
}

/* ── Toast ── */
function notify(msg) {
  const t = document.getElementById('toast');
  t.textContent = msg; t.classList.add('show');
  setTimeout(() => t.classList.remove('show'), 2200);
}

/* ── Share URL ── */
function shareUrl(sk, ext) { return location.origin + '/s/' + sk + '.' + (ext || 'txt'); }
function directUrl(key, ext) { return location.origin + '/' + encodeURIComponent(key) + '.' + (ext || 'txt'); }

/* ── Clipboard ── */
async function copy(text) { try { await navigator.clipboard.writeText(text); } catch {} }

/* ── QR ── */
function showQR(url) {
  const c = document.getElementById('qrc');
  c.innerHTML = '';
  const img = document.createElement('img');
  img.src = 'https://quickchart.io/qr?text=' + encodeURIComponent(url) + '&size=200&margin=2';
  img.width = 200; img.height = 200; img.alt = 'QR';
  const urlDiv = document.createElement('div');
  urlDiv.className = 'qrurl'; urlDiv.textContent = url;
  c.appendChild(img); c.appendChild(urlDiv);
  openModal('qrModal');
}

/* ── Modal helpers ── */
function openModal(id) { document.getElementById(id).style.display = 'flex'; }
function closeModal(id) { document.getElementById(id).style.display = 'none'; }

function initModals() {
  document.querySelectorAll('.mclose').forEach(el => {
    el.addEventListener('click', () => closeModal(el.dataset.close));
  });
  ['sharesModal', 'qrModal', 'mvModal', 'dsModal', 'tagsModal', 'tagMgrModal', 'histModal'].forEach(id => {
    document.getElementById(id).addEventListener('click', e => { if (e.target === e.currentTarget) closeModal(id); });
  });
}

// ===== src/frontend/search.js =====
// TEXT2KV Pro v17.0 — Search module

import {
  docs, searchState, renderedList, virtShown, kbdIdx, kbdMode, pageSize,
  ls, toPyi, idx, setSearchState, setRenderedList, setVirtShown, setKbdIdx, setKbdMode,
} from './state.js';


const siEl = document.getElementById('si');
const scEl = document.getElementById('sc');
let searchTid = null;

function getSiEl() { return siEl; }
function getScEl() { return scEl; }

function buildState(q) {
  const nq = (q || '').trim().toLowerCase();
  return { q: (q || '').trim(), nq, qi: toPyi(nq), has: !!nq };
}

function applySearch(raw) {
  setSearchState(buildState(raw));
  syncUrl(searchState.q);
  setVirtShown(pageSize);
  setKbdIdx(-1);

  let base = docs;
  if (searchState.currentFolderFilter === 'none') base = docs.filter(d => !d.folderId);
  else if (searchState.currentFolderFilter) base = docs.filter(d => d.folderId === searchState.currentFolderFilter);

  // Support tag:xxx filter
  const tagFilter = searchState.nq.startsWith('tag:') ? searchState.nq.slice(4).trim() : '';
  const normalQ = tagFilter ? '' : searchState.nq;
  const normalQi = tagFilter ? '' : searchState.qi;

  if (!searchState.has) { setRenderedList(base); }
  else {
    setRenderedList(base.filter(d => {
      if (tagFilter) return (d.tags || []).some(t => t.toLowerCase().includes(tagFilter));
      const nm = d._kl.includes(normalQ) || d._sl.includes(normalQ) || d._tl.includes(normalQ);
      const pm = normalQi && (d._ki.includes(normalQi) || d._si.includes(normalQi));
      return nm || pm;
    }));
  }
  updateStatus();
  renderList();
}

function updateStatus() {
  const el = document.getElementById('searchStatus');
  scEl.classList.toggle('show', !!searchState.q);
  if (!searchState.q) el.textContent = docs.length ? '全部文档 · 共' + docs.length + '条' : '全部文档';
  else el.textContent = '「' + searchState.q + '」· 命中' + renderedList.length + '/' + docs.length;
}

function handleSearch(imm) {
  const q = siEl.value;
  if (searchTid) clearTimeout(searchTid);
  if (imm) { applySearch(q); return; }
  searchTid = setTimeout(() => applySearch(q), 180);
}

function initSearch() {
  siEl.addEventListener('input', () => handleSearch(false));
  siEl.addEventListener('focus', showRecent);
  siEl.addEventListener('blur', () => setTimeout(hideRecent, 150));
  siEl.addEventListener('keydown', handleSearchKey);
  scEl.addEventListener('click', () => { siEl.value = ''; handleSearch(true); siEl.focus(); });
}

function syncUrl(q) {
  const u = new URL(location.href);
  if (q) u.searchParams.set('q', q); else u.searchParams.delete('q');
  history.replaceState(null, '', u.toString());
}

/* ── Recent searches ── */
const RK = 't2kv_recent', RM = 8;
function loadRecent() { try { return JSON.parse(ls.get(RK) || '[]'); } catch { return []; } }
function saveRecent(q) {
  if (!q) return;
  let l = loadRecent().filter(x => x !== q); l.unshift(q); if (l.length > RM) l = l.slice(0, RM);
  ls.set(RK, JSON.stringify(l));
}
function delRecent(q) { ls.set(RK, JSON.stringify(loadRecent().filter(x => x !== q))); renderRecent(); }
function clearRecent() { ls.del(RK); renderRecent(); }

function renderRecent() {
  const dd = document.getElementById('rdrop');
  const list = loadRecent();
  if (!list.length) { dd.classList.remove('show'); return; }
  dd.innerHTML = '';
  const hd = document.createElement('div'); hd.className = 'rhead';
  const hs = document.createElement('span'); hs.textContent = '最近搜索';
  const hb = document.createElement('button'); hb.textContent = '清空';
  hb.addEventListener('mousedown', e => { e.preventDefault(); clearRecent(); });
  hd.appendChild(hs); hd.appendChild(hb); dd.appendChild(hd);

  list.forEach(q => {
    const row = document.createElement('div'); row.className = 'ritem';
    const ico = document.createElement('span'); ico.textContent = '🕐';
    const txt = document.createElement('span'); txt.className = 'rt'; txt.textContent = q;
    const del = document.createElement('button'); del.className = 'rd'; del.textContent = '×';
    del.addEventListener('mousedown', e => { e.preventDefault(); e.stopPropagation(); delRecent(q); });
    row.addEventListener('mousedown', e => { e.preventDefault(); siEl.value = q; saveRecent(q); applySearch(q); hideRecent(); });
    row.appendChild(ico); row.appendChild(txt); row.appendChild(del); dd.appendChild(row);
  });
  dd.classList.add('show');
}

function showRecent() { if (!siEl.value.trim()) renderRecent(); }
function hideRecent() {
  document.getElementById('rdrop').classList.remove('show');
  setKbdIdx(-1); setKbdMode('list');
}

function handleSearchKey(e) {
  const dd = document.getElementById('rdrop');
  const ddv = dd.classList.contains('show');
  if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
    e.preventDefault();
    if (ddv) {
      setKbdMode('recent');
      const items = dd.querySelectorAll('.ritem');
      if (!items.length) return;
      items.forEach(x => x.classList.remove('kf'));
      const newIdx = e.key === 'ArrowDown' ? Math.min(kbdIdx + 1, items.length - 1) : Math.max(kbdIdx - 1, 0);
      setKbdIdx(newIdx);
      items[newIdx].classList.add('kf'); items[newIdx].scrollIntoView({ block: 'nearest' });
    } else {
      setKbdMode('list');
      const items = document.getElementById('list').querySelectorAll('.item');
      if (!items.length) return;
      items.forEach(x => x.classList.remove('kf'));
      const newIdx = e.key === 'ArrowDown' ? Math.min(kbdIdx + 1, items.length - 1) : Math.max(kbdIdx - 1, 0);
      setKbdIdx(newIdx < 0 ? 0 : newIdx);
      items[newIdx < 0 ? 0 : newIdx].classList.add('kf'); items[newIdx < 0 ? 0 : newIdx].scrollIntoView({ block: 'nearest' });
    }
    return;
  }
  if (e.key === 'Enter') {
    e.preventDefault();
    if (kbdMode === 'recent' && ddv) {
      const items = dd.querySelectorAll('.ritem');
      if (items[kbdIdx]) items[kbdIdx].dispatchEvent(new MouseEvent('mousedown'));
    } else {
      const items = document.getElementById('list').querySelectorAll('.item');
      if (items[kbdIdx]) { const k = items[kbdIdx].dataset.key; if (k) openDoc(k); }
      else { const q = siEl.value.trim(); if (q) { saveRecent(q); renderRecent(); } }
    }
    return;
  }
  if (e.key === 'Escape') { siEl.value = ''; applySearch(''); if (ddv) hideRecent(); return; }
  setKbdIdx(-1); setKbdMode('list');
}

{ saveRecent, renderRecent, showRecent, hideRecent };

// ===== src/frontend/list.js =====
// TEXT2KV Pro v17.0 — List rendering module

import {
  docs, folders, current, searchState, renderedList, virtShown, pageSize,
  ls, patchDoc, removeDoc, setCurrent,
} from './state.js';



function renderList() {
  const listEl = document.getElementById('list');
  listEl.innerHTML = '';
  if (!docs.length) { listEl.innerHTML = '<div class="empty"><strong>还没有文档</strong>点击上方"新建文档"开始创建</div>'; return; }
  if (searchState.has || searchState.currentFolderFilter !== null) { renderFlat(listEl); }
  else { renderGrouped(listEl); }
}

function renderFlat(listEl) {
  if (!renderedList.length) {
    const sugs = docs.slice(0, 5).map(d => d.key.slice(0, 6)).filter(Boolean);
    const wrap = document.createElement('div'); wrap.className = 'empty';
    const strong = document.createElement('strong'); strong.textContent = '没有找到匹配文档';
    wrap.appendChild(strong);
    const span = document.createElement('span'); span.textContent = '试试更短关键词、标题片段或拼音首字母'; wrap.appendChild(span);
    if (sugs.length) {
      const sw = document.createElement('div'); sw.className = 'sug-wrap';
      sugs.forEach(s => {
        const b = document.createElement('span'); b.className = 'sug'; b.textContent = s;
        b.addEventListener('click', () => {
          const siEl = document.getElementById('si');
          siEl.value = s; applySearch(s);
        });
        sw.appendChild(b);
      });
      wrap.appendChild(sw);
    }
    listEl.appendChild(wrap);
    return;
  }
  const slice = renderedList.slice(0, virtShown);
  slice.forEach(d => listEl.appendChild(mkItem(d)));
  if (renderedList.length > virtShown) addSentinel(listEl);
}

function renderGrouped(listEl) {
  folders.forEach(folder => {
    const fdocs = renderedList.filter(d => d.folderId === folder.id);
    const openKey = 'folder_open_' + folder.id;
    const isOpen = ls.get(openKey) !== '0';

    const section = document.createElement('div'); section.className = 'folder-section';
    const hd = document.createElement('div'); hd.className = 'fhd';
    const tog = document.createElement('span'); tog.className = 'ftog' + (isOpen ? ' open' : ''); tog.textContent = '▶';
    const icon = document.createElement('span'); icon.textContent = '📁';
    const nm = document.createElement('span'); nm.className = 'fn'; nm.textContent = folder.name;
    const cnt = document.createElement('span'); cnt.className = 'fcnt'; cnt.textContent = '(' + fdocs.length + ')';
    const btns = document.createElement('span'); btns.className = 'fbtns';

    const renBtn = document.createElement('button'); renBtn.className = 'fbn'; renBtn.textContent = '✏️'; renBtn.title = '重命名';
    renBtn.addEventListener('click', e => {
      e.stopPropagation();
      const n = prompt('重命名文件夹：', folder.name);
      if (n && n.trim()) api('folder-rename', { id: folder.id, name: n.trim() }).then(() => {
        const f = folders.find(x => x.id === folder.id); if (f) f.name = n.trim();
        applySearch(searchState.q); notify('重命名成功');
      }).catch(() => notify('失败'));
    });
    const delBtn = document.createElement('button'); delBtn.className = 'fbn del'; delBtn.textContent = '🗑'; delBtn.title = '删除文件夹';
    delBtn.addEventListener('click', e => {
      e.stopPropagation();
      if (!confirm('删除文件夹"' + folder.name + '"？文档将归回未分组。')) return;
      api('folders', { id: folder.id }, 'DELETE').then(() => {
        const idx = folders.findIndex(x => x.id === folder.id);
        if (idx !== -1) folders.splice(idx, 1);
        docs.forEach(d => { if (d.folderId === folder.id) d.folderId = null; });
        applySearch(searchState.q); notify('文件夹已删除');
      }).catch(() => notify('删除失败'));
    });
    btns.appendChild(renBtn); btns.appendChild(delBtn);
    hd.appendChild(tog); hd.appendChild(icon); hd.appendChild(nm); hd.appendChild(cnt); hd.appendChild(btns);

    const docsEl = document.createElement('div'); docsEl.className = 'fdocs' + (isOpen ? ' open' : '');
    if (fdocs.length) fdocs.forEach(d => docsEl.appendChild(mkItem(d)));
    else { const empty = document.createElement('div'); empty.style.cssText = 'padding:8px 12px;font-size:12px;color:#aaa'; empty.textContent = '文件夹为空'; docsEl.appendChild(empty); }

    hd.addEventListener('click', () => {
      const open = tog.classList.toggle('open');
      docsEl.classList.toggle('open', open);
      ls.set(openKey, open ? '1' : '0');
    });

    section.appendChild(hd); section.appendChild(docsEl); listEl.appendChild(section);
  });

  // Ungrouped
  const ug = renderedList.filter(d => !d.folderId);
  if (ug.length) {
    if (folders.length) { const h = document.createElement('div'); h.className = 'ughead'; h.textContent = '未分组'; listEl.appendChild(h); }
    ug.slice(0, virtShown).forEach(d => listEl.appendChild(mkItem(d)));
    if (ug.length > virtShown) addSentinel(listEl);
  }
}

function mkItem(d) {
  const wrap = document.createElement('div');
  wrap.className = 'item' + (current === d.key ? ' active' : '');
  wrap.dataset.key = d.key;

  const info = document.createElement('div'); info.className = 'ii';
  const title = document.createElement('div'); title.className = 'it';
  title.innerHTML = hlField(d.key, searchState);
  const snip = document.createElement('div'); snip.className = 'is';
  snip.innerHTML = hlField(d.summary || '（无摘要）', searchState);
  const date = document.createElement('div'); date.className = 'id';
  date.textContent = new Date(d.ts).toLocaleString() + (d.pinned ? ' 📌' : '') + (d.folderId ? ' 📁' : '');

  if (d.tags && d.tags.length) {
    const tagRow = document.createElement('div'); tagRow.className = 'id'; tagRow.style.cssText = 'margin-top:4px;display:flex;gap:4px;flex-wrap:wrap';
    d.tags.forEach(t => {
      const tb = document.createElement('span'); tb.className = 'eb on'; tb.style.cssText = 'font-size:10px;padding:1px 6px;cursor:pointer';
      tb.textContent = t;
      tb.addEventListener('click', e => {
        e.stopPropagation();
        const siEl = document.getElementById('si');
        siEl.value = 'tag:' + t; applySearch('tag:' + t);
      });
      tagRow.appendChild(tb);
    });
    info.appendChild(tagRow);
  }

  info.appendChild(title); info.appendChild(snip); info.appendChild(date);

  const more = document.createElement('div');
  more.className = 'im'; more.textContent = '>>>';
  more.dataset.key = d.key;
  more.addEventListener('click', e => { e.stopPropagation(); showDocMenu(e, d.key); });

  wrap.addEventListener('click', () => openDoc(d.key));
  wrap.appendChild(info); wrap.appendChild(more);
  return wrap;
}

function addSentinel(listEl) {
  const s = document.createElement('div'); s.style.cssText = 'height:1px;margin:0'; listEl.appendChild(s);
  const obs = new IntersectionObserver(entries => {
    if (entries[0].isIntersecting) { obs.disconnect(); virtShown += pageSize; renderList(); }
  }, { root: listEl, rootMargin: '120px' });
  obs.observe(s);
}

// openDoc is imported from doc-actions but we need it here for click handlers
// We'll use a deferred import to avoid circular dependency
let _openDoc = null;
function setOpenDocFn(fn) { _openDoc = fn; }
function openDoc(key) { if (_openDoc) _openDoc(key); }

// ===== src/frontend/doc-actions.js =====
// TEXT2KV Pro v17.0 — Document actions (open, save, new, menu, rename, delete, etc.)

import {
  docs, folders, current, previewMode, isDirty, isLoading, defaultExt,
  openMode, namingMode, autosaveMs, autosaveTid, menuTarget,
  ls, patchDoc, removeDoc, idx,
  setCurrent, setIsDirty, setIsLoading, setAutosaveTid, setPreviewMode,
} from './state.js';







async function openDoc(key, forceEdit = false) {
  setCurrent(key);
  setIsDirty(false);
  document.getElementById('aside').classList.remove('open');
  document.getElementById('welcome').style.display = 'none';
  document.getElementById('ew').style.display = 'flex';
  document.getElementById('controls').style.display = 'flex';
  updateDirtyTitle();
  const editor = document.getElementById('editor');
  const shell = document.getElementById('editorShell');
  const pv = document.getElementById('preview');
  const pvBtn = document.getElementById('pvBtn');

  if (!forceEdit && openMode === 'preview') {
    setPreviewMode(true); shell.style.display = 'none'; pv.style.display = 'block'; pvBtn.textContent = '✏️ 编辑';
  } else {
    setPreviewMode(false); pv.style.display = 'none'; shell.style.display = 'flex'; pvBtn.textContent = '🔗 预览链接';
  }
  editor.value = '正在加载...';
  setIsLoading(true);
  clearTimeout(autosaveTid);
  try {
    const res = await fetch('/' + encodeURIComponent(key));
    editor.value = await res.text();
    updateLineNumbers();
    setIsLoading(false);
    setIsDirty(false); updateDirtyTitle();
    if (previewMode) refreshPreview(); else applySearch(searchState.q);
  } catch { setIsLoading(false); notify('读取失败'); }
  document.querySelectorAll('#list .item').forEach(el => el.classList.toggle('active', el.dataset.key === key));
}

// Need searchState for applySearch call in openDoc

async function saveDoc(silent = false) {
  if (!current || isLoading) return;
  const btn = document.getElementById('btnSave');
  if (!silent) { btn.disabled = true; btn.textContent = '...'; }
  try {
    const res = await api('save', { key: current, value: document.getElementById('editor').value });
    if (!silent) notify('已保存');
    setIsDirty(false); updateDirtyTitle();
    const newSum = document.getElementById('editor').value.replace(/\s+/g, ' ').trim().slice(0, 120);
    patchDoc({ key: current, ts: res.timestamp || Date.now(), summary: newSum });
    applySearch(searchState.q);
    if (previewMode) refreshPreview();
  } catch { if (!silent) notify('保存失败'); }
  finally { if (!silent) { btn.disabled = false; btn.textContent = '保存'; } }
}

async function newDoc() {
  let name;
  if (namingMode === 'prompt') {
    name = prompt('请输入新文档名称：', '');
    if (name === null) return;
    name = name.trim();
    if (!name) { notify('名称不能为空'); return; }
    if (docs.find(d => d.key === name)) { notify('文档名已存在'); return; }
  } else {
    const ch = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789';
    name = ''; for (let i = 0; i < 4; i++) name += ch[Math.floor(Math.random() * ch.length)];
  }
  const res = await api('save', { key: name, value: '' });
  patchDoc({ key: name, ts: res.timestamp || Date.now(), summary: '', pinned: false, folderId: null, tags: [] });
  applySearch(searchState.q);
  openDoc(name, true);
}

/* ── Doc Menu ── */
function showDocMenu(e, key) {
  menuTarget = key;
  const menu = document.getElementById('docMenu');
  menu.style.display = 'block';
  menu.style.left = '0px';
  menu.style.top = '0px';
  menu.scrollTop = 0;
  const gap = 10;
  const rect = menu.getBoundingClientRect();
  let x = e.clientX - 155, y = e.clientY + gap;
  const maxX = window.innerWidth - rect.width - gap;
  const maxY = window.innerHeight - rect.height - gap;
  if (x < gap) x = gap;
  if (x > maxX) x = Math.max(gap, maxX);
  if (y > maxY) y = Math.max(gap, maxY);
  menu.style.left = x + 'px'; menu.style.top = y + 'px';
  document.getElementById('shareMenu').style.display = 'none';
}

async function doDocAction(action, key) {
  if (action === 'view') { window.open('/' + encodeURIComponent(key), '_blank'); return; }
  if (action === 'viewShare') { await showDocShare(key); return; }

  if (action === 'copy') {
    const res = await api('share', { key, days: 0, forceNew: false });
    const url = shareUrl(res.shareKey);
    await copy(url);
    notify(res.existed ? '已有分享链接，已复制' : '永久分享链接已复制');
    return;
  }

  if (action === 'shareCustom') {
    const d = prompt('有效期(天, 0=永久)：', '0');
    if (d === null) return;
    const days = parseInt(d, 10) || 0;
    const res = await api('share', { key, days, forceNew: true });
    const url = shareUrl(res.shareKey);
    await copy(url);
    notify('分享链接已复制');
    return;
  }

  if (action === 'pin') {
    const res = await api('pin', { key });
    notify(res.pinned ? '已置顶' : '已取消置顶');
    patchDoc({ key, pinned: res.pinned }); applySearch(searchState.q);
    return;
  }

  if (action === 'moveToFolder') {
    if (!folders.length) { notify('请先新建文件夹'); return; }
    const mvList = document.getElementById('mvList'); mvList.innerHTML = '';
    const doc = docs.find(d => d.key === key);
    folders.forEach(f => {
      const row = document.createElement('div'); row.className = 'fp-item';
      const ic = document.createElement('span'); ic.textContent = '📁';
      const nm = document.createElement('span'); nm.textContent = f.name + (doc && doc.folderId === f.id ? ' ✓' : '');
      if (doc && doc.folderId === f.id) { nm.style.color = 'var(--p)'; nm.style.fontWeight = '700'; }
      row.appendChild(ic); row.appendChild(nm);
      row.addEventListener('click', () => { closeModal('mvModal'); moveDocToFolder(key, f.id, f.name); });
      mvList.appendChild(row);
    });
    openModal('mvModal');
    return;
  }

  if (action === 'removeFromFolder') {
    const doc = docs.find(d => d.key === key);
    if (!doc || !doc.folderId) { notify('该文档不在任何文件夹中'); return; }
    await api('folder-move', { docKey: key, folderId: null });
    patchDoc({ key, folderId: null }); applySearch(searchState.q); notify('已移出文件夹');
    return;
  }

  if (action === 'editTags') {
    const doc = docs.find(d => d.key === key);
    openTagsModal(key, doc?.tags || []);
    return;
  }

  if (action === 'rename') {
    const n = prompt('请输入新名称：', key);
    if (!n || n === key) return;
    try {
      await api('rename', { oldKey: key, newKey: n });
      const old = docs.find(d => d.key === key);
      removeDoc(key);
      patchDoc({ key: n, ts: Date.now(), summary: old?.summary || '', pinned: old?.pinned || false, folderId: old?.folderId || null, tags: old?.tags || [] });
      if (current === key) { setCurrent(n); document.getElementById('curTitle').textContent = n; }
      applySearch(searchState.q); notify('重命名成功');
    } catch (ex) { notify('名称冲突或失败'); }
    return;
  }

  if (action === 'download') {
    const a = document.createElement('a');
    a.href = directUrl(key); a.download = key + '.' + (defaultExt || 'txt'); a.click();
    return;
  }

  if (action === 'history') {
    await showHistoryModal(key);
    return;
  }

  if (action === 'delete') {
    if (!confirm('⚠️ 确认彻底删除文档：\n\n【 ' + key + ' 】\n\n该操作不可恢复。')) return;
    await api('delete', { key });
    if (current === key) {
      setCurrent(null);
      document.getElementById('welcome').style.display = 'flex';
      document.getElementById('ew').style.display = 'none';
      document.getElementById('controls').style.display = 'none';
      document.getElementById('curTitle').textContent = 'TEXT2KV';
    }
    removeDoc(key); applySearch(searchState.q); notify('已删除');
  }
}

async function moveDocToFolder(key, fid, fname) {
  await api('folder-move', { docKey: key, folderId: fid });
  patchDoc({ key, folderId: fid }); applySearch(searchState.q); notify('已移入"' + fname + '"');
}

function initDocActions() {
  // Doc menu click handler
  document.getElementById('docMenu').addEventListener('click', async e => {
    const mi = e.target.closest('.mi'); if (!mi) return;
    const action = mi.dataset.action; if (!action) return;
    document.getElementById('docMenu').style.display = 'none';
    const key = menuTarget || current; if (!key) return;
    await doDocAction(action, key);
  });

  // Save button
  document.getElementById('btnSave').addEventListener('click', () => saveDoc());
  document.getElementById('btnRename').addEventListener('click', () => doDocAction('rename', current));

  // New doc button
  document.getElementById('btnNew').addEventListener('click', newDoc);

  // New folder button
  document.getElementById('btnNewFolder').addEventListener('click', async () => {
    const name = prompt('请输入文件夹名称：', '');
    if (!name?.trim()) return;
    try {
      const res = await api('folders', { name: name.trim() }, 'POST');
      folders.push({ id: res.id, name: res.name, createdAt: Date.now() });
      applySearch(searchState.q); notify('文件夹"' + res.name + '"已创建');
    } catch (e) { notify('创建失败：' + e.message); }
  });

  // Editor input handler
  document.getElementById('editor').addEventListener('input', () => {
    updateLineNumbers();
    if (current && !isDirty && !isLoading) { setIsDirty(true); updateDirtyTitle(); }
    if (!autosaveMs || !current || isLoading) return;
    clearTimeout(autosaveTid);
    setAutosaveTid(setTimeout(() => saveDoc(true), autosaveMs));
  });

  // Editor scroll sync
  document.getElementById('editor').addEventListener('scroll', () => {
    const ed = document.getElementById('editor'), ln = document.getElementById('lineNums');
    if (ln) ln.scrollTop = ed.scrollTop;
  });

  // Beforeunload
  window.addEventListener('beforeunload', e => { if (isDirty) { e.preventDefault(); e.returnValue = ''; } });

  // Global click to close menus
  window.addEventListener('click', () => {
    document.getElementById('docMenu').style.display = 'none';
    document.getElementById('shareMenu').style.display = 'none';
  });
}

{ saveDoc, newDoc, openDoc };

// ===== src/frontend/editor.js =====
// TEXT2KV Pro v17.0 — Editor module (line numbers, preview, font, dirty title)

import {
  current, isDirty, previewMode, fontSize, showLineNums,
  setCurrent, setIsDirty, setPreviewMode, setFontSize, setShowLineNums,
} from './state.js';

function updateDirtyTitle() {
  const title = document.getElementById('curTitle');
  if (!current) { title.textContent = 'TEXT2KV'; return; }
  title.textContent = isDirty ? '* ' + current : current;
}

function updateLineNumbers() {
  const ed = document.getElementById('editor');
  const ln = document.getElementById('lineNums');
  if (!ed || !ln) return;
  const count = Math.max(1, ed.value.split('\n').length);
  let out = '';
  for (let i = 1; i <= count; i++) out += i + (i < count ? '\n' : '');
  ln.textContent = out;
  ln.scrollTop = ed.scrollTop;
}

function applyLineNumbers() {
  const shell = document.getElementById('editorShell');
  if (shell) shell.classList.toggle('no-ln', !showLineNums);
  updateLineNumbers();
}

function applyFont() {
  const ed = document.getElementById('editor');
  const pv = document.getElementById('preview');
  const ln = document.getElementById('lineNums');
  if (ed) ed.style.fontSize = fontSize + 'px';
  if (pv) pv.style.fontSize = fontSize + 'px';
  if (ln) ln.style.fontSize = fontSize + 'px';
  updateLineNumbers();
}

function refreshPreview() {
  const pv = document.getElementById('preview');
  const text = document.getElementById('editor').value;
  if (typeof linkifyHtml === 'function') pv.innerHTML = linkifyHtml(text, { target: '_blank', rel: 'noopener noreferrer', defaultProtocol: 'https' });
  else pv.textContent = text;
}

function initEditor() {
  applyLineNumbers();

  // Preview toggle
  document.getElementById('pvBtn').addEventListener('click', () => {
    setPreviewMode(!previewMode);
    const ed = document.getElementById('editor'), shell = document.getElementById('editorShell'),
          pv = document.getElementById('preview'), btn = document.getElementById('pvBtn');
    if (previewMode) { refreshPreview(); shell.style.display = 'none'; pv.style.display = 'block'; btn.textContent = '✏️ 编辑'; }
    else { pv.style.display = 'none'; shell.style.display = 'flex'; btn.textContent = '🔗 预览链接'; ed.focus(); }
  });
}

// ===== src/frontend/settings.js =====
// TEXT2KV Pro v17.0 — Settings panel module

import {
  docs, ls, EXTS, defaultExt, openMode, namingMode, pageSize, autosaveMs,
  fontSize, showLineNums, historyDays, historyMaxVersions, historySettingsLoaded,
  setDefaultExt, setOpenMode, setNamingMode, setPageSize, setAutosaveMs,
  setFontSize, setShowLineNums, setHistoryDays, setHistoryMaxVersions, setHistorySettingsLoaded,
} from './state.js';


function buildSettingsPanel() {
  const p = document.getElementById('sPanel');
  p.innerHTML = '';

  function row(label, ctrl) {
    const d = document.createElement('div'); d.className = 'sp-row';
    const l = document.createElement('span'); l.className = 'sp-label'; l.textContent = label;
    d.appendChild(l); d.appendChild(ctrl); p.appendChild(d);
  }
  function heading(title) {
    const h = document.createElement('div'); h.className = 'sp-h'; h.textContent = title; p.appendChild(h);
  }
  function seg(opts, current, onChange) {
    const w = document.createElement('div'); w.className = 'sp-seg';
    opts.forEach(([val, label]) => {
      const b = document.createElement('button');
      b.textContent = label;
      if (val === current) { b.style.background = 'var(--p)'; b.style.color = '#fff'; }
      b.addEventListener('click', () => { onChange(val); buildSettingsPanel(); });
      w.appendChild(b);
    });
    return w;
  }
  function numInput(val, onConfirm, min, max) {
    const wrap = document.createElement('div'); wrap.style.cssText = 'display:flex;align-items:center;gap:6px;flex-shrink:0';
    const inp = document.createElement('input'); inp.type = 'number'; inp.className = 'sp-num'; inp.value = val;
    if (min !== undefined) inp.min = String(min); if (max !== undefined) inp.max = String(max);
    const btn = document.createElement('button'); btn.className = 'sp-con'; btn.textContent = '确认';
    btn.addEventListener('click', () => onConfirm(inp.value));
    inp.addEventListener('keydown', e => { if (e.key === 'Enter') btn.click(); });
    wrap.appendChild(inp); wrap.appendChild(btn);
    return wrap;
  }

  heading('基础设置');
  row('打开文档默认模式', seg([['edit', '✏️ 编辑'], ['preview', '🔗 预览']], openMode, v => { setOpenMode(v); ls.set('t2kv_om', v); }));
  row('新建文档命名', seg([['auto', '🎲 自动'], ['prompt', '✏️ 手动']], namingMode, v => { setNamingMode(v); ls.set('t2kv_nm', v); }));
  row('列表分页条数', numInput(pageSize, v => { const n = parseInt(v, 10); if (n >= 5) { setPageSize(n); ls.set('t2kv_ps', n); notify('分页大小：' + n); } }, 5, 1000));
  row('自动保存(秒,0=关)', numInput(autosaveMs > 0 ? autosaveMs / 1000 : 0, v => { const s = parseFloat(v); if (s >= 0) { setAutosaveMs(s === 0 ? 0 : Math.max(500, Math.round(s * 1000))); ls.set('t2kv_as', autosaveMs); notify(autosaveMs ? '自动保存:' + s + '秒' : '自动保存已关闭'); } }, 0, 3600));

  heading('编辑器显示');
  const fsWrap = document.createElement('div'); fsWrap.style.cssText = 'display:flex;align-items:center;gap:4px';
  const fsDec = document.createElement('button'); fsDec.className = 'sp-seg'; fsDec.style.cssText = 'border-radius:6px;padding:4px 8px;border:1px solid var(--bd);cursor:pointer'; fsDec.textContent = 'A−';
  const fsLbl = document.createElement('span'); fsLbl.style.cssText = 'min-width:36px;text-align:center;font-size:12px;color:#555'; fsLbl.textContent = fontSize + 'px';
  const fsInc = document.createElement('button'); fsInc.className = 'sp-seg'; fsInc.style.cssText = 'border-radius:6px;padding:4px 8px;border:1px solid var(--bd);cursor:pointer'; fsInc.textContent = 'A+';
  const fsRst = document.createElement('button'); fsRst.style.cssText = 'padding:4px 8px;font-size:11px;border:1px solid var(--bd);border-radius:6px;background:#f5f5f5;cursor:pointer;color:#888'; fsRst.textContent = '重置';
  fsDec.addEventListener('click', () => { setFontSize(Math.max(10, fontSize - 1)); applyFont(); ls.set('t2kv_fs', fontSize); buildSettingsPanel(); });
  fsInc.addEventListener('click', () => { setFontSize(Math.min(28, fontSize + 1)); applyFont(); ls.set('t2kv_fs', fontSize); buildSettingsPanel(); });
  fsRst.addEventListener('click', () => { setFontSize(14); applyFont(); ls.set('t2kv_fs', fontSize); buildSettingsPanel(); });
  fsWrap.appendChild(fsDec); fsWrap.appendChild(fsLbl); fsWrap.appendChild(fsInc); fsWrap.appendChild(fsRst);
  row('编辑器字体大小', fsWrap);
  row('显示编辑器行号', seg([['1', '显示'], ['0', '隐藏']], showLineNums ? '1' : '0', v => { setShowLineNums(v === '1'); ls.set('t2kv_ln', v); applyLineNumbers(); }));

  heading('历史版本设置');
  row('保存天数', numInput(historyDays, async v => { const n = parseInt(v, 10); if (n >= 1) { setHistoryDays(n); await saveHistorySettings(); } }, 1, 3650));
  row('版本数量', numInput(historyMaxVersions, async v => { const n = parseInt(v, 10); if (n >= 1) { setHistoryMaxVersions(n); await saveHistorySettings(); } }, 1, 100));

  heading('默认文件扩展名');
  const extRow = document.createElement('div'); extRow.className = 'ext-row';
  EXTS.forEach(e => {
    const b = document.createElement('button');
    b.className = 'eb' + (defaultExt === e ? ' on' : '');
    b.textContent = e;
    b.addEventListener('click', () => { setDefaultExt(e); ls.set('t2kv_ext', e); notify('.' + e); buildSettingsPanel(); });
    extRow.appendChild(b);
  });
  p.appendChild(extRow);

  heading('标签管理');
  const tagMgrBtn = document.createElement('button'); tagMgrBtn.className = 'btn bs'; tagMgrBtn.style.cssText = 'width:100%;justify-content:flex-start;font-size:13px;margin-bottom:6px'; tagMgrBtn.textContent = '🏷 打开标签管理';
  tagMgrBtn.addEventListener('click', () => { p.style.display = 'none'; openTagManager(); });
  p.appendChild(tagMgrBtn);

  heading('数据管理');
  const dlBtn = document.createElement('button'); dlBtn.className = 'btn bs'; dlBtn.style.cssText = 'width:100%;justify-content:flex-start;font-size:13px;margin-bottom:6px'; dlBtn.textContent = '⬇️ 下载全部文档（JSON）';
  dlBtn.addEventListener('click', downloadAll);
  const ulLabel = document.createElement('label'); ulLabel.className = 'btn bs'; ulLabel.style.cssText = 'width:100%;justify-content:flex-start;font-size:13px;cursor:pointer;box-sizing:border-box'; ulLabel.textContent = '⬆️ 上传文档（JSON 追加）';
  const ulInput = document.createElement('input'); ulInput.type = 'file'; ulInput.accept = '.json,application/json'; ulInput.style.display = 'none';
  ulInput.addEventListener('change', uploadAll);
  ulLabel.appendChild(ulInput);
  p.appendChild(dlBtn); p.appendChild(ulLabel);
}

async function loadHistorySettings() {
  try {
    const s = await api('history-settings', null, 'GET');
    setHistoryDays(parseInt(s.historyDays, 10) || 30);
    setHistoryMaxVersions(parseInt(s.historyMaxVersions, 10) || 3);
    setHistorySettingsLoaded(true);
  } catch (e) { setHistorySettingsLoaded(false); }
}

async function saveHistorySettings() {
  try {
    const s = await api('history-settings', { historyDays, historyMaxVersions }, 'POST');
    setHistoryDays(parseInt(s.historyDays, 10) || historyDays);
    setHistoryMaxVersions(parseInt(s.historyMaxVersions, 10) || historyMaxVersions);
    setHistorySettingsLoaded(true);
    notify('历史版本设置已保存');
    buildSettingsPanel();
  } catch (e) { notify('历史版本设置保存失败'); }
}

async function downloadAll() {
  const result = {};
  for (const d of docs) {
    try { const r = await fetch('/' + encodeURIComponent(d.key)); result[d.key] = await r.text(); } catch { result[d.key] = ''; }
  }
  const blob = new Blob([JSON.stringify(result, null, 2)], { type: 'application/json' });
  const a = document.createElement('a'); a.href = URL.createObjectURL(blob);
  a.download = 'text2kv_' + new Date().toISOString().slice(0, 10) + '.json'; a.click();
  notify('已下载' + Object.keys(result).length + '篇文档');
}

async function uploadAll(e) {
  const file = e.target.files?.[0]; if (!file) return;
  let data; try { data = JSON.parse(await file.text()); } catch { notify('JSON格式错误'); e.target.value = ''; return; }
  if (typeof data !== 'object' || Array.isArray(data)) { notify('格式不正确'); e.target.value = ''; return; }
  const keys = Object.keys(data); if (!keys.length) { notify('文件中没有文档'); e.target.value = ''; return; }
  let ok = 0, fail = 0;
  for (const key of keys) {
    try {
      const res = await api('save', { key, value: String(data[key] ?? '') });
      const { patchDoc } = await import('./state.js');
      patchDoc({ key, ts: res.timestamp || Date.now(), summary: String(data[key] || '').replace(/\s+/g, ' ').trim().slice(0, 120), tags: [] });
      ok++;
    } catch { fail++; }
  }
  const { applySearch } = await import('./search.js');
  const { searchState } = await import('./state.js');
  applySearch(searchState.q);
  notify('上传：' + ok + '成功' + (fail ? ',' + fail + '失败' : ''));
  e.target.value = '';
}

// Tag manager import (lazy to avoid circular deps)
async function openTagManager() {
  const { openTagManager: _open } = await import('./tags.js');
  _open();
}

function initSettings() {
  document.getElementById('btnSettings').addEventListener('click', e => {
    e.stopPropagation();
    const p = document.getElementById('sPanel');
    const open = p.style.display !== 'none';
    p.style.display = open ? 'none' : 'block';
    if (!open) { buildSettingsPanel(); if (!historySettingsLoaded) loadHistorySettings().then(buildSettingsPanel); }
  });
  document.addEventListener('click', e => {
    const p = document.getElementById('sPanel');
    if (p.style.display !== 'none' && !p.contains(e.target) && e.target !== document.getElementById('btnSettings'))
      p.style.display = 'none';
  });
}

// ===== src/frontend/tags.js =====
// TEXT2KV Pro v17.0 — Tags management module





let tagsKey = null;
let tagsPending = [];

function openTagsModal(key, currentTags) {
  tagsKey = key;
  tagsPending = [...currentTags];

  const allTags = [...new Set(docs.flatMap(d => d.tags || []))].filter(t => !tagsPending.includes(t));

  const existingEl = document.getElementById('tagsExisting');
  existingEl.innerHTML = '';
  if (allTags.length) {
    const lbl = document.createElement('span'); lbl.style.cssText = 'font-size:11px;color:#aaa;width:100%;margin-bottom:2px'; lbl.textContent = '已有标签（点击添加）：';
    existingEl.appendChild(lbl);
    allTags.forEach(t => {
      const b = document.createElement('span'); b.className = 'eb'; b.style.cssText = 'font-size:12px;padding:2px 8px;cursor:pointer';
      b.textContent = t;
      b.addEventListener('click', () => { if (!tagsPending.includes(t)) { tagsPending.push(t); renderTagsCurrent(); } });
      existingEl.appendChild(b);
    });
  }
  existingEl.style.display = allTags.length ? 'flex' : 'none';

  document.getElementById('tagsInput').value = '';
  renderTagsCurrent();
  openModal('tagsModal');
  document.getElementById('tagsInput').focus();
}

function renderTagsCurrent() {
  const el = document.getElementById('tagsCurrent');
  el.innerHTML = '';
  if (!tagsPending.length) {
    const ph = document.createElement('span'); ph.style.cssText = 'font-size:12px;color:#aaa'; ph.textContent = '（无标签）';
    el.appendChild(ph); return;
  }
  tagsPending.forEach(t => {
    const chip = document.createElement('span'); chip.className = 'eb on'; chip.style.cssText = 'font-size:12px;padding:2px 8px;cursor:pointer;display:inline-flex;align-items:center;gap:4px';
    const txt = document.createElement('span'); txt.textContent = t;
    const del = document.createElement('span'); del.textContent = '×'; del.style.cssText = 'font-size:14px;line-height:1;opacity:.7';
    del.addEventListener('click', () => { tagsPending = tagsPending.filter(x => x !== t); renderTagsCurrent(); });
    chip.appendChild(txt); chip.appendChild(del); el.appendChild(chip);
  });
}

function tagsAddFromInput() {
  const inp = document.getElementById('tagsInput');
  const val = inp.value.trim();
  if (!val) return;
  val.split(',').map(s => s.trim()).filter(Boolean).forEach(t => { if (!tagsPending.includes(t)) tagsPending.push(t); });
  inp.value = '';
  renderTagsCurrent();
}

function initTags() {
  document.getElementById('tagsInput').addEventListener('keydown', e => { if (e.key === 'Enter') { e.preventDefault(); tagsAddFromInput(); } });
  document.getElementById('tagsAddBtn').addEventListener('click', tagsAddFromInput);
  document.getElementById('tagsCancelBtn').addEventListener('click', () => closeModal('tagsModal'));
  document.getElementById('tagsSaveBtn').addEventListener('click', async () => {
    if (!tagsKey) return;
    closeModal('tagsModal');
    try {
      await api('save-tags', { key: tagsKey, tags: tagsPending });
      patchDoc({ key: tagsKey, tags: [...tagsPending] });
      applySearch(searchState.q);
      notify('标签已更新');
    } catch (e) { notify('标签保存失败'); }
  });
}

/* ── Tag Manager ── */
function collectTagStats() {
  const map = new Map();
  docs.forEach(d => {
    const seen = new Set(d.tags || []);
    seen.forEach(t => {
      if (!map.has(t)) map.set(t, []);
      map.get(t).push(d);
    });
  });
  return Array.from(map.entries()).map(([tag, items]) => ({ tag, items, count: items.length })).sort((a, b) => b.count - a.count || a.tag.localeCompare(b.tag, 'zh-CN'));
}

function openTagManager() {
  renderTagManager();
  openModal('tagMgrModal');
}

function renderTagManager() {
  const body = document.getElementById('tagMgrBody');
  const info = document.getElementById('tagMgrInfo');
  const stats = collectTagStats();
  body.innerHTML = '';
  info.textContent = stats.length ? '共 ' + stats.length + ' 个标签 · ' + stats.reduce((n, x) => n + x.count, 0) + ' 次引用' : '暂无标签';
  if (!stats.length) {
    const empty = document.createElement('div'); empty.style.cssText = 'padding:40px;text-align:center;color:#999;font-size:13px'; empty.textContent = '暂无标签，可在文档菜单中添加标签';
    body.appendChild(empty); return;
  }

  stats.forEach(st => {
    const row = document.createElement('div'); row.className = 'tm-row';
    const tag = document.createElement('div'); tag.className = 'tm-tag'; tag.textContent = st.tag; tag.title = st.tag;
    const count = document.createElement('div'); count.className = 'tm-count'; count.textContent = st.count + ' 篇文档';
    const acts = document.createElement('div'); acts.className = 'tm-actions';

    const filterBtn = document.createElement('button'); filterBtn.className = 'tm-btn'; filterBtn.textContent = '筛选文档';
    filterBtn.addEventListener('click', () => {
      closeModal('tagMgrModal');
      const siEl = document.getElementById('si');
      siEl.value = 'tag:' + st.tag;
      applySearch('tag:' + st.tag);
      notify('已筛选标签：' + st.tag);
    });

    const renameBtn = document.createElement('button'); renameBtn.className = 'tm-btn'; renameBtn.textContent = '批量重命名';
    renameBtn.addEventListener('click', async () => {
      const nt = prompt('将标签 [' + st.tag + '] 重命名为：', st.tag);
      if (!nt || nt.trim() === st.tag) return;
      const newTag = nt.trim();
      if (collectTagStats().some(x => x.tag === newTag) && !confirm('标签 [' + newTag + '] 已存在，继续会合并标签引用，是否继续？')) return;
      await batchUpdateTag(st.tag, newTag);
      notify('已重命名标签');
      renderTagManager();
    });

    const delBtn = document.createElement('button'); delBtn.className = 'tm-btn del'; delBtn.textContent = '批量删除';
    delBtn.addEventListener('click', async () => {
      if (!confirm('确认从 ' + st.count + ' 篇文档中删除标签 [' + st.tag + ']？')) return;
      await batchUpdateTag(st.tag, null);
      notify('已删除标签');
      renderTagManager();
    });

    acts.appendChild(filterBtn); acts.appendChild(renameBtn); acts.appendChild(delBtn);
    row.appendChild(tag); row.appendChild(count); row.appendChild(acts); body.appendChild(row);
  });
}

async function batchUpdateTag(oldTag, newTag) {
  const targets = docs.filter(d => (d.tags || []).includes(oldTag));
  for (const d of targets) {
    let tags = (d.tags || []).filter(t => t !== oldTag);
    if (newTag && !tags.includes(newTag)) tags.push(newTag);
    await api('save-tags', { key: d.key, tags });
    patchDoc({ key: d.key, tags });
  }
  applySearch(searchState.q);
}

function initTagManager() {
  document.getElementById('tagMgrRefresh').addEventListener('click', renderTagManager);
}

// ===== src/frontend/shares-ui.js =====
// TEXT2KV Pro v17.0 — Shares UI module

import {
  currentShareKey, currentShareOriginalKey, sharesCache, sharesPage, sharesPageSize,
  setCurrentShareKey, setCurrentShareOriginalKey, setSharesCache, setSharesPage, setSharesPageSize,
  ls,
} from './state.js';

async function showDocShare(key) {
  document.getElementById('dsTitle').textContent = '📎 ' + key + ' 的分享';
  const body = document.getElementById('dsBody');
  body.innerHTML = '<div style="padding:30px;text-align:center;color:#aaa">加载中...</div>';
  openModal('dsModal');

  let shares;
  try {
    const res = await fetch('/api/doc-share?key=' + encodeURIComponent(key));
    shares = await res.json();
  } catch { body.innerHTML = '<div style="padding:20px;color:red">获取失败</div>'; return; }

  if (!shares.length) {
    body.innerHTML = '';
    const tip = document.createElement('div'); tip.style.cssText = 'padding:40px;text-align:center;color:#999;font-size:13px';
    tip.innerHTML = '📭 该文档暂无分享链接<br>';
    const crBtn = document.createElement('button'); crBtn.className = 'sc-btn'; crBtn.style.marginTop = '16px'; crBtn.textContent = '立即创建分享链接';
    crBtn.addEventListener('click', async () => {
      await api('share', { key, days: 0, forceNew: false });
      await showDocShare(key); notify('分享链接已创建');
    });
    tip.appendChild(crBtn); body.appendChild(tip);
    return;
  }

  body.innerHTML = '';
  shares.forEach(s => {
    const url = shareUrl(s.shareKey);
    const card = document.createElement('div'); card.className = 'sc-card';

    const linkRow = document.createElement('div');
    const link = document.createElement('a'); link.href = url; link.target = '_blank'; link.className = 'sc-url'; link.textContent = url;
    linkRow.appendChild(link);

    const meta = document.createElement('div'); meta.className = 'sc-meta'; meta.textContent = '过期时间：' + s.expiration;

    const acts = document.createElement('div'); acts.className = 'sc-acts';

    const openShareBtn = document.createElement('button'); openShareBtn.className = 'sc-btn'; openShareBtn.textContent = '🔗 打开分享';
    openShareBtn.addEventListener('click', () => window.open(url, '_blank'));

    const openDocBtn = document.createElement('button'); openDocBtn.className = 'sc-btn'; openDocBtn.textContent = '📄 打开原文';
    openDocBtn.addEventListener('click', () => { closeModal('dsModal'); openDoc(key); });

    const cpBtn = document.createElement('button'); cpBtn.className = 'sc-btn'; cpBtn.textContent = '📋 复制分享链接';
    cpBtn.addEventListener('click', async () => { await copy(url); notify('分享链接已复制'); });

    const cpDocBtn = document.createElement('button'); cpDocBtn.className = 'sc-btn'; cpDocBtn.textContent = '📄 复制原文直链';
    cpDocBtn.addEventListener('click', async () => { await copy(directUrl(key)); notify('原文直链已复制'); });

    const qrBtn = document.createElement('button'); qrBtn.className = 'sc-btn'; qrBtn.textContent = '📱 二维码';
    qrBtn.addEventListener('click', () => showQR(url));

    const dlBtn = document.createElement('button'); dlBtn.className = 'sc-btn del'; dlBtn.textContent = '🗑 注销分享';
    dlBtn.addEventListener('click', async () => {
      if (!confirm('确认注销此分享链接？')) return;
      await api('shares', { shareKey: s.shareKey }, 'DELETE');
      await showDocShare(key); notify('已注销');
    });

    acts.appendChild(openShareBtn); acts.appendChild(openDocBtn); acts.appendChild(cpBtn); acts.appendChild(cpDocBtn); acts.appendChild(qrBtn); acts.appendChild(dlBtn);
    card.appendChild(linkRow); card.appendChild(meta); card.appendChild(acts);
    body.appendChild(card);
  });
}

/* ── Shares Manager (global list) ── */
async function loadSharesList(keepPage = false) {
  const listEl = document.getElementById('sharesList');
  const pagerEl = document.getElementById('sharesPager');
  listEl.innerHTML = '<div style="padding:40px;text-align:center">加载中...</div>';
  pagerEl.innerHTML = '';
  try { setSharesCache(await api('shares')); } catch { listEl.innerHTML = '<div style="padding:20px;color:red">获取失败</div>'; return; }
  if (!keepPage) setSharesPage(1);
  renderSharesList();
}

function renderSharesList() {
  const listEl = document.getElementById('sharesList');
  const pagerEl = document.getElementById('sharesPager');
  if (!sharesCache.length) {
    listEl.innerHTML = '<div style="padding:40px;text-align:center;color:#999">暂无活动分享</div>';
    pagerEl.innerHTML = '';
    return;
  }

  const total = sharesCache.length;
  const totalPages = Math.max(1, Math.ceil(total / sharesPageSize));
  const sp = Math.max(1, Math.min(sharesPage, totalPages));
  setSharesPage(sp);
  const start = (sp - 1) * sharesPageSize;
  const pageItems = sharesCache.slice(start, start + sharesPageSize);

  listEl.innerHTML = '';
  const tbl = document.createElement('table');
  const thead = document.createElement('tr');
  ['文档', '链接', '操作', '过期时间'].forEach(h => { const th = document.createElement('th'); th.textContent = h; thead.appendChild(th); });
  tbl.appendChild(thead);

  pageItems.forEach(s => {
    const url = shareUrl(s.shareKey);
    const tr = document.createElement('tr');

    const td1 = document.createElement('td'); td1.className = 'dkc'; td1.textContent = s.originalKey || '已删除';
    if (s.originalKey) {
      td1.classList.add('openable');
      td1.title = '打开文档：' + s.originalKey;
      td1.addEventListener('click', () => { closeModal('sharesModal'); openDoc(s.originalKey); });
    }
    const td2 = document.createElement('td');
    const lnk = document.createElement('a'); lnk.href = url; lnk.target = '_blank'; lnk.className = 'lnk'; lnk.textContent = url;
    td2.appendChild(lnk);
    const td3 = document.createElement('td');
    const ab = document.createElement('div'); ab.className = 'ab'; ab.textContent = '操作▾';
    ab.addEventListener('click', e => {
      e.stopPropagation();
      setCurrentShareKey(s.shareKey);
      setCurrentShareOriginalKey(s.originalKey || null);
      const menu = document.getElementById('shareMenu');
      menu.style.display = 'block';
      menu.style.left = '0px'; menu.style.top = '0px'; menu.scrollTop = 0;
      const gap = 10;
      const rect = menu.getBoundingClientRect();
      let x = e.clientX - 140, y = e.clientY + gap;
      const maxX = window.innerWidth - rect.width - gap;
      const maxY = window.innerHeight - rect.height - gap;
      if (x < gap) x = gap;
      if (x > maxX) x = Math.max(gap, maxX);
      if (y > maxY) y = Math.max(gap, maxY);
      menu.style.left = x + 'px'; menu.style.top = y + 'px';
    });
    td3.appendChild(ab);
    const td4 = document.createElement('td'); td4.style.cssText = 'color:#888;white-space:nowrap;font-size:11px'; td4.textContent = s.expiration;

    tr.appendChild(td1); tr.appendChild(td2); tr.appendChild(td3); tr.appendChild(td4);
    tbl.appendChild(tr);
  });
  listEl.appendChild(tbl);
  listEl.scrollTop = 0;
  renderSharesPager(total, totalPages, start, pageItems.length);
}

function renderSharesPager(total, totalPages, start, count) {
  const pagerEl = document.getElementById('sharesPager');
  pagerEl.innerHTML = '';
  const info = document.createElement('div'); info.className = 'share-page-info';
  info.textContent = '共 ' + total + ' 条 · 第 ' + sharesPage + '/' + totalPages + ' 页 · 当前 ' + (start + 1) + '-' + (start + count);
  const ctrl = document.createElement('div'); ctrl.className = 'share-page-ctrl';

  function btn(text, disabled, fn) {
    const b = document.createElement('button'); b.className = 'share-page-btn'; b.textContent = text; b.disabled = disabled;
    if (fn) b.addEventListener('click', fn);
    return b;
  }

  const size = document.createElement('select'); size.className = 'share-page-size';
  [10, 20, 50, 100].forEach(n => {
    const opt = document.createElement('option'); opt.value = String(n); opt.textContent = n + ' / 页';
    if (n === sharesPageSize) opt.selected = true;
    size.appendChild(opt);
  });
  size.addEventListener('change', () => {
    setSharesPageSize(parseInt(size.value, 10) || 20);
    ls.set('t2kv_share_ps', sharesPageSize);
    setSharesPage(1);
    renderSharesList();
  });

  ctrl.appendChild(size);
  ctrl.appendChild(btn('首页', sharesPage <= 1, () => { setSharesPage(1); renderSharesList(); }));
  ctrl.appendChild(btn('上一页', sharesPage <= 1, () => { setSharesPage(sharesPage - 1); renderSharesList(); }));
  ctrl.appendChild(btn('下一页', sharesPage >= totalPages, () => { setSharesPage(sharesPage + 1); renderSharesList(); }));
  ctrl.appendChild(btn('末页', sharesPage >= totalPages, () => { setSharesPage(totalPages); renderSharesList(); }));
  pagerEl.appendChild(info); pagerEl.appendChild(ctrl);
}

function initSharesUI() {
  document.getElementById('btnShares').addEventListener('click', () => { openModal('sharesModal'); loadSharesList(); });

  // Share menu handler
  document.getElementById('shareMenu').addEventListener('click', async e => {
    const mi = e.target.closest('.mi'); if (!mi) return;
    const action = mi.dataset.saction; if (!action || !currentShareKey) return;
    document.getElementById('shareMenu').style.display = 'none';
    const url = shareUrl(currentShareKey);
    const docKey = currentShareOriginalKey;
    const docUrl = docKey ? directUrl(docKey) : '';
    if (action === 'openShare') { window.open(url, '_blank'); }
    if (action === 'openDoc' && docKey) { closeModal('sharesModal'); openDoc(docKey); }
    if (action === 'copy') { await copy(url); notify('分享链接已复制'); }
    if (action === 'copyDirect' && docUrl) { await copy(docUrl); notify('原文直链已复制'); }
    if (action === 'qr') { showQR(url); }
    if (action === 'delete') {
      if (!confirm('确认注销此分享？')) return;
      await api('shares', { shareKey: currentShareKey }, 'DELETE');
      await loadSharesList(true); notify('已注销');
    }
  });
}

// Deferred import to avoid circular dependency
let _openDoc = null;
function setOpenDocFn(fn) { _openDoc = fn; }
function openDoc(key) { if (_openDoc) _openDoc(key); }

// ===== src/frontend/history-ui.js =====
// TEXT2KV Pro v17.0 — History UI module



async function showHistoryModal(key) {
  document.getElementById('histTitle').textContent = '🕐 ' + key + ' · 历史版本';
  const body = document.getElementById('histBody');
  body.innerHTML = '<div style="padding:30px;text-align:center;color:#aaa">加载中...</div>';
  openModal('histModal');

  let versions;
  try {
    const res = await fetch('/api/history?key=' + encodeURIComponent(key));
    versions = await res.json();
  } catch { body.innerHTML = '<div style="padding:20px;color:red">获取失败</div>'; return; }

  body.innerHTML = '';
  if (!versions.length) {
    const tip = document.createElement('div'); tip.style.cssText = 'padding:40px;text-align:center;color:#999;font-size:13px';
    tip.textContent = '暂无历史版本（保存后才会生成快照）';
    body.appendChild(tip); return;
  }

  versions.forEach(v => {
    const item = document.createElement('div'); item.className = 'hv-item';
    const info = document.createElement('div'); info.className = 'hv-info';
    const ts = document.createElement('div'); ts.className = 'hv-ts';
    ts.textContent = new Date(v.ts).toLocaleString('zh-CN');
    const sum = document.createElement('div'); sum.className = 'hv-sum';
    sum.textContent = v.summary || '（无摘要）';
    info.appendChild(ts); info.appendChild(sum);

    const preview = document.createElement('div'); preview.className = 'hv-preview'; preview.textContent = '加载中...';

    const actions = document.createElement('div'); actions.className = 'hv-actions';
    const viewBtn = document.createElement('button'); viewBtn.className = 'hv-btn'; viewBtn.textContent = '查看此版本';
    viewBtn.addEventListener('click', async () => {
      if (preview.style.display === 'block') { preview.style.display = 'none'; viewBtn.textContent = '查看此版本'; return; }
      preview.style.display = 'block'; viewBtn.textContent = '收起查看';
      if (preview.dataset.loaded === '1') return;
      preview.textContent = '加载中...';
      try {
        const res = await fetch('/api/history-view?snapKey=' + encodeURIComponent(v.snapKey));
        const data = await res.json();
        if (data.error) throw new Error(data.error);
        preview.textContent = data.value || '';
        preview.dataset.loaded = '1';
      } catch (e) { preview.textContent = '读取失败：' + e.message; }
    });

    const btn = document.createElement('button'); btn.className = 'hv-btn'; btn.textContent = '恢复此版本';
    btn.addEventListener('click', async () => {
      if (!confirm('确认将 [' + key + '] 恢复到此版本？当前内容会被覆盖（当前版本将作为新快照保存）。')) return;
      try {
        await api('history-restore', { key, snapKey: v.snapKey });
        closeModal('histModal');
        notify('已恢复到 ' + new Date(v.ts).toLocaleString('zh-CN'));
        await _openDoc(key, !previewMode);
        const { setIsDirty } = await import('./state.js');
        const { updateDirtyTitle } = await import('./editor.js');
        setIsDirty(false); updateDirtyTitle();
      } catch (e) { notify('恢复失败：' + e.message); }
    });

    actions.appendChild(viewBtn); actions.appendChild(btn);
    item.appendChild(info); item.appendChild(actions); body.appendChild(item); body.appendChild(preview);
  });
}

// Deferred import to avoid circular dependency
let _openDoc = null;
function setOpenDocFn(fn) { _openDoc = fn; }

// ===== src/frontend/find-bar.js =====
// TEXT2KV Pro v17.0 — Find & Replace bar module



const findBarEl = document.getElementById('findBar');
const findInput = document.getElementById('findInput');
const replaceInput = document.getElementById('replaceInput');
const findStatus = document.getElementById('findStatus');
let findMatches = [];
let findIdx = -1;

function doFind(forward) {
  const editor = document.getElementById('editor');
  const q = findInput.value;
  if (!q) { findStatus.textContent = ''; findMatches = []; findIdx = -1; return; }
  const text = editor.value;
  const matches = [];
  let pos = 0;
  while ((pos = text.indexOf(q, pos)) !== -1) { matches.push(pos); pos += q.length || 1; }
  findMatches = matches;
  if (!matches.length) { findStatus.textContent = '无匹配'; findIdx = -1; return; }
  if (forward === undefined) forward = true;
  if (forward) findIdx = findIdx + 1 >= matches.length ? 0 : findIdx + 1;
  else findIdx = findIdx - 1 < 0 ? matches.length - 1 : findIdx - 1;
  const m = matches[findIdx];
  const hasFocus = document.activeElement === findInput || document.activeElement === replaceInput;
  editor.focus(); editor.setSelectionRange(m, m + q.length);
  if (hasFocus) findInput.focus();
  editor.scrollTop = editor.scrollTop;
  findStatus.textContent = (findIdx + 1) + '/' + matches.length;
}

function doReplace() {
  const editor = document.getElementById('editor');
  const q = findInput.value, r = replaceInput.value;
  if (!q || findIdx < 0 || findIdx >= findMatches.length) return;
  const start = findMatches[findIdx];
  editor.value = editor.value.slice(0, start) + r + editor.value.slice(start + q.length);
  editor.setSelectionRange(start, start + r.length);
  editor.dispatchEvent(new Event('input', { bubbles: true }));
  findIdx = -1; doFind(true);
}

function doReplaceAll() {
  const editor = document.getElementById('editor');
  const q = findInput.value, r = replaceInput.value;
  if (!q) return;
  const count = (editor.value.split(q).length - 1);
  if (!count) { _notify('无匹配'); return; }
  editor.value = editor.value.split(q).join(r);
  editor.dispatchEvent(new Event('input', { bubbles: true }));
  findMatches = []; findIdx = -1; findStatus.textContent = '已替换 ' + count + ' 处';
  _notify('已替换 ' + count + ' 处');
}

function openFindBar() {
  if (!current) { _notify('请先打开文档'); return; }
  if (document.getElementById('pvBtn').textContent === '✏️ 编辑') {
    document.getElementById('pvBtn').click();
  }
  findBarEl.style.display = 'flex';
  setTimeout(() => { findInput.focus(); findInput.select(); doFind(true); }, 0);
}

function initFindBar() {
  findInput.addEventListener('input', () => { findIdx = -1; doFind(true); });
  findInput.addEventListener('keydown', e => { if (e.key === 'Enter') { e.preventDefault(); doFind(e.shiftKey ? false : true); } });
  replaceInput.addEventListener('keydown', e => { if (e.key === 'Enter') { e.preventDefault(); doReplace(); } });
  document.getElementById('findPrev').addEventListener('click', () => doFind(false));
  document.getElementById('findNext').addEventListener('click', () => doFind(true));
  document.getElementById('findReplace').addEventListener('click', doReplace);
  document.getElementById('findReplaceAll').addEventListener('click', doReplaceAll);
  document.getElementById('findClose').addEventListener('click', () => { findBarEl.style.display = 'none'; document.getElementById('editor').focus(); });
  document.getElementById('findOpenBtn').addEventListener('click', openFindBar);
}

{ openFindBar };

// ===== src/frontend/admin.js =====
// TEXT2KV Pro v17.0 — Frontend main entry point













// Wire up deferred openDoc references
setOpenDocFn(openDoc);
setSharesOpenDocFn(openDoc);
setHistoryOpenDocFn(openDoc);

// Initialize all modules
initModals();
initSearch();
initDocActions();
initEditor();
initSettings();
initTags();
initTagManager();
initSharesUI();
initFindBar();

// Mobile sidebar
document.getElementById('mbtn').addEventListener('click', e => {
  e.stopPropagation();
  document.getElementById('aside').classList.toggle('open');
});
document.getElementById('main').addEventListener('click', () => {
  if (window.innerWidth <= 768) document.getElementById('aside').classList.remove('open');
});

// Touch gestures
(function () {
  let tx0 = 0, ty0 = 0, swipeStarted = false;

  document.addEventListener('touchstart', e => {
    tx0 = e.touches[0].clientX; ty0 = e.touches[0].clientY; swipeStarted = tx0 < 60;
  }, { passive: true });
  document.addEventListener('touchend', e => {
    if (!swipeStarted) return;
    const dx = e.changedTouches[0].clientX - tx0;
    const dy = Math.abs(e.changedTouches[0].clientY - ty0);
    if (dx > 50 && dy < 50) document.getElementById('aside').classList.add('open');
    swipeStarted = false;
  }, { passive: true });

  const aside = document.getElementById('aside');
  let ax0 = 0;
  aside.addEventListener('touchstart', e => { ax0 = e.touches[0].clientX; }, { passive: true });
  aside.addEventListener('touchend', e => {
    const dx = e.changedTouches[0].clientX - ax0;
    if (dx < -40) aside.classList.remove('open');
  }, { passive: true });

  // Long press on doc item → open context menu
  let lpTimer = null;
  const listEl = document.getElementById('list');
  listEl.addEventListener('touchstart', e => {
    const item = e.target.closest('.item');
    if (!item) return;
    lpTimer = setTimeout(() => {
      lpTimer = null;
      const k = item.dataset.key; if (!k) return;
      const touch = e.touches[0];
      const fakeEvt = { clientX: touch.clientX, clientY: touch.clientY, stopPropagation: () => {} };
      const { showDocMenu } = require('./doc-actions.js');
      showDocMenu(fakeEvt, k);
      if (navigator.vibrate) navigator.vibrate(40);
    }, 500);
  }, { passive: true });
  listEl.addEventListener('touchend', () => { clearTimeout(lpTimer); lpTimer = null; }, { passive: true });
  listEl.addEventListener('touchmove', () => { clearTimeout(lpTimer); lpTimer = null; }, { passive: true });
})();

// Keyboard shortcuts
window.addEventListener('keydown', e => {
  const ctrl = e.ctrlKey || e.metaKey;
  if (ctrl && e.key === 's') { e.preventDefault(); saveDoc(); return; }
  if (ctrl && e.key === 'f') {
    e.preventDefault();
    const findBarEl = document.getElementById('findBar');
    if (findBarEl.style.display === 'none') openFindBar();
    else { findBarEl.style.display = 'none'; document.getElementById('editor').focus(); }
    return;
  }
  if (ctrl && e.key === 'n') { e.preventDefault(); newDoc(); return; }
  if (ctrl && e.key === 'p') { e.preventDefault(); document.getElementById('si').focus(); document.getElementById('si').select(); return; }
  if (e.key === 'Escape' && document.getElementById('findBar').style.display !== 'none') {
    document.getElementById('findBar').style.display = 'none'; document.getElementById('editor').focus(); return;
  }
});

// ── INIT ──
async function init() {
  applyFont();
  const [listRes, foldersRes] = await Promise.all([api('list'), api('folders', null, 'GET')]);
  const rawDocs = Array.isArray(listRes) ? listRes : (listRes.items || []);
  setDocs(rawDocs.map(d => idx({ ...d, key: d.key, ts: d.ts || d.timestamp || 0, summary: d.summary || '', pinned: d.pinned || false, folderId: d.folderId || null, tags: d.tags || [] })));
  setFolders(Array.isArray(foldersRes) ? foldersRes : []);
  const q = new URL(location.href).searchParams.get('q') || '';
  if (q) document.getElementById('si').value = q;
  applySearch(q || document.getElementById('si').value);
  if (window.innerWidth <= 768) document.getElementById('aside').classList.add('open');
}

init();

})();
