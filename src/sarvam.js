// Sarvam's read-back voice in the browser, and the simpler listener.
// SarvamEar is the fallback for phones where the speech-detecting AI (vadEar.js) cannot load: it
// records the microphone, cuts the recording at each pause by loudness, and sends each piece to
// our server (/api/stt), which asks Sarvam for the words. Silent pieces are never sent
// (Sarvam bills per second). It has the same controls as VadEar.
import { keytermsFor } from './flow/learn.js';

export const canRecord = typeof window !== 'undefined' && !!window.MediaRecorder && !!navigator.mediaDevices?.getUserMedia;

/** Is Sarvam switched on for this site? (a key is set on the server) */
export async function sarvamStatus() {
  try {
    const r = await fetch('api/stt', { headers: { accept: 'application/json' } });
    if (!r.ok) return false;
    const j = await r.json();
    return j.on === true;
  } catch {
    return false;
  }
}

const MAX_MS = 12_000; // the very longest piece
const DIP_AFTER_MS = 5000; // fast talk has no real pauses: from here on, the small dip between two words is enough to cut
/** How long a quiet gap must be to end a piece: the longer the piece already is, the shorter the gap that will do. */
const pauseNeeded = (age) => (age < 5000 ? 800 : age < 10_000 ? 350 : 150);
const MIN_SPEECH_MS = 250; // shorter bursts are coughs or clicks, not words

function pickMime() {
  for (const m of ['audio/webm;codecs=opus', 'audio/webm', 'audio/mp4', 'audio/ogg;codecs=opus']) {
    if (window.MediaRecorder.isTypeSupported?.(m)) return m;
  }
  return '';
}

export class SarvamEar {
  constructor({ onInterim, onFinal, onState, onError }) {
    this.cb = { onInterim, onFinal, onState, onError };
    this.want = false;
    this.paused = false;
    this.lang = 'en-IN';
    this.stream = null;
    this.ctx = null;
    this.rec = null;
    this.raf = null;
    this.chain = Promise.resolve(); // pieces are answered in the order they were spoken
    this.fails = 0;
    this.gen = 0;
  }

  async start(lang) {
    this.lang = lang;
    this.want = true;
    this.paused = false;
    const gen = ++this.gen;
    try {
      if (!this.stream) {
        this.stream = await navigator.mediaDevices.getUserMedia({ audio: { echoCancellation: true, noiseSuppression: false, autoGainControl: true, channelCount: 1 } });
      }
    } catch {
      this.want = false;
      this.cb.onError?.('mic-blocked');
      this.cb.onState?.('off');
      return;
    }
    // stopped while the microphone was still being opened: close it again, never leave it live
    if (gen !== this.gen || !this.want) { if (!this.want) this.release(); return; }
    this.listen();
  }

  stop() {
    this.want = false;
    this.gen++;
    this.endPiece(false);
    this.release();
    this.cb.onState?.('off');
  }

  /**
   * The speaker tapped "done": switch the microphone off at once, but still send the words
   * said just before the tap, and wait until every piece has been answered.
   */
  async finish() {
    const gen = this.gen;
    this.want = false;
    const p = this.piece;
    this.endPiece(!!p && p.talkMs >= MIN_SPEECH_MS);
    this.release();
    this.cb.onState?.('off');
    await new Promise((r) => setTimeout(r, 180)); // the recorder hands over its last piece
    await Promise.race([this.chain, new Promise((r) => setTimeout(r, 9000))]);
    if (gen === this.gen) this.gen++; // a new listen started meanwhile keeps its own pieces
  }

  pause() {
    this.paused = true;
    this.endPiece(false); // never send the app's own voice
    this.stopMeter();
  }

  resume() {
    this.paused = false;
    if (this.want && this.stream) this.listen();
  }

  release() {
    this.stopMeter();
    this.stream?.getTracks().forEach((t) => t.stop());
    this.stream = null;
  }

  stopMeter() {
    cancelAnimationFrame(this.raf);
    this.raf = null;
    this.ctx?.close().catch(() => {});
    this.ctx = null;
  }

