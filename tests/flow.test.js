import { describe, it, expect } from 'vitest';
import { startFlow, handle, missingFields, refreshTitle, STATUSES } from '../src/flow/flow.js';
import { readBack, readMeasurements, rowValueText, numText, balanceOf, dateShort, itemTitle } from '../src/flow/format.js';
import { garmentId, garmentName, labelName } from '../src/words/labels.js';

const TODAY = new Date(2026, 10, 28);
const L = (key) => ({ key, text: null });
const row = (key, value, it = 0) => ({ label: L(key), value, unit: 'in', it });

/** An order as the AI would leave it after a full conversation. */
const full = () => {
  const st = startFlow({ lang: 'en', today: TODAY }).state;
  return {
    ...st,
    order: refreshTitle({
      ...st.order, name: 'Ramesh', phone: '9876543210', price: 1200, advance: 500, delivery: '2026-12-04', note: 'two pockets on the shirt',
      items: [{ name: 'Shirt' }, { name: 'Pant' }],
      rows: [row('chest', 38), row('waist', 32.5), row('length', 29), row('waist', 34, 1), row('length', 40, 1)],
    }),
  };
};

describe('the order\'s steps: listen -> review -> slip', () => {
  it('starts listening with an empty order', () => {
    const out = startFlow({ lang: 'ta', today: TODAY });
    expect(out.state).toMatchObject({ step: 'listen', lang: 'ta' });
    expect(out.state.order).toMatchObject({ name: '', items: [], rows: [], status: 'new' });
    expect(out.chime).toBe('start');
  });

  it('finish reads the whole order back and moves to review', () => {
    const out = handle(full(), { type: 'finish' });
    expect(out.state.step).toBe('review');
    expect(out.say).toContain('Ramesh, Shirt, Pant.');
    expect(out.say).toContain('Shirt: Chest 38, Waist 32 and a half, Length 29.');
    expect(out.say).toContain('Pant: Waist 34, Length 40.');
    expect(out.say).toContain('Price 1200 rupees, advance 500, balance 700.');
    expect(out.say).toContain('Delivery Friday, 4 December.');
    expect(out.say).not.toContain('inch');
    expect(out.say).toContain('Tap Save if this is correct');
  });

  it('the read-back asks for what was never said', () => {
    const st = full();
    const out = handle({ ...st, order: { ...st.order, name: '', delivery: '', rows: st.order.rows.filter((r) => !(r.it === 1 && r.label.key === 'waist')) } }, { type: 'finish' });
    expect(out.say).toContain('Not given: Customer, Delivery.');
    expect(out.say).toContain('Pant: no waist.');
    expect(out.say).toContain('Say them or type them');
    expect(missingFields(out.state.order)).toEqual(['customer', 'delivery']);
  });

  it('finish does nothing once the order is already in review', () => {
    const review = handle(full(), { type: 'finish' }).state;
    const again = handle(review, { type: 'finish' });
    expect(again.say).toBe('');
    expect(again.state).toBe(review);
  });

  it('save moves to the slip and asks the app to store the order', () => {
    const out = handle(handle(full(), { type: 'finish' }).state, { type: 'save' });
    expect(out).toMatchObject({ save: true, state: { step: 'slip' } });
  });

  it('a returning customer\'s last measurements can be reused', () => {
    const last = full().order;
    const fresh = startFlow({ today: TODAY }).state;
    const all = handle(fresh, { type: 'prefill', from: last }).state.order;
    expect(all.items.map((i) => i.name)).toEqual(['Shirt', 'Pant']);
    expect(all.rows).toHaveLength(5);
    expect(all.phone).toBe('9876543210');
    // only the pant was named this time: only the pant's measurements are copied
    const onlyPant = handle({ ...fresh, order: { ...fresh.order, items: [{ name: 'Pant' }] } }, { type: 'prefill', from: last }).state.order;
    expect(onlyPant.rows.map((r) => [r.label.key, r.value, r.it])).toEqual([['waist', 34, 0], ['length', 40, 0]]);
  });

  it('three statuses, in order', () => expect(STATUSES).toEqual(['new', 'ready', 'delivered']));
});

