// How measurements, money and dates are shown and spoken, in English, Tamil and Hindi, and the read-back.
import { labelName, garmentName } from '../words/labels.js';
import { UNIT_NAMES } from '../words/vocab.js';

/** Date and number locale for each app language. */
export const localeOf = (lang) => (lang === 'ta' ? 'ta-IN' : lang === 'hi' ? 'hi-IN' : 'en-IN');

const FRAC_GLYPH = { 0.125: '⅛', 0.25: '¼', 0.375: '⅜', 0.5: '½', 0.625: '⅝', 0.75: '¾', 0.875: '⅞' };

function splitFrac(v) {
  const whole = Math.floor(v + 1e-9);
  const frac = Math.round((v - whole) * 1000) / 1000;
  return { whole, frac };
}

export function numText(v) {
  const { whole, frac } = splitFrac(v);
  if (!frac) return String(whole);
  if (FRAC_GLYPH[frac]) return (whole ? String(whole) : '') + FRAC_GLYPH[frac];
  return String(Math.round(v * 100) / 100);
}

/** Short display: "32½ in", "8 ft 6 in", "2100 mm". */
export function rowValueText(row, lang = 'en') {
  const short = (u) => (lang === 'ta' ? UNIT_NAMES[u].ta : lang === 'hi' ? UNIT_NAMES[u].hi || UNIT_NAMES[u].short : UNIT_NAMES[u].short);
  if (row.unit === 'ft-in') {
    if (!row.inches) return `${row.feet} ${short('ft')}`;
    return `${row.feet} ${short('ft')} ${numText(row.inches)} ${short('in')}`;
  }
  return `${numText(row.value)} ${short(row.unit)}`;
}

function spokenNum(v, lang, unit) {
  const { whole, frac } = splitFrac(v);
  const u = unit ? UNIT_NAMES[unit] : null;
  const plural = (n) => (u ? (lang === 'ta' ? u.ta : n === 1 && !frac ? u.en[0] : u.en[1]) : '');
  if (lang === 'hi') {
    // how a north-Indian tailor says it: साढ़े 32 (32½), सवा 32 (32¼), पौने 33 (32¾), डेढ़ (1½), ढाई (2½)
    const unitWord = u ? u.hi || u.en[1] : '';
    if (!frac) return `${whole} ${unitWord}`.trim();
    let n = `${Math.round(v * 100) / 100}`;
    if (frac === 0.5) n = whole === 1 ? 'डेढ़' : whole === 2 ? 'ढाई' : whole === 0 ? 'आधा' : `साढ़े ${whole}`;
    else if (frac === 0.25) n = whole === 0 ? 'पाव' : `सवा ${whole}`;
    else if (frac === 0.75) n = `पौने ${whole + 1}`;
    return `${n} ${unitWord}`.trim();
  }
  if (lang === 'ta') {
    const words = { 0.5: 'அரை', 0.25: 'கால்', 0.75: 'முக்கால்' };
    if (!frac) return `${whole} ${plural(whole)}`.trim();
    if (words[frac]) return `${whole ? whole + ' ' : ''}${words[frac]} ${plural(whole)}`.trim();
    if (unit === 'in' && Math.round(frac * 8) === frac * 8) return `${whole} ${plural(whole)} ${frac * 8} சூட்`.trim();
    return `${Math.round(v * 100) / 100} ${plural(2)}`.trim();
  }
  const words = { 0.5: 'and a half', 0.25: 'and a quarter', 0.75: 'and three quarters' };
  if (!frac) return `${whole} ${plural(whole)}`.trim();
  if (words[frac]) {
    if (!whole) return `${frac === 0.5 ? 'half' : frac === 0.25 ? 'a quarter' : 'three quarters'} ${u ? (u.en[0] === 'inch' ? 'inch' : u.en[0]) : ''}`.trim();
    return `${whole} ${words[frac]} ${plural(2)}`.trim();
  }
  if (unit === 'in' && Math.round(frac * 8) === frac * 8) return `${whole} inches ${frac * 8} soot`;
  return `${Math.round(v * 100) / 100} ${plural(2)}`.trim();
}

/** Spoken form: "32 and a half inches", "8 feet 6 inches", "8 அடி 6 இஞ்ச்". */
export function rowValueSpoken(row, lang = 'en') {
  if (row.unit === 'ft-in') {
    const f = lang === 'ta' ? `${row.feet} அடி` : lang === 'hi' ? `${row.feet} फ़ुट` : `${row.feet} ${row.feet === 1 ? 'foot' : 'feet'}`;
    if (!row.inches) return f;
    return `${f} ${spokenNum(row.inches, lang, 'in')}`;
  }
  return spokenNum(row.value, lang, row.unit);
}

export function rowLabel(row, lang) {
  if (!row.label) return lang === 'ta' ? 'பெயரில்லா அளவு' : lang === 'hi' ? 'बिना नाम का नाप' : 'Unlabelled';
  return labelName(row.label, lang);
}

