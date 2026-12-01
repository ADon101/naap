// The voice ball (it swells and glows with the voice), the five boxes that stay on top while an
// order is taken, the garment cards and the "Customer and order" card.
import { useEffect, useRef } from 'react';
import { t } from './flow/i18n.js';
import { rowLabel, rowValueText, money, dateShort, groups, itemTitle } from './flow/format.js';
import { MicIcon } from './components.jsx';
import { missingMeasures } from './flow/flow.js';
import { labelName } from './words/labels.js';

/**
 * Feeds the microphone into CSS variables on the element:
 * --lvl = overall loudness (0..1), --b1..--b5 = loudness in five voice bands (the bars).
 */
function useMicLevel(active, elRef) {
  useEffect(() => {
    const el = elRef.current;
    // On Android a second microphone reader can stop Chrome's speech recognition, so the bars just bounce there.
    if (!active || !navigator.mediaDevices?.getUserMedia || /Android/i.test(navigator.userAgent)) return undefined;
    let stream; let ctx; let raf; let stopped = false;
    navigator.mediaDevices.getUserMedia({ audio: { echoCancellation: true, noiseSuppression: true } }).then((s) => {
      if (stopped) { s.getTracks().forEach((tr) => tr.stop()); return; }
      stream = s;
      ctx = new (window.AudioContext || window.webkitAudioContext)();
      const an = ctx.createAnalyser();
      an.fftSize = 256;
      an.smoothingTimeConstant = 0.6;
      ctx.createMediaStreamSource(s).connect(an);
      const freq = new Uint8Array(an.frequencyBinCount);
      // five bands across the range of speech (roughly 100 Hz to 4 kHz), middle bar = strongest band
      const hz = ctx.sampleRate / an.fftSize;
      const edges = [100, 300, 600, 1100, 2000, 4000].map((f) => Math.max(1, Math.round(f / hz)));
      const order = [3, 1, 0, 2, 4];
      const smooth = [0, 0, 0, 0, 0];
      let level = 0;
      el?.setAttribute('data-meter', '1');
      const tick = () => {
        an.getByteFrequencyData(freq);
        let total = 0;
        for (let b = 0; b < 5; b++) {
          let sum = 0;
          for (let k = edges[b]; k < edges[b + 1]; k++) sum += freq[k];
          const v = Math.min(1, Math.max(0, (sum / (edges[b + 1] - edges[b]) - 40) / 150));
          smooth[b] = v > smooth[b] ? v : smooth[b] * 0.85 + v * 0.15;
          total += smooth[b];
        }
        const lvl = Math.min(1, (total / 5) * 2.4); // amplified so normal talking fills the ball's range
        level = lvl > level ? level * 0.5 + lvl * 0.5 : level * 0.9 + lvl * 0.1;
        if (el) {
          el.style.setProperty('--lvl', level.toFixed(3));
          order.forEach((band, i) => el.style.setProperty(`--b${i + 1}`, smooth[band].toFixed(3)));
        }
        raf = requestAnimationFrame(tick);
      };
      tick();
    }).catch(() => { /* no meter: the bars still bounce */ });
    return () => {
      stopped = true;
      cancelAnimationFrame(raf);
      stream?.getTracks().forEach((tr) => tr.stop());
      ctx?.close();
      if (el) {
        el.removeAttribute('data-meter');
        ['--lvl', '--b1', '--b2', '--b3', '--b4', '--b5'].forEach((v) => el.style.setProperty(v, '0'));
      }
    };
  }, [active, elRef]);
}

function SpeakerIcon() {
  return (
    <svg className="mic-ico" viewBox="0 0 24 24" aria-hidden="true">
      <path fill="currentColor" d="M4 9.5h3.2L12 5.6v12.8l-4.8-3.9H4z" />
      <path fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" d="M15.2 9.2a4 4 0 0 1 0 5.6M17.8 6.6a7.6 7.6 0 0 1 0 10.8" />
    </svg>
  );
}

/**
 * mode: 'idle' (big, home) | 'live' (capturing) | 'mini' (saved order)
 * state: 'off' | 'listening' | 'speaking'
 */
export function Orb({ mode, state, label, onClick }) {
  const ref = useRef(null);
  useMicLevel(state === 'listening', ref);
  // a soft ball that breathes with the voice: no icon while it listens
  let face = null;
  if (state === 'off') face = <MicIcon />;
  if (state === 'speaking') face = <SpeakerIcon />;
  return (
    <div ref={ref} className={`orb-shell ${mode} ${state}`}>
      <button className="orb" onClick={onClick} aria-label={label} aria-pressed={state === 'listening'}>
        {face}
      </button>
    </div>
  );
}

function Row({ label, value, cls = '' }) {
  return (
    <div className={`row ${cls}`}>
      <span>{label}</span>
      <span className="v">{value}</span>
    </div>
  );
}

export const phoneText = (p) => (p ? String(p).replace(/(\d{5})(\d{5})/, '$1 $2') : '');

/**
 * The customer and the money, in one card under the garments.
 * review: every line; anything still needed is an amber "Not given · tap to type" line
 * saved:  phone, delivery day, total and advance (the name is in the page heading)
 */
