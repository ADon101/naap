import { describe, it, expect } from 'vitest';
import { buildMessage, sendWhatsApp, toWaNumber, measurementsText, TEMPLATES } from '../server/whatsapp.js';
import { onRequestPost } from '../functions/api/whatsapp.js';
import templates from '../whatsapp/templates.json';

const L = (key) => ({ key, text: null });
const order = {
  name: 'Ravi', phone: '98765 43210', item: 'Pant, Shirt', price: 900, advance: 300, delivery: '2026-12-04',
  items: [{ name: 'Pant' }, { name: 'Shirt' }],
  rows: [{ label: L('waist'), value: 32, it: 0 }, { label: L('length'), value: 40, it: 0 }, { label: L('chest'), value: 38, it: 1 }],
};

describe('WhatsApp Business (switched off until set up)', () => {
  it('sends nothing, and says so, while the server has no WhatsApp keys', async () => {
    let called = false;
    const out = await sendWhatsApp({ env: {}, kind: 'slip', order, fetchFn: () => { called = true; } });
    expect(out).toMatchObject({ ok: true, sent: false, reason: 'not-set-up' });
    expect(called).toBe(false);
  });

  it('builds the approved slip template with every value filled', () => {
    const m = buildMessage('slip', order, { lang: 'hi', shop: 'Lakshmi Tailors' });
    expect(m.to).toBe('919876543210');
    expect(m.template).toMatchObject({ name: TEMPLATES.slip, language: { code: 'hi' } });
    expect(m.template.components[0].parameters.map((p) => p.text)).toEqual(['Ravi', 'Lakshmi Tailors', 'Pant: waist 32, length 40 | Shirt: chest 38', '2026-12-04', '₹900', '₹300', '₹600']);
  });

  it('the number of values matches the template text exactly', () => {
    for (const t of templates.templates) {
      const kind = Object.keys(TEMPLATES).find((k) => TEMPLATES[k] === t.name);
      const n = buildMessage(kind, order).template.components[0].parameters.length;
      for (const text of Object.values(t.body)) expect(text.match(/\{\{\d+\}\}/g).length).toBe(n);
      expect(t.example).toHaveLength(n);
    }
  });

  it('never sends without a valid Indian mobile number', () => {
    expect(toWaNumber('12345')).toBe(null);
    expect(buildMessage('ready', { ...order, phone: '' })).toBe(null);
    expect(measurementsText({})).toBe('');
  });

  it('when switched on, calls Meta once with the shop\'s token', async () => {
    const calls = [];
    const out = await sendWhatsApp({ env: { WHATSAPP_TOKEN: 't', WHATSAPP_PHONE_NUMBER_ID: '123' }, kind: 'ready', order, fetchFn: async (url, init) => { calls.push({ url, init }); return { ok: true }; } });
    expect(out).toEqual({ ok: true, sent: true });
    expect(calls[0].url).toMatch(/graph\.facebook\.com\/v\d+\.\d+\/123\/messages$/);
    expect(calls[0].init.headers.authorization).toBe('Bearer t');
  });

  it('the server function refuses requests from outside the app', async () => {
    const r = await onRequestPost({ request: new Request('https://naap.example/api/whatsapp', { method: 'POST', body: '{}' }), env: {} });
    expect(r.status).toBe(403);
  });
});