export function rowSpoken(row, lang, trade) {
  // inches are the tailor's everyday unit, so the read-back says just the number ("chest 38")
  const value = row.unit === 'in' ? spokenNum(row.value, lang, null) : rowValueSpoken(row, lang);
  return `${rowLabel(row, lang, trade)} ${value}`;
}

/** Older orders had no item list: treat all their rows as one item. */
export function ensureItems(order) {
  if (order.items && order.items.length) return order;
  return { ...order, items: [{ id: null, name: order.item || '', room: null, count: null, stage: 'todo' }], rows: (order.rows || []).map((r) => ({ ...r, it: r.it ?? 0 })) };
}

export function itemTitle(item, lang) {
  if (!item) return '';
  return `${item.room ? item.room + ' · ' : ''}${item.count > 1 ? item.count + ' × ' : ''}${garmentName(item.name, lang)}`.trim();
}

/** Rows grouped under their item: [{ item, index, rows }], items without rows included. */
export function groups(order) {
  const o = ensureItems(order);
  return o.items.map((item, index) => ({ item, index, rows: o.rows.filter((r) => (r.it ?? 0) === index) }));
}

export function money(v) {
  if (v === undefined || v === null || Number.isNaN(v)) return '—';
  return '₹' + Number(v).toLocaleString('en-IN');
}
function moneySpoken(v, lang) {
  return lang === 'ta' ? `${v} ரூபாய்` : lang === 'hi' ? `${v} रुपये` : `${v} rupees`;
}

export function dateText(iso, lang = 'en', long = false) {
  if (!iso) return '—';
  const [y, m, d] = iso.split('-').map(Number);
  const dt = new Date(y, m - 1, d);
  const loc = localeOf(lang);
  return dt.toLocaleDateString(loc, long ? { weekday: 'long', day: 'numeric', month: 'long' } : { weekday: 'short', day: 'numeric', month: 'short', year: 'numeric' });
}

/** "Fri, 4 Dec" – for small spaces. */
export function dateShort(iso, lang = 'en') {
  if (!iso) return '';
  const [y, m, d] = iso.split('-').map(Number);
  return new Date(y, m - 1, d).toLocaleDateString(localeOf(lang), { weekday: 'short', day: 'numeric', month: 'short' });
}

export function balanceOf(order) {
  const paid = (order.advance || 0) + (order.payments || []).reduce((s, p) => s + p.amount, 0);
  if (order.price === undefined || order.price === null) return null;
  return order.price - paid;
}

/** Words the read-back uses, per language. */
const SAY = {
  en: { alteration: 'alteration', money: (p, a, b) => `Price ${p}, advance ${a}, balance ${b}.`, delivery: 'Delivery', note: 'Note', material: 'Material received' },
  ta: { alteration: 'ஆல்டரேஷன்', money: (p, a, b) => `விலை ${p}, அட்வான்ஸ் ${a}, மீதி ${b}.`, delivery: 'டெலிவரி', note: 'குறிப்பு', material: 'வாங்கிய பொருள்' },
  hi: { alteration: 'ऑल्टरेशन', money: (p, a, b) => `कुल ${p}, एडवांस ${a}, बाकी ${b}.`, delivery: 'डिलीवरी', note: 'नोट', material: 'मिला हुआ कपड़ा' },
};

/** The whole order read aloud. */
export function readBack(order, lang, trade) {
  const w = SAY[lang] || SAY.en;
  const parts = [];
  parts.push(`${order.name || ''}, ${order.item || ''}.`);
  const gs = groups(order);
  for (const g of gs) {
    const alt = g.item.alteration ? w.alteration : '';
    const bits = [alt, g.item.note || '', ...g.rows.map((r) => rowSpoken(r, lang, trade))].filter(Boolean);
    if (!bits.length) continue;
    const head = gs.length > 1 || alt || g.item.note ? `${itemTitle(g.item, lang)}: ` : '';
    parts.push(head + bits.join(', ') + '.');
  }
  if (order.price !== undefined) parts.push(w.money(moneySpoken(order.price, lang), order.advance ?? 0, balanceOf(order)));
  if (order.delivery) parts.push(`${w.delivery} ${dateText(order.delivery, lang, true)}.`);
  if (order.note) parts.push(`${w.note}: ${order.note}.`);
  if (order.material) parts.push(`${w.material}: ${order.material}.`);
  return parts.join(' ');
}

/** Measurements only (for "Find order"). */
export function readMeasurements(order, lang, trade) {
  const gs = groups(order).filter((g) => g.rows.length);
  const rows = gs.map((g) => (gs.length > 1 ? itemTitle(g.item, lang) + ': ' : '') + g.rows.map((r) => rowSpoken(r, lang, trade)).join(', ')).join('. ');
  return `${order.name}, ${order.item}. ${rows || (lang === 'ta' ? 'அளவுகள் இல்லை' : lang === 'hi' ? 'कोई नाप नहीं' : 'No measurements')}.`;
}
