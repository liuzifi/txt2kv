// TEXT2KV Pro - Backend Worker (Built)


// ===== src/backend/constants.js =====
// TEXT2KV Pro v17.0 — Constants

const DEFAULT_TOKEN = 'passwd';
const SHARE_PREFIX  = 'share_';
const FOLDER_PREFIX = 'folder_';
const FDOC_PREFIX   = 'fdoc_';
const HIST_PREFIX   = 'hist_';
const HIST_MAX      = 3;
const HIST_DAYS     = 30;
const SETTINGS_KEY  = '__t2kv_settings';
const AUTH_COOKIE   = 't2kv_auth';
const SUMMARY_MAX   = 120;
const DEFAULT_MAX_AGE = 7 * 24 * 60 * 60 * 1000;

const EXT_MAP = {
  txt : 'text/plain; charset=utf-8',
  json: 'application/json; charset=utf-8',
  md  : 'text/markdown; charset=utf-8',
  csv : 'text/csv; charset=utf-8',
  xml : 'application/xml; charset=utf-8',
  html: 'text/html; charset=utf-8',
  js  : 'application/javascript; charset=utf-8',
  css : 'text/css; charset=utf-8',
  yaml: 'text/yaml; charset=utf-8',
  yml : 'text/yaml; charset=utf-8',
};

// ===== src/backend/utils.js =====
// TEXT2KV Pro v17.0 — Utility functions


function mkSummary(s) { return s.replace(/\s+/g, ' ').trim().slice(0, SUMMARY_MAX); }

function mkShareKey(n = 16) {
  const b = new Uint8Array(Math.ceil(n / 2));
  crypto.getRandomValues(b);
  return Array.from(b, x => x.toString(16).padStart(2, '0')).join('').slice(0, n);
}

function jsonResp(data, status = 200) {
  return new Response(JSON.stringify(data), {
    status,
    headers: { 'Content-Type': 'application/json' },
  });
}

function htmlResp(html) {
  return new Response(html, {
    headers: { 'Content-Type': 'text/html; charset=utf-8' },
  });
}

function text500(msg) {
  return new Response(msg, { status: 500 });
}

function getCookie(req, name) {
  const h = req.headers.get('Cookie') || '';
  for (const p of h.split(';')) {
    const t = p.trim();
    if (t.startsWith(name + '=')) return decodeURIComponent(t.slice(name.length + 1));
  }
  return '';
}

function getMaxAge(env) {
  const v = Number(env.SESSION_MAX_AGE_MS);
  return Number.isFinite(v) && v > 0 ? Math.floor(v) : 7 * 24 * 60 * 60 * 1000;
}

// ===== src/backend/auth.js =====
// TEXT2KV Pro v17.0 — Authentication module



function b64url(bytes) {
  return btoa(String.fromCharCode(...bytes)).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/g, '');
}

function fromb64url(s) {
  const b = s.replace(/-/g, '+').replace(/_/g, '/');
  const p = b + '==='.slice((b.length + 3) % 4);
  const bin = atob(p);
  return new Uint8Array(bin.length).map((_, i) => bin.charCodeAt(i));
}

function tsEqual(a, b) {
  if (a.length !== b.length) return false;
  let d = 0;
  for (let i = 0; i < a.length; i++) d |= a.charCodeAt(i) ^ b.charCodeAt(i);
  return d === 0;
}

async function hmac(payload, token) {
  const k = await crypto.subtle.importKey('raw', new TextEncoder().encode(token), { name: 'HMAC', hash: 'SHA-256' }, false, ['sign']);
  const sig = await crypto.subtle.sign('HMAC', k, new TextEncoder().encode(payload));
  return b64url(new Uint8Array(sig));
}

async function verifyAuth(cookie, token, maxAge) {
  if (!cookie) return false;
  const [pb64, sb64] = cookie.split('.');
  if (!pb64 || !sb64) return false;
  let payloadJson;
  try { payloadJson = new TextDecoder().decode(fromb64url(pb64)); } catch { return false; }
  let payload;
  try { payload = JSON.parse(payloadJson); } catch { return false; }
  if (payload?.v !== 1 || typeof payload.iat !== 'number') return false;
  if (Date.now() - payload.iat > maxAge) return false;
  const expectedSig = await hmac(payloadJson, token);
  return tsEqual(sb64, expectedSig);
}

async function buildCookie(token, maxAge) {
  const payload = { v: 1, iat: Date.now(), nonce: b64url(crypto.getRandomValues(new Uint8Array(16))) };
  const pj = JSON.stringify(payload);
  const pb64 = b64url(new TextEncoder().encode(pj));
  const sig = await hmac(pj, token);
  const maxSec = Math.max(1, Math.floor(maxAge / 1000));
  return `${AUTH_COOKIE}=${encodeURIComponent(pb64 + '.' + sig)}; Path=/; HttpOnly; Secure; SameSite=Strict; Max-Age=${maxSec}`;
}

async function handleLogin(req, token, maxAge) {
  let body = {};
  try { body = await req.json(); } catch { return jsonResp({ error: 'Bad request' }, 400); }
  if ((body.token || '') !== token) return jsonResp({ error: 'Token 校验失败' }, 401);
  return new Response(JSON.stringify({ ok: true }), {
    status: 200,
    headers: { 'Content-Type': 'application/json', 'Set-Cookie': await buildCookie(token, maxAge) },
  });
}

function handleLogout() {
  return new Response(JSON.stringify({ ok: true }), {
    status: 200,
    headers: {
      'Content-Type': 'application/json',
      'Set-Cookie': `${AUTH_COOKIE}=; Path=/; HttpOnly; Secure; SameSite=Strict; Max-Age=0`,
    },
  });
}

// ===== src/backend/doc-api.js =====
// TEXT2KV Pro v17.0 — Document API handlers



