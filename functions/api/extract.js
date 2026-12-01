// Cloudflare Pages Function: /api/extract
// The Anthropic key lives in Cloudflare's secret settings as ANTHROPIC_API_KEY and is read only here.
// GET  -> tells the app whether AI is switched on (a key is set)
// POST -> asks Claude to update the order: Haiku for the newest sentences, Sonnet for the final read
import { extractOrder, MODEL } from '../../server/extract.js';
import { limiter, fromOwnSite, json, visitor } from '../../server/guard.js';

// about one sentence every 1.5 s of non-stop talk
const overLimit = limiter(40);
// the careful whole-conversation read (the dearer model) is needed once per order: a few a minute at most
const overFinal = limiter(4);

export function onRequestGet({ env }) {
  return json({ ai: !!env.ANTHROPIC_API_KEY, model: MODEL });
}

export async function onRequestPost({ request, env }) {
  if (!env.ANTHROPIC_API_KEY) return json({ ok: false, error: 'no-key' }, 503);
  // only this site's own pages may use the key
  if (!fromOwnSite(request)) return json({ ok: false, error: 'forbidden' }, 403);
  if (overLimit(visitor(request))) return json({ ok: false, error: 'busy' }, 429);
  const raw = await request.text();
  if (raw.length > 40_000) return json({ ok: false, error: 'too-large' }, 413);
  let body;
  try {
    body = JSON.parse(raw);
  } catch {
    return json({ ok: false, error: 'bad-input' }, 400);
  }
  // past its limit, the final read quietly uses the fast model instead of the dearer one
  if (body?.final === true && overFinal(visitor(request))) body.final = false;
  const out = await extractOrder({ apiKey: env.ANTHROPIC_API_KEY, body });
  return json(out, out.ok ? 200 : out.status || 502);
}