export function OrderCard({ order, lang, mode = 'saved', missing = [], onEdit = null }) {
  const rows = [
    mode !== 'saved' && ['customer', t(lang, 'customer'), order.name],
    ['phone', t(lang, 'phone'), phoneText(order.phone)],
    ['delivery', t(lang, 'delivery'), order.delivery ? dateShort(order.delivery, lang) : ''],
    ['price', t(lang, 'total'), order.price === undefined || order.price === null ? '' : money(order.price)],
    ['advance', t(lang, 'advance'), order.advance === undefined || order.advance === null ? '' : money(order.advance)],
  ].filter(Boolean);
  return (
    <section className={`block ocard2 ${onEdit ? 'tap' : ''}`} onClick={onEdit || undefined}>
      <header className="block-head"><b>{t(lang, 'customerOrder')}</b></header>
      {rows.map(([key, label, value]) => (missing.includes(key) && !value
        ? <Row key={key} label={label} value={t(lang, 'notGivenTap')} cls="gap-row" />
        : <Row key={key} label={label} value={value || '—'} cls={value ? '' : 'dim'} />))}
    </section>
  );
}

/**
 * The five things to ask the customer, as boxes that stay on top while the order is taken:
 * name, phone number, delivery date, amount, advance. An empty box is faint and dashed (a
 * reminder to ask); once the detail is heard it is written into the same box.
 */
export function AskFields({ order, lang }) {
  const boxes = [
    ['fName', order.name, true],
    ['fPhone', phoneText(order.phone), true],
    ['fDelivery', order.delivery ? dateShort(order.delivery, lang) : '', false],
    ['fAmount', order.price === undefined || order.price === null ? '' : money(order.price), false],
    ['fAdvance', order.advance === undefined || order.advance === null ? '' : money(order.advance), false],
  ];
  return (
    <div className="ask-fields">
      {boxes.map(([key, value, wide]) => (
        <div key={key} className={`ask-field ${wide ? 'wide' : ''} ${value ? 'filled' : ''}`}>
          <small>{t(lang, key)}</small>
          <b>{value || '—'}</b>
        </div>
      ))}
    </div>
  );
}

/**
 * Each garment with its measurements, one card per garment.
 * live: every card stays open, so the garment measured before is still in view, and each new detail lands with a tick.
 * fold: (saved order) each card can be closed and opened by tapping its name.
 */
export function Garments({ order, lang, trade, live = false, fold = false, flashKey = '', check = false, onEdit = null }) {
  const root = useRef(null);
  const gs = order.items?.length || order.rows?.length || order.item ? groups(order) : [];
  const gaps = check ? missingMeasures(order) : [];

  // keep the newest measurement in view while the phone lies on the counter
  useEffect(() => {
    if (!live || !flashKey) return;
    root.current?.querySelector('.row.new')?.scrollIntoView({ block: 'nearest', behavior: 'smooth' });
  }, [flashKey, live]);

  const title = (g) => {
    const same = gs.filter((x) => x.item.name === g.item.name);
    return itemTitle(g.item, lang) + (same.length > 1 ? ` ${same.indexOf(g) + 1}` : '');
  };
  const body = (g) => (
    <>
      {g.item.note && <p className="item-note">{g.item.note}</p>}
      {g.rows.map((r) => {
        const key = `${g.index}:${r.label?.key || r.label?.text}`;
        return <Row key={key} label={rowLabel(r, lang, trade)} value={rowValueText(r, lang)} cls={`${live ? 'pop' : ''} ${flashKey === key ? 'new' : ''}`} />;
      })}
      {/* a must-have measurement never said: an amber line in its own card, tap to type it */}
      {gaps.filter((x) => x.index === g.index).flatMap((x) => x.keys).map((k) => (
        <Row key={`gap-${k}`} label={labelName({ key: k }, lang, trade)} value={t(lang, 'notGivenTap')} cls="gap-row" />
      ))}
    </>
  );

  return (
    <div ref={root} className={`sheet ${live ? 'm-live' : 'm-saved'} ${onEdit ? 'tap' : ''}`} onClick={onEdit || undefined}>
      {gs.map((g) => (fold ? (
        <details key={g.index} className="block item gfold" open>
          <summary className="block-head">
            <b>{title(g)}</b>
            {g.item.alteration && <em className="pill alt">{t(lang, 'alteration')}</em>}
            <span className="count">{g.rows.length ? t(lang, 'nMeasures', { n: g.rows.length }) : ''}</span>
            <svg className="chev" width="20" height="20" viewBox="0 0 24 24" aria-hidden="true"><path fill="none" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round" strokeLinejoin="round" d="M6 9l6 6 6-6" /></svg>
          </summary>
          {body(g)}
        </details>
      ) : (
        <section key={g.index} className={`block item ${live ? 'pop' : ''}`}>
          <header className="block-head">
            <b>{title(g)}</b>
            {g.item.alteration && <em className="pill alt">{t(lang, 'alteration')}</em>}
          </header>
          {body(g)}
        </section>
      )))}
      {(order.note || order.material) && (
        <section className={`block notes ${live ? 'pop' : ''}`}>
          {order.note && <p><small>{t(lang, 'note')}</small>{order.note}</p>}
          {order.material && <p><small>{t(lang, 'material')}</small>{order.material}</p>}
        </section>
      )}
    </div>
  );
}