async function apiList(KV) {
  const allKeys = [];
  let cursor;
  do {
    const r = await KV.list({ limit: 1000, cursor });
    allKeys.push(...r.keys);
    cursor = r.list_complete ? undefined : r.cursor;
  } while (cursor);

  // Build folder mapping
  const folderMap = {};
  for (const k of allKeys) {
    if (k.name.startsWith(FDOC_PREFIX)) {
      const docKey = k.name.slice(FDOC_PREFIX.length);
      const fid = await KV.get(k.name);
      if (fid) folderMap[docKey] = fid;
    }
  }

  const items = allKeys
    .filter(k => k.name !== SETTINGS_KEY && !k.name.startsWith(SHARE_PREFIX) && !k.name.startsWith(FOLDER_PREFIX) && !k.name.startsWith(FDOC_PREFIX) && !k.name.startsWith(HIST_PREFIX))
    .map(k => ({
      key     : k.name,
      ts      : k.metadata?.timestamp || 0,
      summary : k.metadata?.summary   || '',
      pinned  : k.metadata?.pinned    || false,
      folderId: folderMap[k.name]     || null,
      tags    : k.metadata?.tags      || [],
    }))
    .sort((a, b) => {
      if (a.pinned !== b.pinned) return a.pinned ? -1 : 1;
      return b.ts - a.ts;
    });

  return jsonResp({ items });
}

async function apiSave(KV, req) {
  const { key, value } = await req.json();
  const v = typeof value === 'string' ? value : String(value ?? '');
  const { value: prevValue, metadata: em } = await KV.getWithMetadata(key);
  const meta = { timestamp: Date.now(), summary: mkSummary(v), pinned: em?.pinned || false, tags: em?.tags || [] };

  // Save snapshot of previous content
  if (prevValue !== null && prevValue !== v) {
    const histSettings = await getHistorySettings(KV);
    const snapKey = HIST_PREFIX + key + '_' + (em?.timestamp || Date.now());
    const ttl = Math.max(1, histSettings.days) * 24 * 3600;
    await KV.put(snapKey, prevValue, { metadata: { ts: em?.timestamp || Date.now(), summary: em?.summary || '' }, expirationTtl: ttl });
    // Prune old snapshots beyond configured max versions
    const snapList = await KV.list({ prefix: HIST_PREFIX + key + '_' });
    if (snapList.keys.length > histSettings.maxVersions) {
      const sorted = snapList.keys.sort((a, b) => (a.metadata?.ts || 0) - (b.metadata?.ts || 0));
      const toDelete = sorted.slice(0, sorted.length - histSettings.maxVersions);
      await Promise.all(toDelete.map(k => KV.delete(k.name)));
    }
  }

  await KV.put(key, v, { metadata: meta });
  return jsonResp({ ok: true, timestamp: meta.timestamp });
}

async function apiPin(KV, req) {
  const { key } = await req.json();
  const { value, metadata } = await KV.getWithMetadata(key);
  if (value === null) return jsonResp({ error: 'Not found' }, 404);
  const pinned = !(metadata?.pinned || false);
  await KV.put(key, value, { metadata: { ...metadata, pinned } });
  return jsonResp({ ok: true, pinned });
}

async function apiDelete(KV, req) {
  const { key } = await req.json();
  await KV.delete(key);
  await KV.delete(FDOC_PREFIX + key);
  // Clean up shares pointing to this doc
  let cursor;
  do {
    const sl = await KV.list({ prefix: SHARE_PREFIX, cursor });
    const dead = await Promise.all(sl.keys.map(async e => (await KV.get(e.name)) === key ? e.name : null));
    await Promise.all(dead.filter(Boolean).map(n => KV.delete(n)));
    cursor = sl.list_complete ? undefined : sl.cursor;
  } while (cursor);
  return jsonResp({ ok: true });
}

async function apiRename(KV, req) {
  const { oldKey, newKey } = await req.json();
  const { value, metadata } = await KV.getWithMetadata(oldKey);
  if (value === null) return jsonResp({ error: 'Source not found' }, 404);
  if (oldKey !== newKey && (await KV.get(newKey)) !== null) return jsonResp({ error: 'Target exists' }, 409);
  await KV.put(newKey, value, { metadata: { ...metadata, timestamp: Date.now() } });
  if (oldKey !== newKey) {
    await KV.delete(oldKey);
    // Migrate folder membership
    const fid = await KV.get(FDOC_PREFIX + oldKey);
    if (fid) { await KV.put(FDOC_PREFIX + newKey, fid); await KV.delete(FDOC_PREFIX + oldKey); }
    // Update share targets
    let cursor;
    do {
      const sl = await KV.list({ prefix: SHARE_PREFIX, cursor });
      await Promise.all(sl.keys.map(async e => { if ((await KV.get(e.name)) === oldKey) await KV.put(e.name, newKey); }));
      cursor = sl.list_complete ? undefined : sl.cursor;
    } while (cursor);
  }
  return jsonResp({ ok: true });
}

async function apiSaveTags(KV, req) {
  const { key, tags } = await req.json();
  if (!key) return jsonResp({ error: 'Missing key' }, 400);
  const { value, metadata } = await KV.getWithMetadata(key);
  if (value === null) return jsonResp({ error: 'Not found' }, 404);
  const newMeta = { ...metadata, tags: Array.isArray(tags) ? tags : [] };
  await KV.put(key, value, { metadata: newMeta });
  return jsonResp({ ok: true });
}

// ── History helpers ──

async function getHistorySettings(KV) {
  let raw = null;
  try { raw = await KV.get(SETTINGS_KEY, 'json'); } catch {}
  const days = Number(raw?.historyDays);
  const maxVersions = Number(raw?.historyMaxVersions);
  return {
    historyDays: Number.isFinite(days) && days >= 1 ? Math.floor(days) : HIST_DAYS,
    historyMaxVersions: Number.isFinite(maxVersions) && maxVersions >= 1 ? Math.floor(maxVersions) : HIST_MAX,
    get days() { return this.historyDays; },
    get maxVersions() { return this.historyMaxVersions; },
  };
}

{ getHistorySettings };

async function apiHistory(KV, req) {
  const key = new URL(req.url).searchParams.get('key');
  if (!key) return jsonResp({ error: 'Missing key' }, 400);
  const snapList = await KV.list({ prefix: HIST_PREFIX + key + '_' });
  const versions = snapList.keys
    .sort((a, b) => (b.metadata?.ts || 0) - (a.metadata?.ts || 0))
    .map(k => ({ snapKey: k.name, ts: k.metadata?.ts || 0, summary: k.metadata?.summary || '' }));
  return jsonResp(versions);
}

