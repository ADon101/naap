// The order's steps as a pure function: (state, event) -> (new state, what to say).
// listen -> review (the order is read back) -> slip (saved).
// The AI fills the order from speech (see ai.js); this file only moves between the steps and
// decides what is read back and what is still missing. No browser code, so it is easy to test.
import { labelName, garmentId } from '../words/labels.js';
import { t } from './i18n.js';
import { readBack, ensureItems, itemTitle } from './format.js';

export function newOrder(today = new Date()) {
  return {
    id: '', createdAt: today.toISOString(), name: '', item: '', phone: '', items: [], rows: [],
    price: undefined, advance: undefined, delivery: '', note: '', material: '', payments: [], status: 'new',
  };
}

export function startFlow({ lang = 'en', trade = 'tailoring', today = new Date() } = {}) {
  return { state: { step: 'listen', lang, trade, order: newOrder(today), cur: -1 }, say: '', beeps: 0, save: false, chime: 'start' };
}

function result(state, lines = [], extra = {}) {
  return { state, say: lines.filter(Boolean).join(' '), beeps: 0, save: false, ...extra };
}

/** Order title shown in lists: the garments ("Pant, Shirt"). */
export function refreshTitle(order) {
  const names = order.items.map((i) => (i.count > 1 ? `${i.count} × ${i.name}` : i.name));
  return { ...order, item: names.join(', ') || order.item };
}

/** The measurements no tailor can cut that garment without. Alterations are never checked. */
export const MUST_MEASURE = {
  shirt: ['chest', 'length'], pant: ['waist', 'length'], kurta: ['chest', 'length'], pyjama: ['waist', 'length'],
  sherwani: ['chest', 'length'], suit: ['chest', 'length'], jacket: ['chest', 'length'],
  blouse: ['chest', 'length'], salwar: ['waist', 'length'], churidar: ['waist', 'length'],
  lehenga: ['waist', 'length'], skirt: ['waist', 'length'], frock: ['chest', 'length'], uniform: ['chest', 'waist', 'length'],
};

/** Garments missing a must-have measurement: [{ index, item, keys }]. */
export function missingMeasures(order) {
  const o = ensureItems(order);
  return (o.items || []).map((item, index) => {
    const need = !item.alteration && MUST_MEASURE[item.id || garmentId(item.name)];
    if (!need) return null;
    const have = new Set((o.rows || []).filter((r) => (r.it ?? 0) === index).map((r) => r.label?.key));
    const keys = need.filter((k) => !have.has(k));
    return keys.length ? { index, item, keys } : null;
  }).filter(Boolean);
}

/** Has anything at all been heard or typed for this order? */
export function hasData(o) {
  return !!(o.name || o.items.length || o.rows.length || o.price !== undefined || o.delivery || o.note || o.material);
}

/** A 10-digit Indian mobile number. */
export const validPhone = (p) => /^[6-9]\d{9}$/.test(String(p || '').replace(/\D/g, ''));

/** The order cannot be saved without these: who it is for, and how to reach them. */
export const canSave = (o) => !!String(o.name || '').trim() && validPhone(o.phone);

/** What a slip needs that has not been said yet. */
export function missingFields(o) {
  const m = [];
  if (!o.name) m.push('customer');
  if (!validPhone(o.phone)) m.push('phone');
  if (o.price === undefined) m.push('price');
  if (!o.delivery) m.push('delivery');
  return m;
}

/** The read-back: the whole order, then what is still missing, then what to do next. */
function goReview(s) {
  const L = s.lang;
  const o = s.order;
  const miss = missingFields(o).map((k) => t(L, k));
  // "Pant: no waist." — a garment cut without it is a wasted garment
  const gaps = missingMeasures(o).map((g) => t(L, 'missingMeas', { item: itemTitle(g.item, L), list: g.keys.map((k) => labelName({ key: k }, L).toLowerCase()).join(', ') }));
  return result({ ...s, step: 'review' }, [
    readBack(o, L),
    miss.length ? t(L, 'notGiven', { list: miss.join(', ') }) : '',
    ...gaps,
    miss.length || gaps.length ? t(L, 'tellMissing') : t(L, 'isCorrect'),
  ], { chime: 'done' });
}

/**
 * A returning customer: copy the measurements from their last order.
 * If garments were already named, only those are filled; otherwise everything is copied.
 */
function prefill(s, from) {
  const prev = ensureItems(from);
  let o = { ...s.order };
  let rows = o.rows;
  const rowsOf = (n) => prev.rows.filter((r) => (r.it ?? 0) === n);
  const same = (a, b) => String(a.name).toLowerCase() === String(b.name).toLowerCase();
  let matched = 0;
  o.items.forEach((item, n) => {
    if (rows.some((r) => r.it === n)) return;
    const at = prev.items.findIndex((p) => same(p, item));
    if (at < 0) return;
    rows = [...rows, ...rowsOf(at).map((r) => ({ ...r, it: n }))];
    matched++;
  });
  let cur = s.cur;
  if (!matched && !o.items.length) {
    o = { ...o, items: prev.items.map((p) => ({ ...p })) };
    rows = [...rows, ...prev.rows.map((r) => ({ ...r, it: r.it ?? 0 }))];
    cur = o.items.length - 1;
  }
  if (!o.phone && prev.phone) o.phone = prev.phone;
  return { order: refreshTitle({ ...o, rows }), cur };
}

/** In process -> ready for the customer -> handed over. */
export const STATUSES = ['new', 'ready', 'delivered'];

/**
 * Handle one event:
 *   { type: 'finish' }          the tailor tapped the ball: read the order back
 *   { type: 'save' }            the tailor approved it: save and show the slip
 *   { type: 'prefill', from }   use a returning customer's last measurements
 */
export function handle(state, event) {
  switch (event.type) {
    case 'finish': return state.step === 'listen' ? goReview(state) : result(state);
    case 'save': return result({ ...state, step: 'slip' }, [t(state.lang, 'saved')], { save: true });
    case 'prefill': return { ...result({ ...state, ...prefill(state, event.from) }), beeps: 1 };
    default: return result(state);
  }
}
