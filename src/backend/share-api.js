// TEXT2KV Pro v17.0 — Share API handlers

import { SHARE_PREFIX } from './constants.js';
import { mkShareKey, jsonResp } from './utils.js';

export async function apiShare(KV, req) {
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

export async function apiDocShare(KV, req) {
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

export async function apiListShares(KV) {
  const sl = await KV.list({ prefix: SHARE_PREFIX });
  const list = await Promise.all(sl.keys.map(async e => ({
    shareKey  : e.name.slice(SHARE_PREFIX.length),
    originalKey: await KV.get(e.name),
    expiration: e.expiration ? new Date(e.expiration * 1000).toLocaleString() : '永久',
  })));
  return jsonResp(list);
}

export async function apiDeleteShare(KV, req) {
  const { shareKey } = await req.json();
  await KV.delete(SHARE_PREFIX + shareKey);
  return jsonResp({ ok: true });
}

export async function handleShare(KV, raw) {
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
