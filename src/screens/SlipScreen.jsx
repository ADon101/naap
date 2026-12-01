// The slip right after saving: "Saved · No. 0006", the order, a pen to type a fix, and Done.
import { t } from '../flow/i18n.js';
import { PencilIcon } from '../components.jsx';
import { OrderCard, Garments } from '../Live.jsx';
import { OrderHead } from './parts.jsx';
import SlipEdit from './SlipEdit.jsx';

export default function SlipScreen({ lang, header, order, trade, reading, editing, onSay, onEdit, onCancelEdit, onSaveEdit, onDone }) {
  return (
    <div className={`app ${editing ? '' : 'has-bar'}`}>
      {header}
      <main className="page slip-page detail">
        <p className="saved-line pop"><i aria-hidden="true">✓</i><b>{t(lang, 'savedNo', { id: String(order.id).replace(/^N-/, '') })}</b></p>
        {editing
          ? <SlipEdit order={order} lang={lang} trade={trade} onSave={onSaveEdit} onCancel={onCancelEdit} />
          : (
            <>
              <OrderHead order={order} lang={lang} reading={reading} onSay={onSay} />
              <Garments order={order} lang={lang} trade={trade} fold />
              <OrderCard order={order} lang={lang} />
            </>
          )}
      </main>
      {!editing && (
        <div className="editbar slipbar">
          <button className="round-btn" onClick={onEdit} aria-label={t(lang, 'edit')}><PencilIcon /></button>
          <button className="btn primary grow" onClick={onDone}>{t(lang, 'done')}</button>
        </div>
      )}
    </div>
  );
}
