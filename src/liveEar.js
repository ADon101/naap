// LIVE listening: the words appear while the person is still talking.
// The small speech detector on the phone (Silero, see vadEar.js) marks where speech starts and
// stops; only the speech itself is streamed, 100 ms at a time, over a WebSocket to our server
// (/api/stt-live), which passes it on to Sarvam's live model (saaras:v4) with the secret key.
// Sarvam answers with words as they are heard (shown on screen) and a final line when each stretch
// of speech ends (sent to the AI that fills the slip).
// If the live link cannot be opened, or drops and cannot reconnect, it falls back to sending
// whole stretches of speech (VadEar), so taking an order never stops.
import { VadEar, SR } from './vadEar.js';
import { keytermsFor } from './flow/learn.js';

const PRE_FRAMES = 8; // ~250 ms kept from just before speech starts, so the first word is not cut
const SEND_FRAMES = 3; // ~100 ms of audio per message, as Sarvam recommends
const LIVE_CUT_MS = 12_000; // a very long stretch is closed so the slip keeps filling
const FINAL_WAIT_MS = 5000; // after "done", how long to wait for the last words

/** 16 kHz float samples -> base64 of 16-bit PCM, the format Sarvam's live model takes. */
export function pcm16Base64(frames) {
  const total = frames.reduce((n, f) => n + f.length, 0);
  const bytes = new Uint8Array(total * 2);
  const view = new DataView(bytes.buffer);
  let at = 0;
  for (const f of frames) {
    for (let i = 0; i < f.length; i++) {
      const s = Math.max(-1, Math.min(1, f[i]));
      view.setInt16(at, s < 0 ? s * 0x8000 : s * 0x7fff, true);
      at += 2;
    }
  }
  let bin = '';
  for (let i = 0; i < bytes.length; i += 0x8000) bin += String.fromCharCode.apply(null, bytes.subarray(i, i + 0x8000));
  return btoa(bin);
}

export class LiveEar extends VadEar {
  constructor(cb, opts) {
    super(cb, opts);
    this.ws = null;
    this.live = true; // false once we have fallen back to whole stretches
    this.speaking = false;
    this.pre = [];
    this.out = [];
    this.open_ = 0; // stretches sent and not yet answered with a final line
    this.waiters = [];
    this.ping = null;
  }

  /** Open the live link; resolves true when ready, false if it could not be opened. */
  connect() {
    return new Promise((resolve) => {
      let done = false;
      const finish = (ok) => { if (!done) { done = true; resolve(ok); } };
      let ws;
      try {
        const url = new URL(`api/stt-live?lang=${encodeURIComponent(this.lang)}&terms=${encodeURIComponent(JSON.stringify(keytermsFor()))}`, document.baseURI);
        url.protocol = url.protocol === 'https:' ? 'wss:' : 'ws:';
        ws = new WebSocket(url);
      } catch {
        finish(false);
        return;
      }
      this.ws = ws;
      const giveUp = setTimeout(() => { try { ws.close(); } catch { /* not open */ } finish(false); }, 6000);
      ws.onopen = () => { clearTimeout(giveUp); finish(true); };
      ws.onmessage = (e) => this.heard(e.data);
      ws.onerror = () => { clearTimeout(giveUp); finish(false); };
      ws.onclose = () => {
        clearTimeout(giveUp);
        finish(false);
        if (this.ws !== ws) return;
        this.ws = null;
        this.settle(true);
        // dropped while still taking the order: carry on by sending whole stretches
        if (this.want) this.live = false;
      };
      clearInterval(this.ping);
      this.ping = setInterval(() => this.post({ event: 'ping' }), 20_000); // Sarvam closes a link that is quiet for 60 s
    });
  }

  post(msg) {
    if (this.ws?.readyState !== 1) return false;
    try { this.ws.send(JSON.stringify(msg)); return true; } catch { return false; }
  }

