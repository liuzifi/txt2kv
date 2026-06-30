// TEXT2KV Pro v17.0 — Document API handlers

import { FDOC_PREFIX, SHARE_PREFIX, HIST_PREFIX, SETTINGS_KEY, HIST_DAYS, HIST_MAX } from './constants.js';
import { mkSummary, mkShareKey, jsonResp } from './utils.js';

export async function apiList(KV) {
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

export async function apiSave(KV, req) {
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

export async function apiPin(KV, req) {
  const { key } = await req.json();
  const { value, metadata } = await KV.getWithMetadata(key);
  if (value === null) return jsonResp({ error: 'Not found' }, 404);
  const pinned = !(metadata?.pinned || false);
  await KV.put(key, value, { metadata: { ...metadata, pinned } });
  return jsonResp({ ok: true, pinned });
}

export async function apiDelete(KV, req) {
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

export async function apiRename(KV, req) {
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

export async function apiSaveTags(KV, req) {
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

export { getHistorySettings };

export async function apiHistory(KV, req) {
  const key = new URL(req.url).searchParams.get('key');
  if (!key) return jsonResp({ error: 'Missing key' }, 400);
  const snapList = await KV.list({ prefix: HIST_PREFIX + key + '_' });
  const versions = snapList.keys
    .sort((a, b) => (b.metadata?.ts || 0) - (a.metadata?.ts || 0))
    .map(k => ({ snapKey: k.name, ts: k.metadata?.ts || 0, summary: k.metadata?.summary || '' }));
  return jsonResp(versions);
}

export async function apiHistoryView(KV, req) {
  const snapKey = new URL(req.url).searchParams.get('snapKey');
  if (!snapKey) return jsonResp({ error: 'Missing snapKey' }, 400);
  if (!snapKey.startsWith(HIST_PREFIX)) return jsonResp({ error: 'Invalid snapKey' }, 400);
  const { value, metadata } = await KV.getWithMetadata(snapKey);
  if (value === null) return jsonResp({ error: 'Snapshot not found' }, 404);
  return jsonResp({ value, metadata: metadata || {} });
}

export async function apiHistoryRestore(KV, req) {
  const { key, snapKey } = await req.json();
  if (!key || !snapKey) return jsonResp({ error: 'Missing params' }, 400);
  const snapValue = await KV.get(snapKey);
  if (snapValue === null) return jsonResp({ error: 'Snapshot not found' }, 404);
  const fakeReq = { json: async () => ({ key, value: snapValue }) };
  return apiSave(KV, fakeReq);
}

export async function apiHistorySettingsGet(KV) {
  const s = await getHistorySettings(KV);
  return jsonResp({ historyDays: s.historyDays, historyMaxVersions: s.historyMaxVersions });
}

export async function apiHistorySettingsSave(KV, req) {
  const body = await req.json().catch(() => ({}));
  const days = Math.max(1, Math.min(3650, Math.floor(Number(body.historyDays)) || HIST_DAYS));
  const maxVersions = Math.max(1, Math.min(100, Math.floor(Number(body.historyMaxVersions)) || HIST_MAX));
  const settings = { historyDays: days, historyMaxVersions: maxVersions, updatedAt: Date.now() };
  await KV.put(SETTINGS_KEY, JSON.stringify(settings), { metadata: { updatedAt: settings.updatedAt } });
  return jsonResp({ ok: true, historyDays: days, historyMaxVersions: maxVersions });
}
