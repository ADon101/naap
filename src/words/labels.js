// Names for measurements and garments, in the app's language.
import { LABELS, ITEMS } from './vocab.js';

/** A measurement's name: { key: 'waist' } -> "Waist" / "இடுப்பு" / "कमर"; a word the AI kept as spoken stays as it is. */
export function labelName(label, lang) {
  if (!label) return '';
  const e = label.key && LABELS[label.key];
  return e ? e[lang] || e.en : label.text || '';
}

/** "Pant", "pants", "பேன்ட்", "पैंट" -> "pant": a garment's id from its name in any language, or null if unknown. */
export function garmentId(name) {
  const n = String(name || '').trim().toLowerCase();
  if (!n) return null;
  for (const [id, it] of Object.entries(ITEMS)) {
    if ([it.en, it.ta, it.hi, ...it.aliases].some((x) => x && x.toLowerCase() === n)) return id;
  }
  return null;
}

/** A garment's name in the app's language; garments the app does not know keep the spoken name. */
export function garmentName(name, lang) {
  const raw = String(name || '').trim();
  const it = ITEMS[garmentId(raw)];
  return it && lang ? it[lang] || it.en : raw;
}
