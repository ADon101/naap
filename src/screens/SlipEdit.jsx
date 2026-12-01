// The order as boxes to type in (no AI involved). Used to fix a line at the check page, on the
// saved slip, and on a saved order.
import { useState } from 'react';
import { t } from '../flow/i18n.js';
import { refreshTitle, missingMeasures } from '../flow/flow.js';
import { LABEL_KEYS } from '../flow/ai.js';
import { ensureItems, rowLabel, groups, itemTitle } from '../flow/format.js';
import { phoneText } from '../Live.jsx';

/**
 * Who and the terms come first, together; then each garment with its measurements.
 * A measurement or a whole garment can be added; an emptied box is removed.
 * strict: Save stays off until a name and a 10-digit phone are typed.
 * fillGaps: an empty box is ready for each must-have measurement that was never said.
 */
export default function SlipEdit({ order, lang, trade, onSave, onCancel, strict = true, fillGaps = false }) {
  const o = ensureItems(order);
  const gaps = fillGaps ? missingMeasures(o) : [];
  const [d, setD] = useState(() => ({
    name: o.name || '', phone: phoneText(o.phone), delivery: o.delivery || '', price: o.price ?? '', advance: o.advance ?? '', material: o.material || '', note: o.note || '',
    items: groups(o).map((g) => ({
      item: g.item, name: g.item.name || '', isNew: false,
      rows: [
        ...g.rows.map((r) => ({ row: r, key: '', value: r.value === undefined ? '' : String(r.value) })),
        // an empty box for each must-have measurement that was never said ("Pant: no waist")
        ...(gaps.find((x) => x.index === g.index)?.keys || []).map((key) => ({ row: null, key, value: '', gap: true })),
      ],
    })),
  }));
  const set = (k) => (e) => setD((prev) => ({ ...prev, [k]: e.target.value }));
  const setItem = (n, fn) => setD((prev) => ({ ...prev, items: prev.items.map((it, k) => (k === n ? fn(it) : it)) }));
  const setRow = (n, i, patch) => setItem(n, (it) => ({ ...it, rows: it.rows.map((r, k) => (k === i ? { ...r, ...patch } : r)) }));
  const addRow = (n) => setItem(n, (it) => {
    const used = it.rows.map((r) => r.row?.label?.key || r.key);
    return { ...it, rows: [...it.rows, { row: null, key: LABEL_KEYS.find((k) => !used.includes(k)) || LABEL_KEYS[0], value: '' }] };
  });
  const addItem = () => setD((prev) => ({ ...prev, items: [...prev.items, { item: null, name: '', isNew: true, rows: [{ row: null, key: 'chest', value: '' }] }] }));
  const num = (v) => { const n = parseFloat(v); return v === '' || Number.isNaN(n) || n < 0 ? undefined : n; };
  const save = () => {
    const phone = d.phone.replace(/\D/g, '').slice(-10);
    const items = [];
    const rows = [];
    for (const it of d.items) {
      const name = it.name.trim();
      if (it.isNew && !name) continue; // an added garment left without a name is dropped
      const n = items.length;
      items.push(it.item ? { ...it.item } : { id: null, name: name[0].toUpperCase() + name.slice(1), room: null, count: null, stage: 'todo', alteration: false, note: '' });
      for (const r of it.rows) {
        if (r.row && r.row.value === undefined) { rows.push({ ...r.row, it: n }); continue; } // feet-and-inches rows are kept as they are
        const v = num(String(r.value).trim());
        if (!(v > 0)) continue; // an emptied box removes the measurement
        rows.push(r.row ? { ...r.row, value: v, it: n } : { label: { key: r.key, text: null }, value: v, unit: 'in', it: n });
      }
    }
    onSave(refreshTitle({
      ...o, name: d.name.trim(), phone: /^[6-9]\d{9}$/.test(phone) ? phone : d.phone.trim() ? o.phone || '' : '', delivery: d.delivery,
      price: num(String(d.price)), advance: num(String(d.advance)), items, rows,
      material: d.material.trim(), note: d.note.trim(),
    }));
  };
  return (
    <form className="edit-form" onSubmit={(e) => { e.preventDefault(); save(); }}>
      <section className="block eblock">
        <div className="two">
          <label className="field"><span>{t(lang, 'customer')}</span><input value={d.name} onChange={set('name')} autoComplete="off" /></label>
          <label className="field"><span>{t(lang, 'phone')}</span><input value={d.phone} onChange={set('phone')} inputMode="tel" autoComplete="off" /></label>
        </div>
        <label className="field"><span>{t(lang, 'delivery')}</span><input type="date" value={d.delivery} onChange={set('delivery')} /></label>
        <div className="two">
          <label className="field"><span>{t(lang, 'total')}</span><input value={d.price} onChange={set('price')} inputMode="numeric" /></label>
          <label className="field"><span>{t(lang, 'advance')}</span><input value={d.advance} onChange={set('advance')} inputMode="numeric" /></label>
        </div>
      </section>

      <h2 className="sec">{t(lang, 'measurements')}</h2>
      {d.items.map((it, n) => (
        <section key={n} className="block eblock">
          {it.isNew
            ? <input className="ename" value={it.name} placeholder={t(lang, 'garmentName')} aria-label={t(lang, 'garmentName')} autoFocus onChange={(e) => setItem(n, (x) => ({ ...x, name: e.target.value }))} />
            : <b className="etitle">{itemTitle(it.item, lang)}{it.item.alteration && <em className="pill alt">{t(lang, 'alteration')}</em>}</b>}
          {it.rows.map((r, i) => (r.row && r.row.value === undefined ? null : (
            <label key={i} className={`erow ${r.gap && !r.value ? 'gap' : ''}`}>
              {r.row
                ? <span>{rowLabel(r.row, lang, trade)}</span>
                : (
                  <select value={r.key} aria-label={t(lang, 'measurements')} onChange={(e) => setRow(n, i, { key: e.target.value })}>
                    {LABEL_KEYS.map((k) => <option key={k} value={k}>{rowLabel({ label: { key: k, text: null } }, lang, trade)}</option>)}
                  </select>
                )}
              <input value={r.value} inputMode="decimal" placeholder="in" onChange={(e) => setRow(n, i, { value: e.target.value })} />
            </label>
          )))}
          <button type="button" className="add-link" onClick={() => addRow(n)}>+ {t(lang, 'addMeasure')}</button>
        </section>
      ))}
      <button type="button" className="btn add-garment" onClick={addItem}>+ {t(lang, 'addGarment')}</button>

      <section className="block eblock">
        <label className="field"><span>{t(lang, 'material')}</span><input value={d.material} onChange={set('material')} placeholder={t(lang, 'materialHint')} autoComplete="off" /></label>
        <label className="field"><span>{t(lang, 'note')}</span><input value={d.note} onChange={set('note')} autoComplete="off" /></label>
      </section>

      <div className="form-btns">
        <button type="button" className="btn" onClick={onCancel}>{t(lang, 'cancel')}</button>
        <button type="submit" className="btn primary grow" disabled={strict && (!d.name.trim() || !/^[6-9]\d{9}$/.test(d.phone.replace(/\D/g, '')))}>{t(lang, 'save')}</button>
      </div>
    </form>
  );
}
