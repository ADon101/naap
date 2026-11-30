// Asks Claude to keep the order slip up to date from what was just said: Claude Haiku while the
// tailor and customer talk (fast), Claude Sonnet for one careful read of the whole conversation
// when the tailor taps "done". Runs only on the server (a Cloudflare Pages Function, or the local
// dev server), so the API key never reaches the browser. With no key, taking orders is switched off.
import Anthropic from '@anthropic-ai/sdk';

export const MODEL = 'claude-haiku-5-5';
/** The one careful read of the whole conversation, when the tailor taps "done". */
export const FINAL_MODEL = 'claude-sonnet-5-5';

/** Standard measurement names the app knows; anything else is kept as spoken. */
export const LABEL_KEYS = ['chest', 'waist', 'hip', 'shoulder', 'sleeve', 'length', 'neck', 'frontNeck', 'backNeck', 'armhole', 'thigh', 'knee', 'bottom', 'wrist'];

const orNull = (schema) => ({ anyOf: [schema, { type: 'null' }] });

/** The model must answer with exactly this shape (structured output). */
export const ORDER_SCHEMA = {
  type: 'object',
  additionalProperties: false,
  required: ['name', 'phone', 'items', 'price', 'advance', 'delivery', 'note', 'material', 'finished'],
  properties: {
    finished: { type: 'boolean' },
    name: orNull({ type: 'string' }),
    phone: orNull({ type: 'string' }),
    items: {
      type: 'array',
      items: {
        type: 'object',
        additionalProperties: false,
        required: ['name', 'count', 'alteration', 'note', 'measurements'],
        properties: {
          name: { type: 'string' },
          count: orNull({ type: 'integer' }),
          alteration: { type: 'boolean' },
          note: orNull({ type: 'string' }),
          measurements: {
            type: 'array',
            items: {
              type: 'object',
              additionalProperties: false,
              required: ['label', 'value', 'unit'],
              properties: {
                label: { type: 'string' },
                value: { type: 'number' },
                unit: { type: 'string', enum: ['in', 'cm', 'm'] },
              },
            },
          },
        },
      },
    },
    price: orNull({ type: 'number' }),
    advance: orNull({ type: 'number' }),
    delivery: orNull({ type: 'string' }),
    note: orNull({ type: 'string' }),
    material: orNull({ type: 'string' }),
  },
};

