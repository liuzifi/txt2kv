// TEXT2KV Pro v17.0 — Settings panel module

import {
  docs, ls, EXTS, defaultExt, openMode, namingMode, pageSize, autosaveMs,
  fontSize, showLineNums, historyDays, historyMaxVersions, historySettingsLoaded,
  setDefaultExt, setOpenMode, setNamingMode, setPageSize, setAutosaveMs,
  setFontSize, setShowLineNums, setHistoryDays, setHistoryMaxVersions, setHistorySettingsLoaded,
} from './state.js';
import { api, notify } from './utils.js';
import { applyFont, applyLineNumbers } from './editor.js';

export function buildSettingsPanel() {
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

export function initSettings() {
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
