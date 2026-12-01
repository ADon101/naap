# Naap: final specs (for the pitch deck)

*As of 30 Nov 2026. "Naap" = measurement (நாப் / नाप).*

## One line
**A voice order book for India's tailors: talk while you measure, Naap writes the order, saved in one tap.**

## Hackathon
- India Runs on Voice (Scaler × Wispr Flow). Theme: livelihoods and small business.
- Live: **naap.dharun.xyz**. Runs in any phone browser, so there's nothing to install.

## The problem
- A tailor's hands hold the tape, so measurements go on paper scraps, in notebooks, or into memory.
- Slips get lost, numbers get mixed up, and a wrong waist means a wasted garment.
- Delivery dates and money owed are tracked in the tailor's head.
- Typing apps don't fit: the hands are busy, many tailors don't type comfortably, and shop talk mixes Tamil, Hindi and English.

## Who it's for
- **First:** tailors (single-person or small shops).
- **Next:** carpenters, metal, glass and curtain makers, and other made-to-measure trades. The welcome screen already says so.

## How it works (the tailor's flow)
1. **Open:** one welcome screen ("The order book that listens": talk while you measure → Naap writes the order → saved in one tap) → Start.
2. **New order:** one tap on the round New order button at the bottom of the orders list. Before anything is heard, faint empty boxes show the name, phone number, delivery date, amount and advance, with the line "Ask the customer their name, phone number, delivery date, amount and advance." Then tailor and customer just talk.
3. **The slip writes itself:** the five boxes stay on top (name, phone number, delivery date, amount, advance); each is faint until heard, then holds the answer. Below them, one card per garment collects each measurement. A green tick and a soft beep mark every new detail. No typing, and no words to read while talking.
4. **Done:** one tap on the mic. Naap does one careful re-read of the whole conversation, then **reads the order back aloud** and marks anything missing in amber ("Not given · tap to type").
5. **Fix:** say the change, or tap any line and type.
6. **Save:** one tap. The order slip is shown.
7. **Track:** "Being stitched" → tap **It's ready** → "Ready to collect" → tap **Delivered**. Delivered marks the balance paid, and Undo is one tap.

## What it understands
- **Any order of speech, from either person.** The details can come in any sequence.
- **Negotiation.** "800" → "make it 700" → "ok 750" saves 750. "Friday?" → "no, Wednesday" saves Wednesday. The last agreed value wins.
- **Mixed language** in one sentence: Tamil + English, Hindi + English. The customer can speak a different language from the tailor.
- **Shop words in 3 languages**: மார்பு / छाती = chest, இடுப்பு / कमर = waist, மோஹரி = bottom, and others.
- **Fractions**: அரை / half = .5, முக்கால் = .75, साढ़े 32 = 32.5, पौने 33 = 32.75.
- **Phone numbers said in chunks**: "ninety-eight, seven hundred twenty-six…", "double two, triple four".
- **Spoken dates**: "Friday", "next week Thursday", "in 5 days", "10th", நாளை, परसों.
- **Common mishearings repaired** using the number said with them: "rest 32" = waist, "rest 6" = wrist, "soldier" = shoulder.
- **Alterations**: "length is 40, make it 38" saves the new size, 38.
- **Corrections mid-talk**: "make that two shirts", "no, waist 34".
- **14 standard measurements**: chest, waist, hip, shoulder, sleeve, length, neck, front neck, back neck, armhole, thigh, knee, bottom, wrist. Any other word is kept as spoken.

## Built-in safeguards
- **Name + 10-digit phone required** before Save. Save stays off until both are given, and a message says what's needed.
- **Must-have measurements checked** per garment, for example shirt = chest + length and pant = waist + length. 14 garment types are covered (shirt, pant, kurta, blouse, salwar, churidar, lehenga, sherwani, uniform…).
- **Read-back before save**, so the tailor hears every detail.
- **Never invents a detail.** Anything not said stays blank.

## Smart touches
- **Learns each shop's words** from the tailor's own corrections. If "wrist 6" is corrected to "waist 6", Naap expects it next time. This happens quietly and stays on the phone. Customer names are never learned.
- **Returning customer:** as soon as the name is heard, "Priya came on 12 Nov. Use the same measurements?"
- **Find an order** in the search bar at the top of the orders list: type a name or phone, or tap its mic and say the name. The list narrows in place.
- **Home screen**: the search bar on top, then one plain list, soonest delivery first; late ones in red, with the money still due on each. The round New order button sits at the bottom centre.
- **Read aloud** any saved order.
- **Typing fallback** everywhere, for a noisy shop or a blocked mic.

## Languages
- **Screen:** English, தமிழ், हिन्दी. It follows the phone's language and can be changed in Settings with a dropdown.
- **Listening:** detects the language automatically. No choice is needed; anyone can speak any of the three.
- **Read-back voice:** in the screen language, with Indian voices.
- **Coming:** తెలుగు, ಕನ್ನಡ, മലയാളം, मराठी, বাংলা.

## Proof: voice test (live site, 30 orders)
- **30 realistic shop conversations**: 10 English, 10 Tamil, 10 Hindi. Each was spoken aloud with shop background noise added.

| Detail | Right |
|---|---|
| Orders fully right | **23 / 30** |
| Measurements | **154 / 155** |
| Delivery date | **30 / 30** |
| Phone | 29 / 30 |
| Price | 29 / 30 |
| Advance | 28 / 30 |
| Name | 27 / 30 |

- **Same 30 orders typed instead of spoken: 29 / 30.** Almost every miss comes from hearing, not understanding.

## Under the hood
- **App:** React web app (Vite). It works in the phone browser.
- **Listening:** a small speech detector runs on the phone (Silero VAD, free) to find where each stretch of speech starts and stops, with optional noise cleaning (RNNoise). Only speech is sent, never silence.
  - **Live listening:** speech is streamed to Sarvam's realtime model (saaras:v4), so the slip fills in while the person is still talking. If the link drops it falls back automatically to sending short pieces, so an order is never lost.
  - Sarvam is primed with tailoring words ("keyterms"), so "pant" isn't heard as "fat".
- **Understanding:** **Claude Haiku** fills the slip live while people talk. **Claude Sonnet** does one careful read of the whole conversation when the tailor taps Done. The answer must follow a fixed order format and is checked before it reaches the screen.
- **Voice back:** Sarvam text-to-speech (bulbul) in Tamil, English or Hindi.
- **Storage:** orders live on the phone itself. There's no account, no database and no sign-up.
- **Hosting:** Cloudflare Pages + Pages Functions. Free tier, custom domain.
- **Security:** API keys sit only on the server, never in the phone. Requests are accepted only from Naap's own site, with per-visitor limits.
- **Tested:** 88 automated tests pass, and they run on every push (GitHub Actions). The screens can be started locally with one command (`docker compose up`); voice and AI need the two keys.

## Why it can win
- **Voice-first by necessity:** the hands are busy, so talking is the only natural input.
- **Vernacular and code-mixed**, the way Indian shops really talk.
- **Zero setup:** open a link and start. No install, no login, no typing.
- **Gets better per shop** from the tailor's own corrections.
- **Same pattern fits every made-to-measure trade.**

## Roadmap
- More languages: Telugu, Kannada, Malayalam, Marathi, Bengali.
- More trades: carpentry, metal, glass, curtains.
- Customer updates when an order is ready.
- Shop-level history and earnings view.
