// TEXT2KV Pro v17.0 — External REST API (/xapi/) router

import { SHARE_PREFIX, EXT_MAP } from './constants.js';
import { apiList, apiSave, apiDelete, apiRename, apiPin } from './doc-api.js';
import { apiShare } from './share-api.js';
import { apiFolderList, apiFolderCreate, apiFolderRename, apiFolderDelete, apiFolderMove } from './folder-api.js';

function corsHeaders() {
  return {
    'Access-Control-Allow-Origin' : '*',
    'Access-Control-Allow-Methods': 'GET, PUT, PATCH, DELETE, POST, OPTIONS',
    'Access-Control-Allow-Headers': 'Content-Type, X-API-Key',
    'Access-Control-Max-Age'      : '86400',
  };
}

export function corsPreflightResp() {
  return new Response(null, { status: 204, headers: corsHeaders() });
}

function corsJson(data, status = 200) {
  return new Response(JSON.stringify(data), {
    status,
    headers: { ...corsHeaders(), 'Content-Type': 'application/json' },
  });
}

export async function routeXAPI(KV, sub, req, url) {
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