async function apiHistoryView(KV, req) {
  const snapKey = new URL(req.url).searchParams.get('snapKey');
  if (!snapKey) return jsonResp({ error: 'Missing snapKey' }, 400);
  if (!snapKey.startsWith(HIST_PREFIX)) return jsonResp({ error: 'Invalid snapKey' }, 400);
  const { value, metadata } = await KV.getWithMetadata(snapKey);
  if (value === null) return jsonResp({ error: 'Snapshot not found' }, 404);
  return jsonResp({ value, metadata: metadata || {} });
}

async function apiHistoryRestore(KV, req) {
  const { key, snapKey } = await req.json();
  if (!key || !snapKey) return jsonResp({ error: 'Missing params' }, 400);
  const snapValue = await KV.get(snapKey);
  if (snapValue === null) return jsonResp({ error: 'Snapshot not found' }, 404);
  const fakeReq = { json: async () => ({ key, value: snapValue }) };
  return apiSave(KV, fakeReq);
}

async function apiHistorySettingsGet(KV) {
  const s = await getHistorySettings(KV);
  return jsonResp({ historyDays: s.historyDays, historyMaxVersions: s.historyMaxVersions });
}

async function apiHistorySettingsSave(KV, req) {
  const body = await req.json().catch(() => ({}));
  const days = Math.max(1, Math.min(3650, Math.floor(Number(body.historyDays)) || HIST_DAYS));
  const maxVersions = Math.max(1, Math.min(100, Math.floor(Number(body.historyMaxVersions)) || HIST_MAX));
  const settings = { historyDays: days, historyMaxVersions: maxVersions, updatedAt: Date.now() };
  await KV.put(SETTINGS_KEY, JSON.stringify(settings), { metadata: { updatedAt: settings.updatedAt } });
  return jsonResp({ ok: true, historyDays: days, historyMaxVersions: maxVersions });
}

// ===== src/backend/share-api.js =====
// TEXT2KV Pro v17.0 — Share API handlers



async function apiShare(KV, req) {
  const { key, days, forceNew } = await req.json();

  if (!forceNew) {
    // Try to find existing share for this key
    let cursor, found = null;
    do {
      const sl = await KV.list({ prefix: SHARE_PREFIX, cursor });
      for (const e of sl.keys) {
        if ((await KV.get(e.name)) === key) { found = e.name.slice(SHARE_PREFIX.length); break; }
      }
      cursor = sl.list_complete ? undefined : sl.cursor;
    } while (cursor && !found);
    if (found) return jsonResp({ ok: true, shareKey: found, existed: true });
  }

  const shareKey = mkShareKey(16);
  const opts = days > 0 ? { expirationTtl: days * 86400 } : {};
  await KV.put(SHARE_PREFIX + shareKey, key, opts);
  return jsonResp({ ok: true, shareKey, existed: false });
}

async function apiDocShare(KV, req) {
  const key = new URL(req.url).searchParams.get('key');
  if (!key) return jsonResp({ error: 'Missing key' }, 400);
  const sl = await KV.list({ prefix: SHARE_PREFIX });
  const result = [];
  await Promise.all(sl.keys.map(async e => {
    const orig = await KV.get(e.name);
    if (orig === key) result.push({ shareKey: e.name.slice(SHARE_PREFIX.length), expiration: e.expiration ? new Date(e.expiration * 1000).toLocaleString() : '永久' });
  }));
  return jsonResp(result);
}

async function apiListShares(KV) {
  const sl = await KV.list({ prefix: SHARE_PREFIX });
  const list = await Promise.all(sl.keys.map(async e => ({
    shareKey  : e.name.slice(SHARE_PREFIX.length),
    originalKey: await KV.get(e.name),
    expiration: e.expiration ? new Date(e.expiration * 1000).toLocaleString() : '永久',
  })));
  return jsonResp(list);
}

async function apiDeleteShare(KV, req) {
  const { shareKey } = await req.json();
  await KV.delete(SHARE_PREFIX + shareKey);
  return jsonResp({ ok: true });
}

async function handleShare(KV, raw) {
  const EXT_MAP = (await import('./constants.js')).EXT_MAP;
  let shareKey = raw, ext = null;
  for (const e of Object.keys(EXT_MAP)) {
    if (raw.endsWith('.' + e)) { shareKey = raw.slice(0, -(e.length + 1)); ext = e; break; }
  }
  const realKey = await KV.get(SHARE_PREFIX + shareKey);
  if (!realKey) return new Response('Share link expired or invalid', { status: 404 });
  const content = await KV.get(realKey);
  const ct = ext ? EXT_MAP[ext] : 'text/plain; charset=utf-8';
  const headers = { 'Content-Type': ct, 'Access-Control-Allow-Origin': '*', 'Cache-Control': 'no-cache' };
  if (ext) headers['Content-Disposition'] = `inline; filename="${encodeURIComponent(realKey)}.${ext}"`;
  return new Response(content || '', { headers });
}

// ===== src/backend/folder-api.js =====
// TEXT2KV Pro v17.0 — Folder API handlers



async function apiFolderList(KV) {
  const all = [];
  let cursor;
  do {
    const r = await KV.list({ prefix: FOLDER_PREFIX, limit: 1000, cursor });
    all.push(...r.keys);
    cursor = r.list_complete ? undefined : r.cursor;
  } while (cursor);

  const folders = all
    .filter(k => !k.name.startsWith(FDOC_PREFIX))
    .map(k => ({ id: k.name.slice(FOLDER_PREFIX.length), name: k.metadata?.name || '', createdAt: k.metadata?.createdAt || 0 }));
  return jsonResp(folders);
}

async function apiFolderCreate(KV, req) {
  const { name } = await req.json();
  if (!name?.trim()) return jsonResp({ error: 'Name required' }, 400);
  const id = 'f_' + mkShareKey(12);
  await KV.put(FOLDER_PREFIX + id, name.trim(), { metadata: { name: name.trim(), createdAt: Date.now() } });
  return jsonResp({ ok: true, id, name: name.trim() });
}

