// Small shared pieces: icons, the typed box and the typing-plus-mic bar.
import { t } from './flow/i18n.js';

export function MicIcon({ off = false }) {
  return (
    <svg className="mic-ico" viewBox="0 0 24 24" aria-hidden="true">
      <path fill="currentColor" d="M12 15a3.5 3.5 0 0 0 3.5-3.5v-6a3.5 3.5 0 1 0-7 0v6A3.5 3.5 0 0 0 12 15Zm6-3.5a1 1 0 1 1 2 0A8 8 0 0 1 13 19.43V22h-2v-2.57A8 8 0 0 1 4 11.5a1 1 0 1 1 2 0 6 6 0 0 0 12 0Z" />
      {off && <path stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" d="M4.5 3.5l15 17" />}
    </svg>
  );
}

export function BackIcon() {
  return (
    <svg width="24" height="24" viewBox="0 0 24 24" aria-hidden="true">
      <path fill="none" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round" strokeLinejoin="round" d="M14.5 5.5L8 12l6.5 6.5" />
    </svg>
  );
}

export function TypedBox({ lang, onSubmit, value, setValue, autoFocus }) {
  return (
    <form
      className="typed"
      onSubmit={(e) => {
        e.preventDefault();
        if (value.trim()) onSubmit(value.trim());
        setValue('');
      }}
    >
      <label htmlFor="typed" className="sr">{t(lang, 'typeHere')}</label>
      <input id="typed" value={value} onChange={(e) => setValue(e.target.value)} placeholder={t(lang, 'typeHere')} autoComplete="off" autoFocus={autoFocus} />
      <button type="submit" className="btn primary">{t(lang, 'send')}</button>
    </form>
  );
}

export function SpeakerIcon() {
  return (
    <svg className="ico" width="20" height="20" viewBox="0 0 24 24" aria-hidden="true">
      <path fill="currentColor" d="M4 9.5h3.2L12 5.6v12.8l-4.8-3.9H4z" />
      <path fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" d="M15.2 9.2a4 4 0 0 1 0 5.6M17.8 6.6a7.6 7.6 0 0 1 0 10.8" />
    </svg>
  );
}

export function SearchIcon() {
  return (
    <svg className="ico" width="20" height="20" viewBox="0 0 24 24" aria-hidden="true">
      <circle cx="11" cy="11" r="6.5" fill="none" stroke="currentColor" strokeWidth="2.2" />
      <path fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" d="M16 16l4.5 4.5" />
    </svg>
  );
}

export function PencilIcon() {
  return (
    <svg className="ico" width="18" height="18" viewBox="0 0 24 24" aria-hidden="true">
      <path fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" d="M4 20h4l10.5-10.5a2.1 2.1 0 0 0-3-3L5 17v3zM13.5 7.5l3 3" />
    </svg>
  );
}

function SendIcon() {
  return (
    <svg width="20" height="20" viewBox="0 0 24 24" aria-hidden="true">
      <path fill="none" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round" strokeLinejoin="round" d="M12 19V5M5.5 11.5L12 5l6.5 6.5" />
    </svg>
  );
}

/**
 * A typing bar with a big mic button beside it: type, or tap the mic and say it.
 * search: every letter typed is used at once (find an order); otherwise the text is sent with the arrow or Enter.
 * fixed: pinned to the bottom of the screen.
 */
export function VoiceBar({ value, setValue, onSubmit, placeholder, listening, onMic, micLabel, busy = false, fixed = false, search = false }) {
  return (
    <form
      className={`vbar ${fixed ? 'fixed' : ''} ${listening ? 'on' : ''}`}
      onSubmit={(e) => {
        e.preventDefault();
        const v = value.trim();
        if (!v || busy) return;
        onSubmit?.(v);
        if (!search) setValue('');
      }}
    >
      <div className="vbar-in">
        {search && <SearchIcon />}
        <input value={value} onChange={(e) => setValue(e.target.value)} placeholder={placeholder} aria-label={placeholder} autoComplete="off" enterKeyHint={search ? 'search' : 'send'} />
        {!search && value.trim() && <button type="submit" className="vbar-send" aria-label="Send"><SendIcon /></button>}
        {search && value && <button type="button" className="vbar-send clear" onClick={() => setValue('')} aria-label="Clear">✕</button>}
      </div>
      <button type="button" className="vbar-mic" onClick={onMic} aria-label={micLabel} aria-pressed={listening} disabled={busy}><MicIcon /></button>
    </form>
  );
}
