import { describe, it, expect, beforeEach } from 'vitest';
import { correctionsBetween, learnFrom, keytermsFor, mixupsFor, forgetAll } from '../src/flow/learn.js';
import { termsFor, shopTerms, KEYTERMS } from '../server/sarvam.js';
import { cleanInput } from '../server/extract.js';

// a tiny in-memory localStorage for the tests
const store = new Map();
globalThis.localStorage = { getItem: (k) => store.get(k) ?? null, setItem: (k, v) => store.set(k, String(v)), removeItem: (k) => store.delete(k) };

const L = (key) => ({ key, text: null });
const heard = {
  name: 'Kavita',
  items: [{ name: 'Fat' }, { name: 'Shirt' }],
  rows: [{ label: L('length'), value: 40, it: 0 }, { label: L('wrist'), value: 32, it: 0 }, { label: L('chest'), value: 40, it: 1 }],
  price: 800, delivery: '2026-12-10',
};
const fixed = {
  name: 'Kavitha',
  items: [{ name: 'Pant' }, { name: 'Shirt' }],
  rows: [{ label: L('length'), value: 40, it: 0 }, { label: L('waist'), value: 32, it: 0 }, { label: L('chest'), value: 40, it: 1 }, { label: L('sleeve'), value: 24, it: 1 }],
  price: 750, delivery: '2026-12-11',
};

describe('learning from the tailor\'s corrections', () => {
  beforeEach(() => forgetAll());

  it('finds mishearings: a renamed measurement, a renamed garment, a missed measurement', () => {
    const c = correctionsBetween(heard, fixed);
    expect(c).toContainEqual({ kind: 'label', heard: 'wrist', right: 'waist' });
    expect(c).toContainEqual({ kind: 'garment', heard: 'fat', right: 'pant' });
    expect(c.some((x) => x.kind === 'name')).toBe(false); // customer names are never learned
    expect(c).toContainEqual({ kind: 'missed', heard: '', right: 'sleeve' });
  });

  it('does not learn a change of mind: a new price, date or number', () => {
    const c = correctionsBetween(heard, { ...heard, price: 500, delivery: '2026-12-20', rows: heard.rows.map((r) => ({ ...r, value: r.value + 1 })) });
    expect(c).toEqual([]);
  });

  it('customer names are never learned, however close the spelling', () => {
    expect(correctionsBetween({ ...heard, name: 'Kavita' }, { ...heard, name: 'Kavitha' })).toEqual([]);
  });

  it('remembers corrections and ranks the most frequent first', () => {
    learnFrom(heard, fixed);
    learnFrom({ ...heard, name: '' }, { ...fixed, name: '' });
    learnFrom({ ...heard, items: [{ name: 'Pant' }, { name: 'Shirt' }], name: '' }, { ...fixed, name: '' });
    expect(mixupsFor()[0]).toMatchObject({ heard: 'wrist', right: 'waist', times: 3 });
    expect(keytermsFor()).toEqual(expect.arrayContaining(['waist', 'pant', 'sleeve']));
    expect(keytermsFor()).not.toContain('kavitha');
  });

  it('the shop\'s words go first in Sarvam\'s list, which never exceeds 50 words', () => {
    const t = termsFor(['kavitha', 'waist']);
    expect(t[0]).toBe('kavitha');
    expect(t.filter((w) => w === 'waist')).toHaveLength(1);
    expect(t.length).toBeLessThanOrEqual(50);
    expect(termsFor(Array.from({ length: 80 }, (_, i) => `w${i}`))).toHaveLength(50);
    expect(termsFor().slice(0, KEYTERMS.length)).toEqual(KEYTERMS);
  });

  it('the server accepts only a short, clean list of shop words', () => {
    expect(shopTerms(encodeURIComponent(JSON.stringify(['waist', 5, '', 'x'.repeat(99)])))).toEqual(['waist', 'x'.repeat(60)]);
    expect(shopTerms('not json')).toEqual([]);
    expect(shopTerms(encodeURIComponent(JSON.stringify(Array(40).fill('a'))))).toHaveLength(15);
  });

  it('the AI receives the mix-ups, checked and trimmed', () => {
    const input = cleanInput({ said: ['waist 32'], learned: [{ kind: 'label', heard: 'wrist', right: 'waist', times: 3 }, { bad: true }] });
    expect(input.learned).toEqual([{ kind: 'label', heard: 'wrist', right: 'waist', times: 3 }]);
  });
});

