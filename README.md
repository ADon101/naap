# Naap: the order book that listens

**A voice order book for India's tailors.** The tailor taps once and talks to the customer while measuring. Naap hears the conversation in Tamil, Hindi or English (or all three mixed), writes the order slip by itself, reads it back aloud, and saves it in one tap.

Naap is built for tailors today. The same flow comes next to every made-to-measure kaarigar: carpenters, metal fabricators, glass and window fitters, curtain makers and upholsterers.

**Try it live: https://naap.dharun.xyz** (open it on a phone, in Chrome)

Built solo for **India Runs on Voice** (Scaler × Wispr Flow). Theme: **Livelihoods and small business**. "Naap" (நாப் / नाप) means "measurement".

<p>
  <img src="docs/screens/01-welcome.png" width="19%" alt="Welcome screen">
  <img src="docs/screens/02-orders.png" width="19%" alt="Orders list with search and the New order button">
  <img src="docs/screens/05-taking.png" width="19%" alt="The slip fills in while people talk">
  <img src="docs/screens/06-check.png" width="19%" alt="Check page with a missing measurement in amber">
  <img src="docs/screens/08-slip.png" width="19%" alt="Saved slip">
</p>

## The problem

A tailor's hands hold the tape, so the order goes on a paper scrap, in a notebook, or into memory.

- Slips get lost and numbers get mixed up. One wrong waist is a wasted garment.
- Delivery dates and money owed are tracked in the tailor's head.
- Typing apps don't fit: the hands are busy, many tailors don't type comfortably, and shop talk mixes languages in one sentence.

Voice is not an extra here. It is the only input that fits the job.

## What Naap does

1. **New order:** one tap on the round button. The tailor and the customer just talk.
2. **The slip writes itself:** five boxes stay on top (name, phone number, delivery date, amount, advance) and fill in as each is heard, so the tailor sees at a glance what is still to ask. Below them, one card per garment collects each measurement. A tick and a soft beep mark every new detail.
3. **Done:** one tap. Naap re-reads the whole conversation once, **reads the order back aloud**, and marks anything missing in amber.
4. **Fix:** say the change, or tap any line and type.
5. **Save:** one tap. The numbered slip shows the money still due.
6. **Track:** "Being stitched" → **It's ready** → "Ready to collect" → **Delivered**.
7. **Find:** type or say a customer's name or phone on the orders page.

### What it understands

| Shop talk | What Naap saves |
|---|---|
| "800" … "make it 700" … "ok, 750" | ₹750. The last agreed value wins. |
| "Friday வேண்டாம், Wednesday வேணும்" | Delivery on Wednesday. |
| "chest முப்பத்தெட்டரை", "साढ़े 32", "पौने 33" | 38.5, 32.5, 32.75 |
| "ninety-eight, seven hundred twenty-six, double two…" | One 10-digit phone number, joined digit by digit. |
| "rest 32", "rest 6", "soldier 17" | Waist 32, wrist 6, shoulder 17 (mishearings fixed by size). |
| "length is 40, make it 38" | 38 (an alteration saves the new size). |
| "next week Thursday", "நாளை", "परसों" | The right calendar date. |

### Safeguards

- **Read-back before saving**, so the tailor hears every detail.
- **Must-have measurements** are checked for 14 garment types (shirt = chest + length, pant = waist + length, and so on).
- **Name and a 10-digit phone are required** before Save.
- **Nothing is invented.** Anything not said stays blank and is marked "Not given".
- **Learns each shop's words** from the tailor's own corrections, quietly, on that phone. It never learns names, numbers, prices or dates.

## Start it with one command

