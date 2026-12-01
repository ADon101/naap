// Cloudflare Pages Function: /api/tts
// POST { text, lang } -> { ok, audio (base64 mp3), mime } in Sarvam's Tamil, Hindi or English voice.
import { synthesize } from '../../server/sarvam.js';
import { limiter, fromOwnSite, json, visitor } from '../../server/guard.js';

const overLimit = limiter(20);

export async function onRequestPost({ request, env }) {
  if (!env.SARVAM_API_KEY) return json({ ok: false, error: 'no-key' }, 503);
  if (!fromOwnSite(request)) return json({ ok: false, error: 'forbidden' }, 403);
  if (overLimit(visitor(request))) return json({ ok: false, error: 'busy' }, 429);
  const raw = await request.text();
  if (raw.length > 12_000) return json({ ok: false, error: 'too-large' }, 413);
  let body;
  try { body = JSON.parse(raw); } catch { return json({ ok: false, error: 'bad-input' }, 400); }
  const out = await synthesize({ apiKey: env.SARVAM_API_KEY, text: body?.text, lang: body?.lang });
  return json(out, out.ok ? 200 : out.status || 502);
}
