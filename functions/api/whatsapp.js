// Cloudflare Pages Function: /api/whatsapp  (COMING LATER — see server/whatsapp.js)
// GET  -> { on } whether WhatsApp Business sending is set up on this server
// POST { kind: 'slip' | 'ready', order, lang, shop } -> { ok, sent }
// While WHATSAPP_TOKEN / WHATSAPP_PHONE_NUMBER_ID are not set, it answers { ok: true, sent: false }
// and the app shows its on-screen note instead.
import { sendWhatsApp, whatsappOn } from '../../server/whatsapp.js';
import { limiter, fromOwnSite, json, visitor } from '../../server/guard.js';

// a shop sends a handful of messages an hour, never dozens a minute
const overLimit = limiter(10);

export function onRequestGet({ env }) {
  return json({ on: whatsappOn(env) });
}

export async function onRequestPost({ request, env }) {
  if (!fromOwnSite(request)) return json({ ok: false, error: 'forbidden' }, 403);
  if (overLimit(visitor(request))) return json({ ok: false, error: 'busy' }, 429);
  const raw = await request.text();
  if (raw.length > 20_000) return json({ ok: false, error: 'too-large' }, 413);
  let body;
  try { body = JSON.parse(raw); } catch { return json({ ok: false, error: 'bad-input' }, 400); }
  if (!body || !['slip', 'ready'].includes(body.kind) || typeof body.order !== 'object') return json({ ok: false, error: 'bad-input' }, 400);
  const out = await sendWhatsApp({ env, kind: body.kind, order: body.order, lang: body.lang, shop: body.shop });
  return json(out, out.ok ? 200 : out.status || 502);
}
