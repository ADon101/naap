// Browser side of the AI that fills the order: sends the newest sentences and the order so far to
// /api/extract (Claude Haiku while talking, Claude Sonnet for the final check) and turns the answer
// back into the app's order format. The AI is the only reader: nothing is guessed in the browser.
import { garmentId } from '../words/labels.js';
import { refreshTitle } from './flow.js';
import { mixupsFor } from './learn.js';

export const LABEL_KEYS = ['chest', 'waist', 'hip', 'shoulder', 'sleeve', 'length', 'neck', 'frontNeck', 'backNeck', 'armhole', 'thigh', 'knee', 'bottom', 'wrist'];

const cap = (w) => (/^[a-z]/.test(w) ? w[0].toUpperCase() + w.slice(1) : w);

/** Is the AI reader switched on for this site? (a key is set on the server) */
export async function aiStatus() {
  try {
    const r = await fetch('api/extract', { headers: { accept: 'application/json' } });
    if (!r.ok) return false;
    const j = await r.json();
    return j.ai === true;
  } catch {
    return false;
  }
}

/** The order in the short shape the model reads and writes. */
export function orderForAi(order) {
  const items = (order.items || []).map((it, n) => ({
    name: it.name,
    count: it.count || null,
    alteration: !!it.alteration,
    note: it.note || null,
    measurements: (order.rows || []).filter((r) => (r.it ?? 0) === n && r.label).map((r) => ({
      label: r.label.key || r.label.text,
      value: r.value,
      unit: ['in', 'cm', 'm'].includes(r.unit) ? r.unit : 'in',
    })),
  }));
  return {
    name: order.name || null,
    phone: order.phone || null,
    items,
    price: order.price ?? null,
    advance: order.advance ?? null,
    delivery: order.delivery || null,
    note: order.note || null,
    material: order.material || null,
  };
}

const pad = (n) => String(n).padStart(2, '0');
function dayText(d) {
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())} ${d.toLocaleDateString('en-IN', { weekday: 'long' })}`;
}
function todayText(d = new Date()) {
  return dayText(d);
}
/** The next 45 days with their weekdays, so the model looks dates up instead of working them out. */
function calendar(d = new Date()) {
  return Array.from({ length: 45 }, (_, i) => dayText(new Date(d.getFullYear(), d.getMonth(), d.getDate() + i + 1)));
}

/** One request to the server. Resolves to the model's order, or null on any problem. */
export async function askAi({ order, said, recent, today = new Date(), signal, final = false, lang = 'en' }) {
  try {
    const r = await fetch('api/extract', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ lang, today: todayText(today), calendar: calendar(today), order: orderForAi(order), said, recent, final, learned: mixupsFor() }),
      signal,
    });
    if (!r.ok) return null;
    const j = await r.json();
    return j.ok ? j.order : null;
  } catch {
    return null;
  }
}

function labelOf(label) {
  const key = LABEL_KEYS.find((k) => k.toLowerCase() === String(label).toLowerCase().replace(/[\s_-]/g, ''));
  return key ? { key, text: null } : { key: null, text: cap(String(label)) };
}

/** Put the model's answer into the order, keeping the order's id, dates and payments. */
export function mergeAi(order, ai, trade = 'tailoring') {
  if (!ai) return order;
  const items = ai.items.map((it, n) => {
    const before = order.items?.[n];
    return {
      id: garmentId(it.name),
      name: cap(it.name),
      room: null,
      count: it.count || null,
      stage: before?.stage || 'todo',
      alteration: !!it.alteration,
      note: it.note || '',
    };
  });
  const rows = ai.items.flatMap((it, n) => it.measurements.map((m) => ({ label: labelOf(m.label), value: m.value, unit: m.unit, it: n })));
  return refreshTitle({
    ...order,
    name: ai.name || '',
    phone: ai.phone || '',
    items,
    rows,
    price: ai.price ?? undefined,
    advance: ai.advance ?? undefined,
    delivery: ai.delivery || '',
    note: ai.note || '',
    material: ai.material || '',
  });
}
