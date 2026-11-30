import { describe, it, expect, beforeEach } from 'vitest';
import { realtimeUrl, allowLiveMessage, REALTIME_URL } from '../server/sarvam.js';
import { onRequestGet } from '../functions/api/stt-live.js';
import { LiveEar, pcm16Base64 } from '../src/liveEar.js';

describe('live listening: the server side (no real calls)', () => {
  it('asks Sarvam for saaras:v4, any language, manual stretches, 16 kHz PCM and the shop words', () => {
    const u = new URL(realtimeUrl({ lang: 'ta-IN', terms: ['mohri'] }));
    expect(`${u.origin}${u.pathname}`).toBe(REALTIME_URL);
    const q = Object.fromEntries(u.searchParams);
    expect(q).toMatchObject({ model: 'saaras:v4', language_code: 'auto', mode: 'codemix', endpointing: 'manual', encoding: 'linear16', sample_rate: '16000' });
    const terms = JSON.parse(q.keyterms);
    expect(terms[0]).toBe('mohri');
    expect(terms).toContain('செஸ்ட்');
    expect(terms.length).toBeLessThanOrEqual(50);
  });

  it('only audio and start/stop messages may pass from the phone to Sarvam', () => {
    expect(allowLiveMessage(JSON.stringify({ event: 'audio_input', audio: 'AAAA' }))).toBe(true);
    for (const e of ['speech_start', 'speech_end', 'end', 'ping']) expect(allowLiveMessage(JSON.stringify({ event: e }))).toBe(true);
    expect(allowLiveMessage(JSON.stringify({ event: 'config.update', model: 'other' }))).toBe(false);
    expect(allowLiveMessage(JSON.stringify({ event: 'audio_input', audio: 'AAAA', extra: 1 }))).toBe(false);
    expect(allowLiveMessage('not json')).toBe(false);
    expect(allowLiveMessage('x'.repeat(30_000))).toBe(false);
  });

  it('answers whether it is on, and refuses a link from another site before touching Sarvam', async () => {
    const plain = await onRequestGet({ request: new Request('https://naap.example/api/stt-live'), env: { SARVAM_API_KEY: 'k' } });
    expect(await plain.json()).toEqual({ on: true });
    const foreign = await onRequestGet({ request: new Request('https://naap.example/api/stt-live', { headers: { upgrade: 'websocket', origin: 'https://evil.example' } }), env: { SARVAM_API_KEY: 'k' } });
    expect(foreign.status).toBe(403);
  });
});

describe('live listening: the phone side', () => {
  it('turns float samples into 16-bit PCM, base64', () => {
    const b64 = pcm16Base64([new Float32Array([0, 1, -1, 0.5])]);
    const bytes = Uint8Array.from(atob(b64), (c) => c.charCodeAt(0));
    const v = new DataView(bytes.buffer);
    expect([v.getInt16(0, true), v.getInt16(2, true), v.getInt16(4, true), v.getInt16(6, true)]).toEqual([0, 32767, -32768, 16383]);
  });

  /** A LiveEar wired to a fake WebSocket: records what it sends, and lets the test play Sarvam. */
  let ear; let sent; let got;
  beforeEach(() => {
    sent = []; got = { partial: [], final: [] };
    ear = new LiveEar({ onInterim: (t) => got.partial.push(t), onFinal: (t) => got.final.push(t), onState: () => {}, onError: () => {} });
    ear.ws = { readyState: 1, send: (m) => sent.push(JSON.parse(m)), close: () => {} };
    globalThis.performance ??= { now: () => Date.now() };
  });
  const frame = () => new Float32Array(512).fill(0.1);

  it('streams only speech: the moment before it, then the speech in ~100 ms messages, then the end', () => {
    for (let i = 0; i < 12; i++) ear.frame(null, frame()); // silence: kept back, never sent
    expect(sent).toEqual([]);
    ear.speechStart();
    expect(sent[0]).toEqual({ event: 'speech_start' });
    expect(sent[1].event).toBe('audio_input'); // the ~250 ms just before speech, so the first word is whole
    for (let i = 0; i < 6; i++) ear.frame(null, frame());
    ear.speechEnd();
    const events = sent.map((m) => m.event);
    expect(events.filter((e) => e === 'audio_input').length).toBe(3);
    expect(events.at(-1)).toBe('speech_end');
    expect(ear.open_).toBe(1);
  });

  it('shows words as they are heard and sends the final line to the slip', () => {
    ear.speechStart(); ear.speechEnd();
    ear.heard(JSON.stringify({ event: 'transcript.partial', text: 'pant waist' }));
    ear.heard(JSON.stringify({ event: 'transcript.final', text: ' pant waist 32 ', language: 'en-IN' }));
    expect(got.partial).toContain('pant waist');
    expect(got.final).toEqual(['pant waist 32']);
    expect(ear.open_).toBe(0);
  });

  it('"done" waits for the last words, then closes the link', async () => {
    ear.want = true;
    ear.speechStart();
    const done = ear.finish();
    setTimeout(() => ear.heard(JSON.stringify({ event: 'transcript.final', text: 'phone 98765 43210' })), 10);
    await done;
    expect(got.final).toEqual(['phone 98765 43210']);
    expect(sent.at(-1)).toEqual({ event: 'end' });
    expect(ear.ws).toBe(null);
  });
});
