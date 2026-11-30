// First open: one welcome screen that shows what Naap does in three small pictures
// (talk -> the order writes itself -> saved), and a Start button. Nothing to choose: the screen
// language follows the phone (Tamil, Hindi or English; changeable in Settings), the trade is tailoring.
import { t } from './flow/i18n.js';
import { MicIcon, PencilIcon } from './components.jsx';

const Tick = () => (
  <svg width="18" height="18" viewBox="0 0 24 24" aria-hidden="true"><path fill="none" stroke="currentColor" strokeWidth="2.8" strokeLinecap="round" strokeLinejoin="round" d="M5 12.5l4.5 4.5L19 7.5" /></svg>
);

export default function Setup({ lang, onDone }) {
  const rows = t(lang, 'introSlip').split('|').map((x) => x.split(':'));
  return (
    <div className="app setup-page">
      <main className="setup intro">
        <div className="intro-brand"><span className="logo big" aria-hidden="true">N</span><b>Naap</b></div>
        <h1>{t(lang, 'introHead')}</h1>
        <p className="intro-for">{t(lang, 'introFor')}</p>

        <ol className="intro-steps">
          <li>
            <span className="intro-ico say"><MicIcon /></span>
            <div>
              <b>{t(lang, 'introStep1')}</b>
              <p className="intro-bubble">{t(lang, 'introSay')}</p>
            </div>
          </li>
          <li>
            <span className="intro-ico"><PencilIcon /></span>
            <div>
              <b>{t(lang, 'introStep2')}</b>
              <div className="intro-slip">
                {rows.map(([label, value]) => <p key={label}><span><Tick />{label}</span><b>{value}</b></p>)}
              </div>
            </div>
          </li>
          <li>
            <span className="intro-ico"><Tick /></span>
            <div><b>{t(lang, 'introStep3')}</b></div>
          </li>
        </ol>

        <button className="cta-wide intro-start" onClick={() => onDone({ lang, trade: 'tailoring' })}>{t(lang, 'start')}</button>
        <p className="intro-note">{t(lang, 'introNote')}</p>
      </main>
    </div>
  );
}