You need [Docker](https://www.docker.com/products/docker-desktop/).

```bash
docker compose up
```

Then open **http://localhost:8080**.

No keys are needed. The app starts and shows every screen (welcome, orders list, sample orders, saved orders, settings). Voice and order reading need the two keys below, so without them the app shows "key not set" where they would be used. To hear it working without any setup, use the live link above.

## Run it with voice and AI

Naap uses two outside services. Both keys stay on the server; the browser never sees them. [`.env.example`](.env.example) lists them with placeholder values.

| Variable | Service | What it does |
|---|---|---|
| `SARVAM_API_KEY` | [Sarvam AI](https://www.sarvam.ai/) | Speech to text (`saaras:v4`, realtime, code-mixed) and the read-back voice (`bulbul:v4-flash`). |
| `ANTHROPIC_API_KEY` | [Anthropic Claude](https://www.anthropic.com/) | Understands the conversation and fills the order (`claude-haiku-5-5` live, `claude-sonnet-5-5` for the final read). |

```bash
cp .env.example .env.local
```

Put your two keys in `.env.local`, then:

```bash
npm install
```

```bash
npm run dev
```

Open http://localhost:5173 in Chrome and allow the microphone.

## How it works

The full walk-through, file by file, is in [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md).

```
Phone browser (React + Vite)
  │  Silero VAD runs on the phone: only speech is sent, never silence
  ▼
Cloudflare Pages Functions (functions/api/*)  ← keys live here only
  ├─ /api/stt-live  WebSocket relay → Sarvam saaras:v4 realtime (language auto-detected, code-mixed)
  ├─ /api/stt       fallback: short pieces of speech → Sarvam
  ├─ /api/extract   words + order so far → Claude Haiku (live) / Claude Sonnet (final read) → order as fixed JSON
  └─ /api/tts       order text → Sarvam bulbul → read-back voice
  ▼
Order slip on screen, saved in the phone's own storage (no account, no database)
```

- **Listening:** speech is streamed live. If the link drops, Naap falls back to sending short pieces, so an order is never lost. Sarvam is primed with tailoring words and each shop's learned words.
- **Understanding:** Claude must answer in a fixed order format (structured output), which is checked before it reaches the screen. Haiku fills the slip while people talk; Sonnet does one careful read of the whole conversation when the tailor taps done.
- **Languages:** screens and read-back in English, தமிழ் and हिन्दी. The app opens in the phone's language and can be changed any time in ☰ Settings. Listening detects the language by itself, so the customer can speak a different language from the tailor.
- **Storage:** orders stay on the phone. Nothing about a customer is stored on a server.
- **Security:** the server functions accept requests only from Naap's own site, limit each visitor, and the live relay passes only audio and start/stop messages (`server/guard.js`).

## Tests and proof

```bash
npm test
```

- **88 automated tests** (Vitest) cover the order flow, the AI merge and answer clean-up, learning, money and date formats, the order book on the phone, finding a customer by a spoken name, the three language tables, the Sarvam client, the live relay and the request guard. They run on every push, together with a Docker start-up check ([`.github/workflows/test.yml`](.github/workflows/test.yml)).
- **Voice test on the live site: 30 spoken shop conversations** (10 English, 10 Tamil, 10 Hindi, with shop background noise):

| Detail | Right |
|---|---|
| Orders right in every detail | 23 / 30 |
| Measurements | 154 / 155 |
| Delivery date | 30 / 30 |
| Phone | 29 / 30 |
| Price | 29 / 30 |
| Advance | 28 / 30 |
| Name | 27 / 30 |

The same 30 orders typed instead of spoken scored 29 / 30, so almost every miss comes from hearing, not understanding. `npm run test:voice -- <recording>` plays a recording into the app as the microphone (needs Chrome, ffmpeg and the keys).

## Project layout

| Path | What is in it |
|---|---|
| `src/App.jsx` | The app's state and the voice and AI flow. |
| `src/screens/` | One file per screen (orders list, taking an order, slip, saved order, settings) and the typing form. |
| `src/Live.jsx`, `src/components.jsx` | The voice ball, the order cards, icons and the search bar. |
| `src/liveEar.js`, `src/vadEar.js`, `src/sarvam.js` | Listening: live streaming, the fallback, and the Sarvam client. |
| `src/flow/` | Order logic, AI merge, learning, formats, storage, and the three languages. |
| `src/words/` | Tailoring vocabulary, measurement labels, and sound matching for names. |
| `server/` | Shared server code: the AI prompt and schema, Sarvam calls, the request guard. |
| `functions/api/` | Cloudflare Pages Functions that hold the keys. |
| `tests/` | The 88 tests. |
| `docs/ARCHITECTURE.md` | How one spoken order moves through the code, file by file. |
| `Dockerfile`, `docker-compose.yml`, `nginx.conf` | The one-command start. |
| `NAAP-SPECS.md` | The full product notes. |

## What it depends on

| Dependency | Used for | Cost and risk |
|---|---|---|
| Sarvam AI | Speech to text and the read-back voice | Paid per minute of audio and per character of speech (about ₹1 for a 2-minute order). If Sarvam is down, listening stops and typing still works. |
| Anthropic Claude | Turning the conversation into an order | Paid per call (roughly ₹0.5 per order). If it is down, the order cannot be read; the tailor is told to say it again. |
| Cloudflare Pages | Hosting and the server functions | Free tier. |
| Silero VAD, onnxruntime-web | Finding speech on the phone | Free, open source, runs in the browser. |

## What comes next

- More trades: carpenters, metal, glass and curtain makers. The same "talk while you measure" pattern fits every made-to-measure job.
- More languages: Telugu, Kannada, Malayalam, Marathi, Bengali.
- Customer updates on WhatsApp when an order is ready. Today the app only shows the message on screen; starter code for the WhatsApp Business API is in `server/whatsapp.js`, switched off.
- Shop history and an earnings view.

## Licence

MIT. See [LICENSE](LICENSE).