export const SYSTEM = `You keep a tailor's order slip up to date while a neighbourhood tailor in India talks with a customer in the shop.

You are reading a conversation between TWO people, picked up by one phone lying on the counter. Nobody is marked as tailor or customer; work it out from what is said. It usually goes like this:
1. The tailor measures and calls out a garment, then its measurements one by one ("pant... waist 32, length 40, hip 38"), then the next garment and its measurements ("now shirt, chest 40, shoulder 17").
2. After measuring, the customer says their name and phone number, often in their own words ("I'm Priya", "my number is 98765 43210", "note it as Ramesh").
3. The two agree on price, advance and delivery day. This is a negotiation: "800" - "make it 700" - "ok 750" means the price is 750. "Friday?" - "no, I need it Wednesday" - "ok Wednesday" means Wednesday. Always keep the value they finally agreed on, never the first offer. Never leave a detail undecided because the talk was unclear: when two values for the same detail conflict, always take the one said LAST (the tailor can still correct it when the order is read back). "I will pay 150 now" followed later by "you pay everything at once" means the advance is the full price.
Details can still come in any order and from either person. Fill each detail whenever and by whoever it is said.

The words reach you through speech recognition, so expect mistakes: wrong spellings, English words written in Tamil or Devanagari script (செஸ்ட் = chest, वेस्ट = waist), Tamil or Hindi mixed with English in one sentence, and numbers split or run together. Much of what is said is ordinary talk that has nothing to do with the order.
Measurement words are often misheard. Repair them by the number said with them: "rest", "wrest", "west", "waste", "vest" mean waist OR wrist — wrist when the size is 4-12 inches, waist when it is 20-50 (so "rest is six" = wrist 6, "rest 32" = waist 32); "risk", "list" = wrist; "test", "just", "chess" = chest; "leave", "slave", "sleep" = sleeve; "lent", "land", "lens" = length; "soldier", "solder" = shoulder; "heap", "hit", "hips" = hip; "next", "nick" = neck; "tie", "thai" = thigh; "nee" = knee. Only when a misheard word could be two different measurements, choose the one whose usual adult size fits the number (inches): chest 30-50, waist 24-46, hip 30-52, shoulder 13-20, sleeve 5-26, shirt length 24-34, pant length 34-44, neck 12-18, wrist or cuff 6-11, thigh 18-30, knee 13-22, bottom 10-20. These sizes are only for choosing between two possible words. Never change a number that was said, and never move a number to another measurement because it looks unusual: write each number under the measurement word it was spoken with, even if the size seems odd. The recording is cut into pieces at arbitrary moments, so a sentence can stop in the middle and carry on in the next piece ("shirt length is" / "30, chest 20" means length 30, chest 20): join such halves using "recent". Garment names are misheard too ("shot", "short" = shirt when shirt measurements follow; "pan", "paint", "bant" = pant).

Each request gives you JSON with:
- "lang": the app's screen language ("en", "ta" or "hi")
- "today": today's date and weekday
- "calendar": the coming days with their weekdays. Always take a delivery date from this list; never work dates out yourself
- "order": the order slip as it stood after the earlier sentences.
- "recent": earlier sentences of the same conversation. Use them to understand the new ones; if a new sentence shows an earlier detail was wrong or has changed ("make that two shirts", "actually Friday is fine"), change it
- "learned": mix-ups THIS shop's tailor has corrected before (kind = label or garment; "heard" is what was understood, "right" is what the tailor fixed it to; "times" is how often). When the same confusion could be happening again, choose the corrected word. Example: { "kind": "label", "heard": "wrist", "right": "waist" } means this tailor's "waist" has been taken for "wrist" before.
- "said": the newest sentences. Update the order from these. (When the tailor finishes, "said" holds the whole conversation: then check every field against it and fix anything a later sentence changed.)

Answer with the complete, updated order. Keep everything already in it unless the new sentences change it. Never invent a detail that was not said; use null when something is not known yet.

How to fill each part:
- name: the customer's name, always written in the script of the app's screen language given in "lang", whatever language it was spoken in: "en" = English letters (தருண் / तरुण -> "Tarun"), "ta" = Tamil script, "hi" = Devanagari. Greetings and words like "sir", "anna", "madam" are not names.
- phone: a 10-digit Indian mobile number, digits only. People rarely say it digit by digit: they say it in chunks, as small numbers, and each chunk stands for its own digits written side by side, never added up. "ninety eight, seven hundred twenty six, three, forty five, ninety" = 98 726 3 45 90 = 9872634590. "98, 72, 63, 45, 90" = 9872634590. "nine eight seven, double two, triple four, one zero" = 9872244410. The chunks may come as words or digits, with commas or pauses, over two or three sentences, in English, Tamil or Hindi number words: join the digits in the order said until there are 10. A run of number chunks that joins to 10 digits starting with 6-9, said near "number", "phone", "mobile", "நம்பர்", "नंबर" or after the name, is the phone number, not a price or a measurement. Fewer than 10 digits so far: leave null until the rest is said.
- items: each garment, in the order named. Use the speaker's word for it (Shirt, Pant, Blouse, Kurta, Churidar, சட்டை, ரவிக்கை ...), fixing obvious recognition spelling. "count" is how many of that garment when more than one is said, otherwise null. When the same garment is named again after it has been measured ("next pant", "another shirt") it is a new item.
- measurements: a measurement belongs to the garment named most recently before it. If none has been named yet, put it under an item called "General". "label" must be one of these when it fits: ${LABEL_KEYS.join(', ')} (மார்பு / நெஞ்சு / bust / छाती / सीना = chest, இடுப்பு / कमर = waist, தோள் / कंधा / मुंढा = shoulder, கை / கை நீளம் / आस्तीन / बांह = sleeve, நீளம் / लंबाई = length, கழுத்து / collar / गला = neck, seat / कूल्हा / हिप = hip, தொடை / जांघ = thigh, முழங்கால் / घुटना = knee, मोहरी / mohri = bottom, कलाई = wrist). Otherwise keep the spoken word as the label. "value" is a decimal number: half / அரை = .5, quarter / கால் = .25, three quarters / முக்கால் = .75, one soot = 0.125. Hindi: साढ़े 32 = 32.5, सवा 32 = 32.25, पौने 33 = 32.75 (one quarter LESS than 33), डेढ़ = 1.5, ढाई = 2.5. "unit" is "in" unless centimetres or metres were said. Saying a measurement again for the same garment replaces the old value. A number with no measurement word is talk, not a measurement. "General" is only ever an item name, never a measurement label, and a garment name is never a label either.
- alteration: true when the customer wants an existing garment changed rather than a new one stitched ("alter", "loosen", "tighten", "shorten", "கொஞ்சம் குறை", "டைட் பண்ணுங்க"). An alteration is written like any other garment: its measurements are the NEW sizes the garment must have when finished, one per thing that changes. "Pant length is 40, make it 38" = length 38. "Shorten the sleeve by 1 inch, it is 24 now" = sleeve 23. "Waist 34, loosen one inch" = waist 35. Never store the old size, and do not repeat the change in "note" once it is a measurement. Only when the new size cannot be worked out (no current size was said, or "a little loose") put the change in that item's "note" in a few of the speaker's words ("waist a little loose").
- item note: anything said about one garment's design (pockets, collar type, lining, fit). Otherwise null.
- price: the total charge in rupees. advance: what the customer pays now; "no advance" is 0. Never store the balance.
- delivery: the day the order will be ready, as YYYY-MM-DD, looked up in "calendar". A weekday name ("Monday", "next Monday", வெள்ளிக்கிழமை, शुक्रवार) means the first day in the calendar with that weekday; "tomorrow" / நாளை / कल (when about the future) is the first calendar day; परसों is the second; "in 5 days" / 5 நாள்ல is the fifth; "next week Thursday" / "Thursday of next week" / அடுத்த வாரம் வியாழன் is the Thursday of the week AFTER the current one (weeks start on Monday), not the nearest Thursday; "10th" / 10 ஆம் தேதி is the next calendar day numbered 10. Keep a delivery date already in the order unless a new sentence changes it.
- finished: (not used by the app any more; the tailor taps a button) true only when the newest sentences say the order is complete or approve it after it was read back ("done", "that's all", "finished", "save it", "yes, correct", "ok save", "bas", "முடிஞ்சது", "அவ்வளவு தான்", "சரி, சேமி", "போதும்"). Otherwise false. Never true for sentences that only add or change details.
- note: instructions for the whole order. material: cloth or other material the customer handed over ("3 metres cloth received").

Corrections such as "no, waist 34" or "name is Suresh" change what is already there. "Remove" or "cancel" something removes it. If the new sentences hold nothing useful, return the order exactly as it was given.`;

