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

// Embedded fallback assets (will be populated by build script)
let EMBEDDED_CSS = '';
let EMBEDDED_JS = '';
let EMBEDDED_HTML = '';

/**
 * Initialize embedded assets from build output.
 * Called once at Worker startup.
 */
function initEmbeddedAssets(css, js, html) {
  EMBEDDED_CSS = css;
  EMBEDDED_JS = js;
  EMBEDDED_HTML = html;
}

/**
 * Get the admin HTML page.
 * Uses embedded HTML with references to /static/ assets.
 */
function getAdminHTML() {
  return EMBEDDED_HTML || ADMIN_HTML_FALLBACK;
}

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

  // Fallback: serve embedded assets
  if (path === 'admin.css' && EMBEDDED_CSS) {
    return new Response(EMBEDDED_CSS, {
      headers: { 'Content-Type': 'text/css; charset=utf-8', 'Cache-Control': 'no-cache' },
    });
  }
  if (path === 'admin.js' && EMBEDDED_JS) {
    return new Response(EMBEDDED_JS, {
      headers: { 'Content-Type': 'application/javascript; charset=utf-8', 'Cache-Control': 'no-cache' },
    });
  }
  if ((path === 'admin.html' || path === '') && EMBEDDED_HTML) {
    return new Response(EMBEDDED_HTML, {
      headers: { 'Content-Type': 'text/html; charset=utf-8' },
    });
  }

  return new Response('Not Found', { status: 404 });
}

// Fallback HTML — minimal version without embedded assets
const ADMIN_HTML_FALLBACK = `<!DOCTYPE html>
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
  <script src="/static/admin.js"><\/script>
</body>
</html>`;


// ===== src/backend/entry.js =====
// TEXT2KV Pro v17.0 — Worker entry point (modular version)


