// Sample orders shown after first setup, and the "due in N days" label for the home list.
import { t } from './i18n.js';

function addDays(d, n) {
  const x = new Date(d.getFullYear(), d.getMonth(), d.getDate());
  x.setDate(x.getDate() + n);
  return x;
}
const r = (key, value) => ({ label: { key, text: null }, value, unit: 'in' });
const toISO = (d) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;

const it = (name, rows, extra = {}) => ({ name, rows, ...extra });
const TAILOR = [
  { name: 'Ramesh', phone: '9840012345', days: 0, status: 'ready', price: 1400, advance: 500, items: [it('Shirt', [r('chest', 38), r('waist', 32.5), r('shoulder', 17), r('sleeve', 24), r('length', 29)]), it('Pant', [r('waist', 33), r('hip', 39), r('length', 40), r('bottom', 15)])], note: 'Two pockets on the shirt' },
  { name: 'Priya', phone: '9884023456', days: 1, price: 1200, advance: 500, items: [it('Blouse', [r('chest', 34), r('waist', 28), r('shoulder', 14), r('sleeve', 6), r('frontNeck', 7), r('backNeck', 4)])], material: '1 metre cloth received' },
  { name: 'Lakshmi', phone: '9791034567', days: 3, price: 1500, advance: 1000, items: [it('Churidar', [r('chest', 36), r('waist', 30), r('hip', 40), r('length', 44)])] },
  { name: 'Arjun', phone: '9940045678', days: 5, price: 1300, advance: 300, items: [it('Pant', [r('waist', 34), r('length', 40)]), it('Pant', [r('waist', 34), r('length', 39)])] },
  { name: 'Selvi', phone: '9003056789', days: -1, price: 250, advance: 0, items: [it('Kurta', [r('sleeve', 17), r('length', 38)], { alteration: true })] },
];
/** Five realistic tailoring orders, due over the coming week, so a new user has something to look at. */
export function sampleOrders(lang, trades, today = new Date()) {
  return TAILOR.map((o, i) => {
    const items = o.items.map((x) => ({ id: null, name: x.name, count: x.count || null, alteration: !!x.alteration, note: x.note || '' }));
    const rows = o.items.flatMap((x, n) => x.rows.map((row) => ({ ...row, it: n })));
    return {
      id: 'N-' + String(i + 1).padStart(4, '0'),
      createdAt: addDays(today, -3).toISOString(),
      name: o.name, item: items.map((x) => x.name).join(', '), phone: o.phone || '', items, rows,
      price: o.price, advance: o.advance, delivery: toISO(addDays(today, o.days)),
      note: o.note || '', material: o.material || '', payments: [],
      status: o.status || 'new', trade: 'tailoring', sample: true,
    };
  });
}

/** "Today", "Tomorrow", "In 3 days", "2 days late" with a colour meaning. */
export function dueInfo(iso, lang, today = new Date()) {
  if (!iso) return { text: '—', tone: 'later', days: null };
  const [y, m, d] = iso.split('-').map(Number);
  const a = new Date(y, m - 1, d);
  const b = new Date(today.getFullYear(), today.getMonth(), today.getDate());
  const n = Math.round((a - b) / 86400000);
  if (n < 0) return { text: n === -1 ? t(lang, 'lateOne') : t(lang, 'late', { n: -n }), tone: 'late', days: n };
  if (n === 0) return { text: t(lang, 'dueToday'), tone: 'now', days: n };
  if (n === 1) return { text: t(lang, 'dueTomorrow'), tone: 'now', days: n };
  return { text: t(lang, 'dueIn', { n }), tone: 'later', days: n };
}
