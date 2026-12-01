// A saved order: name, read aloud, money left, the status card (Being stitched -> It's ready ->
// Ready to collect -> Delivered), the garments, and at the bottom a pen to type a change and a
// mic to say one.
import { t } from '../flow/i18n.js';
import { MicIcon, PencilIcon } from '../components.jsx';
import { OrderCard, Garments } from '../Live.jsx';
import { OrderHead, StatusCard } from './parts.jsx';
import SlipEdit from './SlipEdit.jsx';

export default function OrderScreen({ lang, header, banners, order, trade, mic, aiBusy, editing, onSay, onStatus, onEdit, onCancelEdit, onSaveEdit, onMic }) {
  const listening = mic === 'listening';
  const reading = mic === 'speaking';
  return (
    <div className={`app ${editing ? '' : 'has-bar'}`}>
      {header}
      {banners}
      <main className="page detail">
        {!editing && <OrderHead order={order} lang={lang} reading={reading} onSay={onSay} />}
        {!editing && <StatusCard order={order} lang={lang} onPick={onStatus} />}
        {editing ? (
          <SlipEdit order={order} lang={lang} trade={trade} onSave={onSaveEdit} onCancel={onCancelEdit} />
        ) : (
          <>
            <Garments order={order} lang={lang} trade={trade} fold />
            <OrderCard order={order} lang={lang} />
          </>
        )}
      </main>
      {!editing && (
        <div className="editbar micbar">
          <button className="round-btn" onClick={onEdit} aria-label={t(lang, 'edit')}><PencilIcon /></button>
          <button className={`vbar-mic big ${listening ? 'on' : ''}`} disabled={aiBusy} aria-label={t(lang, 'speakChange')} aria-pressed={listening} onClick={onMic}><MicIcon /></button>
          <span />
          <p className="take-caption" aria-live="polite">{listening ? t(lang, 'listenChange') : aiBusy ? t(lang, 'updating') : t(lang, 'tapMicChange')}</p>
        </div>
      )}
    </div>
  );
}
