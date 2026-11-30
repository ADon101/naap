// Cloudflare Pages Function: /api/stt
// The Sarvam key lives in Cloudflare's secret settings as SARVAM_API_KEY and is read only here.
// GET  -> tells the app whether Sarvam listening/voice is switched on
// POST -> one piece of recorded speech (raw audio body, ?lang=ta-IN|en-IN) -> { ok, text }
import { transcribe, MAX_AUDIO, STT_MODEL, TTS_MODEL, shopTerms } from '../../server/sarvam.js';
import { limiter, fromOwnSite, json, visitor } from '../../server/guard.js';

// about one piece every 2 seconds of non-stop talk; over it -> 429
const overLimit = limiter(50);

export function onRequestGet({ env }) {
  return json({ on: !!env.SARVAM_API_KEY, stt: STT_MODEL, tts: TTS_MODEL });
}

export async function onRequestPost({ request, env }) {
  if (!env.SARVAM_API_KEY) return json({ ok: false, error: 'no-key' }, 503);
  if (!fromOwnSite(request)) return json({ ok: false, error: 'forbidden' }, 403);
  if (overLimit(visitor(request))) return json({ ok: false, error: 'busy' }, 429);
  if (Number(request.headers.get('content-length') || 0) > MAX_AUDIO) return json({ ok: false, error: 'too-large' }, 413);
  const audio = await request.arrayBuffer();
  const lang = new URL(request.url).searchParams.get('lang') || 'en-IN';
  const out = await transcribe({ apiKey: env.SARVAM_API_KEY, audio, mime: request.headers.get('content-type') || 'audio/webm', lang, terms: shopTerms(request.headers.get('x-naap-terms')) });
  return json(out, out.ok ? 200 : out.status || 502);
}
