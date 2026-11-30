import { describe, it, expect } from 'vitest';
import { extractOrder, tidyOrder, cleanInput, ORDER_SCHEMA, MODEL } from '../server/extract.js';
import { mergeAi, orderForAi } from '../src/flow/ai.js';
import { startFlow, handle } from '../src/flow/flow.js';
import { readBack } from '../src/flow/format.js';

const TODAY = new Date(2026, 10, 28);

/** A stand-in for the Anthropic client: records the request and returns a fixed answer. No real calls, no cost. */
function fakeClient(answer, stop = 'end_turn') {
  const calls = [];
  return {
    calls,
    messages: {
      create: async (req) => {
        calls.push(req);
        return { stop_reason: stop, content: [{ type: 'text', text: JSON.stringify(answer) }], usage: {} };
      },
    },
  };
}

const ANSWER = {
  name: 'Ramesh',
  phone: '9876543210',
  items: [
    { name: 'Pant', count: null, alteration: true, note: 'waist 1 inch loose', measurements: [] },
    { name: 'Shirt', count: 2, alteration: false, note: 'two pockets', measurements: [{ label: 'chest', value: 38, unit: 'in' }, { label: 'Bicep', value: 13, unit: 'in' }] },
  ],
  price: 1200,
  advance: 500,
  delivery: '2026-12-04',
  note: null,
  material: '3 metres cloth received',
};

describe('server: Claude Haiku request', () => {
  it('sends the right request', async () => {
    const client = fakeClient(ANSWER);
    const out = await extractOrder({ client, body: { today: '2026-11-28 (Saturday)', order: {}, said: ['Ramesh, alter the pant waist one inch loose'], recent: [] } });
    expect(out.ok).toBe(true);
    const req = client.calls[0];
    expect(req.model).toBe('claude-haiku-5-5');
    expect(MODEL).toBe('claude-haiku-5-5');
    expect(req.output_config.format).toEqual({ type: 'json_schema', schema: ORDER_SCHEMA });
    expect(req.system[0].cache_control).toEqual({ type: 'ephemeral' });
    expect(JSON.parse(req.messages[0].content).said).toEqual(['Ramesh, alter the pant waist one inch loose']);
  });
  it('refusal or cut-off answer falls back', async () => {
    const out = await extractOrder({ client: fakeClient(ANSWER, 'max_tokens'), body: { said: ['x'], order: {} } });
    expect(out.ok).toBe(false);
  });
  it('empty input is rejected before any call', async () => {
    const client = fakeClient(ANSWER);
    const out = await extractOrder({ client, body: { said: [] } });
    expect([out.ok, client.calls.length]).toEqual([false, 0]);
  });
  it('long input is trimmed', () => {
    const c = cleanInput({ said: Array(30).fill('a'.repeat(1000)), order: {} });
    expect(c.said).toHaveLength(30);
    expect(c.said[0]).toHaveLength(400);
  });
  it('a messy answer is made safe', () => {
    const o = tidyOrder({ name: '  ', phone: '12345', items: [{ name: '', measurements: [{ label: 'chest', value: -3 }, { label: 'waist', value: 32, unit: 'ft' }] }], price: 'lots', delivery: 'friday' });
    expect(o.name).toBeNull();
    expect(o.phone).toBeNull();
    expect(o.items[0].name).toBe('General');
    expect(o.items[0].measurements).toEqual([{ label: 'waist', value: 32, unit: 'in' }]);
    expect([o.price, o.delivery]).toEqual([null, null]);
  });
});

describe('app: putting the answer into the order', () => {
  const st = startFlow({ today: TODAY }).state;
  const order = mergeAi(st.order, ANSWER);
  it('items, alteration and notes', () => {
    expect(order.items.map((i) => [i.id, i.name, i.count, i.alteration, i.note])).toEqual([
      ['pant', 'Pant', null, true, 'waist 1 inch loose'],
      ['shirt', 'Shirt', 2, false, 'two pockets'],
    ]);
  });
  it('measurements: known labels become standard, others stay as said', () => {
    expect(order.rows.map((r) => [r.label.key || r.label.text, r.value, r.it])).toEqual([['chest', 38, 1], ['Bicep', 13, 1]]);
  });
  it('money, date, title', () => {
    expect([order.price, order.advance, order.delivery, order.item]).toEqual([1200, 500, '2026-12-04', 'Pant, 2 × Shirt']);
  });
  it('round trip: what is sent back to Haiku matches', () => {
    const back = orderForAi(order);
    expect(back.items[1].measurements).toEqual([{ label: 'chest', value: 38, unit: 'in' }, { label: 'Bicep', value: 13, unit: 'in' }]);
    expect(back.items[0]).toMatchObject({ alteration: true, note: 'waist 1 inch loose' });
  });
  it('typed or spoken words never change the order in the browser: only the AI\'s answer does', () => {
    const next = handle({ ...st, order, cur: 1 }, { type: 'text', text: 'waist 34' }).state;
    expect(next.order).toBe(order);
  });
  it('the read-back mentions the alteration', () => {
    expect(readBack(order, 'en')).toContain('Pant: alteration, waist 1 inch loose.');
  });
});

describe('finished flag', () => {
  it('passes through only when it is exactly true', () => {
    expect(tidyOrder({ finished: true }).finished).toBe(true);
    expect(tidyOrder({ finished: 'yes' }).finished).toBe(false);
    expect(tidyOrder({}).finished).toBe(false);
  });
  it('is required by the schema', () => {
    expect(ORDER_SCHEMA.required).toContain('finished');
    expect(ORDER_SCHEMA.properties.finished).toEqual({ type: 'boolean' });
  });
});
