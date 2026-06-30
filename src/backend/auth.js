// TEXT2KV Pro v17.0 — Authentication module

import { AUTH_COOKIE, DEFAULT_MAX_AGE } from './constants.js';
import { jsonResp } from './utils.js';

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

export async function verifyAuth(cookie, token, maxAge) {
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

export async function handleLogin(req, token, maxAge) {
  let body = {};
  try { body = await req.json(); } catch { return jsonResp({ error: 'Bad request' }, 400); }
  if ((body.token || '') !== token) return jsonResp({ error: 'Token 校验失败' }, 401);
  return new Response(JSON.stringify({ ok: true }), {
    status: 200,
    headers: { 'Content-Type': 'application/json', 'Set-Cookie': await buildCookie(token, maxAge) },
  });
}

export function handleLogout() {
  return new Response(JSON.stringify({ ok: true }), {
    status: 200,
    headers: {
      'Content-Type': 'application/json',
      'Set-Cookie': `${AUTH_COOKIE}=; Path=/; HttpOnly; Secure; SameSite=Strict; Max-Age=0`,
    },
  });
}
