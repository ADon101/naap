// Settings (☰): app language, the trade (tailoring for now), shop name, and "Start fresh" at the bottom.
import { t, LANGS, TRADES, TRADE_NAMES } from '../flow/i18n.js';

export default function SettingsScreen({ lang, header, trade, shopName, onChange, onReset }) {
  return (
    <div className="app">
      {header}
      <main className="page">
        <h2 className="page-title">{t(lang, 'settings')}</h2>
        <div className="field">
          <span>{t(lang, 'appLanguage')}</span>
          <select value={lang} onChange={(e) => onChange('lang', e.target.value)} aria-label={t(lang, 'appLanguage')}>
            {LANGS.filter((l) => l.ready).map((l) => <option key={l.id} value={l.id}>{l.name}</option>)}
          </select>
        </div>
        <div className="field">
          <span>{t(lang, 'trade')}</span>
          <p className="fixed">{TRADES.find((x) => x.id === trade)?.icon} {TRADE_NAMES[lang][trade]}</p>
        </div>
        <label className="field">
          <span>{t(lang, 'shopName')}</span>
          <input value={shopName} onChange={(e) => onChange('shopName', e.target.value)} />
        </label>
        <button className="btn danger wide fresh-btn" onClick={onReset}>{t(lang, 'startFresh')}</button>
      </main>
    </div>
  );
}
