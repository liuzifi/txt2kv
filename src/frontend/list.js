// TEXT2KV Pro v17.0 — List rendering module

import {
  docs, folders, current, searchState, renderedList, virtShown, pageSize,
  ls, patchDoc, removeDoc, setCurrent,
} from './state.js';
import { hlField, api, notify, openModal, closeModal } from './utils.js';
import { applySearch } from './search.js';
import { showDocMenu, doDocAction } from './doc-actions.js';

export function renderList() {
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
export function setOpenDocFn(fn) { _openDoc = fn; }
function openDoc(key) { if (_openDoc) _openDoc(key); }
