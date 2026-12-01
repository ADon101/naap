// Taking an order, and the check page after the read-back.
// While listening: the slip writes itself (garment cards, "Customer and order", "Still to hear").
// After the tap: the order is read back; anything missing is an amber "Not given · tap to type"
// line; the bottom bar is Listen | mic (say a change) | Save order.
import { t } from '../flow/i18n.js';
import { missingFields, canSave, hasData } from '../flow/flow.js';
import { localeOf } from '../flow/format.js';
import { TypedBox, SpeakerIcon } from '../components.jsx';
import { Orb, OrderCard, Garments, stillToHear } from '../Live.jsx';
import SlipEdit from './SlipEdit.jsx';

export default function TakeOrderScreen({
  lang, header, banners, flow: f, mic, checking, aiBusy, editing, flashKey, heardWords,
  showType, onToggleType, typed, setTyped, onTyped,
  lastVisit, onUseLast, onDismissLast,
  onTapBall, onListen, onSave, onStartEdit, onApplyEdit, onCancelEdit,
}) {
  const review = f.step === 'review';
  const has = hasData(f.order);
  const reading = review && mic === 'speaking';
  const heard = f.order.items.length || f.order.rows.length || f.order.note || f.order.material || f.order.name || f.order.phone || f.order.price !== undefined || f.order.delivery;
  let caption;
  if (checking) caption = t(lang, 'cap_ready');
  else if (reading) caption = t(lang, 'readingStop');
  else if (mic === 'listening') caption = review ? t(lang, 'listenChange') : t(lang, 'listeningDone');
  else if (review) caption = t(lang, 'tapMicChange');
  else caption = has || heardWords ? t(lang, 'tapDone') : t(lang, 'tapMicSpeak');
  const ball = checking
    ? <div className="ball-wait" aria-hidden="true"><span className="dots"><i /><i /><i /></span></div>
    : <Orb mode="live" state={mic} label={caption} onClick={onTapBall} />;
  // after the read-back any line can be tapped and typed into directly: no AI, no command to phrase
  const onEdit = review && !checking ? onStartEdit : null;
  return (
    <div className="app take-app">
      {header}
      {banners}
      <main className={`take ${review ? 'is-review' : ''} ${checking ? 'is-busy' : ''}`}>
        {review && editing ? (
          <div className="take-scroll take-edit">
            <SlipEdit order={f.order} lang={lang} trade={f.trade} strict={false} fillGaps onSave={onApplyEdit} onCancel={onCancelEdit} />
          </div>
        ) : (
          <>
            <div className="take-scroll">
              {lastVisit && !review && !f.order.rows.length && (
                <div className="again-card pop">
                  <p>{t(lang, 'cameBefore', { name: lastVisit.name, date: new Date(lastVisit.createdAt).toLocaleDateString(localeOf(lang), { day: 'numeric', month: 'short' }) })}</p>
                  <div className="ask-btns">
                    <button className="btn primary" onClick={onUseLast}>{t(lang, 'useLast')}</button>
                    <button className="btn ghost" onClick={onDismissLast} aria-label={t(lang, 'cancel')}>✕</button>
                  </div>
                </div>
              )}
              {heard ? (
                <>
                  <Garments order={f.order} lang={lang} trade={f.trade} live flashKey={flashKey} check={review} onEdit={onEdit} />
                  <OrderCard order={f.order} lang={lang} mode={review ? 'review' : 'live'} missing={review ? missingFields(f.order) : []} onEdit={onEdit} />
                  {!review && !checking && <p className="still-line">{stillToHear(f.order, lang)}</p>}
                </>
              ) : (
                <>
                  {/* faint, empty boxes: what still has to be asked, so nobody forgets it */}
                  <div className="ask-fields" aria-hidden="true">
                    {['fName', 'fPhone', 'fDelivery', 'fAmount', 'fAdvance'].map((k) => (
                      <div key={k} className={`ask-field ${k === 'fName' || k === 'fPhone' ? 'wide' : ''}`}><small>{t(lang, k)}</small><b>—</b></div>
                    ))}
                  </div>
                  <div className="empty center say-first">
                    <p className="say-head">{t(lang, 'sayGarment')}</p>
                    <p className="say-example">{t(lang, 'sayExample')}</p>
                    <p className="say-also">{t(lang, 'sayAlso')}</p>
                  </div>
                </>
              )}
            </div>
            <div className="take-foot">
              {showType && !review && <TypedBox lang={lang} value={typed} setValue={setTyped} onSubmit={onTyped} autoFocus />}
              {review && !checking && !canSave(f.order) && <p className="need-line">{t(lang, 'needNamePhone')}</p>}
              {review ? (
                <div className="bar3">
                  <button className="btn listen-btn" onClick={onListen} disabled={checking || reading || mic === 'listening'}><SpeakerIcon /><span>{t(lang, 'listen')}</span></button>
                  {ball}
                  <button className="btn primary" onClick={onSave} disabled={checking || aiBusy || !canSave(f.order)}>{t(lang, 'saveOrder')}</button>
                </div>
              ) : ball}
              <p className="take-caption" aria-live="polite">{caption}</p>
              {!review && !checking && <button className="type-link" onClick={onToggleType}>{t(lang, 'typeInstead')}</button>}
            </div>
          </>
        )}
      </main>
    </div>
  );
}