async function apiFolderDelete(KV, req) {
  const { id } = await req.json();
  if (!id) return jsonResp({ error: 'Missing id' }, 400);
  await KV.delete(FOLDER_PREFIX + id);
  // Unlink all docs from this folder
  let cursor;
  do {
    const r = await KV.list({ prefix: FDOC_PREFIX, limit: 1000, cursor });
    await Promise.all(r.keys.map(async k => { if ((await KV.get(k.name)) === id) await KV.delete(k.name); }));
    cursor = r.list_complete ? undefined : r.cursor;
  } while (cursor);
  return jsonResp({ ok: true });
}

async function apiFolderRename(KV, req) {
  const { id, name } = await req.json();
  if (!id || !name?.trim()) return jsonResp({ error: 'Invalid params' }, 400);
  const v = await KV.get(FOLDER_PREFIX + id);
  if (v === null) return jsonResp({ error: 'Folder not found' }, 404);
  await KV.put(FOLDER_PREFIX + id, name.trim(), { metadata: { name: name.trim(), createdAt: Date.now() } });
  return jsonResp({ ok: true });
}

async function apiFolderMove(KV, req) {
  const { docKey, folderId } = await req.json();
  if (!docKey) return jsonResp({ error: 'Missing docKey' }, 400);
  if (folderId) await KV.put(FDOC_PREFIX + docKey, folderId);
  else          await KV.delete(FDOC_PREFIX + docKey);
  return jsonResp({ ok: true });
}

// ===== src/backend/xapi.js =====
// TEXT2KV Pro v17.0 — External REST API (/xapi/) router





function corsHeaders() {
  return {
    'Access-Control-Allow-Origin' : '*',
    'Access-Control-Allow-Methods': 'GET, PUT, PATCH, DELETE, POST, OPTIONS',
    'Access-Control-Allow-Headers': 'Content-Type, X-API-Key',
    'Access-Control-Max-Age'      : '86400',
  };
}

function corsPreflightResp() {
  return new Response(null, { status: 204, headers: corsHeaders() });
}

function corsJson(data, status = 200) {
  return new Response(JSON.stringify(data), {
    status,
    headers: { ...corsHeaders(), 'Content-Type': 'application/json' },
  });
}

