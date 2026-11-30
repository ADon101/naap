import { describe, it, expect } from 'vitest';
import { sampleOrders, dueInfo } from '../src/flow/samples.js';

const TODAY = new Date(2026, 10, 28);
describe('sample orders and due labels', () => {
  it('five tailoring samples', () => expect(sampleOrders('en', ['tailoring'], TODAY)).toHaveLength(5));
  it('every sample has a phone number and a delivery day', () => expect(sampleOrders('en', ['tailoring'], TODAY).every((o) => /^\d{10}$/.test(o.phone) && /^\d{4}-\d{2}-\d{2}$/.test(o.delivery))).toBe(true));
  it('labels', () => {
    expect(dueInfo('2026-11-28', 'en', TODAY)).toMatchObject({ text: 'Today', tone: 'now', days: 0 });
    expect(dueInfo('2026-11-27', 'en', TODAY)).toMatchObject({ text: '1 day late', tone: 'late' });
    expect(dueInfo('2026-12-01', 'ta', TODAY).text).toBe('3 நாளில்');
  });
});

import { phoneLanguage } from '../src/flow/store.js';
describe('first open follows the phone\'s language', () => {
  it('Tamil or Hindi phones open in that language; anything else in English', () => {
    expect(phoneLanguage(['ta-IN', 'en-US'])).toBe('ta');
    expect(phoneLanguage(['hi'])).toBe('hi');
    expect(phoneLanguage(['te-IN', 'en-IN'])).toBe('en');
    expect(phoneLanguage(['fr-FR'])).toBe('en');
    expect(phoneLanguage([])).toBe('en');
  });
});
