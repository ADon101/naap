// The orders list: find an order on top (type, or tap the small mic and say the name),
// one list soonest first, and the round New order button at the bottom.
import { t } from '../flow/i18n.js';
import { MicIcon, VoiceBar } from '../components.jsx';
import { OrderListCard } from './parts.jsx';

export default function HomeScreen({ lang, header, banners, orders, findText, setFindText, findListening, matches, onFindMic, onOpen, onNewOrder }) {
  const finding = !!findText.trim();
  const upcoming = finding ? matches(findText) : orders
    .filter((o) => o.status !== 'delivered')
    .sort((x, y) => String(x.delivery || '9999').localeCompare(String(y.delivery || '9999')));
  return (
    <div className="app has-homebar">
      {header}
      {banners}
      <main className="page home-list">
        <div className="home-find">
          <VoiceBar search value={findText} setValue={setFindText}
            placeholder={findListening ? t(lang, 'cap_find') : t(lang, 'findHere')}
            listening={findListening} micLabel={t(lang, 'findHint')}
            onMic={onFindMic} />
        </div>
        {upcoming.length === 0 && <p className="empty center">{finding ? t(lang, 'noMatch', { name: findText.trim() }) : t(lang, 'noUpcoming')}</p>}
        {upcoming.map((o) => <OrderListCard key={o.id} order={o} lang={lang} onOpen={onOpen} />)}
      </main>
      <div className="homebar">
        <button className="new-round" onClick={onNewOrder}><MicIcon /><span>{t(lang, 'newOrder')}</span></button>
      </div>
    </div>
  );
}
