// Sarvam AI: listening (speech to text) and the read-back voice (text to speech).
// Runs only on the server (Cloudflare Pages Function or the local dev server), so the key
// never reaches the browser. With no key on the server the app cannot listen or speak, and says so.

export const STT_MODEL = 'saaras:v4';
export const TTS_MODEL = 'bulbul:v4-flash';
const BASE = 'https://api.sarvam.ai';

/** Voices for the read-back, per language. */
export const VOICES = { 'ta-IN': 'gokul_ta_narration', 'en-IN': 'simran_en_customer', 'hi-IN': 'aparna_hi_customer' };
export const LANGS = Object.keys(VOICES);

/**
 * Words a tailor's shop actually uses. Sarvam is told to expect them (its "keyterms" boost),
 * so "waist" is not heard as "rest" and "pant" not as "fat". Up to 50, each under 64 characters.
 */
export const KEYTERMS = [
  'chest', 'waist', 'hip', 'shoulder', 'sleeve', 'length', 'wrist', 'neck', 'collar', 'armhole',
  'thigh', 'knee', 'bottom', 'seat', 'front neck', 'back neck', 'inch', 'inches', 'soot',
  'pant', 'shirt', 'blouse', 'kurta', 'churidar', 'salwar', 'lehenga', 'sherwani', 'trouser', 'alteration',
  'advance', 'balance', 'rupees', 'delivery', 'measurement', 'stitch',
];
/** The shop words in the tailor's own language, added for that language only. */
export const KEYTERMS_LANG = {
  'ta-IN': ['செஸ்ட்', 'வேஸ்ட்', 'தோள்', 'கை நீளம்', 'நீளம்', 'இடுப்பு', 'கழுத்து', 'சட்டை', 'பேன்ட்', 'ரவிக்கை', 'அட்வான்ஸ்', 'டெலிவரி'],
  'hi-IN': ['छाती', 'कमर', 'कंधा', 'आस्तीन', 'लंबाई', 'गला', 'मोहरी', 'कुर्ता', 'पैंट', 'ब्लाउज़', 'एडवांस', 'साढ़े'],
};

export const MAX_AUDIO = 2_000_000; // about 30 s of compressed speech is far smaller than this
export const MAX_TEXT = 2500;

const EXT = { 'audio/webm': 'webm', 'audio/ogg': 'ogg', 'audio/mp4': 'm4a', 'audio/mpeg': 'mp3', 'audio/wav': 'wav', 'audio/aac': 'aac' };

function failure(status) {
  if (status === 401 || status === 403) return { ok: false, error: 'bad-key', status: 503 };
  if (status === 429) return { ok: false, error: 'busy', status: 429 };
  return { ok: false, error: 'sarvam-error', status: 502 };
}

/**
 * One piece of speech (30 s or less) -> words.
 * Tamil uses "codemix": Tamil words in Tamil script and English words in English, as tailors talk.
 */
/**
 * Sarvam's LIVE listening (WebSocket): the words come back while the person is still talking.
 * Same saaras:v4 model and the same shop words as the piece-by-piece route below.
 * Naap marks where speech starts and stops itself (endpointing=manual), using the small speech
 * detector on the phone, so only actual speech is sent and billed, never the silence in between.
 */
export const REALTIME_URL = 'wss://api.sarvam.ai/speech-to-text-realtime/ws';
export function realtimeUrl({ lang = 'en-IN', terms = [] } = {}) {
  const q = new URLSearchParams({
    model: STT_MODEL,
    language_code: 'auto', // Tamil, Hindi or English, whatever is spoken
    mode: 'codemix', // each word in its own script
    endpointing: 'manual',
    encoding: 'linear16',
    sample_rate: '16000',
    keyterms: JSON.stringify(termsFor(terms, lang)),
  });
  return `${REALTIME_URL}?${q}`;
}

/** Only these messages may pass from the phone to Sarvam (never a settings change). */
const LIVE_EVENTS = new Set(['audio_input', 'speech_start', 'speech_end', 'flush', 'end', 'ping']);
export function allowLiveMessage(text) {
  if (typeof text !== 'string' || text.length > 24_000) return false;
  try {
    const m = JSON.parse(text);
    if (!m || !LIVE_EVENTS.has(m.event)) return false;
    return m.event !== 'audio_input' || (typeof m.audio === 'string' && Object.keys(m).length === 2);
  } catch {
    return false;
  }
}