describe('how the order is shown and spoken', () => {
  const order = full().order;
  it('fractions as a tailor writes them', () => {
    expect(numText(32.5)).toBe('32½');
    expect(numText(15.25)).toBe('15¼');
    expect(rowValueText(row('waist', 32.5))).toBe('32½ in');
    expect(rowValueText(row('waist', 32.5), 'ta')).toBe('32½ இஞ்ச்');
    expect(rowValueText(row('waist', 32.5), 'hi')).toBe('32½ इंच');
  });
  it('the read-back in Tamil and Hindi', () => {
    expect(readBack(order, 'ta')).toContain('அட்வான்ஸ் 500');
    expect(readBack(order, 'ta')).toContain('இடுப்பு 32 அரை');
    expect(readBack(order, 'hi')).toContain('कमर साढ़े 32');
    expect(readBack(order, 'hi')).toContain('बाकी 700');
  });
  it('measurements only, for Find order', () => {
    expect(readMeasurements(order, 'en')).toBe('Ramesh, Shirt, Pant. Shirt: Chest 38, Waist 32 and a half, Length 29. Pant: Waist 34, Length 40.');
  });
  it('balance = price - advance - later payments', () => {
    expect(balanceOf(order)).toBe(700);
    expect(balanceOf({ ...order, payments: [{ amount: 700 }] })).toBe(0);
    expect(balanceOf({ ...order, price: undefined })).toBe(null);
  });
  it('short dates per language', () => {
    expect(dateShort('2026-12-04', 'en')).toMatch(/Fri/);
    expect(dateShort('', 'en')).toBe('');
  });
});

describe('garment and measurement names in three languages', () => {
  it('one garment, however it is said', () => {
    for (const n of ['Pant', 'pants', 'trouser', 'பேன்ட்', 'पैंट']) expect(garmentId(n)).toBe('pant');
    expect(garmentId('Dhoti')).toBe(null);
  });
  it('shown in the app\'s language; unknown garments keep the spoken name', () => {
    expect(garmentName('Pant', 'ta')).toBe('பேன்ட்');
    expect(garmentName('pants', 'hi')).toBe('पैंट');
    expect(garmentName('சட்டை', 'en')).toBe('Shirt');
    expect(garmentName('Dhoti', 'ta')).toBe('Dhoti');
    expect(itemTitle({ name: 'Shirt', count: 2 }, 'ta')).toBe('2 × சட்டை');
  });
  it('measurement names', () => {
    expect(labelName(L('waist'), 'en')).toBe('Waist');
    expect(labelName(L('waist'), 'hi')).toBe('कमर');
    expect(labelName({ key: null, text: 'Bicep' }, 'ta')).toBe('Bicep');
  });
});

import { canSave } from '../src/flow/flow.js';
describe('name and phone are a must before the slip', () => {
  it('no save without a name or a 10-digit mobile', () => {
    const o = full().order;
    expect(canSave(o)).toBe(true);
    expect(canSave({ ...o, name: ' ' })).toBe(false);
    expect(canSave({ ...o, phone: '98765' })).toBe(false);
    expect(missingFields({ ...o, phone: '' })).toEqual(['phone']);
  });
});

import { missingMeasures } from '../src/flow/flow.js';
describe('must-have measurements for every major new garment', () => {
  const ask = (name, alteration = false) => missingMeasures({ items: [{ name, alteration }], rows: [] })[0]?.keys || [];
  it('new garments: the must-haves are asked for', () => {
    expect(ask('Sherwani')).toEqual(['chest', 'length']);
    expect(ask('पायजामा')).toEqual(['waist', 'length']);
    expect(ask('Salwar')).toEqual(['waist', 'length']);
    expect(ask('petticoat')).toEqual(['waist', 'length']);
    expect(ask('Nehru jacket')).toEqual(['chest', 'length']);
    expect(ask('Uniform')).toEqual(['chest', 'waist', 'length']);
  });
  it('alterations are never asked for more: one change is enough', () => {
    expect(ask('Pant', true)).toEqual([]);
    expect(ask('Blouse', true)).toEqual([]);
  });
  it('garments without a template are not asked for anything', () => expect(ask('Saree fall')).toEqual([]));
});

describe('has anything been heard yet', () => {
  it('an empty order has nothing; any one detail counts', async () => {
    const { hasData, newOrder } = await import('../src/flow/flow.js');
    const empty = newOrder(new Date(2026, 11, 1));
    expect(hasData(empty)).toBe(false);
    expect(hasData({ ...empty, name: 'Ravi' })).toBe(true);
    expect(hasData({ ...empty, price: 0 })).toBe(true);
    expect(hasData({ ...empty, rows: [{ label: { key: 'waist' }, value: 32 }] })).toBe(true);
  });
});