  /** A message from Sarvam: words so far, or the final line of a stretch of speech. */
  heard(data) {
    let m;
    try { m = JSON.parse(data); } catch { return; }
    if (m.event === 'transcript.partial' && m.text) this.cb.onInterim?.(m.text);
    else if (m.event === 'transcript.final') {
      if (m.text?.trim()) this.cb.onFinal?.(m.text.trim(), { alts: [m.text.trim()], language: m.language });
      this.open_ = Math.max(0, this.open_ - 1);
      this.settle();
    } else if (m.event === 'error' && m.is_fatal) {
      try { this.ws?.close(); } catch { /* closing anyway */ }
    }
  }

  /** Wake whoever is waiting for the last words, once all are in (or the link is gone). */
  settle(force = false) {
    if (!force && this.open_ > 0) return;
    if (force) this.open_ = 0;
    for (const w of this.waiters.splice(0)) w();
  }

  async start(lang) {
    this.lang = lang;
    if (this.live && !this.ws) {
      this.live = await this.connect();
      if (!this.live) this.cb.onError?.('live-off'); // quietly carries on the older way
    }
    return super.start(lang);
  }

  // ---- the detector's moments, streamed ----
  frame(probs, frame) {
    if (!this.live) return super.frame(probs, frame);
    if (!frame) return;
    if (!this.speaking) {
      this.pre.push(frame);
      if (this.pre.length > PRE_FRAMES) this.pre.shift();
      return;
    }
    this.out.push(frame);
    if (this.out.length >= SEND_FRAMES) this.flushAudio();
    // a very long stretch with no pause: close it so its words go to the slip, and carry on
    if (performance.now() - this.segStart > LIVE_CUT_MS) { this.endStretch(); this.beginStretch(); }
  }

  speechStart() {
    if (!this.live) return super.speechStart();
    this.beginStretch();
    this.cb.onInterim?.('…');
  }

  speechEnd(audio) {
    if (!this.live) return super.speechEnd(audio);
    this.endStretch();
  }

  misfire() {
    if (!this.live) return super.misfire();
    this.endStretch();
  }

  beginStretch() {
    if (this.speaking) return;
    this.speaking = true;
    this.segStart = performance.now();
    this.post({ event: 'speech_start' });
    this.out = this.pre.splice(0);
    this.flushAudio();
  }

  endStretch() {
    if (!this.speaking) return;
    this.flushAudio();
    this.speaking = false;
    this.segStart = 0;
    if (this.post({ event: 'speech_end' })) this.open_++;
  }

  flushAudio() {
    if (!this.out.length) return;
    this.post({ event: 'audio_input', audio: pcm16Base64(this.out) });
    this.out = [];
  }

  /** "Done": the microphone goes off at once; the last words still arrive before the link closes. */
  async finish() {
    if (!this.live) { const r = await super.finish(); this.hangUp(); return r; }
    const gen = this.gen;
    this.want = false;
    if (this.vad) { try { this.vad.setOptions({ submitUserSpeechOnPause: true }); await this.vad.pause(); } catch { /* already paused */ } }
    this.endStretch();
    this.close();
    this.cb.onState?.('off');
    if (this.open_ > 0) await Promise.race([new Promise((r) => this.waiters.push(r)), new Promise((r) => setTimeout(r, FINAL_WAIT_MS))]);
    this.hangUp();
    if (gen === this.gen) this.gen++;
    return undefined;
  }

  /** The app is about to speak: close the current stretch so the app never hears itself. */
  pause() {
    if (this.live) this.endStretch();
    return super.pause();
  }

  stop() {
    this.speaking = false;
    this.hangUp();
    return super.stop();
  }

  /** Close the live link (Sarvam stops billing) and get ready for the next order. */
  hangUp() {
    clearInterval(this.ping);
    const ws = this.ws;
    this.ws = null;
    this.open_ = 0;
    this.settle(true);
    if (ws) { try { if (ws.readyState === 1) ws.send(JSON.stringify({ event: 'end' })); ws.close(); } catch { /* gone */ } }
    this.live = true; // the next order tries the live link again
    this.pre = [];
    this.out = [];
  }
}

export { SR };