/** A live session is closed after this long, whatever happens (a cap on cost). */
export const LIVE_MAX_MS = 10 * 60_000;

/** The shop's own learned words (sent by the app in a header), checked and trimmed. */
export function shopTerms(header) {
  try {
    const v = JSON.parse(decodeURIComponent(header || '[]'));
    return Array.isArray(v) ? v.filter((x) => typeof x === 'string' && x.trim()).map((x) => x.trim().slice(0, 60)).slice(0, 15) : [];
  } catch {
    return [];
  }
}

/** Shop words first (they are the ones this shop gets wrong), then the common list; at most 50. */
export function termsFor(extra = [], lang = 'en-IN') {
  const seen = new Set();
  // shop words, the common English list, the primary language's words, then the other languages' (up to Sarvam's 50)
  const others = Object.entries(KEYTERMS_LANG).filter(([k]) => k !== lang).flatMap(([, v]) => v.slice(0, 4));
  return [...extra, ...KEYTERMS, ...(KEYTERMS_LANG[lang] || []), ...others].filter((w) => { const k = w.toLowerCase(); if (seen.has(k)) return false; seen.add(k); return true; }).slice(0, 50);
}

export async function transcribe({ apiKey, audio, mime = 'audio/webm', lang = 'en-IN', terms = [], fetchFn = fetch }) {
  if (!audio || !audio.byteLength) return { ok: false, error: 'bad-input', status: 400 };
  if (audio.byteLength > MAX_AUDIO) return { ok: false, error: 'too-large', status: 413 };
  const type = String(mime).split(';')[0].trim().toLowerCase();
  const form = new FormData();
  form.append('file', new Blob([audio], { type: type || 'audio/webm' }), `speech.${EXT[type] || 'webm'}`);
  form.append('model', STT_MODEL);
  // Sarvam detects the language of every piece itself ("unknown"), so a Tamil tailor's customer can
  // speak Hindi or English and still be understood; the tailor's primary language only picks the
  // shop words below and the read-back voice. Words stay in their own script (codemix).
  form.append('language_code', 'unknown');
  form.append('mode', 'codemix');
  form.append('keyterms', JSON.stringify(termsFor(terms, lang)));
  let r;
  try {
    r = await fetchFn(`${BASE}/speech-to-text`, { method: 'POST', headers: { 'api-subscription-key': apiKey }, body: form, signal: AbortSignal.timeout(15_000) });
  } catch {
    return { ok: false, error: 'network', status: 502 };
  }
  if (!r.ok) return failure(r.status);
  try {
    const j = await r.json();
    return { ok: true, text: typeof j.transcript === 'string' ? j.transcript.trim() : '' };
  } catch {
    return { ok: false, error: 'bad-answer', status: 502 };
  }
}

/** Text -> spoken audio (mp3, base64), in a Tamil or English voice. */
export async function synthesize({ apiKey, text, lang = 'en-IN', fetchFn = fetch }) {
  const clean = typeof text === 'string' ? text.trim() : '';
  if (!clean) return { ok: false, error: 'bad-input', status: 400 };
  if (clean.length > MAX_TEXT) return { ok: false, error: 'too-large', status: 413 };
  const code = LANGS.includes(lang) ? lang : 'en-IN';
  let r;
  try {
    r = await fetchFn(`${BASE}/text-to-speech`, {
      method: 'POST',
      headers: { 'api-subscription-key': apiKey, 'content-type': 'application/json' },
      body: JSON.stringify({ text: clean, language_code: code, speaker: VOICES[code], model: TTS_MODEL, output_audio_codec: 'mp3', pace: 1 }),
      signal: AbortSignal.timeout(15_000),
    });
  } catch {
    return { ok: false, error: 'network', status: 502 };
  }
  if (!r.ok) return failure(r.status);
  try {
    const j = await r.json();
    const audio = Array.isArray(j.audios) ? j.audios.join('') : '';
    return audio ? { ok: true, audio, mime: 'audio/mpeg' } : { ok: false, error: 'bad-answer', status: 502 };
  } catch {
    return { ok: false, error: 'bad-answer', status: 502 };
  }
}

export { limiter } from './guard.js';
