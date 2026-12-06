// TEXT2KV Pro v17.0 — Document actions (open, save, new, menu, rename, delete, etc.)

import {
  docs, folders, current, previewMode, isDirty, isLoading, defaultExt,
  openMode, namingMode, autosaveMs, autosaveTid, menuTarget,
  ls, patchDoc, removeDoc, idx,
  setCurrent, setIsDirty, setIsLoading, setAutosaveTid, setPreviewMode,
} from './state.js';
import { api, notify, shareUrl, directUrl, copy, openModal, closeModal } from './utils.js';
import { applySearch } from './search.js';
import { renderList } from './list.js';
import { showDocShare } from './shares-ui.js';
import { showHistoryModal } from './history-ui.js';
import { openTagsModal } from './tags.js';
import { updateLineNumbers, refreshPreview, updateDirtyTitle } from './editor.js';

export async function openDoc(key, forceEdit = false) {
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
import { searchState } from './state.js';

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
export function showDocMenu(e, key) {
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

export async function doDocAction(action, key) {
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

export function initDocActions() {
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

export { saveDoc, newDoc, openDoc };
