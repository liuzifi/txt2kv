// TEXT2KV Pro v17.0 — Worker entry point (modular version)

import { DEFAULT_TOKEN, AUTH_COOKIE } from './constants.js';
import { getCookie, getMaxAge, jsonResp, htmlResp, text500 } from './utils.js';
import { verifyAuth, handleLogin, handleLogout } from './auth.js';
import { routeAPI } from './api-router.js';
import { routeXAPI, corsPreflightResp } from './xapi.js';
import { handleShare } from './share-api.js';
import { rawDoc } from './raw-doc.js';
import { loginHTML } from './login-html.js';
import { serveStatic, getAdminHTML, initEmbeddedAssets } from './static-assets.js';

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