async function routeXAPI(KV, sub, req, url) {
  const method = req.method.toUpperCase();
  const parts  = sub.replace(/^\/+|\/+$/g, '').split('/');

  // ── /xapi or /xapi/ → API index
  if (!parts[0] || parts[0] === '') {
    return corsJson({
      ok: true,
      version: 'v17',
      endpoints: [
        'GET    /xapi/docs',
        'GET    /xapi/docs/:key',
        'PUT    /xapi/docs/:key',
        'PATCH  /xapi/docs/:key   {op:"rename",newKey} | {op:"pin"} | {op:"move",folderId}',
        'DELETE /xapi/docs/:key',
        'GET    /xapi/docs/:key/share',
        'DELETE /xapi/docs/:key/share',
        'GET    /xapi/folders',
        'POST   /xapi/folders     {name}',
        'PATCH  /xapi/folders/:id {name}',
        'DELETE /xapi/folders/:id',
      ],
    });
  }

  // ── /xapi/docs
  if (parts[0] === 'docs') {
    // LIST  GET /xapi/docs
    if (parts.length === 1 && method === 'GET') {
      const res = await apiList(KV);
      const body = await res.json();
      return corsJson({ ok: true, data: body.items, total: body.items.length });
    }

    const key = parts.slice(1, parts[parts.length - 1] === 'share' ? -1 : undefined)
                     .map(decodeURIComponent).join('/');

    // /xapi/docs/:key/share
    if (parts[parts.length - 1] === 'share' && key) {
      // GET → get-or-create unique share
      if (method === 'GET') {
        const shareRes = await apiShare(KV, { json: async () => ({ key, days: 0, forceNew: false }) });
        const body = await shareRes.json();
        const shareUrl = url.origin + '/s/' + body.shareKey;
        return corsJson({ ok: true, data: { shareKey: body.shareKey, url: shareUrl, existed: body.existed } });
      }
      // DELETE → revoke all shares for this doc
      if (method === 'DELETE') {
        const sl = await KV.list({ prefix: SHARE_PREFIX });
        let deleted = 0;
        await Promise.all(sl.keys.map(async e => {
          if ((await KV.get(e.name)) === key) { await KV.delete(e.name); deleted++; }
        }));
        return corsJson({ ok: true, deleted });
      }
      return corsJson({ error: 'Method not allowed' }, 405);
    }

    if (!key) return corsJson({ error: 'Missing document key' }, 400);

    // GET /xapi/docs/:key  → read content
    if (method === 'GET') {
      const { value, metadata } = await KV.getWithMetadata(key);
      if (value === null) return corsJson({ error: 'Not found' }, 404);
      return corsJson({ ok: true, data: { key, value, metadata } });
    }

    // PUT /xapi/docs/:key  → create / overwrite
    if (method === 'PUT') {
      let value = '';
      const ct = req.headers.get('Content-Type') || '';
      if (ct.includes('application/json')) {
        const body = await req.json().catch(() => ({}));
        value = typeof body.value === 'string' ? body.value : (typeof body === 'string' ? body : JSON.stringify(body.value ?? ''));
      } else {
        value = await req.text();
      }
      const fakeReq = { json: async () => ({ key, value }) };
      const res = await apiSave(KV, fakeReq);
      const body = await res.json();
      return corsJson({ ok: true, data: { key, timestamp: body.timestamp } });
    }

    // PATCH /xapi/docs/:key  → 内容编辑 + 元数据操作
    if (method === 'PATCH') {
      let body;
      try { body = await req.json(); } catch { return corsJson({ error: 'Invalid JSON' }, 400); }
      const op = body.op || '';

      // ── 内容级操作
      const CONTENT_OPS = ['append', 'prepend', 'replace', 'insert', 'delete_lines'];
      if (CONTENT_OPS.includes(op)) {
        const { value: current, metadata } = await KV.getWithMetadata(key);
        if (current === null) return corsJson({ error: 'Not found' }, 404);
        let updated = current;

        if (op === 'append') {
          if (typeof body.value !== 'string') return corsJson({ error: 'value (string) required' }, 400);
          const sep = typeof body.separator === 'string' ? body.separator : '\n';
          updated = current.length > 0 ? current + sep + body.value : body.value;
        }

        else if (op === 'prepend') {
          if (typeof body.value !== 'string') return corsJson({ error: 'value (string) required' }, 400);
          const sep = typeof body.separator === 'string' ? body.separator : '\n';
          updated = current.length > 0 ? body.value + sep + current : body.value;
        }

        else if (op === 'replace') {
          if (typeof body.from !== 'string' || typeof body.to !== 'string')
            return corsJson({ error: 'from and to (string) required' }, 400);
          if (!body.from) return corsJson({ error: 'from cannot be empty' }, 400);
          if (body.count === 1) {
            updated = current.replace(body.from, body.to);
          } else {
            updated = current.split(body.from).join(body.to);
          }
          const replacedCount = (current.split(body.from).length - 1);
          const fakeReq2 = { json: async () => ({ key, value: updated }) };
          const res2 = await apiSave(KV, fakeReq2);
          const rb2 = await res2.json();
          return corsJson({ ok: true, data: { key, replacedCount, timestamp: rb2.timestamp } });
        }

        else if (op === 'insert') {
          if (typeof body.line !== 'number' || body.line < 1)
            return corsJson({ error: 'line (number >= 1) required' }, 400);
          if (typeof body.value !== 'string')
            return corsJson({ error: 'value (string) required' }, 400);
          const lines = current.split('\n');
          const insertAt = Math.min(body.line - 1, lines.length);
          lines.splice(insertAt, 0, body.value);
          updated = lines.join('\n');
        }

        else if (op === 'delete_lines') {
          if (typeof body.from !== 'number' || typeof body.to !== 'number')
            return corsJson({ error: 'from and to (number, 1-based) required' }, 400);
          const lines = current.split('\n');
          const total = lines.length;
          const f = Math.max(1, Math.min(body.from, total));
          const t = Math.max(f, Math.min(body.to, total));
          lines.splice(f - 1, t - f + 1);
          updated = lines.join('\n');
          const deletedCount = t - f + 1;
          const fakeReq3 = { json: async () => ({ key, value: updated }) };
          const res3 = await apiSave(KV, fakeReq3);
          const rb3 = await res3.json();
          return corsJson({ ok: true, data: { key, deletedCount, newLineCount: lines.length, timestamp: rb3.timestamp } });
        }

        // 通用写回（append / prepend / insert 走这里）
        const fakeReq = { json: async () => ({ key, value: updated }) };
        const res = await apiSave(KV, fakeReq);
        const rb = await res.json();
        const newLines = updated.split('\n').length;
        return corsJson({ ok: true, data: { key, byteLength: updated.length, lineCount: newLines, timestamp: rb.timestamp } });
      }

      // ── 元数据操作
      if (op === 'rename') {
        if (!body.newKey) return corsJson({ error: 'newKey required' }, 400);
        const fakeReq = { json: async () => ({ oldKey: key, newKey: body.newKey }) };
        try {
          await apiRename(KV, fakeReq);
          return corsJson({ ok: true, data: { oldKey: key, newKey: body.newKey } });
        } catch(e) { return corsJson({ error: e.message }, 409); }
      }

      if (op === 'pin') {
        const fakeReq = { json: async () => ({ key }) };
        const res = await apiPin(KV, fakeReq);
        const rb = await res.json();
        return corsJson({ ok: true, data: { key, pinned: rb.pinned } });
      }

      if (op === 'move') {
        const fakeReq = { json: async () => ({ docKey: key, folderId: body.folderId || null }) };
        await apiFolderMove(KV, fakeReq);
        return corsJson({ ok: true, data: { key, folderId: body.folderId || null } });
      }

      return corsJson({ error: 'Unknown op. Valid ops: append|prepend|replace|insert|delete_lines|rename|pin|move' }, 400);
    }

    // DELETE /xapi/docs/:key
    if (method === 'DELETE') {
      const fakeReq = { json: async () => ({ key }) };
      await apiDelete(KV, fakeReq);
      return corsJson({ ok: true, data: { key } });
    }

    return corsJson({ error: 'Method not allowed' }, 405);
  }

  // ── /xapi/folders
  if (parts[0] === 'folders') {
    // GET /xapi/folders
    if (parts.length === 1 && method === 'GET') {
      const res = await apiFolderList(KV);
      const body = await res.json();
      return corsJson({ ok: true, data: body });
    }

    // POST /xapi/folders  {name}
    if (parts.length === 1 && method === 'POST') {
      let body; try { body = await req.json(); } catch { return corsJson({ error: 'Invalid JSON' }, 400); }
      if (!body.name?.trim()) return corsJson({ error: 'name required' }, 400);
      const fakeReq = { json: async () => ({ name: body.name }) };
      const res = await apiFolderCreate(KV, fakeReq);
      const rb = await res.json();
      return corsJson({ ok: true, data: rb });
    }

    const folderId = decodeURIComponent(parts[1] || '');
    if (!folderId) return corsJson({ error: 'Missing folder id' }, 400);

    // PATCH /xapi/folders/:id  {name}
    if (method === 'PATCH') {
      let body; try { body = await req.json(); } catch { return corsJson({ error: 'Invalid JSON' }, 400); }
      if (!body.name?.trim()) return corsJson({ error: 'name required' }, 400);
      const fakeReq = { json: async () => ({ id: folderId, name: body.name }) };
      const res = await apiFolderRename(KV, fakeReq);
      if (!res.ok) return corsJson({ error: 'Folder not found' }, 404);
      return corsJson({ ok: true, data: { id: folderId, name: body.name } });
    }

    // DELETE /xapi/folders/:id
    if (method === 'DELETE') {
      const fakeReq = { json: async () => ({ id: folderId }) };
      await apiFolderDelete(KV, fakeReq);
      return corsJson({ ok: true, data: { id: folderId } });
    }

    return corsJson({ error: 'Method not allowed' }, 405);
  }

  return corsJson({ error: 'Unknown endpoint. See GET /xapi for endpoint list.' }, 404);
}

// ===== src/backend/api-router.js =====
// TEXT2KV Pro v17.0 — Internal API router (/api/)

import { apiList, apiSave, apiDelete, apiRename, apiPin, apiSaveTags,
         apiHistory, apiHistoryView, apiHistoryRestore, apiHistorySettingsGet, apiHistorySettingsSave } from './doc-api.js';