describe('learning only when the garments still line up', () => {
  beforeEach(() => forgetAll());
  const two = { items: [{ name: 'Shirt' }, { name: 'Pant' }], rows: [{ label: L('chest'), value: 40, it: 0 }, { label: L('waist'), value: 32, it: 1 }] };
  it('a garment deleted in Edit teaches nothing', () => {
    expect(correctionsBetween(two, { items: [{ name: 'Pant' }], rows: [{ label: L('waist'), value: 32, it: 0 }] })).toEqual([]);
  });
  it('a re-ordered list teaches nothing', () => {
    expect(correctionsBetween(two, { items: [{ name: 'Pant' }, { name: 'Shirt' }], rows: [{ label: L('waist'), value: 32, it: 0 }, { label: L('chest'), value: 40, it: 1 }] })).toEqual([]);
  });
  it('a garment added at the end still lets a real fix be learned', () => {
    const c = correctionsBetween(two, { items: [{ name: 'Shirt' }, { name: 'Pant' }, { name: 'Kurta' }], rows: [{ label: L('chest'), value: 40, it: 0 }, { label: L('hip'), value: 32, it: 1 }] });
    expect(c).toContainEqual({ kind: 'label', heard: 'waist', right: 'hip' });
    expect(c).toContainEqual({ kind: 'missed', heard: '', right: 'kurta' });
  });
});

import { missingMeasures } from '../src/flow/flow.js';
import { readBack } from '../src/flow/format.js';
import { t } from '../src/flow/i18n.js';

describe('must-have measurements', () => {
  const o = { items: [{ id: 'pant', name: 'Pant' }, { id: 'shirt', name: 'Shirt', alteration: true }], rows: [{ label: L('length'), value: 40, it: 0 }] };
  it('a pant with no waist is flagged; an alteration never is', () => {
    expect(missingMeasures(o)).toEqual([{ index: 0, item: o.items[0], keys: ['waist'] }]);
  });
  it('works for garments named in Hindi or Tamil too', () => {
    expect(missingMeasures({ items: [{ name: 'पैंट' }, { name: 'சட்டை' }], rows: [] }).map((g) => g.keys)).toEqual([['waist', 'length'], ['chest', 'length']]);
  });
});

describe('Hindi', () => {
  it('every English line has a Hindi one', async () => {
    const { HI } = await import('../src/flow/i18n-hi.js');
    const keys = ['newOrder', 'findHere', 'sayAlso', 'tapDone', 'saveOrder', 'customer', 'delivery', 'notGiven', 'isCorrect', 'saved', 'sharedWa', 'beingStitched', 'readyToCollect'];
    for (const k of keys) { expect(t('hi', k)).not.toBe(t('en', k)); expect(t('ta', k)).not.toBe(t('en', k)); }
    expect(Object.keys(HI).length).toBeGreaterThan(80);
  });
  it('reads sizes the way a tailor says them: साढ़े, सवा, पौने', () => {
    const order = { name: 'Ravi', item: 'Pant', items: [{ name: 'Pant' }], rows: [{ label: L('waist'), value: 32.5, unit: 'in', it: 0 }, { label: L('hip'), value: 38.25, unit: 'in', it: 0 }, { label: L('length'), value: 39.75, unit: 'in', it: 0 }] };
    const rb = readBack(order, 'hi', 'tailoring');
    expect(rb).toContain('कमर साढ़े 32');
    expect(rb).toContain('हिप सवा 38');
    expect(rb).toContain('लंबाई पौने 40');
  });
});
