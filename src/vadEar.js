// Listening with a small speech-detecting AI (Silero VAD) that runs inside the phone's browser, free.
// It hears exactly where each stretch of speech starts and stops, even in fast talk with no real
// pauses, so each piece goes to Sarvam (/api/stt) as soon as it is said. Optionally the sound is
// first cleaned of background noise (RNNoise, also free and on the phone).
// Same controls as SarvamEar in sarvam.js; if the AI cannot load on a phone, SarvamEar takes over.
import { keytermsFor } from './flow/learn.js';
import { MicVAD } from '@ricky0123/vad-web';
import { SarvamEar } from './sarvam.js';

export const SR = 16000; // Silero hands over speech at 16 kHz
const MAX_PIECE_S = 25; // Sarvam's quick route takes pieces under 30 s
const GAP_MS = 500; // a normal pause between sentences
const FAST_AFTER_MS = 5000; // after this much non-stop talk, a short gap between words is enough
const FAST_GAP_MS = 160;
const CUT_AFTER_MS = 12_000; // never wait longer than this before sending what was said
const MIN_SEND_S = 5; // very short stretches ("pant first") are held and sent with the next one: words heard alone are often misheard
const HOLD_MS = 1500; // ...but never held longer than this after speech stops

const assets = () => new URL('vad/', document.baseURI).href;

/** 16 kHz samples -> a small WAV file. */
function toWav(samples) {
  const buf = new ArrayBuffer(44 + samples.length * 2);
  const v = new DataView(buf);
  const str = (o, s) => { for (let i = 0; i < s.length; i++) v.setUint8(o + i, s.charCodeAt(i)); };
  str(0, 'RIFF'); v.setUint32(4, 36 + samples.length * 2, true); str(8, 'WAVE'); str(12, 'fmt ');
  v.setUint32(16, 16, true); v.setUint16(20, 1, true); v.setUint16(22, 1, true); v.setUint32(24, SR, true);
  v.setUint32(28, SR * 2, true); v.setUint16(32, 2, true); v.setUint16(34, 16, true); str(36, 'data');
  v.setUint32(40, samples.length * 2, true);
  for (let i = 0; i < samples.length; i++) {
    const s = Math.max(-1, Math.min(1, samples[i]));
    v.setInt16(44 + i * 2, s < 0 ? s * 0x8000 : s * 0x7fff, true);
  }
  return new Blob([buf], { type: 'audio/wav' });
}

export class VadEar {
  constructor(cb, { clean = false } = {}) {
    this.cb = cb;
    this.clean = clean;
    this.want = false;
    this.paused = false;
    this.lang = 'en-IN';
    this.vad = null;
    this.stream = null;
    this.ctx = null;
    this.denoise = null;
    this.chain = Promise.resolve();
    this.fails = 0;
    this.gen = 0;
    this.segStart = 0;
    this.fallback = null; // SarvamEar, if the speech AI cannot run on this phone
    this.held = []; // short stretches waiting to be sent together
    this.holdTimer = null;
  }

  async open() {
    this.stream = await navigator.mediaDevices.getUserMedia({ audio: { channelCount: 1, echoCancellation: true, noiseSuppression: false, autoGainControl: true } });
    const ctx = new AudioContext({ sampleRate: 48000 });
    this.ctx = ctx;
    let feed = this.stream;
    if (this.clean) {
      try {
        // loaded only when noise cleaning is switched on (?clean=1)
        const { RnnoiseWorkletNode, loadRnnoise } = await import('@sapphi-red/web-noise-suppressor');
        const base = assets();
        const wasm = await loadRnnoise({ url: base + 'rnnoise.wasm', simdUrl: base + 'rnnoise_simd.wasm' });
        await ctx.audioWorklet.addModule(base + 'rnnoiseWorklet.js');
        const node = new RnnoiseWorkletNode(ctx, { maxChannels: 1, wasmBinary: wasm });
        const out = ctx.createMediaStreamDestination();
        ctx.createMediaStreamSource(this.stream).connect(node).connect(out);
        this.denoise = node;
        feed = out.stream;
      } catch { /* no cleaning on this phone: the raw sound is used */ }
    }
    this.vad = await MicVAD.new({
      model: 'v5',
      audioContext: ctx,
      getStream: async () => feed,
      pauseStream: async () => {},
      resumeStream: async (s) => s,
      baseAssetPath: assets(),
      onnxWASMBasePath: assets(),
      ortConfig: (ort) => { ort.env.wasm.numThreads = 1; ort.env.logLevel = 'error'; },
      startOnLoad: false,
      positiveSpeechThreshold: 0.5,
      negativeSpeechThreshold: 0.35,
      redemptionMs: GAP_MS,
      preSpeechPadMs: 250,
      minSpeechMs: 250,
      submitUserSpeechOnPause: true,
      onSpeechStart: () => this.speechStart(),
      onSpeechRealStart: () => this.cb.onInterim?.('…'),
      onVADMisfire: () => this.misfire(),
      onSpeechEnd: (audio) => this.speechEnd(audio),
      onFrameProcessed: (probs, frame) => this.frame(probs, frame),
    });
  }

  // ---- what happens at each moment the detector reports (the live listener overrides these) ----
  speechStart() {
    clearTimeout(this.holdTimer);
    this.segStart = performance.now();
    this.vad?.setOptions({ redemptionMs: GAP_MS });
    this.cb.onInterim?.('…');
  }

