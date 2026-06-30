// TEXT2KV Pro v17.0 — Folder API handlers

import { FOLDER_PREFIX, FDOC_PREFIX } from './constants.js';
import { mkShareKey, jsonResp } from './utils.js';

export async function apiFolderList(KV) {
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

export async function apiFolderCreate(KV, req) {
  const { name } = await req.json();
  if (!name?.trim()) return jsonResp({ error: 'Name required' }, 400);
  const id = 'f_' + mkShareKey(12);
  await KV.put(FOLDER_PREFIX + id, name.trim(), { metadata: { name: name.trim(), createdAt: Date.now() } });
  return jsonResp({ ok: true, id, name: name.trim() });
}

export async function apiFolderDelete(KV, req) {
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

export async function apiFolderRename(KV, req) {
  const { id, name } = await req.json();
  if (!id || !name?.trim()) return jsonResp({ error: 'Invalid params' }, 400);
  const v = await KV.get(FOLDER_PREFIX + id);
  if (v === null) return jsonResp({ error: 'Folder not found' }, 404);
  await KV.put(FOLDER_PREFIX + id, name.trim(), { metadata: { name: name.trim(), createdAt: Date.now() } });
  return jsonResp({ ok: true });
}

export async function apiFolderMove(KV, req) {
  const { docKey, folderId } = await req.json();
  if (!docKey) return jsonResp({ error: 'Missing docKey' }, 400);
  if (folderId) await KV.put(FDOC_PREFIX + docKey, folderId);
  else          await KV.delete(FDOC_PREFIX + docKey);
  return jsonResp({ ok: true });
}