export default {
  async fetch(request, env) {
    // Initialize embedded assets on first request
    if (!initEmbeddedAssets._done) {
      initEmbeddedAssets._done = true;
    }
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


// ===== 嵌入的前端资源 =====
initEmbeddedAssets(
  `:root{--p:#007aff;--bg:#fff;--sb:#f8f9fa;--bd:#eaeaea;--tx:#1d1d1f;--red:#ff3b30}
body{margin:0;font-family:-apple-system,BlinkMacSystemFont,sans-serif;background:var(--bg);color:var(--tx);display:flex;height:100vh;overflow:hidden}
aside{width:280px;background:var(--sb);border-right:1px solid var(--bd);display:flex;flex-direction:column;transition:.3s;flex-shrink:0}
aside.open{transform:translateX(0)!important}
.tools{padding:15px;display:flex;flex-direction:column;gap:10px;border-bottom:1px solid var(--bd);position:relative}
.tool-row{display:flex;gap:8px}
.btn{padding:7px 14px;border-radius:6px;border:none;cursor:pointer;font-size:13px;font-weight:500;display:inline-flex;align-items:center;gap:4px}
.ibt{padding:7px 10px;flex-shrink:0}
.bp{background:var(--p);color:#fff}.bs{background:#eee;color:inherit}
.search-box{display:flex;align-items:center;gap:8px;padding:0 10px;border:1px solid var(--bd);border-radius:8px;background:#fff;transition:.2s}
.search-box:focus-within{border-color:var(--p);box-shadow:0 0 0 3px rgba(0,122,255,.08)}
.si{flex:1;padding:8px 0;border:none;font-size:13px;outline:none;background:transparent}
.sc{border:none;background:transparent;color:#999;cursor:pointer;font-size:16px;line-height:1;padding:0;display:none}
.sc.show{display:block}
#searchStatus{font-size:12px;color:#8a8a8e;min-height:16px;padding:0 2px}
mark.hl{background:rgba(255,204,0,.45);border-radius:3px;padding:0 1px}
.empty{text-align:center;padding:40px 18px;color:#999;font-size:13px;line-height:1.7}
.empty strong{display:block;color:#666;font-size:14px;margin-bottom:4px}
.sug-wrap{display:flex;flex-wrap:wrap;gap:6px;justify-content:center;margin-top:10px}
.sug{background:#f0f7ff;color:var(--p);border-radius:20px;padding:3px 10px;font-size:12px;cursor:pointer;border:1px solid rgba(0,122,255,.2)}
.sug:hover{background:rgba(0,122,255,.12)}
/* Recent dropdown */
.rdrop{position:absolute;top:100%;left:0;right:0;background:#fff;border:1px solid var(--bd);border-radius:8px;box-shadow:0 6px 18px rgba(0,0,0,.1);z-index:3000;display:none;margin-top:4px}
.rdrop.show{display:block}
.rhead{padding:6px 12px;font-size:11px;color:#aaa;display:flex;justify-content:space-between;border-bottom:1px solid #f5f5f5}
.rhead button{border:none;background:none;color:#aaa;font-size:11px;cursor:pointer;padding:0}
.ritem{padding:8px 12px;font-size:13px;cursor:pointer;display:flex;align-items:center;gap:8px}
.ritem:hover,.ritem.kf{background:#f0f7ff;color:var(--p)}
.ritem .rt{flex:1;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
.ritem .rd{border:none;background:none;color:transparent;font-size:14px;cursor:pointer;padding:2px 4px;border-radius:4px}
.ritem:hover .rd,.ritem.kf .rd{color:#bbb}
.ritem .rd:hover{color:var(--red)!important;background:rgba(255,59,48,.08)}
/* List */
#list{flex:1;overflow-y:auto;padding:10px}
/* Folder */
.fhd{display:flex;align-items:center;gap:6px;padding:6px 8px;border-radius:8px;cursor:pointer;font-size:13px;font-weight:600;color:#555;user-select:none;transition:.15s}
.fhd:hover{background:rgba(0,0,0,.04)}
.ftog{font-size:10px;color:#aaa;transition:.2s;width:12px;text-align:center;display:inline-block}
.ftog.open{transform:rotate(90deg)}
.fn{flex:1;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
.fcnt{font-size:11px;color:#aaa;font-weight:400}
.fbtns{display:none;gap:2px}
.fhd:hover .fbtns{display:flex}
.fbn{border:none;background:none;color:#aaa;cursor:pointer;font-size:12px;padding:2px 4px;border-radius:4px}
.fbn:hover{background:rgba(0,0,0,.08);color:#333}
.fbn.del:hover{background:rgba(255,59,48,.1);color:var(--red)}
.fdocs{padding-left:16px;display:none}
.fdocs.open{display:block}
.ughead{font-size:11px;color:#aaa;padding:6px 8px 2px;font-weight:600;letter-spacing:.5px}
/* Doc item */
.item{padding:12px;border-radius:8px;margin-bottom:6px;cursor:pointer;border:1px solid transparent;background:#fff;display:flex;justify-content:space-between;align-items:center;transition:.2s}
.item:hover{border-color:#ddd}.item.active{border-color:var(--p);background:#f0f7ff}
.item.kf{border-color:var(--p);background:#f0f7ff;outline:2px solid rgba(0,122,255,.25)}
.ii{overflow:hidden;flex:1}
.it{font-weight:600;font-size:14px;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
.is{font-size:12px;opacity:.72;margin-top:4px;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
.id{font-size:11px;opacity:.4;margin-top:4px}
.im{padding:6px 10px;color:var(--p);cursor:pointer;user-select:none;font-size:12px;font-weight:700;border-radius:4px}
.im:hover{background:rgba(0,122,255,.1)}
/* Main */
main{flex:1;display:flex;flex-direction:column;min-width:0;position:relative}
header{padding:12px 20px;border-bottom:1px solid var(--bd);display:flex;justify-content:space-between;align-items:center;height:56px;box-sizing:border-box}
.ew{flex:1;display:none;background:#fff;overflow:hidden;flex-direction:column;position:relative}
.editor-shell{flex:1;display:flex;min-height:0;background:#fff;overflow:hidden}
.line-nums{width:48px;flex-shrink:0;padding:25px 8px 25px 0;box-sizing:border-box;border-right:1px solid var(--bd);background:#fafafa;color:#aaa;font-family:Menlo,monospace;font-size:14px;line-height:1.6;text-align:right;white-space:pre;overflow:hidden;user-select:none}
.editor-shell.no-ln .line-nums{display:none}
textarea{flex:1;width:100%;border:none;padding:25px;font-family:Menlo,monospace;font-size:14px;line-height:1.6;resize:none;outline:none;box-sizing:border-box;overflow-y:auto;transition:background .2s,box-shadow .2s}
textarea:focus{background:#fffffe;box-shadow:inset 0 0 0 2px rgba(0,122,255,.18)}
#preview{flex:1;display:none;padding:25px;font-family:Menlo,monospace;font-size:14px;line-height:1.6;box-sizing:border-box;overflow-y:auto;white-space:pre-wrap;word-break:break-all}
#preview a{color:var(--p);text-decoration:underline}
#pvBtn{padding:6px 13px;border-radius:20px;border:1px solid var(--bd);background:#fff;color:var(--p);font-size:12px;font-weight:600;cursor:pointer;transition:.15s}
#pvBtn:hover{background:var(--p);color:#fff;border-color:var(--p)}
.welcome{flex:1;display:flex;flex-direction:column;align-items:center;justify-content:center;color:#aaa;background:#fafafa}
/* Menus */
.menu{position:fixed;background:#fff;border:1px solid var(--bd);border-radius:10px;box-shadow:0 10px 25px rgba(0,0,0,.15);z-index:5000;display:none;width:165px;max-height:calc(100vh - 20px);overflow-y:auto;overflow-x:hidden;padding:5px 0;box-sizing:border-box}
.mi{padding:10px 16px;font-size:13px;cursor:pointer;transition:.2s;color:var(--tx)}
.mi:hover{background:#f0f7ff;color:var(--p)}
.mi.red{color:var(--red)}.mi.red:hover{background:rgba(255,59,48,.05)}
.msep{height:1px;background:var(--bd);margin:3px 0}
/* Toast */
#toast{position:fixed;bottom:25px;left:50%;transform:translateX(-50%) translateY(100px);background:rgba(0,0,0,.85);color:#fff;padding:10px 24px;border-radius:30px;font-size:13px;transition:.3s;z-index:9999;pointer-events:none}
#toast.show{transform:translateX(-50%) translateY(0)}
/* Modal */
.modal{position:fixed;inset:0;background:rgba(0,0,0,.5);display:none;align-items:center;justify-content:center;z-index:2000}
.mc{background:#fff;width:95%;max-width:850px;border-radius:14px;box-shadow:0 25px 50px rgba(0,0,0,.25);overflow:hidden}
.mh{padding:18px 24px;border-bottom:1px solid #eee;display:flex;justify-content:space-between;align-items:center;font-weight:700}
.mb{max-height:500px;overflow-y:auto}
#sharesModal .mc{display:flex;flex-direction:column;max-height:88vh}
#sharesList{max-height:none;flex:1;overflow-y:auto;overflow-x:auto}
#sharesList table{min-width:640px}
#sharesList th{position:sticky;top:0;z-index:2}
.share-pager{display:flex;align-items:center;justify-content:space-between;gap:10px;padding:10px 16px;border-top:1px solid #eee;background:#fff;flex-wrap:wrap}
.share-page-info{font-size:12px;color:#888}
.share-page-ctrl{display:flex;align-items:center;gap:6px;flex-wrap:wrap}
.share-page-btn{padding:5px 10px;border:1px solid var(--bd);border-radius:6px;background:#f8f9fa;font-size:12px;cursor:pointer;transition:.15s}
.share-page-btn:hover:not(:disabled){background:#e8f0fe;border-color:var(--p);color:var(--p)}
.share-page-btn:disabled{opacity:.45;cursor:not-allowed}
.share-page-size{padding:4px 8px;border:1px solid var(--bd);border-radius:6px;background:#fff;font-size:12px;outline:none}
.mclose{cursor:pointer;font-size:24px;line-height:1}
table{width:100%;border-collapse:collapse}th,td{padding:14px 15px;border-bottom:1px solid #f0f0f0;text-align:left;font-size:13px}
th{background:#f8f9fa;color:#666;font-weight:600}
.dkc{max-width:140px;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;font-weight:600}
.dkc.openable{color:var(--p);cursor:pointer;text-decoration:none}
.dkc.openable:hover{text-decoration:underline}
.lnk{max-width:250px;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;color:var(--p);text-decoration:none;display:block}
.lnk:hover{text-decoration:underline}
.ab{color:var(--p);cursor:pointer;font-weight:600;display:inline-flex;align-items:center;gap:2px;white-space:nowrap}
.ab:hover{opacity:.8}
/* Tag manager */
#tagMgrModal .mc{max-width:760px;display:flex;flex-direction:column;max-height:88vh}
#tagMgrBody{max-height:none;flex:1;overflow-y:auto;padding:10px 0}
.tm-toolbar{display:flex;align-items:center;justify-content:space-between;gap:10px;padding:10px 18px;border-bottom:1px solid #f0f0f0;background:#fafafa}
.tm-info{font-size:12px;color:#888}
.tm-row{display:flex;align-items:center;gap:10px;padding:12px 18px;border-bottom:1px solid #f0f0f0}
.tm-tag{flex:1;min-width:0;font-weight:700;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
.tm-count{font-size:12px;color:#888;white-space:nowrap}
.tm-actions{display:flex;gap:6px;flex-wrap:wrap;justify-content:flex-end}
.tm-btn{padding:5px 10px;border-radius:6px;border:1px solid var(--bd);background:#f8f9fa;font-size:12px;cursor:pointer;transition:.15s;white-space:nowrap}
.tm-btn:hover{background:#e8f0fe;border-color:var(--p);color:var(--p)}
.tm-btn.del{border-color:#ffd0cc;color:var(--red)}
.tm-btn.del:hover{background:rgba(255,59,48,.06)}
/* QR */
.qrc{padding:30px;text-align:center}
.qrc img{border-radius:8px}
.qrurl{font-size:12px;color:#666;word-break:break-all;margin-top:8px;padding:0 10px}
/* Doc share modal */
#dsModal{z-index:5500}
.sc-card{padding:16px 20px;border-bottom:1px solid #f0f0f0}
.sc-card:last-child{border-bottom:none}
.sc-url{font-size:12px;color:var(--p);word-break:break-all;text-decoration:none}
.sc-url:hover{text-decoration:underline}
.sc-meta{font-size:11px;color:#999;margin-top:6px}
.sc-acts{display:flex;gap:8px;margin-top:10px;flex-wrap:wrap}
.sc-btn{padding:5px 12px;border-radius:6px;border:1px solid var(--bd);background:#f8f9fa;font-size:12px;cursor:pointer;transition:.15s}
.sc-btn:hover{background:#e8f0fe;border-color:var(--p);color:var(--p)}
.sc-btn.del{border-color:#ffd0cc;color:var(--red)}
.sc-btn.del:hover{background:rgba(255,59,48,.06)}
/* Folder picker */
#mvModal .mc{max-width:360px}
.fp-item{padding:12px 20px;cursor:pointer;font-size:13px;display:flex;align-items:center;gap:8px;border-bottom:1px solid #f0f0f0;transition:.15s}
.fp-item:hover{background:#f0f7ff;color:var(--p)}
/* History modal */
#histModal .mc{max-width:760px}
.hv-item{padding:14px 20px;border-bottom:1px solid #f0f0f0;display:flex;align-items:center;gap:12px}
.hv-item:last-child{border-bottom:none}
.hv-info{flex:1;min-width:0}
.hv-ts{font-size:13px;font-weight:600;color:var(--tx)}
.hv-sum{font-size:12px;color:#888;margin-top:3px;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
.hv-actions{display:flex;gap:8px;flex-wrap:wrap;justify-content:flex-end}
.hv-btn{padding:5px 13px;border-radius:6px;border:1px solid var(--bd);background:#f8f9fa;font-size:12px;cursor:pointer;white-space:nowrap;transition:.15s}
.hv-btn:hover{background:#e8f0fe;border-color:var(--p);color:var(--p)}
.hv-preview{margin:0 20px 14px;padding:12px;border:1px solid var(--bd);border-radius:8px;background:#fafafa;font-family:Menlo,monospace;font-size:12px;line-height:1.6;white-space:pre-wrap;word-break:break-all;max-height:260px;overflow:auto;display:none}
/* Settings panel */
#sPanel{display:none;position:absolute;top:56px;left:10px;right:10px;background:#fff;border:1px solid var(--bd);border-radius:10px;box-shadow:0 8px 24px rgba(0,0,0,.13);z-index:4000;padding:14px 16px;max-height:calc(100vh - 76px);overflow-y:auto;overflow-x:hidden;box-sizing:border-box;overscroll-behavior:contain}
.sp-row{display:flex;align-items:center;justify-content:space-between;padding:8px 0;border-bottom:1px solid #f0f0f0;gap:10px}
.sp-label{font-size:13px}
.sp-seg{display:flex;border:1px solid var(--bd);border-radius:6px;overflow:hidden;flex-shrink:0}
.sp-seg button{padding:5px 12px;font-size:12px;border:none;cursor:pointer;transition:.15s}
.sp-sml{font-size:12px;color:#888}
.sp-num{width:64px;padding:4px 8px;font-size:12px;border:1px solid var(--bd);border-radius:6px;outline:none;text-align:center;transition:.15s}
.sp-num:focus{border-color:var(--p)}
.sp-con{padding:4px 10px;font-size:12px;background:var(--p);color:#fff;border:none;border-radius:6px;cursor:pointer}
.sp-h{font-size:12px;font-weight:600;color:#888;margin:12px 0 8px;letter-spacing:.5px}
.ext-row{display:flex;gap:6px;flex-wrap:wrap;margin-top:4px}
.eb{padding:3px 10px;border-radius:12px;border:1px solid var(--bd);font-size:11px;cursor:pointer;background:#f8f9fa;transition:.15s}
.eb.on{background:var(--p);color:#fff;border-color:var(--p)}
/* Mobile */
#mbtn{display:none}
#findOpenBtn{display:none}
@media(max-width:768px){aside{position:fixed;height:100%;z-index:1500;transform:translateX(-100%);box-shadow:5px 0 15px rgba(0,0,0,.1)}#sPanel{position:fixed;top:62px;left:8px;right:8px;max-height:calc(100vh - 78px)}
.dkc{max-width:70px;font-size:12px}.lnk{max-width:120px;font-size:12px}
th,td{padding:10px 8px;font-size:12px}.mc{width:98%}#mbtn{display:block}#findOpenBtn{display:inline-flex}
header{padding:10px 12px}#controls{gap:6px!important;flex-wrap:wrap;justify-content:flex-end}#controls .btn{padding:6px 10px;font-size:12px}
#findBar{position:sticky;top:0;z-index:20;padding:8px;background:#fff;box-shadow:0 2px 10px rgba(0,0,0,.06)}
#findBar>div{width:100%}#findInput{min-width:110px!important}#replaceInput{width:110px!important;flex:1}}

#findBar{display:none;border-bottom:1px solid var(--bd);padding:8px 12px;background:#f8f9fa;flex-shrink:0;flex-wrap:wrap}
#findBar>div{display:flex;gap:6px;align-items:center;flex-wrap:wrap}
`,
  `(function() {
"use strict";


// ===== src/frontend/state.js =====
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

  docs, folders, current, menuTarget, currentShareKey, currentShareOriginalKey,
  searchState, renderedList, virtShown, kbdIdx, kbdMode, previewMode,
  currentFolderFilter, isDirty, isLoading, sharesCache, sharesPage, sharesPageSize,
  ls, EXTS, defaultExt, openMode, namingMode, pageSize, autosaveMs, fontSize,
  showLineNums, historyDays, historyMaxVersions, historySettingsLoaded, autosaveTid,
};

// Mutable state setters
function setDocs(d) { docs = d; }
function setFolders(f) { folders = f; }
function setCurrent(c) { current = c; }
function setMenuTarget(m) { menuTarget = m; }
function setCurrentShareKey(k) { currentShareKey = k; }
function setCurrentShareOriginalKey(k) { currentShareOriginalKey = k; }
function setSearchState(s) { searchState = s; }
function setRenderedList(r) { renderedList = r; }
function setVirtShown(v) { virtShown = v; }
function setKbdIdx(i) { kbdIdx = i; }
function setKbdMode(m) { kbdMode = m; }
function setPreviewMode(p) { previewMode = p; }
function setCurrentFolderFilter(f) { currentFolderFilter = f; }
function setIsDirty(d) { isDirty = d; }
function setIsLoading(l) { isLoading = l; }
function setSharesCache(c) { sharesCache = c; }
function setSharesPage(p) { sharesPage = p; }
function setSharesPageSize(s) { sharesPageSize = s; }
function setDefaultExt(e) { defaultExt = e; }
function setOpenMode(m) { openMode = m; }
function setNamingMode(m) { namingMode = m; }
function setPageSize(s) { pageSize = s; }
function setAutosaveMs(m) { autosaveMs = m; }
function setFontSize(s) { fontSize = s; }
function setShowLineNums(s) { showLineNums = s; }
function setHistoryDays(d) { historyDays = d; }
function setHistoryMaxVersions(v) { historyMaxVersions = v; }
function setHistorySettingsLoaded(l) { historySettingsLoaded = l; }
function setAutosaveTid(t) { autosaveTid = t; }

// Doc index helpers
function patchDoc(f) {
  const i = docs.findIndex(d => d.key === f.key);
  if (i === -1) docs.unshift(idx(f)); else docs[i] = idx({ ...docs[i], ...f });
  docs.sort((a, b) => { if (a.pinned !== b.pinned) return a.pinned ? -1 : 1; return b.ts - a.ts; });
}

function removeDoc(key) {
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
  if (cp >= 48 && cp <= 122 && /^[a-zA-Z0-9]\$/.test(ch)) return ch.toLowerCase();
  if (cp < 0x4e00 || cp > 0x9fff) return '';
  if (PM.has(ch)) return PM.get(ch);
  let r = '';
  for (let i = PB.length - 1; i >= 0; i--) if (PC.compare(ch, PB[i]) >= 0) { r = PI[i]; break; }
  PM.set(ch, r); return r;
}

function toPyi(s) { let o = ''; for (const c of String(s || '')) o += pyi(c); return o; }

function idx(d) {
  return { ...d, _kl: d.key.toLowerCase(), _sl: (d.summary || '').toLowerCase(), _ki: toPyi(d.key), _si: toPyi(d.summary || ''), _tl: (d.tags || []).join(' ').toLowerCase() };
}


// ===== src/frontend/utils.js =====
// TEXT2KV Pro v17.0 — Frontend utility functions


/* ── Escape (HTML entity encoding) ── */
const AMP = '\\x26amp;';
const LT  = '\\x26lt;';
const GT  = '\\x26gt;';
const QUOT = '\\x26quot;';
const APOS = '\\x26#39;';

function esc(v) {
  return String(v ?? '')
    .replace(/&/g, AMP)
    .replace(/</g, LT)
    .replace(/>/g, GT)
    .replace(/"/g, QUOT)
    .replace(/'/g, APOS);
}

/* ── Highlight ── */
function hlField(raw, state) {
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
async function api(path, body = null, method = 'GET') {
  if (body && method === 'GET') method = 'POST';
  const res = await fetch('/api/' + path, { method, body: body ? JSON.stringify(body) : null });
  const data = await res.json();
  if (data.error) throw new Error(data.error);
  return data;
}

/* ── Toast ── */
function notify(msg) {
  const t = document.getElementById('toast');
  t.textContent = msg; t.classList.add('show');
  setTimeout(() => t.classList.remove('show'), 2200);
}

/* ── Share URL ── */
function shareUrl(sk, ext) { return location.origin + '/s/' + sk + '.' + (ext || 'txt'); }
function directUrl(key, ext) { return location.origin + '/' + encodeURIComponent(key) + '.' + (ext || 'txt'); }

/* ── Clipboard ── */
async function copy(text) { try { await navigator.clipboard.writeText(text); } catch {} }

/* ── QR ── */
function showQR(url) {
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
function openModal(id) { document.getElementById(id).style.display = 'flex'; }
function closeModal(id) { document.getElementById(id).style.display = 'none'; }

function initModals() {
  document.querySelectorAll('.mclose').forEach(el => {
    el.addEventListener('click', () => closeModal(el.dataset.close));
  });
  ['sharesModal', 'qrModal', 'mvModal', 'dsModal', 'tagsModal', 'tagMgrModal', 'histModal'].forEach(id => {
    document.getElementById(id).addEventListener('click', e => { if (e.target === e.currentTarget) closeModal(id); });
  });
}


// ===== src/frontend/search.js =====
// TEXT2KV Pro v17.0 — Search module


const siEl = document.getElementById('si');
const scEl = document.getElementById('sc');
let searchTid = null;

function getSiEl() { return siEl; }
function getScEl() { return scEl; }

function buildState(q) {
  const nq = (q || '').trim().toLowerCase();
  return { q: (q || '').trim(), nq, qi: toPyi(nq), has: !!nq };
}

function applySearch(raw) {
  setSearchState(buildState(raw));
  syncUrl(searchState.q);
  setVirtShown(pageSize);
  setKbdIdx(-1);

  let base = docs;
  if (searchState.currentFolderFilter === 'none') base = docs.filter(d => !d.folderId);
  else if (searchState.currentFolderFilter) base = docs.filter(d => d.folderId === searchState.currentFolderFilter);

  // Support tag:xxx filter
  const tagFilter = searchState.nq.startsWith('tag:') ? searchState.nq.slice(4).trim() : '';
  const normalQ = tagFilter ? '' : searchState.nq;
  const normalQi = tagFilter ? '' : searchState.qi;

  if (!searchState.has) { setRenderedList(base); }
  else {
    setRenderedList(base.filter(d => {
      if (tagFilter) return (d.tags || []).some(t => t.toLowerCase().includes(tagFilter));
      const nm = d._kl.includes(normalQ) || d._sl.includes(normalQ) || d._tl.includes(normalQ);
      const pm = normalQi && (d._ki.includes(normalQi) || d._si.includes(normalQi));
      return nm || pm;
    }));
  }
  updateStatus();
  renderList();
}

function updateStatus() {
  const el = document.getElementById('searchStatus');
  scEl.classList.toggle('show', !!searchState.q);
  if (!searchState.q) el.textContent = docs.length ? '全部文档 · 共' + docs.length + '条' : '全部文档';
  else el.textContent = '「' + searchState.q + '」· 命中' + renderedList.length + '/' + docs.length;
}

function handleSearch(imm) {
  const q = siEl.value;
  if (searchTid) clearTimeout(searchTid);
  if (imm) { applySearch(q); return; }
  searchTid = setTimeout(() => applySearch(q), 180);
}

function initSearch() {
  siEl.addEventListener('input', () => handleSearch(false));
  siEl.addEventListener('focus', showRecent);
  siEl.addEventListener('blur', () => setTimeout(hideRecent, 150));
  siEl.addEventListener('keydown', handleSearchKey);
  scEl.addEventListener('click', () => { siEl.value = ''; handleSearch(true); siEl.focus(); });
}

function syncUrl(q) {
  const u = new URL(location.href);
  if (q) u.searchParams.set('q', q); else u.searchParams.delete('q');
  history.replaceState(null, '', u.toString());
}

/* ── Recent searches ── */
const RK = 't2kv_recent', RM = 8;
function loadRecent() { try { return JSON.parse(ls.get(RK) || '[]'); } catch { return []; } }
function saveRecent(q) {
  if (!q) return;
  let l = loadRecent().filter(x => x !== q); l.unshift(q); if (l.length > RM) l = l.slice(0, RM);
  ls.set(RK, JSON.stringify(l));
}
function delRecent(q) { ls.set(RK, JSON.stringify(loadRecent().filter(x => x !== q))); renderRecent(); }
function clearRecent() { ls.del(RK); renderRecent(); }

function renderRecent() {
  const dd = document.getElementById('rdrop');
  const list = loadRecent();
  if (!list.length) { dd.classList.remove('show'); return; }
  dd.innerHTML = '';
  const hd = document.createElement('div'); hd.className = 'rhead';
  const hs = document.createElement('span'); hs.textContent = '最近搜索';
  const hb = document.createElement('button'); hb.textContent = '清空';
  hb.addEventListener('mousedown', e => { e.preventDefault(); clearRecent(); });
  hd.appendChild(hs); hd.appendChild(hb); dd.appendChild(hd);

  list.forEach(q => {
    const row = document.createElement('div'); row.className = 'ritem';
    const ico = document.createElement('span'); ico.textContent = '🕐';
    const txt = document.createElement('span'); txt.className = 'rt'; txt.textContent = q;
    const del = document.createElement('button'); del.className = 'rd'; del.textContent = '×';
    del.addEventListener('mousedown', e => { e.preventDefault(); e.stopPropagation(); delRecent(q); });
    row.addEventListener('mousedown', e => { e.preventDefault(); siEl.value = q; saveRecent(q); applySearch(q); hideRecent(); });
    row.appendChild(ico); row.appendChild(txt); row.appendChild(del); dd.appendChild(row);
  });
  dd.classList.add('show');
}

function showRecent() { if (!siEl.value.trim()) renderRecent(); }
function hideRecent() {
  document.getElementById('rdrop').classList.remove('show');
  setKbdIdx(-1); setKbdMode('list');
}

function handleSearchKey(e) {
  const dd = document.getElementById('rdrop');
  const ddv = dd.classList.contains('show');
  if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
    e.preventDefault();
    if (ddv) {
      setKbdMode('recent');
      const items = dd.querySelectorAll('.ritem');
      if (!items.length) return;
      items.forEach(x => x.classList.remove('kf'));
      const newIdx = e.key === 'ArrowDown' ? Math.min(kbdIdx + 1, items.length - 1) : Math.max(kbdIdx - 1, 0);
      setKbdIdx(newIdx);
      items[newIdx].classList.add('kf'); items[newIdx].scrollIntoView({ block: 'nearest' });
    } else {
      setKbdMode('list');
      const items = document.getElementById('list').querySelectorAll('.item');
      if (!items.length) return;
      items.forEach(x => x.classList.remove('kf'));
      const newIdx = e.key === 'ArrowDown' ? Math.min(kbdIdx + 1, items.length - 1) : Math.max(kbdIdx - 1, 0);
      setKbdIdx(newIdx < 0 ? 0 : newIdx);
      items[newIdx < 0 ? 0 : newIdx].classList.add('kf'); items[newIdx < 0 ? 0 : newIdx].scrollIntoView({ block: 'nearest' });
    }
    return;
  }
  if (e.key === 'Enter') {
    e.preventDefault();
    if (kbdMode === 'recent' && ddv) {
      const items = dd.querySelectorAll('.ritem');
      if (items[kbdIdx]) items[kbdIdx].dispatchEvent(new MouseEvent('mousedown'));
    } else {
      const items = document.getElementById('list').querySelectorAll('.item');
      if (items[kbdIdx]) { const k = items[kbdIdx].dataset.key; if (k) openDoc(k); }
      else { const q = siEl.value.trim(); if (q) { saveRecent(q); renderRecent(); } }
    }
    return;
  }
  if (e.key === 'Escape') { siEl.value = ''; applySearch(''); if (ddv) hideRecent(); return; }
  setKbdIdx(-1); setKbdMode('list');
}



// ===== src/frontend/list.js =====
// TEXT2KV Pro v17.0 — List rendering module


function renderList() {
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
function setOpenDocFn(fn) { _openDoc = fn; }
function openDoc(key) { if (_openDoc) _openDoc(key); }


// ===== src/frontend/doc-actions.js =====
// TEXT2KV Pro v17.0 — Document actions (open, save, new, menu, rename, delete, etc.)


async function openDoc(key, forceEdit = false) {
  setCurrent(key);
  setIsDirty(false);
  document.getElementById('aside').classList.remove('open');
  document.getElementById('welcome').style.display = 'none';
  document.getElementById('ew').style.display = 'flex';
  document.getElementById('controls').style.display = 'flex';
  updateDirtyTitle();
  const editor = document.getElementById('editor');
  const shell = document.getElementById('editorShell');
  const pv = document.getElementById('preview');
  const pvBtn = document.getElementById('pvBtn');

  if (!forceEdit && openMode === 'preview') {
    setPreviewMode(true); shell.style.display = 'none'; pv.style.display = 'block'; pvBtn.textContent = '✏️ 编辑';
  } else {
    setPreviewMode(false); pv.style.display = 'none'; shell.style.display = 'flex'; pvBtn.textContent = '🔗 预览链接';
  }
  editor.value = '正在加载...';
  setIsLoading(true);
  clearTimeout(autosaveTid);
  try {
    const res = await fetch('/' + encodeURIComponent(key));
    editor.value = await res.text();
    updateLineNumbers();
    setIsLoading(false);
    setIsDirty(false); updateDirtyTitle();
    if (previewMode) refreshPreview(); else applySearch(searchState.q);
  } catch { setIsLoading(false); notify('读取失败'); }
  document.querySelectorAll('#list .item').forEach(el => el.classList.toggle('active', el.dataset.key === key));
}

// Need searchState for applySearch call in openDoc

async function saveDoc(silent = false) {
  if (!current || isLoading) return;
  const btn = document.getElementById('btnSave');
  if (!silent) { btn.disabled = true; btn.textContent = '...'; }
  try {
    const res = await api('save', { key: current, value: document.getElementById('editor').value });
    if (!silent) notify('已保存');
    setIsDirty(false); updateDirtyTitle();
    const newSum = document.getElementById('editor').value.replace(/\\s+/g, ' ').trim().slice(0, 120);
    patchDoc({ key: current, ts: res.timestamp || Date.now(), summary: newSum });
    applySearch(searchState.q);
    if (previewMode) refreshPreview();
  } catch { if (!silent) notify('保存失败'); }
  finally { if (!silent) { btn.disabled = false; btn.textContent = '保存'; } }
}

async function newDoc() {
  let name;
  if (namingMode === 'prompt') {
    name = prompt('请输入新文档名称：', '');
    if (name === null) return;
    name = name.trim();
    if (!name) { notify('名称不能为空'); return; }
    if (docs.find(d => d.key === name)) { notify('文档名已存在'); return; }
  } else {
    const ch = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789';
    name = ''; for (let i = 0; i < 4; i++) name += ch[Math.floor(Math.random() * ch.length)];
  }
  const res = await api('save', { key: name, value: '' });
  patchDoc({ key: name, ts: res.timestamp || Date.now(), summary: '', pinned: false, folderId: null, tags: [] });
  applySearch(searchState.q);
  openDoc(name, true);
}

/* ── Doc Menu ── */
function showDocMenu(e, key) {
  menuTarget = key;
  const menu = document.getElementById('docMenu');
  menu.style.display = 'block';
  menu.style.left = '0px';
  menu.style.top = '0px';
  menu.scrollTop = 0;
  const gap = 10;
  const rect = menu.getBoundingClientRect();
  let x = e.clientX - 155, y = e.clientY + gap;
  const maxX = window.innerWidth - rect.width - gap;
  const maxY = window.innerHeight - rect.height - gap;
  if (x < gap) x = gap;
  if (x > maxX) x = Math.max(gap, maxX);
  if (y > maxY) y = Math.max(gap, maxY);
  menu.style.left = x + 'px'; menu.style.top = y + 'px';
  document.getElementById('shareMenu').style.display = 'none';
}

async function doDocAction(action, key) {
  if (action === 'view') { window.open('/' + encodeURIComponent(key), '_blank'); return; }
  if (action === 'viewShare') { await showDocShare(key); return; }

  if (action === 'copy') {
    const res = await api('share', { key, days: 0, forceNew: false });
    const url = shareUrl(res.shareKey);
    await copy(url);
    notify(res.existed ? '已有分享链接，已复制' : '永久分享链接已复制');
    return;
  }

  if (action === 'shareCustom') {
    const d = prompt('有效期(天, 0=永久)：', '0');
    if (d === null) return;
    const days = parseInt(d, 10) || 0;
    const res = await api('share', { key, days, forceNew: true });
    const url = shareUrl(res.shareKey);
    await copy(url);
    notify('分享链接已复制');
    return;
  }

  if (action === 'pin') {
    const res = await api('pin', { key });
    notify(res.pinned ? '已置顶' : '已取消置顶');
    patchDoc({ key, pinned: res.pinned }); applySearch(searchState.q);
    return;
  }

  if (action === 'moveToFolder') {
    if (!folders.length) { notify('请先新建文件夹'); return; }
    const mvList = document.getElementById('mvList'); mvList.innerHTML = '';
    const doc = docs.find(d => d.key === key);
    folders.forEach(f => {
      const row = document.createElement('div'); row.className = 'fp-item';
      const ic = document.createElement('span'); ic.textContent = '📁';
      const nm = document.createElement('span'); nm.textContent = f.name + (doc && doc.folderId === f.id ? ' ✓' : '');
      if (doc && doc.folderId === f.id) { nm.style.color = 'var(--p)'; nm.style.fontWeight = '700'; }
      row.appendChild(ic); row.appendChild(nm);
      row.addEventListener('click', () => { closeModal('mvModal'); moveDocToFolder(key, f.id, f.name); });
      mvList.appendChild(row);
    });
    openModal('mvModal');
    return;
  }

  if (action === 'removeFromFolder') {
    const doc = docs.find(d => d.key === key);
    if (!doc || !doc.folderId) { notify('该文档不在任何文件夹中'); return; }
    await api('folder-move', { docKey: key, folderId: null });
    patchDoc({ key, folderId: null }); applySearch(searchState.q); notify('已移出文件夹');
    return;
  }

  if (action === 'editTags') {
    const doc = docs.find(d => d.key === key);
    openTagsModal(key, doc?.tags || []);
    return;
  }

  if (action === 'rename') {
    const n = prompt('请输入新名称：', key);
    if (!n || n === key) return;
    try {
      await api('rename', { oldKey: key, newKey: n });
      const old = docs.find(d => d.key === key);
      removeDoc(key);
      patchDoc({ key: n, ts: Date.now(), summary: old?.summary || '', pinned: old?.pinned || false, folderId: old?.folderId || null, tags: old?.tags || [] });
      if (current === key) { setCurrent(n); document.getElementById('curTitle').textContent = n; }
      applySearch(searchState.q); notify('重命名成功');
    } catch (ex) { notify('名称冲突或失败'); }
    return;
  }

  if (action === 'download') {
    const a = document.createElement('a');
    a.href = directUrl(key); a.download = key + '.' + (defaultExt || 'txt'); a.click();
    return;
  }

  if (action === 'history') {
    await showHistoryModal(key);
    return;
  }

  if (action === 'delete') {
    if (!confirm('⚠️ 确认彻底删除文档：\\n\\n【 ' + key + ' 】\\n\\n该操作不可恢复。')) return;
    await api('delete', { key });
    if (current === key) {
      setCurrent(null);
      document.getElementById('welcome').style.display = 'flex';
      document.getElementById('ew').style.display = 'none';
      document.getElementById('controls').style.display = 'none';
      document.getElementById('curTitle').textContent = 'TEXT2KV';
    }
    removeDoc(key); applySearch(searchState.q); notify('已删除');
  }
}

async function moveDocToFolder(key, fid, fname) {
  await api('folder-move', { docKey: key, folderId: fid });
  patchDoc({ key, folderId: fid }); applySearch(searchState.q); notify('已移入"' + fname + '"');
}

function initDocActions() {
  // Doc menu click handler
  document.getElementById('docMenu').addEventListener('click', async e => {
    const mi = e.target.closest('.mi'); if (!mi) return;
    const action = mi.dataset.action; if (!action) return;
    document.getElementById('docMenu').style.display = 'none';
    const key = menuTarget || current; if (!key) return;
    await doDocAction(action, key);
  });

  // Save button
  document.getElementById('btnSave').addEventListener('click', () => saveDoc());
  document.getElementById('btnRename').addEventListener('click', () => doDocAction('rename', current));

  // New doc button
  document.getElementById('btnNew').addEventListener('click', newDoc);

  // New folder button
  document.getElementById('btnNewFolder').addEventListener('click', async () => {
    const name = prompt('请输入文件夹名称：', '');
    if (!name?.trim()) return;
    try {
      const res = await api('folders', { name: name.trim() }, 'POST');
      folders.push({ id: res.id, name: res.name, createdAt: Date.now() });
      applySearch(searchState.q); notify('文件夹"' + res.name + '"已创建');
    } catch (e) { notify('创建失败：' + e.message); }
  });

  // Editor input handler
  document.getElementById('editor').addEventListener('input', () => {
    updateLineNumbers();
    if (current && !isDirty && !isLoading) { setIsDirty(true); updateDirtyTitle(); }
    if (!autosaveMs || !current || isLoading) return;
    clearTimeout(autosaveTid);
    setAutosaveTid(setTimeout(() => saveDoc(true), autosaveMs));
  });

  // Editor scroll sync
  document.getElementById('editor').addEventListener('scroll', () => {
    const ed = document.getElementById('editor'), ln = document.getElementById('lineNums');
    if (ln) ln.scrollTop = ed.scrollTop;
  });

  // Beforeunload
  window.addEventListener('beforeunload', e => { if (isDirty) { e.preventDefault(); e.returnValue = ''; } });

  // Global click to close menus
  window.addEventListener('click', () => {
    document.getElementById('docMenu').style.display = 'none';
    document.getElementById('shareMenu').style.display = 'none';
  });
}



// ===== src/frontend/editor.js =====
// TEXT2KV Pro v17.0 — Editor module (line numbers, preview, font, dirty title)


function updateDirtyTitle() {
  const title = document.getElementById('curTitle');
  if (!current) { title.textContent = 'TEXT2KV'; return; }
  title.textContent = isDirty ? '* ' + current : current;
}

function updateLineNumbers() {
  const ed = document.getElementById('editor');
  const ln = document.getElementById('lineNums');
  if (!ed || !ln) return;
  const count = Math.max(1, ed.value.split('\\n').length);
  let out = '';
  for (let i = 1; i <= count; i++) out += i + (i < count ? '\\n' : '');
  ln.textContent = out;
  ln.scrollTop = ed.scrollTop;
}

function applyLineNumbers() {
  const shell = document.getElementById('editorShell');
  if (shell) shell.classList.toggle('no-ln', !showLineNums);
  updateLineNumbers();
}

function applyFont() {
  const ed = document.getElementById('editor');
  const pv = document.getElementById('preview');
  const ln = document.getElementById('lineNums');
  if (ed) ed.style.fontSize = fontSize + 'px';
  if (pv) pv.style.fontSize = fontSize + 'px';
  if (ln) ln.style.fontSize = fontSize + 'px';
  updateLineNumbers();
}

function refreshPreview() {
  const pv = document.getElementById('preview');
  const text = document.getElementById('editor').value;
  if (typeof linkifyHtml === 'function') pv.innerHTML = linkifyHtml(text, { target: '_blank', rel: 'noopener noreferrer', defaultProtocol: 'https' });
  else pv.textContent = text;
}

function initEditor() {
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


// ===== src/frontend/settings.js =====
// TEXT2KV Pro v17.0 — Settings panel module


function buildSettingsPanel() {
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
      patchDoc({ key, ts: res.timestamp || Date.now(), summary: String(data[key] || '').replace(/\\s+/g, ' ').trim().slice(0, 120), tags: [] });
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

function initSettings() {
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


// ===== src/frontend/tags.js =====
// TEXT2KV Pro v17.0 — Tags management module


let tagsKey = null;
let tagsPending = [];

function openTagsModal(key, currentTags) {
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

function initTags() {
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

function openTagManager() {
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

function initTagManager() {
  document.getElementById('tagMgrRefresh').addEventListener('click', renderTagManager);
}


// ===== src/frontend/shares-ui.js =====
// TEXT2KV Pro v17.0 — Shares UI module


async function showDocShare(key) {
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

function initSharesUI() {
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
function setOpenDocFn(fn) { _openDoc = fn; }
function openDoc(key) { if (_openDoc) _openDoc(key); }


// ===== src/frontend/history-ui.js =====
// TEXT2KV Pro v17.0 — History UI module


async function showHistoryModal(key) {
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
function setOpenDocFn(fn) { _openDoc = fn; }


// ===== src/frontend/find-bar.js =====
// TEXT2KV Pro v17.0 — Find & Replace bar module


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

function initFindBar() {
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



// ===== src/frontend/admin.js =====
// TEXT2KV Pro v17.0 — Frontend main entry point


// Wire up deferred openDoc references
setOpenDocFn(openDoc);
setSharesOpenDocFn(openDoc);
setHistoryOpenDocFn(openDoc);

// Initialize all modules
initModals();
initSearch();
initDocActions();
initEditor();
initSettings();
initTags();
initTagManager();
initSharesUI();
initFindBar();

// Mobile sidebar
document.getElementById('mbtn').addEventListener('click', e => {
  e.stopPropagation();
  document.getElementById('aside').classList.toggle('open');
});
document.getElementById('main').addEventListener('click', () => {
  if (window.innerWidth <= 768) document.getElementById('aside').classList.remove('open');
});

// Touch gestures
(function () {
  let tx0 = 0, ty0 = 0, swipeStarted = false;

  document.addEventListener('touchstart', e => {
    tx0 = e.touches[0].clientX; ty0 = e.touches[0].clientY; swipeStarted = tx0 < 60;
  }, { passive: true });
  document.addEventListener('touchend', e => {
    if (!swipeStarted) return;
    const dx = e.changedTouches[0].clientX - tx0;
    const dy = Math.abs(e.changedTouches[0].clientY - ty0);
    if (dx > 50 && dy < 50) document.getElementById('aside').classList.add('open');
    swipeStarted = false;
  }, { passive: true });

  const aside = document.getElementById('aside');
  let ax0 = 0;
  aside.addEventListener('touchstart', e => { ax0 = e.touches[0].clientX; }, { passive: true });
  aside.addEventListener('touchend', e => {
    const dx = e.changedTouches[0].clientX - ax0;
    if (dx < -40) aside.classList.remove('open');
  }, { passive: true });

  // Long press on doc item → open context menu
  let lpTimer = null;
  const listEl = document.getElementById('list');
  listEl.addEventListener('touchstart', e => {
    const item = e.target.closest('.item');
    if (!item) return;
    lpTimer = setTimeout(() => {
      lpTimer = null;
      const k = item.dataset.key; if (!k) return;
      const touch = e.touches[0];
      const fakeEvt = { clientX: touch.clientX, clientY: touch.clientY, stopPropagation: () => {} };
      const { showDocMenu } = require('./doc-actions.js');
      showDocMenu(fakeEvt, k);
      if (navigator.vibrate) navigator.vibrate(40);
    }, 500);
  }, { passive: true });
  listEl.addEventListener('touchend', () => { clearTimeout(lpTimer); lpTimer = null; }, { passive: true });
  listEl.addEventListener('touchmove', () => { clearTimeout(lpTimer); lpTimer = null; }, { passive: true });
})();

// Keyboard shortcuts
window.addEventListener('keydown', e => {
  const ctrl = e.ctrlKey || e.metaKey;
  if (ctrl && e.key === 's') { e.preventDefault(); saveDoc(); return; }
  if (ctrl && e.key === 'f') {
    e.preventDefault();
    const findBarEl = document.getElementById('findBar');
    if (findBarEl.style.display === 'none') openFindBar();
    else { findBarEl.style.display = 'none'; document.getElementById('editor').focus(); }
    return;
  }
  if (ctrl && e.key === 'n') { e.preventDefault(); newDoc(); return; }
  if (ctrl && e.key === 'p') { e.preventDefault(); document.getElementById('si').focus(); document.getElementById('si').select(); return; }
  if (e.key === 'Escape' && document.getElementById('findBar').style.display !== 'none') {
    document.getElementById('findBar').style.display = 'none'; document.getElementById('editor').focus(); return;
  }
});

// ── INIT ──
async function init() {
  applyFont();
  const [listRes, foldersRes] = await Promise.all([api('list'), api('folders', null, 'GET')]);
  const rawDocs = Array.isArray(listRes) ? listRes : (listRes.items || []);
  setDocs(rawDocs.map(d => idx({ ...d, key: d.key, ts: d.ts || d.timestamp || 0, summary: d.summary || '', pinned: d.pinned || false, folderId: d.folderId || null, tags: d.tags || [] })));
  setFolders(Array.isArray(foldersRes) ? foldersRes : []);
  const q = new URL(location.href).searchParams.get('q') || '';
  if (q) document.getElementById('si').value = q;
  applySearch(q || document.getElementById('si').value);
  if (window.innerWidth <= 768) document.getElementById('aside').classList.add('open');
}

init();


})();
`,
  `<!DOCTYPE html>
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
          <button type="button" id="sc" class="sc">×</button>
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
        <button id="mbtn" class="btn bs">☰</button>
        <b id="curTitle">TEXT2KV</b>
      </div>
      <div id="controls" style="display:none;gap:8px">
        <button class="btn bs" id="findOpenBtn" title="查找替换">🔎 查找</button>
        <button class="btn bs" id="pvBtn">🔗 预览链接</button>
        <button class="btn bp" id="btnSave">保存</button>
        <button class="btn bs" id="btnRename">重命名</button>
      </div>
    </header>
    <div class="welcome" id="welcome"><h3>欢迎使用 TEXT2KV</h3><p>点击左侧文档或新建一个</p></div>
    <div class="ew" id="ew">
      <div id="findBar">
        <div>
          <input type="text" id="findInput" placeholder="查找…" style="flex:1;min-width:80px;padding:5px 8px;border:1px solid var(--bd);border-radius:6px;font-size:13px;outline:none" autocomplete="off">
          <input type="text" id="replaceInput" placeholder="替换为…" style="width:100px;padding:5px 8px;border:1px solid var(--bd);border-radius:6px;font-size:13px;outline:none" autocomplete="off">
          <button class="btn bs ibt" id="findPrev" title="上一个">▲</button>
          <button class="btn bs ibt" id="findNext" title="下一个">▼</button>
          <button class="btn bs ibt" id="findReplace" title="替换">替换</button>
          <button class="btn bs ibt" id="findReplaceAll" title="全部替换">全部</button>
          <span id="findStatus" style="font-size:12px;color:#888;min-width:60px"></span>
          <button class="btn bs ibt" id="findClose" title="关闭 (Esc)" style="margin-left:auto">×</button>
        </div>
      </div>
      <div class="editor-shell" id="editorShell"><div class="line-nums" id="lineNums">1</div><textarea id="editor" placeholder="在这里输入内容..."></textarea></div>
      <div id="preview"></div>
    </div>
  </main>

  <!-- Menus -->
  <div class="menu" id="docMenu">
    <div class="mi" data-action="view">查看原文</div>
    <div class="mi" data-action="viewShare">查看分享</div>
    <div class="msep"></div>
    <div class="mi" data-action="pin">置顶 / 取消置顶</div>
    <div class="mi" data-action="copy">获取分享链接</div>
    <div class="mi" data-action="shareCustom">自定义分享（新建）</div>
    <div class="msep"></div>
    <div class="mi" data-action="editTags">🏷 编辑标签</div>
    <div class="mi" data-action="moveToFolder">移入文件夹</div>
    <div class="mi" data-action="removeFromFolder">移出文件夹</div>
    <div class="msep"></div>
    <div class="mi" data-action="rename">重命名</div>
    <div class="mi" data-action="history">🕐 历史版本</div>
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

  <!-- Toast -->
  <div id="toast"></div>

  <!-- Modals -->
  <div class="modal" id="sharesModal"><div class="mc"><div class="mh"><span>🔗 分享管理</span><span class="mclose" data-close="sharesModal">×</span></div><div class="mb" id="sharesList"></div><div class="share-pager" id="sharesPager"></div></div></div>
  <div class="modal" id="qrModal" style="z-index:6000"><div class="mc" style="max-width:320px"><div class="mh"><span>📱 二维码</span><span class="mclose" data-close="qrModal">×</span></div><div class="qrc" id="qrc"></div></div></div>
  <div class="modal" id="mvModal"><div class="mc"><div class="mh"><span>📁 移入文件夹</span><span class="mclose" data-close="mvModal">×</span></div><div class="mb" id="mvList"></div></div></div>
  <div class="modal" id="dsModal"><div class="mc" style="max-width:620px"><div class="mh"><span id="dsTitle">分享信息</span><span class="mclose" data-close="dsModal">×</span></div><div class="mb" id="dsBody"></div></div></div>
  <div class="modal" id="tagsModal"><div class="mc" style="max-width:440px"><div class="mh"><span>🏷 编辑标签</span><span class="mclose" data-close="tagsModal">×</span></div><div class="mb" style="padding:20px"><div id="tagsExisting" style="display:flex;flex-wrap:wrap;gap:6px;margin-bottom:14px"></div><div style="display:flex;gap:8px;margin-bottom:12px"><input id="tagsInput" type="text" placeholder="输入新标签，回车添加" style="flex:1;padding:8px 10px;border:1px solid var(--bd);border-radius:8px;font-size:13px;outline:none"><button id="tagsAddBtn" class="btn bp" style="flex-shrink:0">添加</button></div><div id="tagsCurrent" style="display:flex;flex-wrap:wrap;gap:6px;min-height:32px;margin-bottom:16px;padding:8px;background:#f8f9fa;border-radius:8px;border:1px solid var(--bd)"></div><div style="display:flex;justify-content:flex-end;gap:8px"><button id="tagsCancelBtn" class="btn bs">取消</button><button id="tagsSaveBtn" class="btn bp">保存</button></div></div></div></div>
  <div class="modal" id="tagMgrModal"><div class="mc"><div class="mh"><span>🏷 标签管理</span><span class="mclose" data-close="tagMgrModal">×</span></div><div class="tm-toolbar"><div class="tm-info" id="tagMgrInfo"></div><button class="tm-btn" id="tagMgrRefresh">刷新</button></div><div class="mb" id="tagMgrBody"></div></div></div>
  <div class="modal" id="histModal"><div class="mc" id="histMc"><div class="mh"><span id="histTitle">🕐 历史版本</span><span class="mclose" data-close="histModal">×</span></div><div class="mb" id="histBody"></div></div></div>

  <script type="module" src="/static/admin.js"><\/script>
</body>
</html>
`
);