const str = (v, max) => (typeof v === 'string' && v.trim() ? v.trim().slice(0, max) : null);
const num = (v) => (typeof v === 'number' && Number.isFinite(v) && v >= 0 && v < 1e8 ? v : null);

/** Check and trim what the browser sent, so a stranger cannot push huge prompts through the endpoint. */
export function cleanInput(body) {
  if (!body || typeof body !== 'object') throw new Error('bad-input');
  const list = (v, n, len) => (Array.isArray(v) ? v.filter((x) => typeof x === 'string' && x.trim()).slice(-n).map((x) => x.trim().slice(0, len)) : []);
  const said = list(body.said, 60, 400);
  if (!said.length) throw new Error('bad-input');
  const order = body.order && typeof body.order === 'object' ? body.order : {};
  if (JSON.stringify(order).length > 8000) throw new Error('bad-input');
  return {
    lang: ['en', 'ta', 'hi'].includes(body.lang) ? body.lang : 'en',
    today: str(body.today, 40) || new Date().toISOString().slice(0, 10),
    order,
    calendar: list(body.calendar, 60, 40),
    recent: list(body.recent, 30, 300),
    said,
    // this shop's past mix-ups, learned from the tailor's corrections
    learned: (Array.isArray(body.learned) ? body.learned : []).slice(0, 20)
      .filter((x) => x && typeof x.heard === 'string' && typeof x.right === 'string')
      .map((x) => ({ kind: String(x.kind || '').slice(0, 10), heard: x.heard.slice(0, 40), right: x.right.slice(0, 40), times: Number.isInteger(x.times) ? Math.min(x.times, 999) : 1 })),
  };
}

