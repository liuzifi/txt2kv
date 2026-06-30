// TEXT2KV Pro v17.0 — Search module

import {
  docs, searchState, renderedList, virtShown, kbdIdx, kbdMode, pageSize,
  ls, toPyi, idx, setSearchState, setRenderedList, setVirtShown, setKbdIdx, setKbdMode,
} from './state.js';
import { notify } from './utils.js';
import { renderList } from './list.js';

const siEl = document.getElementById('si');
const scEl = document.getElementById('sc');
let searchTid = null;

export function getSiEl() { return siEl; }
export function getScEl() { return scEl; }

export function buildState(q) {
  const nq = (q || '').trim().toLowerCase();
  return { q: (q || '').trim(), nq, qi: toPyi(nq), has: !!nq };
}

export function applySearch(raw) {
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

export function updateStatus() {
  const el = document.getElementById('searchStatus');
  scEl.classList.toggle('show', !!searchState.q);
  if (!searchState.q) el.textContent = docs.length ? '全部文档 · 共' + docs.length + '条' : '全部文档';
  else el.textContent = '「' + searchState.q + '」· 命中' + renderedList.length + '/' + docs.length;
}

export function handleSearch(imm) {
  const q = siEl.value;
  if (searchTid) clearTimeout(searchTid);
  if (imm) { applySearch(q); return; }
  searchTid = setTimeout(() => applySearch(q), 180);
}

export function initSearch() {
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

export { saveRecent, renderRecent, showRecent, hideRecent };
