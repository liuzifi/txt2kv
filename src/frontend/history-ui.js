// TEXT2KV Pro v17.0 — History UI module

import { previewMode } from './state.js';
import { api, notify, openModal, closeModal } from './utils.js';

export async function showHistoryModal(key) {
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
export function setOpenDocFn(fn) { _openDoc = fn; }
