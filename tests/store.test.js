// The order book on the phone: saving, numbering, finding by a spoken name, and the three language tables.
import { describe, it, expect, beforeEach } from 'vitest';
import { loadOrders, saveOrders, loadSettings, saveSettings, saveDraft, loadDraft, resetAll, nextId, nameScore, findOrders } from '../src/flow/store.js';
import { money, balanceOf, dateShort } from '../src/flow/format.js';
import { t } from '../src/flow/i18n.js';
import { HI } from '../src/flow/i18n-hi.js';
import fs from 'node:fs';

// a tiny stand-in for the browser's localStorage
function fakeStorage() {
  const m = new Map();
  return { getItem: (k) => (m.has(k) ? m.get(k) : null), setItem: (k, v) => m.set(k, String(v)), removeItem: (k) => m.delete(k) };
}

describe('the order book on the phone', () => {
  beforeEach(() => { globalThis.localStorage = fakeStorage(); });

  it('keeps orders, settings and the open draft between visits', () => {
    saveOrders([{ id: 'N-0001', name: 'Ravi' }]);
    saveSettings({ lang: 'ta', shopName: 'Sri Tailors', setupDone: true });
    saveDraft({ step: 'listen' });
    expect(loadOrders()).toEqual([{ id: 'N-0001', name: 'Ravi' }]);
    expect(loadSettings()).toMatchObject({ lang: 'ta', shopName: 'Sri Tailors', setupDone: true });
    expect(loadDraft()).toEqual({ step: 'listen' });
  });

  it('"Start fresh" wipes everything', () => {
    saveOrders([{ id: 'N-0001' }]);
    saveSettings({ lang: 'hi', setupDone: true });
    resetAll();
    expect(loadOrders()).toEqual([]);
    expect(loadSettings().setupDone).toBe(false);
    expect(loadDraft()).toBe(null);
  });

  it('never breaks when storage is blocked or holds broken data', () => {
    globalThis.localStorage = { getItem: () => { throw new Error('blocked'); }, setItem: () => { throw new Error('full'); }, removeItem: () => {} };
    expect(() => saveOrders([{ id: 'N-0001' }])).not.toThrow();
    expect(loadOrders()).toEqual([]);
    globalThis.localStorage = fakeStorage();
    globalThis.localStorage.setItem('naap.orders.v2', '{not json');
    expect(loadOrders()).toEqual([]);
  });

  it('numbers each new order after the highest one', () => {
    expect(nextId([])).toBe('N-0001');
    expect(nextId([{ id: 'N-0005' }, { id: 'N-0012' }, { id: 'N-0003' }])).toBe('N-0013');
  });
});

describe('finding a customer by a spoken name', () => {
  const orders = [
    { id: 'N-0001', name: 'Karthik', createdAt: '2026-11-01' },
    { id: 'N-0002', name: 'Priya Raman', createdAt: '2026-11-02' },
    { id: 'N-0003', name: 'Lakshmi', createdAt: '2026-11-03' },
  ];
  it('matches loose spellings of the same name', () => {
    expect(nameScore('Kaarthick', 'Karthik')).toBeGreaterThanOrEqual(0.8);
    expect(findOrders(orders, 'Kaarthick').map((o) => o.id)).toEqual(['N-0001']);
  });
  it('matches one word of a full name', () => {
    expect(findOrders(orders, 'priya').map((o) => o.id)).toEqual(['N-0002']);
  });
  it('finds nothing for a different name', () => {
    expect(findOrders(orders, 'Suresh')).toEqual([]);
  });
});

describe('money and dates on the slip', () => {
  it('writes rupees the Indian way', () => {
    expect(money(1000)).toBe('₹1,000');
    expect(money(150000)).toBe('₹1,50,000');
    expect(money(undefined)).toBe('—');
  });
  it('works out the balance from the advance and any later payments', () => {
    expect(balanceOf({ price: 900, advance: 300 })).toBe(600);
    expect(balanceOf({ price: 900, advance: 300, payments: [{ amount: 600 }] })).toBe(0);
    expect(balanceOf({ advance: 300 })).toBe(null); // no price yet: no balance to show
  });
  it('shows a short delivery date', () => {
    expect(dateShort('2026-12-02', 'en')).toMatch(/Wed.*2.*Dec/);
    expect(dateShort('', 'en')).toBe('');
  });
});

describe('the three languages', () => {
  // every line the app shows or says must exist in Tamil and Hindi, not fall back to English
  const src = fs.readFileSync(new URL('../src/flow/i18n.js', import.meta.url), 'utf8');
  const en = src.slice(src.indexOf('  en: {'), src.indexOf('  ta: {'));
  const keys = [...new Set([...en.matchAll(/(?:^\s{4}|,\s)([A-Za-z_0-9]+): ['"]/gm)].map((m) => m[1]))];

  it('has a good number of lines to check', () => {
    expect(keys.length).toBeGreaterThan(100);
  });
  it('every English line has a Tamil line', () => {
    const ta = src.slice(src.indexOf('  ta: {'), src.indexOf('T.hi = {'));
    const missing = keys.filter((k) => !new RegExp(`(?:^\\s{4}|,\\s)${k}: ['"]`, 'm').test(ta));
    expect(missing).toEqual([]);
  });
  it('every English line has a Hindi line', () => {
    const missing = keys.filter((k) => !(k in HI) && !HINDI_EXTRA.includes(k));
    expect(missing).toEqual([]);
  });
  it('fills in names and numbers in every language', () => {
    for (const l of ['en', 'ta', 'hi']) {
      expect(t(l, 'amtLeft', { amount: '₹400' })).toContain('₹400');
      expect(t(l, 'savedNo', { id: '0007' })).toContain('0007');
    }
  });
});

// Hindi lines added after the Hindi table, kept on the T.hi line in i18n.js
const HINDI_EXTRA = (() => {
  const src = fs.readFileSync(new URL('../src/flow/i18n.js', import.meta.url), 'utf8');
  const line = src.slice(src.indexOf('T.hi = {'), src.indexOf('};', src.indexOf('T.hi = {')));
  return [...line.matchAll(/(?:\{\s?|,\s)([A-Za-z_0-9]+): /g)].map((m) => m[1]);
})();
