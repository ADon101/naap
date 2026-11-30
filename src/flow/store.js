// Orders live in the browser's own storage (localStorage): no server, no database.
import { nameKey, similarity, levenshtein } from '../words/sound.js';

const KEY_ORDERS = 'naap.orders.v2';
const KEY_DRAFT = 'naap.draft.v2';
const KEY_SETTINGS = 'naap.settings.v2';

function read(key, fallback) {
  try {
    const v = globalThis.localStorage?.getItem(key);
    return v ? JSON.parse(v) : fallback;
  } catch {
    return fallback;
  }
}
function write(key, value) {
  try {
    if (value === null) globalThis.localStorage?.removeItem(key);
    else globalThis.localStorage?.setItem(key, JSON.stringify(value));
  } catch {
    /* storage full or blocked: the app keeps working for this visit */
  }
}

export const loadOrders = () => read(KEY_ORDERS, []);
export const saveOrders = (orders) => write(KEY_ORDERS, orders);
export const loadDraft = () => read(KEY_DRAFT, null);
export const saveDraft = (d) => write(KEY_DRAFT, d);
/** The phone's own language, if Naap has it (Tamil, Hindi), otherwise English. */
export function phoneLanguage(langs = globalThis.navigator?.languages || [globalThis.navigator?.language]) {
  for (const l of langs || []) {
    const code = String(l || '').slice(0, 2).toLowerCase();
    if (code === 'ta' || code === 'hi' || code === 'en') return code;
  }
  return 'en';
}
// Tailoring is the one trade offered for now; anything else saved earlier falls back to it.
export const loadSettings = () => ({ lang: phoneLanguage(), shopName: '', setupDone: false, ...read(KEY_SETTINGS, {}), trade: 'tailoring' });
export const saveSettings = (s) => write(KEY_SETTINGS, s);

export function nextId(orders) {
  const max = orders.reduce((m, o) => Math.max(m, parseInt(String(o.id).replace(/\D/g, ''), 10) || 0), 0);
  return 'N-' + String(max + 1).padStart(4, '0');
}

/** Score how well a spoken name matches a saved name, by sound (0..1). */
export function nameScore(query, name) {
  const q = nameKey(query);
  if (!q) return 0;
  const words = String(name || '').split(/\s+/).filter(Boolean);
  const cands = [nameKey(name), ...words.map(nameKey)];
  let best = 0;
  for (const c of cands) {
    if (!c) continue;
    if (c === q) return 1;
    let s = similarity(q, c);
    // consonant skeleton: "Karthik" ~ "Kaarthick"
    const sk = (x) => x[0] + x.slice(1).replace(/[aeiouy]/g, '');
    if (sk(q) === sk(c) && sk(q).length >= 2) s = Math.max(s, 0.85);
    if (levenshtein(q, c) <= 1 && Math.min(q.length, c.length) >= 3) s = Math.max(s, 0.8);
    best = Math.max(best, s);
  }
  return best;
}

/** Orders whose customer name sounds like the query, best and newest first. */
export function findOrders(orders, query, min = 0.72) {
  return orders
    .map((o) => ({ o, s: nameScore(query, o.name) }))
    .filter((x) => x.s >= min)
    .sort((a, b) => b.s - a.s || String(b.o.createdAt).localeCompare(String(a.o.createdAt)))
    .map((x) => x.o);
}

/** Wipe everything this app saved in the browser (orders, settings), so setup starts again. */
export function resetAll() {
  for (const k of [KEY_ORDERS, KEY_DRAFT, KEY_SETTINGS]) write(k, null);
}

// Opening the page as ".../?setup" starts from the setup screens (handy for demos).
// It never wipes a real order book without asking first.
if (typeof location !== 'undefined' && new URLSearchParams(location.search).has('setup')) {
  const hasOrders = loadOrders().length > 0;
  if (!hasOrders || globalThis.confirm?.('Start setup again? This deletes all saved orders on this phone.')) resetAll();
  history.replaceState(null, '', location.pathname);
}