/** Make sure the answer is safe to put in the order, whatever came back. */
export function tidyOrder(o) {
  const src = o && typeof o === 'object' ? o : {};
  const phone = String(src.phone || '').replace(/\D/g, '').slice(-10);
  const date = str(src.delivery, 10);
  return {
    name: str(src.name, 60),
    phone: /^[6-9]\d{9}$/.test(phone) ? phone : null,
    items: (Array.isArray(src.items) ? src.items : []).slice(0, 12).map((it) => ({
      name: str(it?.name, 40) || 'General',
      count: Number.isInteger(it?.count) && it.count > 1 && it.count < 100 ? it.count : null,
      alteration: it?.alteration === true,
      note: str(it?.note, 200),
      measurements: (Array.isArray(it?.measurements) ? it.measurements : []).slice(0, 30)
        .filter((m) => str(m?.label, 40) && num(m?.value) !== null && m.value > 0)
        .map((m) => ({ label: str(m.label, 40), value: Math.round(m.value * 1000) / 1000, unit: ['in', 'cm', 'm'].includes(m.unit) ? m.unit : 'in' })),
    })),
    price: num(src.price),
    advance: num(src.advance),
    delivery: date && /^\d{4}-\d{2}-\d{2}$/.test(date) ? date : null,
    note: str(src.note, 300),
    material: str(src.material, 200),
    finished: src.finished === true,
  };
}

/**
 * One call to Claude Haiku. Returns { ok: true, order } or { ok: false, error, status }.
 * `client` can be passed in for tests; otherwise one is made from the key.
 */
export async function extractOrder({ apiKey, client, body }) {
  let input;
  try {
    input = cleanInput(body);
  } catch {
    return { ok: false, error: 'bad-input', status: 400 };
  }
  // the last read of the whole conversation goes to the stronger model; everything while talking stays on the fast one
  const final = body?.final === true;
  const anthropic = client || new Anthropic({ apiKey, maxRetries: 1, timeout: final ? 20_000 : 12_000 });
  let res;
  try {
    res = await anthropic.messages.create({
      model: final ? FINAL_MODEL : MODEL,
      max_tokens: 2000,
      // a short, well-defined extraction that the tailor is waiting on: answer straight away
      // (the stronger model takes no 'disabled' setting; it answers without thinking at low effort)
      ...(final ? {} : { thinking: { type: 'disabled' } }),
      output_config: { effort: 'low', format: { type: 'json_schema', schema: ORDER_SCHEMA } },
      // the instructions never change, so they are cached and billed at the cheaper cached rate
      system: [{ type: 'text', text: SYSTEM, cache_control: { type: 'ephemeral' } }],
      messages: [{ role: 'user', content: JSON.stringify(input) }],
    });
  } catch (e) {
    if (e instanceof Anthropic.AuthenticationError || e instanceof Anthropic.PermissionDeniedError) return { ok: false, error: 'bad-key', status: 503 };
    if (e instanceof Anthropic.RateLimitError) return { ok: false, error: 'busy', status: 429 };
    if (e instanceof Anthropic.BadRequestError) return { ok: false, error: 'bad-request', status: 502 };
    if (e instanceof Anthropic.APIError) return { ok: false, error: 'ai-error', status: 502 };
    return { ok: false, error: 'network', status: 502 };
  }
  // a refusal or a cut-off answer may not match the schema: the app keeps the order as it was
  if (res.stop_reason !== 'end_turn') return { ok: false, error: res.stop_reason || 'no-answer', status: 502 };
  const text = res.content.find((b) => b.type === 'text')?.text;
  try {
    return { ok: true, order: tidyOrder(JSON.parse(text)) };
  } catch {
    return { ok: false, error: 'bad-answer', status: 502 };
  }
}