  misfire() {
    this.segStart = 0;
    if (this.held.length) this.holdTimer = setTimeout(() => this.send(null, true), HOLD_MS);
  }

  speechEnd(audio) {
    this.segStart = 0;
    this.vad?.setOptions({ redemptionMs: GAP_MS });
    this.send(audio);
  }

  frame() {
    if (!this.segStart) return;
    const age = performance.now() - this.segStart;
    // fast, continuous talk: accept ever shorter gaps, and never hold more than 12 s
    if (age > FAST_AFTER_MS) this.vad?.setOptions({ redemptionMs: FAST_GAP_MS });
    if (age > CUT_AFTER_MS && !this.cutting) this.cut();
  }

  /** Send what has been said so far and carry on listening at once. */
  async cut() {
    this.cutting = true;
    this.segStart = 0;
    try { await this.vad.pause(); if (this.want && !this.paused) await this.vad.start(); } catch { /* keep going */ }
    this.cutting = false;
  }

  async start(lang) {
    if (this.fallback) return this.fallback.start(lang);
    this.lang = lang;
    this.want = true;
    this.paused = false;
    const gen = ++this.gen;
    try {
      if (!this.vad) await this.open();
    } catch (e) {
      this.close();
      if (e?.name === 'NotAllowedError' || e?.name === 'NotFoundError' || e?.name === 'SecurityError') {
        this.want = false;
        this.cb.onError?.('mic-blocked');
        this.cb.onState?.('off');
        return undefined;
      }
      // the speech AI could not load here: listen the simpler way instead
      this.fallback = new SarvamEar(this.cb);
      return this.want ? this.fallback.start(lang) : undefined;
    }
    if (gen !== this.gen || !this.want) { if (!this.want) this.close(); return undefined; }
    this.vad.setOptions({ submitUserSpeechOnPause: true });
    await this.vad.start();
    this.cb.onState?.('listening');
    return undefined;
  }

  stop() {
    if (this.fallback) return this.fallback.stop();
    clearTimeout(this.holdTimer);
    this.held = [];
    this.want = false;
    this.gen++;
    this.vad?.setOptions({ submitUserSpeechOnPause: false });
    this.close();
    this.cb.onState?.('off');
    return undefined;
  }

  /** The speaker tapped "done": mic off at once, but the last words are still sent and answered. */
  async finish() {
    if (this.fallback) return this.fallback.finish();
    const gen = this.gen;
    this.want = false;
    if (this.vad) {
      this.vad.setOptions({ submitUserSpeechOnPause: true });
      try { await this.vad.pause(); } catch { /* already paused */ }
    }
    this.send(null, true);
    this.close();
    this.cb.onState?.('off');
    await new Promise((r) => setTimeout(r, 50));
    await Promise.race([this.chain, new Promise((r) => setTimeout(r, 9000))]);
    if (gen === this.gen) this.gen++;
    return undefined;
  }

  /** The app is about to speak: stop listening so it never hears itself. */
  pause() {
    if (this.fallback) return this.fallback.pause();
    this.paused = true;
    this.segStart = 0;
    if (this.vad) {
      this.vad.setOptions({ submitUserSpeechOnPause: true });
      this.vad.pause().then(() => this.send(null, true)).catch(() => {});
    }
    return undefined;
  }

  resume() {
    if (this.fallback) return this.fallback.resume();
    this.paused = false;
    if (this.want && this.vad) this.vad.start().then(() => this.cb.onState?.('listening')).catch(() => {});
    return undefined;
  }

  close() {
    const { vad, stream, ctx, denoise } = this;
    this.vad = null; this.stream = null; this.ctx = null; this.denoise = null; this.segStart = 0;
    vad?.destroy().catch?.(() => {});
    denoise?.destroy?.();
    stream?.getTracks().forEach((t) => t.stop());
    ctx?.close().catch(() => {});
  }

  /** One stretch of speech -> words, answered strictly in the order spoken. */
  send(audio, now = false) {
    if (audio?.length) this.held.push(audio);
    clearTimeout(this.holdTimer);
    const total = this.held.reduce((n, a) => n + a.length, 0);
    if (!total) return;
    if (!now && total < MIN_SEND_S * SR) { this.holdTimer = setTimeout(() => this.send(null, true), HOLD_MS); return; }
    const joined = new Float32Array(total);
    let at = 0;
    for (const a of this.held) { joined.set(a, at); at += a.length; }
    this.held = [];
    audio = joined;
    const max = MAX_PIECE_S * SR;
    for (let i = 0; i < audio.length; i += max) this.queue(toWav(audio.subarray(i, i + max)));
  }

  queue(blob) {
    const gen = this.gen;
    const ask = fetch(`api/stt?lang=${encodeURIComponent(this.lang)}`, { method: 'POST', headers: { 'content-type': 'audio/wav', 'x-naap-terms': encodeURIComponent(JSON.stringify(keytermsFor())) }, body: blob, signal: AbortSignal.timeout(20_000) }) // a stuck request never holds up the pieces after it
      .then((r) => (r.ok ? r.json() : null))
      .catch(() => null);
    this.chain = this.chain.then(async () => {
      const j = await ask;
      if (gen !== this.gen) return; // stopped meanwhile
      if (!j?.ok) {
        this.fails++;
        if (this.fails >= 2) this.cb.onError?.('sarvam');
        return;
      }
      this.fails = 0;
      if (j.text) this.cb.onFinal?.(j.text, { alts: [j.text] });
    });
  }
}
