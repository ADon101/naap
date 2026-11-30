// Asks the server to send the customer a WhatsApp message (see server/whatsapp.js).
// COMING LATER: until WhatsApp Business is set up on the server nothing is sent, the server answers
// { sent: false }, and the app keeps showing its on-screen note. Never blocks or fails the tailor's work.
export async function sendToCustomer(kind, order, { lang = 'en', shop = '' } = {}) {
  try {
    const r = await fetch('api/whatsapp', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ kind, order, lang, shop }),
      signal: AbortSignal.timeout(12_000),
    });
    const j = r.ok ? await r.json() : null;
    return { sent: j?.sent === true };
  } catch {
    return { sent: false };
  }
}
