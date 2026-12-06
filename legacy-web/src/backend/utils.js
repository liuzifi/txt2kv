// TEXT2KV Pro v17.0 — Utility functions

import { SUMMARY_MAX } from './constants.js';

export function mkSummary(s) { return s.replace(/\s+/g, ' ').trim().slice(0, SUMMARY_MAX); }

export function mkShareKey(n = 16) {
  const b = new Uint8Array(Math.ceil(n / 2));
  crypto.getRandomValues(b);
  return Array.from(b, x => x.toString(16).padStart(2, '0')).join('').slice(0, n);
}

export function jsonResp(data, status = 200) {
  return new Response(JSON.stringify(data), {
    status,
    headers: { 'Content-Type': 'application/json' },
  });
}

export function htmlResp(html) {
  return new Response(html, {
    headers: { 'Content-Type': 'text/html; charset=utf-8' },
  });
}

export function text500(msg) {
  return new Response(msg, { status: 500 });
}

export function getCookie(req, name) {
  const h = req.headers.get('Cookie') || '';
  for (const p of h.split(';')) {
    const t = p.trim();
    if (t.startsWith(name + '=')) return decodeURIComponent(t.slice(name.length + 1));
  }
  return '';
}

export function getMaxAge(env) {
  const v = Number(env.SESSION_MAX_AGE_MS);
  return Number.isFinite(v) && v > 0 ? Math.floor(v) : 7 * 24 * 60 * 60 * 1000;
}
