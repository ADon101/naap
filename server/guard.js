// Protects the server functions (and so the paid API keys) from use outside the Naap app itself.

/** Best-effort per-visitor limit, kept in this server copy only (the hard cap is the provider's spend limit). */
export function limiter(perMinute) {
  const seen = new Map();
  return (ip) => {
    const now = Date.now();
    const hits = (seen.get(ip) || []).filter((t) => now - t < 60_000);
    hits.push(now);
    seen.set(ip, hits);
    if (seen.size > 5000) seen.clear();
    return hits.length > perMinute;
  };
}

/**
 * True only when the request comes from a page on this same site.
 * Browsers always send Origin (or at least Referer) with the app's own POST requests; a script
 * that leaves both out, or sends another site's, is refused. A malformed header is refused too.
 */
export function fromOwnSite(request) {
  const host = new URL(request.url).host;
  const from = request.headers.get('origin') || request.headers.get('referer');
  if (!from || from === 'null') return false;
  try {
    return new URL(from).host === host;
  } catch {
    return false;
  }
}

export const json = (data, status = 200) => new Response(JSON.stringify(data), {
  status,
  headers: { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store' },
});

export const visitor = (request) => request.headers.get('cf-connecting-ip') || 'unknown';
