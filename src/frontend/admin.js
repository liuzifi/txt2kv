// TEXT2KV Pro v17.0 — Frontend main entry point

import { docs, folders, searchState, pageSize, ls, idx, setDocs, setFolders } from './state.js';
import { initModals } from './utils.js';
import { initSearch, applySearch } from './search.js';
import { renderList, setOpenDocFn } from './list.js';
import { initDocActions, openDoc, newDoc, saveDoc } from './doc-actions.js';
import { initEditor, applyFont } from './editor.js';
import { initSettings } from './settings.js';
import { initTags, initTagManager } from './tags.js';
import { initSharesUI, setOpenDocFn as setSharesOpenDocFn } from './shares-ui.js';
import { setOpenDocFn as setHistoryOpenDocFn } from './history-ui.js';
import { initFindBar, openFindBar } from './find-bar.js';
import { api } from './utils.js';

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