async function routeAPI(KV, api, req) {
  if (api === 'list')          return apiList(KV);
  if (api === 'save')          return apiSave(KV, req);
  if (api === 'delete')        return apiDelete(KV, req);
  if (api === 'rename')        return apiRename(KV, req);
  if (api === 'pin')           return apiPin(KV, req);
  if (api === 'share')         return apiShare(KV, req);
  if (api === 'doc-share')     return apiDocShare(KV, req);
  if (api === 'shares') {
    if (req.method === 'GET')    return apiListShares(KV);
    if (req.method === 'DELETE') return apiDeleteShare(KV, req);
  }
  if (api === 'folders') {
    if (req.method === 'GET')    return apiFolderList(KV);
    if (req.method === 'POST')   return apiFolderCreate(KV, req);
    if (req.method === 'DELETE') return apiFolderDelete(KV, req);
  }
  if (api === 'folder-rename') return apiFolderRename(KV, req);
  if (api === 'folder-move')   return apiFolderMove(KV, req);
  if (api === 'save-tags')     return apiSaveTags(KV, req);
  if (api === 'history')       return apiHistory(KV, req);
  if (api === 'history-view')  return apiHistoryView(KV, req);
  if (api === 'history-restore') return apiHistoryRestore(KV, req);
  if (api === 'history-settings') {
    if (req.method === 'GET')  return apiHistorySettingsGet(KV);
    if (req.method === 'POST') return apiHistorySettingsSave(KV, req);
  }
  return jsonResp({ error: 'Not found' }, 404);
}

// ===== src/backend/raw-doc.js =====
// TEXT2KV Pro v17.0 — Raw document direct link handler


async function rawDoc(KV, key) {
  let resolvedKey = key, ext = null;
  for (const e of Object.keys(EXT_MAP)) {
    if (key.endsWith('.' + e)) {
      const candidate = key.slice(0, -(e.length + 1));
      const exists = await KV.get(candidate);
      if (exists !== null) { resolvedKey = candidate; ext = e; break; }
    }
  }
  const content = await KV.get(resolvedKey);
  if (content === null) return null;
  const ct = ext ? EXT_MAP[ext] : 'text/plain; charset=utf-8';
  const headers = { 'Content-Type': ct, 'Access-Control-Allow-Origin': '*', 'Cache-Control': 'no-cache' };
  if (ext) headers['Content-Disposition'] = `inline; filename="${encodeURIComponent(resolvedKey)}.${ext}"`;
  return new Response(content, { headers });
}

// ===== src/backend/login-html.js =====
// TEXT2KV Pro v17.0 — Login page HTML (minimal, served by Worker)

function loginHTML(hasError) {
  return '<!DOCTYPE html><html><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>TEXT2KV</title>'
    + '<style>body{font-family:sans-serif;background:#f5f5f7;display:flex;height:100vh;align-items:center;justify-content:center;margin:0}'
    + '.card{background:#fff;padding:2.5rem;border-radius:16px;box-shadow:0 10px 30px rgba(0,0,0,.08);width:100%;max-width:320px;text-align:center}'
    + 'input{width:100%;box-sizing:border-box;padding:14px;margin:1.5rem 0;border:1px solid #ddd;border-radius:10px;font-size:16px;outline:none;transition:.2s}'
    + 'input:focus{border-color:#007aff}button{width:100%;padding:14px;background:#007aff;color:#fff;border:none;border-radius:10px;cursor:pointer;font-weight:600;font-size:16px}'
    + '.err{color:#ff3b30;font-size:13px;margin-top:12px}</style></head>'
    + '<body><div class="card"><h2>TEXT2KV</h2>'
    + '<form id="f"><input id="t" type="password" placeholder="AccessToken" autofocus>'
    + '<button type="submit">登入管理后台</button></form>'
    + (hasError ? '<p class="err">Token 校验失败</p>' : '')
    + '<script>document.getElementById("f").onsubmit=async e=>{e.preventDefault();'
    + 'const r=await fetch("/login",{method:"POST",headers:{"Content-Type":"application/json"},body:JSON.stringify({token:document.getElementById("t").value})});'
    + 'location.href=r.ok?"/":"/?error=1"}</script>'
    + '</div></body></html>';
}

// ===== src/backend/static-assets.js =====
// TEXT2KV Pro v17.0 — Static asset serving module
// Serves frontend files from KV namespace (ASSETS) or embedded fallback

