// TEXT2KV Pro v17.0 — Frontend state management

let docs = [];
let folders = [];
let current = null;
let menuTarget = null;
let currentShareKey = null;
let currentShareOriginalKey = null;
let searchState = { q: '', nq: '', qi: '', has: false };
let renderedList = [];
let virtShown = 60;
let kbdIdx = -1;
let kbdMode = 'list';
let previewMode = false;
let currentFolderFilter = null;
let isDirty = false;
let isLoading = false;
let sharesCache = [];
let sharesPage = 1;
let sharesPageSize = 20;

/* ── LocalStorage helpers ── */
const ls = {
  get: k => { try { return localStorage.getItem(k); } catch { return null; } },
  set: (k, v) => { try { localStorage.setItem(k, v); } catch {} },
  del: k => { try { localStorage.removeItem(k); } catch {} },
};

sharesPageSize = parseInt(ls.get('t2kv_share_ps') || '20', 10);

/* ── Settings ── */
const EXTS = ['txt', 'json', 'md', 'csv', 'xml', 'html', 'js', 'css', 'yaml'];
let defaultExt  = ls.get('t2kv_ext')  || 'txt';
let openMode    = ls.get('t2kv_om')   || 'edit';
let namingMode  = ls.get('t2kv_nm')   || 'auto';
let pageSize    = parseInt(ls.get('t2kv_ps') || '60', 10);
let autosaveMs  = parseInt(ls.get('t2kv_as') || '3000', 10);
let fontSize    = parseInt(ls.get('t2kv_fs') || '14', 10);
let showLineNums = ls.get('t2kv_ln') !== '0';
let historyDays = 30;
let historyMaxVersions = 3;
let historySettingsLoaded = false;
let autosaveTid = null;
virtShown = pageSize;

export {
  docs, folders, current, menuTarget, currentShareKey, currentShareOriginalKey,
  searchState, renderedList, virtShown, kbdIdx, kbdMode, previewMode,
  currentFolderFilter, isDirty, isLoading, sharesCache, sharesPage, sharesPageSize,
  ls, EXTS, defaultExt, openMode, namingMode, pageSize, autosaveMs, fontSize,
  showLineNums, historyDays, historyMaxVersions, historySettingsLoaded, autosaveTid,
};

// Mutable state setters
export function setDocs(d) { docs = d; }
export function setFolders(f) { folders = f; }
export function setCurrent(c) { current = c; }
export function setMenuTarget(m) { menuTarget = m; }
export function setCurrentShareKey(k) { currentShareKey = k; }
export function setCurrentShareOriginalKey(k) { currentShareOriginalKey = k; }
export function setSearchState(s) { searchState = s; }
export function setRenderedList(r) { renderedList = r; }
export function setVirtShown(v) { virtShown = v; }
export function setKbdIdx(i) { kbdIdx = i; }
export function setKbdMode(m) { kbdMode = m; }
export function setPreviewMode(p) { previewMode = p; }
export function setCurrentFolderFilter(f) { currentFolderFilter = f; }
export function setIsDirty(d) { isDirty = d; }
export function setIsLoading(l) { isLoading = l; }
export function setSharesCache(c) { sharesCache = c; }
export function setSharesPage(p) { sharesPage = p; }
export function setSharesPageSize(s) { sharesPageSize = s; }
export function setDefaultExt(e) { defaultExt = e; }
export function setOpenMode(m) { openMode = m; }
export function setNamingMode(m) { namingMode = m; }
export function setPageSize(s) { pageSize = s; }
export function setAutosaveMs(m) { autosaveMs = m; }
export function setFontSize(s) { fontSize = s; }
export function setShowLineNums(s) { showLineNums = s; }
export function setHistoryDays(d) { historyDays = d; }
export function setHistoryMaxVersions(v) { historyMaxVersions = v; }
export function setHistorySettingsLoaded(l) { historySettingsLoaded = l; }
export function setAutosaveTid(t) { autosaveTid = t; }

// Doc index helpers
export function patchDoc(f) {
  const i = docs.findIndex(d => d.key === f.key);
  if (i === -1) docs.unshift(idx(f)); else docs[i] = idx({ ...docs[i], ...f });
  docs.sort((a, b) => { if (a.pinned !== b.pinned) return a.pinned ? -1 : 1; return b.ts - a.ts; });
}

export function removeDoc(key) {
  // Mutate the docs array in place
  const i = docs.findIndex(d => d.key === key);
  if (i !== -1) docs.splice(i, 1);
}

/* ── Pinyin ── */
const PB = ['啊','芭','擦','搭','蛾','发','噶','哈','击','喀','垃','妈','拿','哦','啪','期','然','撒','塌','挖','昔','压','匝'];
const PI = ['a','b','c','d','e','f','g','h','j','k','l','m','n','o','p','q','r','s','t','w','x','y','z'];
const PC = new Intl.Collator('zh-CN');
const PM = new Map();

function pyi(ch) {
  const cp = ch.codePointAt(0);
  if (cp >= 48 && cp <= 122 && /^[a-zA-Z0-9]$/.test(ch)) return ch.toLowerCase();
  if (cp < 0x4e00 || cp > 0x9fff) return '';
  if (PM.has(ch)) return PM.get(ch);
  let r = '';
  for (let i = PB.length - 1; i >= 0; i--) if (PC.compare(ch, PB[i]) >= 0) { r = PI[i]; break; }
  PM.set(ch, r); return r;
}

export function toPyi(s) { let o = ''; for (const c of String(s || '')) o += pyi(c); return o; }

export function idx(d) {
  return { ...d, _kl: d.key.toLowerCase(), _sl: (d.summary || '').toLowerCase(), _ki: toPyi(d.key), _si: toPyi(d.summary || ''), _tl: (d.tags || []).join(' ').toLowerCase() };
}
