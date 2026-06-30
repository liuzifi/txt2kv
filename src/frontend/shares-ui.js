// TEXT2KV Pro v17.0 — Shares UI module

import {
  currentShareKey, currentShareOriginalKey, sharesCache, sharesPage, sharesPageSize,
  setCurrentShareKey, setCurrentShareOriginalKey, setSharesCache, setSharesPage, setSharesPageSize,
  ls,
} from './state.js';
import { api, notify, shareUrl, directUrl, copy, showQR, openModal, closeModal } from './utils.js';

export async function showDocShare(key) {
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

export function initSharesUI() {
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
export function setOpenDocFn(fn) { _openDoc = fn; }
function openDoc(key) { if (_openDoc) _openDoc(key); }