  /** Watch loudness; record while talking, cut at a pause. */
  listen() {
    if (!this.want || this.paused || !this.stream) return;
    this.stopMeter();
    const ctx = new (window.AudioContext || window.webkitAudioContext)();
    this.ctx = ctx;
    const an = ctx.createAnalyser();
    an.fftSize = 1024;
    ctx.createMediaStreamSource(this.stream).connect(an);
    const buf = new Float32Array(an.fftSize);
    let floor = 0.01;
    let loud = 0; // how loud the talking is, on average
    let dip = 0; // frames in a row that are clearly softer than the talking
    this.cb.onState?.('listening');
    this.newPiece();
    const tick = () => {
      if (this.ctx !== ctx) return;
      an.getFloatTimeDomainData(buf);
      let sum = 0;
      for (let i = 0; i < buf.length; i++) sum += buf[i] * buf[i];
      const rms = Math.sqrt(sum / buf.length);
      // the room's own noise level = the quietest recent moment. It drops at once and creeps up very slowly,
      // so long non-stop talking (fast dictation, a noisy shop) is never mistaken for background noise.
      floor = rms < floor ? rms : floor * 1.0005;
      const now = performance.now();
      const p = this.piece;
      if (p) {
        if (rms > Math.max(0.009, floor * 1.6)) { // low enough for the customer standing a step away
          if (!p.talkStart) p.talkStart = now;
          p.lastTalk = now;
          p.talkMs += 16;
          loud = loud ? loud * 0.97 + rms * 0.03 : rms;
          this.cb.onInterim?.('…');
        }
        dip = rms < loud * 0.45 ? dip + 1 : 0;
        const age = now - p.began;
        const betweenWords = age > DIP_AFTER_MS && dip >= 4 && p.talkMs >= MIN_SPEECH_MS;
        const quietFor = p.lastTalk ? now - p.lastTalk : 0;
        if ((p.lastTalk && quietFor > pauseNeeded(age)) || betweenWords || age > MAX_MS) {
          const hadSpeech = p.talkMs >= MIN_SPEECH_MS;
          this.endPiece(hadSpeech);
          this.newPiece();
          dip = 0;
        } else if (!p.lastTalk && now - p.began > 8000) {
          // long silence: start a fresh piece so it doesn't grow
          this.endPiece(false);
          this.newPiece();
        }
      }
      this.raf = requestAnimationFrame(tick);
    };
    tick();
  }

  newPiece() {
    if (!this.stream || !this.want || this.paused) { this.piece = null; return; }
    const mime = pickMime();
    let rec;
    try {
      rec = new MediaRecorder(this.stream, mime ? { mimeType: mime, audioBitsPerSecond: 32000 } : undefined);
    } catch {
      this.piece = null;
      return;
    }
    const piece = { rec, parts: [], began: performance.now(), talkStart: 0, lastTalk: 0, talkMs: 0, send: false };
    rec.ondataavailable = (e) => { if (e.data?.size) piece.parts.push(e.data); };
    rec.onstop = () => {
      if (!piece.send || !piece.parts.length) return;
      const blob = new Blob(piece.parts, { type: rec.mimeType || mime || 'audio/webm' });
      this.queue(blob);
    };
    rec.start();
    this.piece = piece;
  }

  endPiece(send) {
    const p = this.piece;
    this.piece = null;
    if (!p) return;
    p.send = send;
    try { if (p.rec.state !== 'inactive') p.rec.stop(); } catch { /* already stopped */ }
  }

  queue(blob) {
    const gen = this.gen;
    const lang = this.lang;
    const ask = fetch(`api/stt?lang=${encodeURIComponent(lang)}`, { method: 'POST', headers: { 'content-type': blob.type, 'x-naap-terms': encodeURIComponent(JSON.stringify(keytermsFor())) }, body: blob, signal: AbortSignal.timeout(20_000) }) // a stuck request never holds up the pieces after it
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

let player = null;
let speakToken = 0; // stopSarvam() also cancels a voice that is still being fetched

/** Speak with Sarvam's voice. Resolves { spoken } — false means use the browser's voice instead. */
export async function sarvamSpeak(text, lang) {
  if (!text) return { spoken: false };
  const token = ++speakToken;
  // the read-back is short, but keep each request under Sarvam's 2,500 characters
  const parts = [];
  let cur = '';
  for (const s of String(text).match(/[^.?!।]+[.?!।]?/g) || [text]) {
    if ((cur + s).length > 1500 && cur) { parts.push(cur); cur = ''; }
    cur += s;
  }
  if (cur.trim()) parts.push(cur);
  const asks = parts.map((p) => fetch('api/tts', {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ text: p.trim(), lang }),
  }).then((r) => (r.ok ? r.json() : null)).catch(() => null));
  let played = false;
  for (const ask of asks) {
    const j = await ask;
    if (token !== speakToken) return { spoken: played };
    if (!j?.ok) return { spoken: played, failed: true };
    const ok = await play(`data:${j.mime || 'audio/mpeg'};base64,${j.audio}`);
    if (token !== speakToken) return { spoken: true };
    if (!ok) return { spoken: played, failed: true };
    played = true;
  }
  return { spoken: played };
}

function play(src) {
  return new Promise((resolve) => {
    stopPlayer();
    const a = new Audio(src);
    player = a;
    const done = (ok) => { if (player === a) player = null; resolve(ok); };
    a.onended = () => done(true);
    a.onerror = () => done(false);
    a.onpause = () => { if (!a.ended) done(true); };
    a.play().catch(() => done(false));
  });
}

export function stopSarvam() {
  speakToken++;
  stopPlayer();
}

function stopPlayer() {
  const a = player;
  player = null;
  if (a) { try { a.pause(); } catch { /* gone */ } }
}
