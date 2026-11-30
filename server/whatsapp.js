// WhatsApp Business (Meta Cloud API): sends the customer their order slip when an order is saved,
// and a "your clothes are ready" message when the tailor taps Ready — from the shop's own number,
// so the tailor never has to type or press Send.
//
// COMING LATER: this is switched OFF until the shop is set up with Meta. Turning it on needs:
//   1. a verified Meta Business account and a WhatsApp Business phone number (not one already on the WhatsApp app),
//   2. the two message templates in whatsapp/templates.json submitted and approved by Meta,
//   3. two secrets on the server: WHATSAPP_TOKEN and WHATSAPP_PHONE_NUMBER_ID.
// Meta charges a small fee per business-started message, so it stays off in the hackathon build.
// Until then the app shows its on-screen note instead, and nothing is sent.
//
// Before it serves real shops, each shop also needs its own login, so that only that shop's
// tailor can make the server send in its name (today any page on the site could call it).

/** Meta Graph API version; Meta keeps old versions working for about two years. */
export const GRAPH_VERSION = globalThis.process?.env?.WHATSAPP_GRAPH_VERSION || 'v21.0';

/** Template names, exactly as submitted to Meta (see whatsapp/templates.json). */
export const TEMPLATES = { slip: 'naap_order_slip', ready: 'naap_order_ready' };

/** The app's languages -> Meta's template language codes. */
const LANG_CODE = { en: 'en', ta: 'ta', hi: 'hi' };

const rupees = (v) => (typeof v === 'number' && Number.isFinite(v) ? `₹${v.toLocaleString('en-IN')}` : '—');

/** An Indian mobile number in the form Meta wants (country code, digits only), or null. */
export function toWaNumber(phone) {
  const d = String(phone || '').replace(/\D/g, '').slice(-10);
  return /^[6-9]\d{9}$/.test(d) ? `91${d}` : null;
}

/** The order's measurements as one line per garment ("Pant: waist 32, length 40"). WhatsApp template values cannot contain new lines, so garments are joined with " | ". */
export function measurementsText(order) {
  const items = Array.isArray(order?.items) ? order.items : [];
  const rows = Array.isArray(order?.rows) ? order.rows : [];
  return items.map((it, n) => {
    const ms = rows.filter((r) => (r.it ?? 0) === n && typeof r.value === 'number')
      .map((r) => `${(r.label?.key || r.label?.text || '').replace(/([a-z])([A-Z])/g, '$1 $2').toLowerCase()} ${r.value}`);
    return `${it?.name || ''}${ms.length ? ': ' + ms.join(', ') : ''}`.trim();
  }).filter(Boolean).join(' | ').slice(0, 900);
}

/**
 * The exact message Meta is asked to send, for one order.
 * kind 'slip'  -> naap_order_slip:  {{1}} name, {{2}} shop, {{3}} measurements, {{4}} delivery date, {{5}} total, {{6}} advance, {{7}} balance
 * kind 'ready' -> naap_order_ready: {{1}} name, {{2}} garments, {{3}} shop, {{4}} balance to pay
 */
export function buildMessage(kind, order, { lang = 'en', shop = '' } = {}) {
  const to = toWaNumber(order?.phone);
  if (!to || !TEMPLATES[kind]) return null;
  const paid = (order.advance || 0) + (Array.isArray(order.payments) ? order.payments.reduce((s, p) => s + (p.amount || 0), 0) : 0);
  const balance = typeof order.price === 'number' ? order.price - paid : undefined;
  const shopName = String(shop || '').trim().slice(0, 60) || 'Naap';
  const name = String(order.name || '').trim().slice(0, 60) || '—';
  const values = kind === 'slip'
    ? [name, shopName, measurementsText(order) || '—', String(order.delivery || '—'), rupees(order.price), rupees(order.advance ?? 0), rupees(balance)]
    : [name, String(order.item || '').slice(0, 120) || '—', shopName, rupees(balance)];
  return {
    messaging_product: 'whatsapp',
    to,
    type: 'template',
    template: {
      name: TEMPLATES[kind],
      language: { code: LANG_CODE[lang] || 'en' },
      components: [{ type: 'body', parameters: values.map((text) => ({ type: 'text', text })) }],
    },
  };
}

/** Is sending switched on for this server? */
export const whatsappOn = (env) => !!(env?.WHATSAPP_TOKEN && env?.WHATSAPP_PHONE_NUMBER_ID);

/**
 * Send one message. Returns { ok, sent } — sent is false (and nothing leaves the server) while
 * WhatsApp Business is not set up, or when the order has no valid phone number.
 */
export async function sendWhatsApp({ env, kind, order, lang, shop, fetchFn = fetch }) {
  if (!whatsappOn(env)) return { ok: true, sent: false, reason: 'not-set-up' };
  const message = buildMessage(kind, order, { lang, shop });
  if (!message) return { ok: true, sent: false, reason: 'no-phone' };
  let r;
  try {
    r = await fetchFn(`https://graph.facebook.com/${GRAPH_VERSION}/${env.WHATSAPP_PHONE_NUMBER_ID}/messages`, {
      method: 'POST',
      headers: { authorization: `Bearer ${env.WHATSAPP_TOKEN}`, 'content-type': 'application/json' },
      body: JSON.stringify(message),
      signal: AbortSignal.timeout(10_000),
    });
  } catch {
    return { ok: false, sent: false, reason: 'network', status: 502 };
  }
  if (!r.ok) return { ok: false, sent: false, reason: r.status === 401 ? 'bad-token' : 'meta-error', status: 502 };
  return { ok: true, sent: true };
}
