// Cloudflare Pages Function: /api/stt-live — LIVE listening over a WebSocket.
// The phone connects here; this function connects on to Sarvam with the secret key (the key never
// reaches the phone) and passes messages both ways: audio from the phone, words back from Sarvam.
// GET without an upgrade -> { on } whether live listening is switched on.
import { realtimeUrl, shopTerms, allowLiveMessage, LIVE_MAX_MS } from '../../server/sarvam.js';
import { limiter, fromOwnSite, json, visitor } from '../../server/guard.js';

// one live session per order; a few a minute is plenty for one shop
const overLimit = limiter(6);

export async function onRequestGet({ request, env }) {
  if (request.headers.get('upgrade')?.toLowerCase() !== 'websocket') return json({ on: !!env.SARVAM_API_KEY });
  if (!env.SARVAM_API_KEY) return json({ ok: false, error: 'no-key' }, 503);
  if (!fromOwnSite(request)) return json({ ok: false, error: 'forbidden' }, 403);
  if (overLimit(visitor(request))) return json({ ok: false, error: 'busy' }, 429);

  const url = new URL(request.url);
  const upstreamUrl = realtimeUrl({ lang: url.searchParams.get('lang') || 'en-IN', terms: shopTerms(url.searchParams.get('terms')) }).replace(/^wss:/, 'https:');
  let up;
  try {
    up = (await fetch(upstreamUrl, { headers: { upgrade: 'websocket', 'api-subscription-key': env.SARVAM_API_KEY } })).webSocket;
  } catch { /* handled below */ }
  if (!up) return json({ ok: false, error: 'sarvam' }, 502);
  up.accept();

  const pair = new WebSocketPair();
  const [client, phone] = [pair[0], pair[1]];
  phone.accept();
  let closed = false;
  const closeBoth = (code = 1000, reason = '') => {
    if (closed) return;
    closed = true;
    try { phone.close(code, reason); } catch { /* already closed */ }
    try { up.close(code, reason); } catch { /* already closed */ }
  };
  const timer = setTimeout(() => closeBoth(1000, 'max-duration'), LIVE_MAX_MS);
  phone.addEventListener('message', (e) => { if (allowLiveMessage(e.data)) { try { up.send(e.data); } catch { closeBoth(1011); } } });
  up.addEventListener('message', (e) => { try { phone.send(e.data); } catch { closeBoth(1011); } });
  for (const ws of [phone, up]) {
    ws.addEventListener('close', () => { clearTimeout(timer); closeBoth(); });
    ws.addEventListener('error', () => { clearTimeout(timer); closeBoth(1011); });
  }
  return new Response(null, { status: 101, webSocket: client });
}
