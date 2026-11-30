import { describe, it, expect } from 'vitest';
import { transcribe, synthesize, limiter, VOICES } from '../server/sarvam.js';

const fake = (status, body, seen = {}) => async (url, opts) => {
  seen.url = url; seen.opts = opts;
  return { ok: status < 300, status, json: async () => body };
};

describe('Sarvam listening', () => {
  it('lets Sarvam detect the language itself, keeping each word in its own script', async () => {
    const seen = {};
    const out = await transcribe({ apiKey: 'k', audio: new Uint8Array([1, 2, 3]).buffer, mime: 'audio/webm;codecs=opus', lang: 'ta-IN', fetchFn: fake(200, { transcript: ' chest 38 ' }, seen) });
    expect(out).toEqual({ ok: true, text: 'chest 38' });
    expect(seen.url).toBe('https://api.sarvam.ai/speech-to-text');
    expect(seen.opts.headers['api-subscription-key']).toBe('k');
    const f = seen.opts.body;
    expect(f.get('model')).toBe('saaras:v4');
    expect(f.get('mode')).toBe('codemix');
    expect(f.get('language_code')).toBe('unknown'); // a Tamil tailor's customer may speak Hindi or English
    expect(f.get('file').name).toBe('speech.webm');
  });
  it('the primary language only decides which shop words come first', async () => {
    const seen = {};
    await transcribe({ apiKey: 'k', audio: new Uint8Array([1]).buffer, lang: 'hi-IN', fetchFn: fake(200, { transcript: 'hi' }, seen) });
    const terms = JSON.parse(seen.opts.body.get('keyterms'));
    expect(seen.opts.body.get('language_code')).toBe('unknown');
    expect(terms).toContain('कमर');
    expect(terms.length).toBeLessThanOrEqual(50);
  });
  it('maps failures to plain reasons the app can show', async () => {
    expect((await transcribe({ apiKey: 'k', audio: new Uint8Array([1]).buffer, fetchFn: fake(403, {}) })).error).toBe('bad-key');
    expect((await transcribe({ apiKey: 'k', audio: new Uint8Array([1]).buffer, fetchFn: fake(429, {}) })).status).toBe(429);
    expect((await transcribe({ apiKey: 'k', audio: new Uint8Array([1]).buffer, fetchFn: async () => { throw new Error('x'); } })).error).toBe('network');
    expect((await transcribe({ apiKey: 'k', audio: new ArrayBuffer(0) })).status).toBe(400);
    expect((await transcribe({ apiKey: 'k', audio: new ArrayBuffer(3_000_000) })).status).toBe(413);
  });
});

describe('Sarvam voice', () => {
  it('uses bulbul:v4-flash, the Tamil voice and mp3', async () => {
    const seen = {};
    const out = await synthesize({ apiKey: 'k', text: 'வணக்கம்', lang: 'ta-IN', fetchFn: fake(200, { audios: ['AAA', 'BBB'] }, seen) });
    expect(out).toEqual({ ok: true, audio: 'AAABBB', mime: 'audio/mpeg' });
    const b = JSON.parse(seen.opts.body);
    expect(b).toMatchObject({ text: 'வணக்கம்', language_code: 'ta-IN', speaker: VOICES['ta-IN'], model: 'bulbul:v4-flash', output_audio_codec: 'mp3' });
  });
  it('refuses empty or too-long text and reports Sarvam errors', async () => {
    expect((await synthesize({ apiKey: 'k', text: ' ' })).status).toBe(400);
    expect((await synthesize({ apiKey: 'k', text: 'a'.repeat(2501) })).status).toBe(413);
    expect((await synthesize({ apiKey: 'k', text: 'hi', fetchFn: fake(400, {}) })).ok).toBe(false);
    expect((await synthesize({ apiKey: 'k', text: 'hi', fetchFn: fake(200, { audios: [] }) })).ok).toBe(false);
  });
});

describe('limiter', () => {
  it('blocks a visitor over the per-minute limit', () => {
    const over = limiter(2);
    expect([over('a'), over('a'), over('a'), over('b')]).toEqual([false, false, true, false]);
  });
});
