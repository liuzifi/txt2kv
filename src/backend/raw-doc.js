// TEXT2KV Pro v17.0 — Raw document direct link handler

import { EXT_MAP } from './constants.js';

export async function rawDoc(KV, key) {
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
