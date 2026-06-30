// TEXT2KV Pro v17.0 — Editor module (line numbers, preview, font, dirty title)

import {
  current, isDirty, previewMode, fontSize, showLineNums,
  setCurrent, setIsDirty, setPreviewMode, setFontSize, setShowLineNums,
} from './state.js';

export function updateDirtyTitle() {
  const title = document.getElementById('curTitle');
  if (!current) { title.textContent = 'TEXT2KV'; return; }
  title.textContent = isDirty ? '* ' + current : current;
}

export function updateLineNumbers() {
  const ed = document.getElementById('editor');
  const ln = document.getElementById('lineNums');
  if (!ed || !ln) return;
  const count = Math.max(1, ed.value.split('\n').length);
  let out = '';
  for (let i = 1; i <= count; i++) out += i + (i < count ? '\n' : '');
  ln.textContent = out;
  ln.scrollTop = ed.scrollTop;
}

export function applyLineNumbers() {
  const shell = document.getElementById('editorShell');
  if (shell) shell.classList.toggle('no-ln', !showLineNums);
  updateLineNumbers();
}

export function applyFont() {
  const ed = document.getElementById('editor');
  const pv = document.getElementById('preview');
  const ln = document.getElementById('lineNums');
  if (ed) ed.style.fontSize = fontSize + 'px';
  if (pv) pv.style.fontSize = fontSize + 'px';
  if (ln) ln.style.fontSize = fontSize + 'px';
  updateLineNumbers();
}

export function refreshPreview() {
  const pv = document.getElementById('preview');
  const text = document.getElementById('editor').value;
  if (typeof linkifyHtml === 'function') pv.innerHTML = linkifyHtml(text, { target: '_blank', rel: 'noopener noreferrer', defaultProtocol: 'https' });
  else pv.textContent = text;
}

export function initEditor() {
  applyLineNumbers();

  // Preview toggle
  document.getElementById('pvBtn').addEventListener('click', () => {
    setPreviewMode(!previewMode);
    const ed = document.getElementById('editor'), shell = document.getElementById('editorShell'),
          pv = document.getElementById('preview'), btn = document.getElementById('pvBtn');
    if (previewMode) { refreshPreview(); shell.style.display = 'none'; pv.style.display = 'block'; btn.textContent = '✏️ 编辑'; }
    else { pv.style.display = 'none'; shell.style.display = 'flex'; btn.textContent = '🔗 预览链接'; ed.focus(); }
  });
}
