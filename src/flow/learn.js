// Naap learns each shop's words, quietly, from the tailor's own corrections.
//
// Whenever the tailor fixes the slip (at the read-back, with Edit, or by saying a change), the order
// as the app first understood it is compared with the corrected one. Fixes that look like
// MISHEARINGS are remembered on this phone:
//   - a measurement moved to another name with the same number ("wrist 6" corrected to "waist 6")
//   - a garment renamed ("Fat" corrected to "Pant")
//   - a measurement the app missed and the tailor added by hand
// A changed number, price, advance or date is NOT learned: that is usually a change of mind, not a
// mishearing (the same caution Google's research on learning from user edits recommends).
// Customer names are not learned either: every customer is different, and names are personal.
//
// What is learned is used on every later order:
//   - the shop's words are added to the words Sarvam is told to expect (see keytermsFor)
//   - the AI that fills the slip is told the shop's past mix-ups (see mixupsFor)
// Nothing is shown to the tailor; the app simply makes the same mistake less often.
const KEY = 'naap.learned.v1';
const MAX_PAIRS = 120;
const MAX_TERMS = 120;

function read() {
  try {
    const v = JSON.parse(globalThis.localStorage?.getItem(KEY) || 'null');
    if (v && typeof v === 'object') return { pairs: v.pairs || {}, terms: v.terms || {} };
  } catch { /* storage blocked or broken: start empty */ }
  return { pairs: {}, terms: {} };
}
function write(mem) {
  try { globalThis.localStorage?.setItem(KEY, JSON.stringify(mem)); } catch { /* storage full or blocked */ }
}

/** "frontNeck" -> "front neck"; spoken labels are kept as said. */
export function labelWord(label) {
  if (!label) return '';
  if (label.key) return label.key.replace(/([a-z])([A-Z])/g, '$1 $2').toLowerCase();
  return String(label.text || '').trim().toLowerCase();
}

const clean = (s) => String(s || '').trim().toLowerCase();

/**
 * Compare the order as first understood with the corrected one.
 * Returns [{ kind: 'label' | 'garment' | 'missed', heard, right }].
 */
export function correctionsBetween(before, after) {
  const out = [];
  if (!before || !after) return out;
  const bItems = before.items || [];
  const aItems = after.items || [];
  // Garments are compared place by place, so they must still line up. A garment removed, or more
  // than one renamed (a re-ordered list), says nothing reliable about mishearing: learn nothing.
  if (aItems.length < bItems.length) return out;
  const renamed = bItems.filter((it, n) => clean(it?.name) !== clean(aItems[n]?.name)).length;
  if (renamed > 1) return out;
  const rowsOf = (o, n) => (o.rows || []).filter((r) => (r.it ?? 0) === n && r.label && typeof r.value === 'number');

  for (let n = 0; n < Math.min(bItems.length, aItems.length); n++) {
    const heard = clean(bItems[n]?.name);
    const right = clean(aItems[n]?.name);
    if (heard && right && heard !== right) out.push({ kind: 'garment', heard, right });

    const bRows = rowsOf(before, n);
    const aRows = rowsOf(after, n);
    const bLabels = new Set(bRows.map((r) => labelWord(r.label)));
    const aLabels = new Set(aRows.map((r) => labelWord(r.label)));
    const gone = bRows.filter((r) => !aLabels.has(labelWord(r.label)));
    const added = aRows.filter((r) => !bLabels.has(labelWord(r.label)));
    for (const r of added) {
      // the same number under a new name: the name was misheard
      const was = gone.find((g) => g.value === r.value);
      if (was) {
        out.push({ kind: 'label', heard: labelWord(was.label), right: labelWord(r.label) });
        gone.splice(gone.indexOf(was), 1);
      } else {
        out.push({ kind: 'missed', heard: '', right: labelWord(r.label) });
      }
    }
  }
  // garments the tailor added by hand were missed altogether
  for (let n = bItems.length; n < aItems.length; n++) if (clean(aItems[n]?.name)) out.push({ kind: 'missed', heard: '', right: clean(aItems[n].name) });

  return out;
}

/** Remember the corrections between two versions of an order. Returns what was learned. */
export function learnFrom(before, after, now = Date.now()) {
  const found = correctionsBetween(before, after);
  if (!found.length) return found;
  const mem = read();
  for (const c of found) {
    if (c.heard) {
      const k = `${c.kind}|${c.heard}|${c.right}`;
      const p = mem.pairs[k] || { kind: c.kind, heard: c.heard, right: c.right, n: 0 };
      mem.pairs[k] = { ...p, n: p.n + 1, at: now };
    }
    // every corrected word is one the listener should expect from now on
    const t = mem.terms[c.right] || { n: 0 };
    mem.terms[c.right] = { kind: c.kind, n: t.n + 1, at: now };
  }
  const trim = (obj, max) => Object.fromEntries(Object.entries(obj).sort((a, b) => b[1].n - a[1].n || b[1].at - a[1].at).slice(0, max));
  write({ pairs: trim(mem.pairs, MAX_PAIRS), terms: trim(mem.terms, MAX_TERMS) });
  return found;
}

/** This shop's most-corrected words, for Sarvam to expect (most useful first). */
export function keytermsFor(max = 15) {
  return Object.entries(read().terms)
    .sort((a, b) => b[1].n - a[1].n || b[1].at - a[1].at)
    .slice(0, max)
    .map(([w]) => w.slice(0, 60));
}

/** This shop's past mix-ups, for the AI that fills the slip. */
export function mixupsFor(max = 20) {
  return Object.values(read().pairs)
    .sort((a, b) => b.n - a.n || b.at - a.at)
    .slice(0, max)
    .map(({ kind, heard, right, n }) => ({ kind, heard, right, times: n }));
}

export function forgetAll() {
  try { globalThis.localStorage?.removeItem(KEY); } catch { /* nothing to clear */ }
}