// HTML for admin page — references external CSS/JS
const ADMIN_HTML = `<!DOCTYPE html>
<html lang="zh-CN">
<head>
  <meta charset="utf-8">
  <meta name="viewport" content="width=device-width,initial-scale=1,viewport-fit=cover">
  <title>TEXT2KV</title>
  <link rel="icon" href="https://tg.122238.xyz/1774094124136.png">
  <link rel="stylesheet" href="/static/admin.css">
  <script src="https://cdn.jsdelivr.net/npm/linkifyjs@4/dist/linkify.min.js"><\/script>
  <script src="https://cdn.jsdelivr.net/npm/linkify-html@4/dist/linkify-html.min.js"><\/script>
</head>
<body>
  <aside id="aside">
    <div class="tools">
      <div class="tool-row">
        <button class="btn bp" id="btnNew" title="新建文档" style="flex:1;gap:6px">
          <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5" stroke-linecap="round"><line x1="12" y1="5" x2="12" y2="19"/><line x1="5" y1="12" x2="19" y2="12"/></svg>新建</button>
        <button class="btn bs ibt" id="btnNewFolder" title="新建文件夹">
          <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"><path d="M22 19a2 2 0 0 1-2 2H4a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h5l2 3h9a2 2 0 0 1 2 2z"/><line x1="12" y1="11" x2="12" y2="17"/><line x1="9" y1="14" x2="15" y2="14"/></svg></button>
        <button class="btn bs ibt" id="btnShares" title="分享管理">
          <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"><circle cx="18" cy="5" r="3"/><circle cx="6" cy="12" r="3"/><circle cx="18" cy="19" r="3"/><line x1="8.59" y1="13.51" x2="15.42" y2="17.49"/><line x1="15.41" y1="6.51" x2="8.59" y2="10.49"/></svg></button>
        <button class="btn bs ibt" id="btnSettings" title="设置">
          <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"><circle cx="12" cy="12" r="3"/><path d="M19.4 15a1.65 1.65 0 0 0 .33 1.82l.06.06a2 2 0 0 1-2.83 2.83l-.06-.06a1.65 1.65 0 0 0-1.82-.33 1.65 1.65 0 0 0-1 1.51V21a2 2 0 0 1-4 0v-.09A1.65 1.65 0 0 0 9 19.4a1.65 1.65 0 0 0-1.82.33l-.06.06a2 2 0 0 1-2.83-2.83l.06-.06A1.65 1.65 0 0 0 4.68 15a1.65 1.65 0 0 0-1.51-1H3a2 2 0 0 1 0-4h.09A1.65 1.65 0 0 0 4.6 9a1.65 1.65 0 0 0-.33-1.82l-.06-.06a2 2 0 0 1 2.83-2.83l.06.06A1.65 1.65 0 0 0 9 4.68a1.65 1.65 0 0 0 1-1.51V3a2 2 0 0 1 4 0v.09a1.65 1.65 0 0 0 1 1.51 1.65 1.65 0 0 0 1.82-.33l.06-.06a2 2 0 0 1 2.83 2.83l-.06.06A1.65 1.65 0 0 0 19.4 9a1.65 1.65 0 0 0 1.51 1H21a2 2 0 0 1 0 4h-.09a1.65 1.65 0 0 0-1.51 1z"/></svg></button>
      </div>
      <div id="sPanel"></div>
      <div style="position:relative">
        <div class="search-box">
          <input type="text" id="si" class="si" placeholder="搜索文档名/摘要/拼音..." autocomplete="off">
          <button type="button" id="sc" class="sc">\u00d7</button>
        </div>
        <div class="rdrop" id="rdrop"></div>
      </div>
      <div id="searchStatus"></div>
    </div>
    <div id="list"></div>
  </aside>
  <main id="main">
    <header>
      <div style="display:flex;align-items:center;gap:12px">
        <button id="mbtn" class="btn bs">\u2630</button>
        <b id="curTitle">TEXT2KV</b>
      </div>
      <div id="controls" style="display:none;gap:8px">
        <button class="btn bs" id="findOpenBtn" title="查找替换">\ud83d\udd0e 查找</button>
        <button class="btn bs" id="pvBtn">\ud83d\udd17 预览链接</button>
        <button class="btn bp" id="btnSave">保存</button>
        <button class="btn bs" id="btnRename">重命名</button>
      </div>
    </header>
    <div class="welcome" id="welcome"><h3>欢迎使用 TEXT2KV</h3><p>点击左侧文档或新建一个</p></div>
    <div class="ew" id="ew">
      <div id="findBar"><div>
        <input type="text" id="findInput" placeholder="查找\u2026" style="flex:1;min-width:80px;padding:5px 8px;border:1px solid var(--bd);border-radius:6px;font-size:13px;outline:none" autocomplete="off">
        <input type="text" id="replaceInput" placeholder="替换为\u2026" style="width:100px;padding:5px 8px;border:1px solid var(--bd);border-radius:6px;font-size:13px;outline:none" autocomplete="off">
        <button class="btn bs ibt" id="findPrev" title="上一个">\u25b2</button>
        <button class="btn bs ibt" id="findNext" title="下一个">\u25bc</button>
        <button class="btn bs ibt" id="findReplace" title="替换">替换</button>
        <button class="btn bs ibt" id="findReplaceAll" title="全部替换">全部</button>
        <span id="findStatus" style="font-size:12px;color:#888;min-width:60px"></span>
        <button class="btn bs ibt" id="findClose" title="关闭 (Esc)" style="margin-left:auto">\u00d7</button>
      </div></div>
      <div class="editor-shell" id="editorShell"><div class="line-nums" id="lineNums">1</div><textarea id="editor" placeholder="在这里输入内容..."></textarea></div>
      <div id="preview"></div>
    </div>
  </main>
  <div class="menu" id="docMenu">
    <div class="mi" data-action="view">查看原文</div>
    <div class="mi" data-action="viewShare">查看分享</div>
    <div class="msep"></div>
    <div class="mi" data-action="pin">置顶 / 取消置顶</div>
    <div class="mi" data-action="copy">获取分享链接</div>
    <div class="mi" data-action="shareCustom">自定义分享（新建）</div>
    <div class="msep"></div>
    <div class="mi" data-action="editTags">\ud83c\udff7\ufe0f 编辑标签</div>
    <div class="mi" data-action="moveToFolder">移入文件夹</div>
    <div class="mi" data-action="removeFromFolder">移出文件夹</div>
    <div class="msep"></div>
    <div class="mi" data-action="rename">重命名</div>
    <div class="mi" data-action="history">\ud83d\udd50 历史版本</div>
    <div class="mi" data-action="download">下载文件</div>
    <div class="mi red" data-action="delete">彻底删除</div>
  </div>
  <div class="menu" id="shareMenu">
    <div class="mi" data-saction="openShare">打开分享链接</div>
    <div class="mi" data-saction="openDoc">打开原文</div>
    <div class="msep"></div>
    <div class="mi" data-saction="copy">复制分享链接</div>
    <div class="mi" data-saction="copyDirect">复制原文直链</div>
    <div class="mi" data-saction="qr">二维码</div>
    <div class="mi red" data-saction="delete">注销分享</div>
  </div>
  <div id="toast"></div>
  <div class="modal" id="sharesModal"><div class="mc"><div class="mh"><span>\ud83d\udd17 分享管理</span><span class="mclose" data-close="sharesModal">\u00d7</span></div><div class="mb" id="sharesList"></div><div class="share-pager" id="sharesPager"></div></div></div>
  <div class="modal" id="qrModal" style="z-index:6000"><div class="mc" style="max-width:320px"><div class="mh"><span>\ud83d\udcf1 二维码</span><span class="mclose" data-close="qrModal">\u00d7</span></div><div class="qrc" id="qrc"></div></div></div>
  <div class="modal" id="mvModal"><div class="mc"><div class="mh"><span>\ud83d\udcc1 移入文件夹</span><span class="mclose" data-close="mvModal">\u00d7</span></div><div class="mb" id="mvList"></div></div></div>
  <div class="modal" id="dsModal"><div class="mc" style="max-width:620px"><div class="mh"><span id="dsTitle">分享信息</span><span class="mclose" data-close="dsModal">\u00d7</span></div><div class="mb" id="dsBody"></div></div></div>
  <div class="modal" id="tagsModal"><div class="mc" style="max-width:440px"><div class="mh"><span>\ud83c\udff7\ufe0f 编辑标签</span><span class="mclose" data-close="tagsModal">\u00d7</span></div><div class="mb" style="padding:20px"><div id="tagsExisting" style="display:flex;flex-wrap:wrap;gap:6px;margin-bottom:14px"></div><div style="display:flex;gap:8px;margin-bottom:12px"><input id="tagsInput" type="text" placeholder="输入新标签，回车添加" style="flex:1;padding:8px 10px;border:1px solid var(--bd);border-radius:8px;font-size:13px;outline:none"><button id="tagsAddBtn" class="btn bp" style="flex-shrink:0">添加</button></div><div id="tagsCurrent" style="display:flex;flex-wrap:wrap;gap:6px;min-height:32px;margin-bottom:16px;padding:8px;background:#f8f9fa;border-radius:8px;border:1px solid var(--bd)"></div><div style="display:flex;justify-content:flex-end;gap:8px"><button id="tagsCancelBtn" class="btn bs">取消</button><button id="tagsSaveBtn" class="btn bp">保存</button></div></div></div></div>
  <div class="modal" id="tagMgrModal"><div class="mc"><div class="mh"><span>\ud83c\udff7\ufe0f 标签管理</span><span class="mclose" data-close="tagMgrModal">\u00d7</span></div><div class="tm-toolbar"><div class="tm-info" id="tagMgrInfo"></div><button class="tm-btn" id="tagMgrRefresh">刷新</button></div><div class="mb" id="tagMgrBody"></div></div></div>
  <div class="modal" id="histModal"><div class="mc" id="histMc"><div class="mh"><span id="histTitle">\ud83d\udd50 历史版本</span><span class="mclose" data-close="histModal">\u00d7</span></div><div class="mb" id="histBody"></div></div></div>
  <script type="module" src="/static/admin.js"><\/script>
</body>
</html>`;

