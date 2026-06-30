// TEXT2KV Pro v17.0 — Frontend utility functions

import { toPyi } from './state.js';

/* ── Escape (HTML entity encoding) ── */
const AMP = '\x26amp;';
const LT  = '\x26lt;';
const GT  = '\x26gt;';
const QUOT = '\x26quot;';
const APOS = '\x26#39;';

export function esc(v) {
  return String(v ?? '')
    .replace(/&/g, AMP)
    .replace(/</g, LT)
    .replace(/>/g, GT)
    .replace(/"/g, QUOT)
    .replace(/'/g, APOS);
}

/* ── Highlight ── */
export function hlField(raw, state) {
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
export async function api(path, body = null, method = 'GET') {
  if (body && method === 'GET') method = 'POST';
  const res = await fetch('/api/' + path, { method, body: body ? JSON.stringify(body) : null });
  const data = await res.json();
  if (data.error) throw new Error(data.error);
  return data;
}

/* ── Toast ── */
export function notify(msg) {
  const t = document.getElementById('toast');
  t.textContent = msg; t.classList.add('show');
  setTimeout(() => t.classList.remove('show'), 2200);
}

/* ── Share URL ── */
export function shareUrl(sk, ext) { return location.origin + '/s/' + sk + '.' + (ext || 'txt'); }
export function directUrl(key, ext) { return location.origin + '/' + encodeURIComponent(key) + '.' + (ext || 'txt'); }

/* ── Clipboard ── */
export async function copy(text) { try { await navigator.clipboard.writeText(text); } catch {} }

/* ── QR ── */
export function showQR(url) {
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
export function openModal(id) { document.getElementById(id).style.display = 'flex'; }
export function closeModal(id) { document.getElementById(id).style.display = 'none'; }

export function initModals() {
  document.querySelectorAll('.mclose').forEach(el => {
    el.addEventListener('click', () => closeModal(el.dataset.close));
  });
  ['sharesModal', 'qrModal', 'mvModal', 'dsModal', 'tagsModal', 'tagMgrModal', 'histModal'].forEach(id => {
    document.getElementById(id).addEventListener('click', e => { if (e.target === e.currentTarget) closeModal(id); });
  });
}
