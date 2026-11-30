import { describe, it, expect } from 'vitest';
import { fromOwnSite, limiter } from '../server/guard.js';
import { onRequestPost as extract } from '../functions/api/extract.js';
import { onRequestPost as stt } from '../functions/api/stt.js';

const req = (headers = {}, body = '{}') => new Request('https://naap.example/api/extract', { method: 'POST', headers, body });

describe('the paid keys are only usable from the app itself', () => {
  it('accepts the app\'s own pages', () => {
    expect(fromOwnSite(req({ origin: 'https://naap.example' }))).toBe(true);
    expect(fromOwnSite(req({ referer: 'https://naap.example/' }))).toBe(true);
  });
  it('refuses a script with no origin, another site, or a malformed header', () => {
    expect(fromOwnSite(req())).toBe(false);
    expect(fromOwnSite(req({ origin: 'https://evil.example' }))).toBe(false);
    expect(fromOwnSite(req({ origin: 'null' }))).toBe(false);
    expect(fromOwnSite(req({ origin: 'not a url' }))).toBe(false);
  });
  it('the functions answer 403 to such a request before any paid call', async () => {
    expect((await extract({ request: req(), env: { ANTHROPIC_API_KEY: 'k' } })).status).toBe(403);
    expect((await stt({ request: req(), env: { SARVAM_API_KEY: 'k' } })).status).toBe(403);
  });
  it('the per-visitor limit trips after its allowance', () => {
    const over = limiter(3);
    expect([1, 2, 3, 4].map(() => over('ip'))).toEqual([false, false, false, true]);
    expect(over('other')).toBe(false);
  });
});
