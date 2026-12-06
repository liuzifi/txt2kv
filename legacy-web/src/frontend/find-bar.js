// TEXT2KV Pro v17.0 — Find & Replace bar module

import { current, notify } from './state.js';
import { notify as _notify } from './utils.js';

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

export function initFindBar() {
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

export { openFindBar };
