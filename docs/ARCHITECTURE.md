# How Naap works, file by file

This page follows one spoken order through the code, from the tap on **New order** to the saved slip. Every file named here is in this repository.

## The path of one order

```
 Tailor taps New order                                   src/App.jsx  pressNewOrder()
        │
        ▼
 Phone finds speech (Silero VAD, in the browser)        src/vadEar.js  VadEar
        │  only speech frames, 16 kHz, never silence
        ▼
 Live stream over a WebSocket                           src/liveEar.js  LiveEar
        │                                                (falls back to VadEar → /api/stt if the link fails)
        ▼
 /api/stt-live  relay, key stays on the server          functions/api/stt-live.js + server/sarvam.js
        │
        ▼
 Sarvam saaras:v4 realtime → words (language auto, code-mixed)
        │
        ▼
 Each sentence is queued (600 ms) and sent              src/App.jsx  aiQueue() → src/flow/ai.js  askAi()
        │  with the order so far + the last 30 sentences
        ▼
 /api/extract → Claude Haiku → order as fixed JSON      functions/api/extract.js + server/extract.js
        │                                                (ORDER_SCHEMA, structured output)
        ▼
 Merged into the open order, tick + beep                src/flow/ai.js  mergeAi() → src/Live.jsx  AskFields, Garments
        │
        ▼
 Tailor taps done: Claude Sonnet re-reads the WHOLE    src/App.jsx  finishOrder()  (final: true)
 conversation once (max 12 s)
        │
        ▼
 Read-back + what is missing                            src/flow/flow.js  goReview(), missingMeasures(), missingFields()
        │                                                src/flow/format.js  readBack()
        ▼
 /api/tts → Sarvam bulbul:v4-flash → voice              functions/api/tts.js, src/sarvam.js  sarvamSpeak()
        │
        ▼
 Fix by voice (same path) or by typing (no AI)          src/screens/SlipEdit.jsx
        │
        ▼
 Save (needs name + 10-digit phone)                     src/flow/flow.js  canSave() → src/screens/SlipScreen.jsx
        │
        ▼
 Stored on the phone, learned from corrections          src/flow/store.js (localStorage), src/flow/learn.js
```

## Browser (`src/`)

| File | Job |
|---|---|
| `main.jsx` | Starts the app. In local development (`npm run dev`) every open starts fresh. |
| `App.jsx` | The app's state and the voice and AI flow: listening, queuing sentences to Claude, the final read, saving, finding. It picks which screen to show. |
| `screens/HomeScreen.jsx` | Orders list: search bar (type or say a name), one list soonest first, round New order button. |
| `screens/TakeOrderScreen.jsx` | Taking an order (five boxes on top fill in as heard, garment cards below) and the check page after the read-back. |
| `screens/SlipScreen.jsx` | The numbered slip right after saving. |
| `screens/OrderScreen.jsx` | A saved order: status card, garments, change by voice or by typing. |
| `screens/SettingsScreen.jsx` | Language, trade, shop name, Start fresh. |
| `screens/SlipEdit.jsx` | The typing form used to fix any line (no AI). |
| `screens/parts.jsx` | Shared pieces: top bar, warning banners, one order in a list, order heading, status card. |
| `Setup.jsx` | The welcome screen shown on each fresh visit. |
| `Live.jsx` | The voice ball, the five boxes that stay on top while an order is taken, the garment cards and the "Customer and order" card. |
| `components.jsx` | Icons, the typing box and the search bar with its mic. |
| `vadEar.js` | Listening with Silero VAD on the phone: finds where speech starts and stops, sends pieces to `/api/stt`. |
| `liveEar.js` | Live listening: streams only the speech frames to `/api/stt-live`; falls back to `vadEar.js` if the link fails. |
| `sarvam.js` | The read-back voice (`sarvamSpeak`), the key check, and the simplest listener (`?ear=old`). |
| `sounds.js` | The beep when a detail lands and the start/done chime. |
| `flow/flow.js` | The order's steps as a pure function (listen → review → slip), must-have measurements for 14 garments, save rules. |
| `flow/ai.js` | Sends sentences to `/api/extract` and merges Claude's answer into the order. Nothing is guessed in the browser. |
| `flow/format.js` | How sizes, money and dates are shown and spoken in English, Tamil and Hindi, and the read-back text. |
| `flow/learn.js` | Learns each shop's words from the tailor's corrections; feeds them to Sarvam (keyterms) and Claude (past mix-ups). Never names, numbers, prices or dates. |
| `flow/store.js` | Orders, settings and the open draft in the phone's own storage. |
| `flow/samples.js` | The sample orders on first open, and the "due in N days" label. |
| `flow/i18n.js`, `flow/i18n-hi.js` | Every line the app shows or says, in English, Tamil and Hindi. |
| `flow/whatsapp.js` | Coming later: asks the server to message the customer. Off until WhatsApp Business is set up. |
| `words/` | Measurement and garment names in three languages, and sound matching so a spoken name finds the right order. |

## Server (`functions/api/` and `server/`)

The keys live only here, as Cloudflare secrets (or in `.env.local` for local development). The browser never sees them.

| Endpoint | File | Job | Limit per visitor |
|---|---|---|---|
| `/api/stt-live` | `functions/api/stt-live.js` | WebSocket relay to Sarvam realtime. Passes only audio, start/stop and ping messages; closes after 10 minutes. | 6 per minute |
| `/api/stt` | `functions/api/stt.js` | One piece of speech → words (the fallback path). | 50 per minute |
| `/api/extract` | `functions/api/extract.js` | Words + order so far → updated order from Claude. | 40 per minute; Sonnet final read 4 per minute (then Haiku) |
| `/api/tts` | `functions/api/tts.js` | Read-back text → voice. | 20 per minute |
| `/api/whatsapp` | `functions/api/whatsapp.js` | Coming later; answers "not sent" until set up. | 10 per minute |

| Shared code | Job |
|---|---|
| `server/extract.js` | The Claude prompt, the order schema (structured output) and the clean-up of every answer before it reaches the phone. |
| `server/sarvam.js` | Sarvam calls, voices per language, tailoring keyterms, and the live relay's message filter. |
| `server/guard.js` | Refuses requests that do not come from Naap's own site (403) and applies the per-visitor limits above. |
| `server/whatsapp.js` | WhatsApp Business message builder, switched off. |

`vite.config.js` runs the same server code during `npm run dev`, so local and live behave the same.

## Without keys

`docker compose up` serves the built app with nginx (`Dockerfile`, `nginx.conf`). The `/api/*` routes answer "no key", so the app opens normally and shows "key not set" where voice and order reading would be used.

## Tests

`npm test` runs the Vitest suite in `tests/`: the order flow, the AI merge and answer clean-up, learning, formats, storage, the three language tables, the Sarvam client and relay filter, the request guard and the WhatsApp builder. GitHub Actions runs it on every push, builds the app, and checks that `docker compose up` serves it ([`.github/workflows/test.yml`](../.github/workflows/test.yml)).
