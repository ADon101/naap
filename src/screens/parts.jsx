// Pieces shared by several screens: the top bar (with the short message pop-up), the warning
// banners, one order in a list, the top of a saved order, and its status card.
import { t } from '../flow/i18n.js';
import { money, balanceOf, ensureItems } from '../flow/format.js';
import { garmentName } from '../words/labels.js';
import { dueInfo } from '../flow/samples.js';
import { BackIcon, SpeakerIcon } from '../components.jsx';

/** The dark top bar: menu (orders list) or back arrow on the left, the Naap name and logo on the right. */
export function Header({ lang, toast, onToastClose, menu = false, onMenu, onBack }) {
  return (
    <>
      {toast && (
        <div key={toast} className="toast" role="status" onClick={onToastClose}>
          {toast.startsWith('✓ ') && <i aria-hidden="true">✓</i>}
          <span>{toast.replace(/^✓ /, '')}</span>
        </div>
      )}
      <header className="top">
        {menu ? (
          <button className="top-btn" onClick={onMenu} aria-label={t(lang, 'settings')}>
            <span className="burger"><i /><i /><i /></span>
          </button>
        ) : (
          <button className="top-btn" onClick={onBack} aria-label={t(lang, 'back')}><BackIcon /></button>
        )}
        <button className="brand" onClick={menu ? undefined : onBack} aria-label="Naap">
          <b>Naap</b>
          <span className="logo" aria-hidden="true">N</span>
        </button>
      </header>
    </>
  );
}

/** Warnings under the top bar: no internet, a key not set, the microphone blocked, Sarvam not answering. */
export function Banners({ lang, online, keysChecked, sarvamOn, aiOn, voiceKey, canRecord, micBlocked, voiceDown }) {
  return (
    <>
      {!online && <div className="banner warn">{t(lang, 'offline')}</div>}
      {keysChecked.voice && !sarvamOn && <div className="banner warn">{voiceKey && !canRecord ? t(lang, 'noRecorder') : t(lang, 'needSarvam')}</div>}
      {keysChecked.ai && !aiOn && <div className="banner warn">{t(lang, 'needAi')}</div>}
      {micBlocked && <div className="banner warn">{t(lang, 'micBlocked')}</div>}
      {voiceDown && <div className="banner warn">{t(lang, 'voiceDown')}</div>}
    </>
  );
}

/** One order in a list: who and what on the left, when and how much on the right. */
export function OrderListCard({ order: o, lang, onOpen }) {
  const due = o.status === 'delivered' ? { text: t(lang, 'delivered'), tone: 'done' } : dueInfo(o.delivery, lang);
  const bal = balanceOf(o);
  const ready = o.status === 'ready';
  return (
    <button className={`ocard ${due.tone}`} onClick={() => onOpen(o.id)}>
      <span className="ocard-main"><b>{o.name}</b><small>{itemSummary(o, lang)}</small></span>
      <span className="ocard-side">
        <b className={due.tone === 'late' ? 'late' : ''}>{due.text}{ready ? ` · ${t(lang, 'st_ready')}` : ''}</b>
        {bal !== null && bal > 0 && <small>{t(lang, 'amtDue', { amount: money(bal) })}</small>}
      </span>
    </button>
  );
}

/** The top of a saved order: name, a small read-aloud button, what is left to collect, and what and when. */
export function OrderHead({ order, lang, reading, onSay }) {
  const bal = balanceOf(order);
  const due = order.status === 'delivered' ? '' : dueInfo(order.delivery, lang).text;
  return (
    <div className="ohead">
      <div className="ohead-top">
        <h1 className="who">{order.name}</h1>
        <button className={`say-btn small ${reading ? 'on' : ''}`} aria-label={t(lang, reading ? 'stopReading' : 'readAloud')} onClick={onSay}><SpeakerIcon /></button>
        {order.status !== 'delivered' && bal !== null && bal > 0 && <b className="d-left">{t(lang, 'amtLeft', { amount: money(bal) })}</b>}
      </div>
      <p className="where">{[itemSummary(order, lang), due].filter(Boolean).join(' · ')}</p>
    </div>
  );
}

/**
 * Where the order is, in one plain sentence, and one button for the next thing:
 * Being stitched -> It's ready (the customer is told) -> Ready to collect -> Delivered -> Delivered to customer (Undo).
 */
export function StatusCard({ order, lang, onPick }) {
  if (order.status === 'delivered') {
    return (
      <div className="scard done">
        <b>✓ {t(lang, 'deliveredToCustomer')}</b>
        <button className="link-btn" onClick={() => onPick('ready')}>{t(lang, 'undo')}</button>
      </div>
    );
  }
  if (order.status === 'ready') {
    return (
      <div className="scard ready">
        <b>{t(lang, 'readyToCollect')}</b>
        <button className="btn next-btn" onClick={() => onPick('delivered')}>{t(lang, 'delivered')}</button>
      </div>
    );
  }
  return (
    <div className="scard stitch">
      <div><b>{t(lang, 'beingStitched')}</b><small>{dueInfo(order.delivery, lang).text}</small></div>
      <button className="btn next-btn" onClick={() => onPick('ready')}>{t(lang, 'itsReady')}</button>
    </div>
  );
}

/** "Shirt, Pant, Pant" becomes "Shirt, 2 Pants". */
export function itemSummary(order, lang) {
  const items = ensureItems(order).items || [];
  if (!items.length) return order.item || '';
  if (order.place) return order.place;
  const counts = new Map();
  for (const it of items) { const nm = garmentName(it.name, lang); counts.set(nm, (counts.get(nm) || 0) + (it.count || 1)); }
  return [...counts].map(([name, n]) => {
    if (n < 2) return name;
    if (lang !== 'en' || /[^a-z\s]/i.test(name)) return `${n} × ${name}`;
    return `${n} ${/s$/i.test(name) ? name : name + 's'}`;
  }).join(', ');
}
