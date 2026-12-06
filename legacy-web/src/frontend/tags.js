// TEXT2KV Pro v17.0 — Tags management module

import { docs, _tagsKey, _tagsPending, patchDoc, ls } from './state.js';
import { api, notify, openModal, closeModal } from './utils.js';
import { applySearch } from './search.js';
import { searchState } from './state.js';

let tagsKey = null;
let tagsPending = [];

export function openTagsModal(key, currentTags) {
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

export function initTags() {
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

export function openTagManager() {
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

export function initTagManager() {
  document.getElementById('tagMgrRefresh').addEventListener('click', renderTagManager);
}