// Content-Type map for static assets
const CT_MAP = {
  css: 'text/css; charset=utf-8',
  js: 'application/javascript; charset=utf-8',
  html: 'text/html; charset=utf-8',
  json: 'application/json; charset=utf-8',
  png: 'image/png',
  jpg: 'image/jpeg',
  svg: 'image/svg+xml',
  ico: 'image/x-icon',
};

/**
 * Serve a static asset.
 * First tries ASSETS KV namespace, then falls back to embedded content.
 */
async function serveStatic(request, env) {
  const url = new URL(request.url);
  const path = url.pathname.replace(/^\/static\/+/, ''); // strip /static/ prefix
  const ext = path.split('.').pop().toLowerCase();
  const ct = CT_MAP[ext] || 'application/octet-stream';

  // Try ASSETS KV namespace first
  if (env.ASSETS) {
    const content = await env.ASSETS.get(path, { type: 'arrayBuffer' });
    if (content) {
      return new Response(content, {
        headers: {
          'Content-Type': ct,
          'Cache-Control': 'public, max-age=31536000, immutable',
          'Access-Control-Allow-Origin': '*',
        },
      });
    }
  }

  // Fallback: serve admin.html for the root admin page
  if (path === 'admin.html' || path === '') {
    return new Response(ADMIN_HTML, {
      headers: { 'Content-Type': 'text/html; charset=utf-8' },
    });
  }

  return new Response('Not Found', { status: 404 });
}

/**
 * Return the admin HTML page
 */
function getAdminHTML() {
  return ADMIN_HTML;
}

// ===== src/backend/entry.js =====
// TEXT2KV Pro v17.0 — Worker entry point (modular version)










default {
  async fetch(request, env) {
    try {
      const TOKEN   = env.TOKEN || DEFAULT_TOKEN;
      const MAX_AGE = getMaxAge(env);
      if (!env.KV) return text500('KV Namespace not bound');

      const url  = new URL(request.url);
      const path = url.pathname.replace(/^\/+/, '');
      const cookie = getCookie(request, AUTH_COOKIE);

      // ── Static assets (/static/*) ──────────────────────────────────────
      if (path.startsWith('static/')) {
        return serveStatic(request, env);
      }

      // ── Public share direct link (/s/*) ────────────────────────────────
      if (path.startsWith('s/')) {
        return handleShare(env.KV, path.slice(2));
      }

      // ── Login / Logout ─────────────────────────────────────────────────
      if (path === 'login'  && request.method === 'POST') return handleLogin(request, TOKEN, MAX_AGE);
      if (path === 'logout' && request.method === 'POST') return handleLogout();

      // ── External REST API (/xapi/*) ────────────────────────────────────
      if (path.startsWith('xapi/') || path === 'xapi') {
        if (request.method === 'OPTIONS') return corsPreflightResp();
        const apiKey = request.headers.get('X-API-Key') || url.searchParams.get('api_key') || '';
        if (apiKey !== TOKEN) return new Response(JSON.stringify({ error: 'Unauthorized', code: 401 }), {
          status: 401,
          headers: { 'Access-Control-Allow-Origin': '*', 'Content-Type': 'application/json' },
        });
        return routeXAPI(env.KV, path.slice(5), request, url);
      }

      // ── Auth check ─────────────────────────────────────────────────────
      const authed = await verifyAuth(cookie, TOKEN, MAX_AGE);
      if (!authed) {
        if (path.startsWith('api/')) return jsonResp({ error: 'Unauthorized' }, 401);
        return htmlResp(loginHTML(url.searchParams.get('error')));
      }

      // ── Internal API (/api/*) ──────────────────────────────────────────
      if (path.startsWith('api/')) return routeAPI(env.KV, path.slice(4), request);

      // ── Document direct link (with extension) ──────────────────────────
      if (path) {
        const resp = await rawDoc(env.KV, decodeURIComponent(path));
        if (resp) return resp;
      }

      // ── Admin dashboard ────────────────────────────────────────────────
      return htmlResp(getAdminHTML());

    } catch (err) {
      return text500(err.message);
    }
  }
};
