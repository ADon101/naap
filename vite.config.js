import { defineConfig, loadEnv } from 'vite';
import react from '@vitejs/plugin-react';
import { extractOrder, MODEL } from './server/extract.js';
import { WebSocket, WebSocketServer } from 'ws';
import { transcribe, synthesize, MAX_AUDIO, STT_MODEL, TTS_MODEL, shopTerms, realtimeUrl, allowLiveMessage, LIVE_MAX_MS } from './server/sarvam.js';
import { sendWhatsApp, whatsappOn } from './server/whatsapp.js';

/**
 * Local copy of the Cloudflare function /api/extract, so `npm run dev` works the same way.
 * Put ANTHROPIC_API_KEY in a file called .env.local (never committed). With no key, taking
 * orders is switched off and the app says so.
 */
function aiDevApi(apiKey) {
  return {
    name: 'naap-ai-dev-api',
    configureServer(server) {
      server.middlewares.use('/api/extract', async (req, res) => {
        const send = (data, status = 200) => {
          res.statusCode = status;
          res.setHeader('content-type', 'application/json; charset=utf-8');
          res.end(JSON.stringify(data));
        };
        if (req.method === 'GET') return send({ ai: !!apiKey, model: MODEL });
        if (req.method !== 'POST') return send({ ok: false }, 405);
        if (!apiKey) return send({ ok: false, error: 'no-key' }, 503);
        let raw = '';
        for await (const chunk of req) {
          raw += chunk;
          if (raw.length > 40_000) return send({ ok: false, error: 'too-large' }, 413);
        }
        let body;
        try { body = JSON.parse(raw); } catch { return send({ ok: false, error: 'bad-input' }, 400); }
        const out = await extractOrder({ apiKey, body });
        return send(out, out.ok ? 200 : out.status || 502);
      });
    },
  };
}

/** Local copy of /api/stt and /api/tts (Sarvam). Put SARVAM_API_KEY in .env.local. */
function sarvamDevApi(apiKey, wa = {}) {
  const send = (res, data, status = 200) => {
    res.statusCode = status;
    res.setHeader('content-type', 'application/json; charset=utf-8');
    res.end(JSON.stringify(data));
  };
  return {
    name: 'naap-sarvam-dev-api',
    configureServer(server) {
      // Local copy of /api/stt-live: the phone's WebSocket is passed on to Sarvam's live listening
      const wss = new WebSocketServer({ noServer: true });
      server.httpServer?.on('upgrade', (req, socket, head) => {
        if (!req.url?.startsWith('/api/stt-live')) return; // everything else (Vite's own reload socket) is left alone
        if (!apiKey) { socket.destroy(); return; }
        const url = new URL(req.url, 'http://x');
        wss.handleUpgrade(req, socket, head, (phone) => {
          const up = new WebSocket(realtimeUrl({ lang: url.searchParams.get('lang') || 'en-IN', terms: shopTerms(url.searchParams.get('terms')) }), { headers: { 'api-subscription-key': apiKey } });
          const waiting = [];
          let closed = false;
          const closeBoth = () => { if (closed) return; closed = true; try { phone.close(); } catch {} try { up.close(); } catch {} };
          const timer = setTimeout(closeBoth, LIVE_MAX_MS);
          up.on('open', () => { for (const m of waiting.splice(0)) up.send(m); });
          phone.on('message', (d) => { const m = d.toString(); if (!allowLiveMessage(m)) return; if (up.readyState === WebSocket.OPEN) up.send(m); else waiting.push(m); });
          up.on('message', (d) => { if (phone.readyState === WebSocket.OPEN) phone.send(d.toString()); });
          for (const ws of [phone, up]) { ws.on('close', () => { clearTimeout(timer); closeBoth(); }); ws.on('error', () => { clearTimeout(timer); closeBoth(); }); }
        });
      });
      server.middlewares.use('/api/stt-live', (req, res) => send(res, { on: !!apiKey }));
      server.middlewares.use('/api/stt', async (req, res) => {
        if (req.method === 'GET') return send(res, { on: !!apiKey, stt: STT_MODEL, tts: TTS_MODEL });
        if (req.method !== 'POST') return send(res, { ok: false }, 405);
        if (!apiKey) return send(res, { ok: false, error: 'no-key' }, 503);
        const parts = [];
        let size = 0;
        for await (const chunk of req) {
          size += chunk.length;
          if (size > MAX_AUDIO) return send(res, { ok: false, error: 'too-large' }, 413);
          parts.push(chunk);
        }
        const buf = Buffer.concat(parts);
        const lang = new URL(req.url, 'http://x').searchParams.get('lang') || 'en-IN';
        const out = await transcribe({ apiKey, audio: buf.buffer.slice(buf.byteOffset, buf.byteOffset + buf.length), mime: req.headers['content-type'], lang, terms: shopTerms(req.headers['x-naap-terms']) });
        return send(res, out, out.ok ? 200 : out.status || 502);
      });
      // WhatsApp Business (COMING LATER): off unless WHATSAPP_TOKEN and WHATSAPP_PHONE_NUMBER_ID are in .env.local
      server.middlewares.use('/api/whatsapp', async (req, res) => {
        if (req.method === 'GET') return send(res, { on: whatsappOn(wa) });
        if (req.method !== 'POST') return send(res, { ok: false }, 405);
        let raw = '';
        for await (const chunk of req) { raw += chunk; if (raw.length > 20_000) return send(res, { ok: false, error: 'too-large' }, 413); }
        let body;
        try { body = JSON.parse(raw); } catch { return send(res, { ok: false, error: 'bad-input' }, 400); }
        const out = await sendWhatsApp({ env: wa, kind: body?.kind, order: body?.order || {}, lang: body?.lang, shop: body?.shop });
        return send(res, out, out.ok ? 200 : out.status || 502);
      });
      server.middlewares.use('/api/tts', async (req, res) => {
        if (req.method !== 'POST') return send(res, { ok: false }, 405);
        if (!apiKey) return send(res, { ok: false, error: 'no-key' }, 503);
        let raw = '';
        for await (const chunk of req) {
          raw += chunk;
          if (raw.length > 12_000) return send(res, { ok: false, error: 'too-large' }, 413);
        }
        let body;
        try { body = JSON.parse(raw); } catch { return send(res, { ok: false, error: 'bad-input' }, 400); }
        const out = await synthesize({ apiKey, text: body?.text, lang: body?.lang });
        return send(res, out, out.ok ? 200 : out.status || 502);
      });
    },
  };
}

// base './' keeps asset paths relative, so the same build works under nginx (Docker), Cloudflare Pages or GitHub Pages.
export default defineConfig(({ mode }) => {
  const env = loadEnv(mode, process.cwd(), '');
  return {
    base: './',
    plugins: [react(), aiDevApi(env.ANTHROPIC_API_KEY || ''), sarvamDevApi(env.SARVAM_API_KEY || '', { WHATSAPP_TOKEN: env.WHATSAPP_TOKEN, WHATSAPP_PHONE_NUMBER_ID: env.WHATSAPP_PHONE_NUMBER_ID })],
    test: { environment: 'node', include: ['tests/**/*.test.js'] },
  };
});
