import { useCallback, useEffect, useRef, useState } from 'react';
import { beep, chime } from './sounds.js';
import { startFlow, handle, STATUSES, missingFields, missingMeasures, refreshTitle, canSave } from './flow/flow.js';
import { aiStatus, askAi, mergeAi, LABEL_KEYS } from './flow/ai.js';
import { SarvamEar, sarvamStatus, sarvamSpeak, stopSarvam, canRecord } from './sarvam.js';
import { VadEar } from './vadEar.js';
import { LiveEar } from './liveEar.js';
import { learnFrom } from './flow/learn.js';
import { sendToCustomer } from './flow/whatsapp.js';
import { t, LANGS, TRADES, TRADE_NAMES } from './flow/i18n.js';
import { readMeasurements, readBack, localeOf, money, balanceOf, ensureItems, rowLabel, dateText, groups, itemTitle } from './flow/format.js';
import { garmentName } from './words/labels.js';
import { loadOrders, saveOrders, saveDraft, resetAll, loadSettings, saveSettings, nextId, findOrders } from './flow/store.js';
import { sampleOrders, dueInfo } from './flow/samples.js';
import { TypedBox, MicIcon, BackIcon, SpeakerIcon, PencilIcon, VoiceBar } from './components.jsx';
import { Orb, OrderCard, Garments, phoneText, stillToHear } from './Live.jsx';
import Setup from './Setup.jsx';

const speechLang = (id) => LANGS.find((l) => l.id === id)?.speech || 'en-IN';

export default function App() {
  const [settings, setSettings] = useState(() => loadSettings());
  const [orders, setOrders] = useState(() => loadOrders());
  const [screen, setScreen] = useState('home'); // home | flow | find | detail | settings
  const [flow, setFlow] = useState(null);
  const [detailId, setDetailId] = useState(null);
  const [mic, setMic] = useState('off'); // off | listening | speaking
  const [online, setOnline] = useState(() => (typeof navigator === 'undefined' ? true : navigator.onLine));
  const [micBlocked, setMicBlocked] = useState(false);
  const [typed, setTyped] = useState('');
  const [showType, setShowType] = useState(false);
  const [findText, setFindText] = useState('');
  // The welcome page opens every time the app is opened afresh (once per visit), not only the very first time
  const [introSeen, setIntroSeen] = useState(() => { try { return sessionStorage.getItem('naap.introSeen') === '1'; } catch { return false; } });
  const [hearing, setHearing] = useState(''); // the words Sarvam is hearing right now (live listening)
  const [editing, setEditing] = useState(false); // the saved slip is being typed into
  const [flashKey, setFlashKey] = useState('');
  const [leaving, setLeaving] = useState(false);
  const [aiOn, setAiOn] = useState(false); // Claude Haiku reads the order when the server has a key
  const [sarvamOn, setSarvamOn] = useState(false); // Sarvam listens and speaks when the server has its key
  const [keysChecked, setKeysChecked] = useState({ ai: false, voice: false }); // both answers in before any 'key not set' notice
  const [voiceDown, setVoiceDown] = useState(false);
  const [voiceKey, setVoiceKey] = useState(false); // the server has a Sarvam key (even if this browser cannot record)
  const [aiBusy, setAiBusy] = useState(false); // Haiku is reading what was just said
  const [toast, setToast] = useState('');
  const finishingRef = useRef(false);
  const sarvamRef = useRef(false);
  const [checking, setChecking] = useState(false); // waiting for Haiku before the read-back
  const [lastVisit, setLastVisit] = useState(null); // a returning customer's previous order
  const offeredRef = useRef('');
  const heardRef = useRef(null); // the order as the app understood it at the read-back, before any correction

  const lang = settings.lang;
  const trade = settings.trade;

  const flowRef = useRef(null);
  const ordersRef = useRef(orders);
  const modeRef = useRef('none'); // flow | find | command
  const detailRef = useRef(null);
  const earRef = useRef(null);
  const wantMicRef = useRef(false);
  const settingsRef = useRef(settings);
  ordersRef.current = orders;
  detailRef.current = detailId;
  settingsRef.current = settings;

  useEffect(() => saveSettings(settings), [settings]);

  useEffect(() => {
    const on = () => setOnline(true);
    const off = () => setOnline(false);
    window.addEventListener('online', on);
    window.addEventListener('offline', off);
    return () => { window.removeEventListener('online', on); window.removeEventListener('offline', off); };
  }, []);

  useEffect(() => {
    if (!toast) return undefined;
    const id = setTimeout(() => setToast(''), 3400);
    return () => clearTimeout(id);
  }, [toast]);

  /** Speak a reply; the mic pauses so the app never hears itself. Text is shown only if there is no voice. */
  const say = useCallback(async (text) => {
    if (!text) return;
    const ear = earRef.current;
    if (ear && wantMicRef.current) ear.pause();
    setMic('speaking');
    // Sarvam's voice; if it fails the app stays silent and the slip on screen is the read-back
    if (sarvamRef.current) await sarvamSpeak(text, speechLang(settingsRef.current.lang));
    if (ear && wantMicRef.current) { ear.resume(); setMic('listening'); } else setMic('off');
  }, []);

  const updateOrders = (fn) => {
    setOrders((prev) => {
      const next = fn(prev);
      saveOrders(next);
      ordersRef.current = next;
      return next;
    });
  };

  // ---- the AI that fills the order (Claude, on the server) ----
  // Every sentence heard is queued and sent to Claude Haiku in small batches; its answer is the
  // order. Nothing is guessed in the browser. With no key on the server, taking orders is off.
  const aiOnRef = useRef(false);
  // base = the order as the AI last left it; the next batch always builds on that
  const ai = useRef({ session: 0, queue: [], recent: [], all: [], busy: null, timer: null, base: null });
  useEffect(() => { aiStatus().then((on) => { aiOnRef.current = on; setAiOn(on); setKeysChecked((k) => ({ ...k, ai: true })); }); }, []);

  function aiReset() {
    const a = ai.current;
    clearTimeout(a.timer);
    a.session++;
    a.queue = [];
    a.recent = [];
    a.all = [];
    a.busy = null;
    a.base = null;
    finishingRef.current = false;
    setChecking(false);
  }
  function aiQueue(text) {
    if (!aiOnRef.current) return;
    const a = ai.current;
    a.queue.push(text);
    a.all.push(text);
    clearTimeout(a.timer);
    a.timer = setTimeout(aiSend, 600);
  }
  function aiSend() {
    const a = ai.current;
    if (a.busy || !a.queue.length || !flowRef.current) return a.busy;
    const session = a.session;
    const said = a.queue.splice(0);
    const sent = said.length;
    setAiBusy(true);
    a.busy = (async () => {
      // earlier sentences go along too, so a later detail can correct an earlier part of the order
      const answer = await askAi({ order: a.base || flowRef.current.order, said, recent: a.recent.slice(-30), lang: settingsRef.current.lang });
      a.busy = null;
      setAiBusy(false);
      if (session !== a.session) return;
      // if the AI could not answer (busy, offline), say so
      if (!answer) setToast(t(settingsRef.current.lang, 'aiFailed'));
      a.recent.push(...said.slice(0, sent));
      aiApply(answer);
      if (a.queue.length) await aiSend();
    })();
    return a.busy;
  }
  /** Put Haiku's answer into the open order. Haiku is the only reader: nothing is guessed in the browser. */
  function aiApply(answer) {
    const f = flowRef.current;
    if (!answer || !f || f.step === 'slip') return;
    const order = mergeAi(f.order, answer, f.trade);
    const st = { ...f, order, cur: answer.items.length - 1 };
    ai.current.base = order;
    // a green tick and a beep for every new detail
    const before = f.order.rows.length + ['name', 'price', 'advance', 'delivery', 'phone'].filter((k) => f.order[k] !== undefined && f.order[k] !== '').length;
    const after = order.rows.length + ['name', 'price', 'advance', 'delivery', 'phone'].filter((k) => order[k] !== undefined && order[k] !== '').length;
    const fresh = order.rows.find((r) => !f.order.rows.some((x) => (x.it ?? 0) === (r.it ?? 0) && (x.label?.key || x.label?.text) === (r.label?.key || r.label?.text) && x.value === r.value));
    if (fresh) {
      setFlashKey(`${fresh.it ?? 0}:${fresh.label?.key || fresh.label?.text}`);
      setTimeout(() => setFlashKey(''), 1200);
    }
    if (after > before || fresh) beep(1);
    flowRef.current = st;
    setFlow(st);
    saveDraft(st);
  }
  /**
   * Done: the microphone goes off at once (the last words still arrive), then the WHOLE
   * conversation is read once more by the stronger model, which corrects every field
   * (a later sentence can change an earlier one). Then the order is read back. At most 12 s.
   */
  async function finishOrder() {
    if (finishingRef.current) return;
    finishingRef.current = true;
    setChecking(true);
    setShowType(false);
    const a = ai.current;
    const session = a.session;
    wantMicRef.current = false;
    await earRef.current?.finish();
    setHearing('');
    setMic('off');
    if (session === a.session && aiOnRef.current && a.all.length) {
      clearTimeout(a.timer);
      let timedOut = false;
      const finalPass = (async () => {
        await a.busy;
        if (session !== a.session || !flowRef.current) return;
        const waiting = a.queue.splice(0); // the whole talk is read below, so these need no separate trip
        let answer = await askAi({ order: a.base || flowRef.current.order, said: a.all.slice(-60), recent: [], final: true, lang: settingsRef.current.lang });
        if (!answer && session === a.session) answer = await askAi({ order: a.base || flowRef.current.order, said: a.all.slice(-60), recent: [], lang: settingsRef.current.lang });
        if (session !== a.session || timedOut) return;
        a.recent.push(...waiting);
        if (!answer) setToast(t(settingsRef.current.lang, 'aiFailed'));
        aiApply(answer);
      })();
      await Promise.race([finalPass, new Promise((r) => setTimeout(r, 12000))]);
      timedOut = true; // a slow answer arriving later must not undo changes made after the read-back
    }
    setChecking(false);
    finishingRef.current = false;
    const f = flowRef.current;
    if (session !== a.session || !f) return;
    // nothing was said: no empty order is made, the screen just waits for a tap
    // nothing was said: no empty order is made, and listening starts again at once
    if (!hasData(f.order)) { setToast(t(settingsRef.current.lang, 'nothingHeard')); ai.current.all = []; startMic(); return; }
    dispatchRef.current({ type: 'finish' });
  }

  // ---- the order conversation ----
  const dispatchRef = useRef(() => {});
  dispatchRef.current = (ev) => {
    const cur = flowRef.current;
    if (!cur) return;
    const out = handle(cur, ev, { today: new Date() });
    let st = out.state;
    if (out.save) {
      const id = nextId(ordersRef.current);
      const order = { ...st.order, id, trade: st.trade, savedAt: new Date().toISOString() };
      st = { ...st, order };
      if (heardRef.current) learnFrom(heardRef.current, order);
      heardRef.current = null;
      updateOrders((prev) => [order, ...prev]);
      saveDraft(null);
      aiReset();
      stopMic();
    } else saveDraft(st);
    if (out.beeps) beep(out.beeps);
    if (out.chime) chime(out.chime);
    // which row just changed, so the sheet can bring it into view
    const changed = st.order.rows.filter((r) => !cur.order.rows.includes(r)).pop();
    if (changed) {
      setFlashKey(`${changed.it ?? 0}:${changed.label?.key || changed.label?.text}`);
      setTimeout(() => setFlashKey(''), 1200);
    }
    if (st.step === 'review' && cur.step !== 'review') heardRef.current = st.order;
    flowRef.current = st;
    setFlow(st);
    if ((ev.type === 'prefill' || ev.type === 'choose') && !ai.current.queue.length) ai.current.base = st.order;
    // returning customer: offer their last measurements once, as soon as the name is known
    if (st.step === 'listen' && st.order.name && !st.order.rows.length && offeredRef.current !== st.order.name) {
      offeredRef.current = st.order.name;
      const prev = findOrders(ordersRef.current, st.order.name).find((o) => (o.rows || []).length);
      setLastVisit(prev || null);
    }
    if (st.order.rows.length || st.step !== 'listen') setLastVisit(null);
    if (out.say) say(out.say);
  };

  // ---- the ear ----
  // Sarvam AI is the only ear: with no Sarvam key on the server there is no listening.
  const earEvents = {
    onInterim: (txt) => { if (txt && txt !== '…') setHearing(txt); },
    onFinal: (txt, meta) => { setHearing(''); onSpoken(txt, meta); },
    onState: (s) => { if (s === 'off') { wantMicRef.current = false; setMic('off'); } },
    onError: (e) => {
      if (e === 'mic-blocked') { setMicBlocked(true); wantMicRef.current = false; setMic('off'); }
      if (e === 'network') setOnline(false);
      if (e === 'sarvam') { setVoiceDown(true); stopMic(); }
    },
  };
  const evRef = useRef(earEvents);
  evRef.current = earEvents;
  const relay = {
    onInterim: (...a) => evRef.current.onInterim(...a),
    onFinal: (...a) => evRef.current.onFinal(...a),
    onState: (...a) => evRef.current.onState(...a),
    onError: (...a) => evRef.current.onError(...a),
  };
  // Sarvam is the only ear: with no Sarvam key there is no listening at all (no browser fallback)
  useEffect(() => {
    sarvamStatus().then((on) => {
      setKeysChecked((k) => ({ ...k, voice: true }));
      setVoiceKey(on);
      if (!on || !canRecord) return;
      sarvamRef.current = true;
      setSarvamOn(true);
      // ?ear=old: the plain loudness listener; ?clean=1: also clean background noise first (for testing)
      const q = new URLSearchParams(location.search);
      // live listening by default; ?ear=pieces sends whole stretches of speech, ?ear=old the simplest listener
      const ear = q.get('ear');
      earRef.current = ear === 'old' ? new SarvamEar(relay) : ear === 'pieces' ? new VadEar(relay, { clean: q.get('clean') === '1' }) : new LiveEar(relay, { clean: q.get('clean') === '1' });
    });
    return () => earRef.current?.stop();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  function startMic() {
    if (!sarvamRef.current || !earRef.current) return;
    setVoiceDown(false);
    setMicBlocked(false);
    wantMicRef.current = true;
    earRef.current.start(speechLang(settingsRef.current.lang));
    setMic('listening');
  }
  function stopMic() {
    setHearing('');
    wantMicRef.current = false;
    earRef.current?.stop();
    setMic('off');
  }
  /** Mic off now, but the words said just before the tap are still used. */
  async function endListening() {
    wantMicRef.current = false;
    await earRef.current?.finish();
    setHearing('');
    setMic('off');
  }
  /**
   * While taking an order the ball is the one voice control.
   * Listening: a tap means "done" (the mic goes off and the order is read back).
   * After the read-back: a tap starts listening for a change, the next tap stops it.
   */
  function tapBall() {
    const f = flowRef.current;
    if (!f || checking || finishingRef.current) return;
    if (mic === 'speaking') { stopSarvam(); return; }
    if (f.step === 'review') {
      if (mic === 'listening') endListening();
      else startMic();
      return;
    }
    // mic off with nothing heard yet: start listening; otherwise this tap means "done"
    if (mic === 'off' && !hasData(f.order) && !ai.current.all.length) { startMic(); return; }
    finishOrder();
  }
  function saveOrder() {
    const f = flowRef.current;
    if (!f || f.step !== 'review' || !canSave(f.order)) return;
    stopSarvam();
    dispatchRef.current({ type: 'save' });
  }

  // every spoken or typed line ends up here
  function onSpoken(text, meta = {}) {
    const mode = modeRef.current;
    if (mode === 'flow') {
      // every sentence goes to Haiku; the order changes only from its answer
      const f = flowRef.current;
      if (f && (f.step === 'listen' || f.step === 'review')) aiQueue(text);
    }
    else if (mode === 'find') runFind(text);
    else if (mode === 'command') runCommand(text);
  }

  // ---- moving between screens ----
  function goHome() {
    stopMic();
    stopSarvam();
    modeRef.current = 'none';
    setScreen('home');
    window.scrollTo?.(0, 0);
    setFindText('');
    setEditing(false);
    setShowType(false);
  }

  function pressNewOrder() {
    if (!aiOnRef.current || !sarvamRef.current) {
      setToast(!sarvamRef.current ? (voiceKey && !canRecord ? t(lang, 'noRecorder') : t(lang, 'needSarvam')) : t(lang, 'needAi'));
      return;
    }
    setToast('');
    stopSarvam();
    if (wantMicRef.current) stopMic(); // the find-by-voice mic on the list may still be on
    setFindText('');
    setShowType(false);
    setEditing(false);
    setTyped('');
    setLastVisit(null);
    offeredRef.current = '';
    aiReset();
    const out = startFlow({ lang, trade, today: new Date() });
    ai.current.base = out.state.order;
    flowRef.current = out.state;
    setFlow(out.state);
    modeRef.current = 'flow';
    setScreen('flow');
    chime('start');
    startMic();
  }

  function hasData(o) {
    return !!(o.name || o.items.length || o.rows.length || o.price !== undefined || o.delivery || o.note || o.material);
  }
  function leaveOrder() {
    const f = flowRef.current;
    if (f && f.step !== 'slip' && hasData(f.order) && !window.confirm(t(lang, 'discardConfirm'))) return;
    saveDraft(null);
    aiReset();
    flowRef.current = null;
    setFlow(null);
    goHome();
  }

  /** Typed letters match the name or phone; a spoken name is also matched by sound. */
  function matches(query) {
    const q = query.trim().toLowerCase().replace(/[.,!?।]+$/, '');
    const all = [...ordersRef.current].sort((x, y) => (x.status === 'delivered') - (y.status === 'delivered') || String(x.delivery || '9999').localeCompare(String(y.delivery || '9999')));
    if (!q) return all;
    const digits = q.replace(/\D/g, '');
    const direct = all.filter((o) => String(o.name || '').toLowerCase().includes(q) || (digits.length >= 3 && String(o.phone || '').includes(digits)));
    const bySound = findOrders(ordersRef.current, q).filter((o) => !direct.includes(o));
    return [...direct, ...bySound];
  }
  /** A spoken name: show the matches; one clear match opens straight away and its measurements are read out. */
  function runFind(text) {
    const q = text.trim().replace(/[.,!?।]+$/, '');
    const L = settingsRef.current.lang;
    stopMic();
    setFindText(q);
    const res = matches(q);
    if (res.length !== 1) return;
    const first = res[0];
    openDetail(first.id);
    say(readMeasurements(ensureItems(first), L, first.trade || settingsRef.current.trade));
  }

  function openDetail(id) {
    setToast('');
    stopMic();
    stopSarvam();
    modeRef.current = 'command';
    setDetailId(id);
    setScreen('detail');
    setEditing(false);
    setTyped('');
    setShowType(false);
    window.scrollTo?.(0, 0);
  }

  function runCommand(text) {
    const id = detailRef.current;
    const o = ordersRef.current.find((x) => x.id === id);
    if (!o) return;
    // one change per tap: the microphone never stays on by itself
    if (wantMicRef.current) stopMic();
    if (!aiOnRef.current) { setToast(t(settingsRef.current.lang, 'needAi')); return; }
    setAiBusy(true);
    // Haiku reads the change against the saved order
    askAi({ order: ensureItems(o), said: [text], recent: [], lang: settingsRef.current.lang }).then((answer) => {
      setAiBusy(false);
      if (!answer) { setToast(t(settingsRef.current.lang, 'aiFailed')); return; }
      const next = mergeAi(ensureItems(o), answer, o.trade || settingsRef.current.trade);
      learnFrom(ensureItems(o), next);
      updateOrders((prev) => prev.map((x) => (x.id === id ? { ...next, id: o.id, savedAt: o.savedAt, createdAt: o.createdAt, status: x.status, payments: x.payments } : x)));
      beep(1);
      setToast('✓ ' + t(settingsRef.current.lang, 'updated'));
    });
  }

  function changeSetting(key, value) {
    const next = { ...settings, [key]: value };
    setSettings(next);
    settingsRef.current = next;
  }

  function onTyped(text) {
    onSpoken(text, {});
  }
  const detail0 = orders.find((o) => o.id === detailId);
  const detail = detail0 ? ensureItems(detail0) : null;

  const banners = (
    <>
      {!online && <div className="banner warn">{t(lang, 'offline')}</div>}
      {keysChecked.voice && !sarvamOn && <div className="banner warn">{voiceKey && !canRecord ? t(lang, 'noRecorder') : t(lang, 'needSarvam')}</div>}
      {keysChecked.ai && !aiOn && <div className="banner warn">{t(lang, 'needAi')}</div>}
      {micBlocked && <div className="banner warn">{t(lang, 'micBlocked')}</div>}
      {voiceDown && <div className="banner warn">{t(lang, 'voiceDown')}</div>}
    </>
  );

  const header = (left, onBack) => (
    <>
    {toast && (
      <div key={toast} className="toast" role="status" onClick={() => setToast('')}>
        {toast.startsWith('✓ ') && <i aria-hidden="true">✓</i>}
        <span>{toast.replace(/^✓ /, '')}</span>
      </div>
    )}
    <header className="top">
      {left === 'menu' ? (
        <button className="top-btn" onClick={() => { setToast(''); stopMic(); stopSarvam(); modeRef.current = 'none'; setScreen('settings'); }} aria-label={t(lang, 'settings')}>
          <span className="burger"><i /><i /><i /></span>
        </button>
      ) : (
        <button className="top-btn" onClick={onBack || goHome} aria-label={t(lang, 'back')}><BackIcon /></button>
      )}
      <button className="brand" onClick={left === 'menu' ? undefined : onBack || goHome} aria-label="Naap">
        <b>Naap</b>
        <span className="logo" aria-hidden="true">N</span>
      </button>
    </header>
    </>
  );

  // ---------- FIRST RUN ----------
  if (!settings.setupDone || !introSeen) {
    return (
      <Setup lang={lang} onDone={(v) => {
        try { sessionStorage.setItem('naap.introSeen', '1'); } catch { /* private mode: shows again next time */ }
        setIntroSeen(true);
        const next = { ...settings, ...v, setupDone: true };
        setSettings(next);
        settingsRef.current = next;
        if (!ordersRef.current.length) updateOrders(() => sampleOrders(v.lang, [v.trade], new Date()));
      }} />
    );
  }

  /** One order in a list: who and what on the left, when and how much on the right. */
  const card = (o) => {
    const due = o.status === 'delivered' ? { text: t(lang, 'delivered'), tone: 'done' } : dueInfo(o.delivery, lang);
    const bal = balanceOf(o);
    const ready = o.status === 'ready';
    return (
      <button key={o.id} className={`ocard ${due.tone}`} onClick={() => openDetail(o.id)}>
        <span className="ocard-main"><b>{o.name}</b><small>{itemSummary(o, lang)}</small></span>
        <span className="ocard-side">
          <b className={due.tone === 'late' ? 'late' : ''}>{due.text}{ready ? ` · ${t(lang, 'st_ready')}` : ''}</b>
          {bal !== null && bal > 0 && <small>{t(lang, 'amtDue', { amount: money(bal) })}</small>}
        </span>
      </button>
    );
  };

  // ---------- HOME: find an order on top, one list soonest first, the round New order button at the bottom ----------
  if (screen === 'home') {
    const finding = !!findText.trim();
    const findListening = mic === 'listening';
    const upcoming = finding ? matches(findText) : orders
      .filter((o) => o.status !== 'delivered')
      .sort((x, y) => String(x.delivery || '9999').localeCompare(String(y.delivery || '9999')));
    return (
      <div className="app has-homebar">
        {header('menu')}
        {banners}
        <main className="page home-list">
          {/* type a name or phone right here, or tap the small mic and say the name */}
          <div className="home-find">
            <VoiceBar search value={findText} setValue={setFindText}
              placeholder={findListening ? t(lang, 'cap_find') : t(lang, 'findHere')}
              listening={findListening} micLabel={t(lang, 'findHint')}
              onMic={() => { if (findListening) endListening(); else { stopSarvam(); modeRef.current = 'find'; startMic(); } }} />
          </div>
          {upcoming.length === 0 && <p className="empty center">{finding ? t(lang, 'noMatch', { name: findText.trim() }) : t(lang, 'noUpcoming')}</p>}
          {upcoming.map(card)}
        </main>
        <div className="homebar">
          <button className="new-round" onClick={pressNewOrder}><MicIcon /><span>{t(lang, 'newOrder')}</span></button>
        </div>
      </div>
    );
  }

  // ---------- TAKING AN ORDER ----------
  // The ball and the customer fields stay put; only the measurements scroll.
  if (screen === 'flow' && flow && flow.step !== 'slip') {
    const f = flow;
    const review = f.step === 'review';
    const has = hasData(f.order);
    // After the read-back any box can be tapped and typed into directly: no AI, no command to phrase.
    const startEdit = () => {
      stopSarvam();
      if (mic === 'listening') endListening();
      setShowType(false);
      setEditing(true);
    };
    const applyEdit = (next) => {
      const st = { ...f, order: next };
      flowRef.current = st;
      setFlow(st);
      ai.current.base = next; // anything said afterwards builds on the typed values
      saveDraft(st);
      setEditing(false);
      beep(1);
    };
    const reading = review && mic === 'speaking';
    const heard = f.order.items.length || f.order.rows.length || f.order.note || f.order.material || f.order.name || f.order.phone || f.order.price !== undefined || f.order.delivery;
    let caption;
    if (checking) caption = t(lang, 'cap_ready');
    else if (reading) caption = t(lang, 'readingStop');
    else if (mic === 'listening') caption = review ? t(lang, 'listenChange') : t(lang, 'listeningDone');
    else if (review) caption = t(lang, 'tapMicChange');
    else caption = has || ai.current.all.length ? t(lang, 'tapDone') : t(lang, 'tapMicSpeak');
    const ball = checking
      ? <div className="ball-wait" aria-hidden="true"><span className="dots"><i /><i /><i /></span></div>
      : <Orb mode="live" state={mic} label={caption} onClick={tapBall} />;
    return (
      <div className="app take-app">
        {header('back', leaveOrder)}
        {banners}
        <main className={`take ${review ? 'is-review' : ''} ${checking ? 'is-busy' : ''}`}>
          {review && editing ? (
            <div className="take-scroll take-edit">
              <SlipEdit order={f.order} lang={lang} trade={f.trade} strict={false} fillGaps onSave={applyEdit} onCancel={() => setEditing(false)} />
            </div>
          ) : (
          <>
          <div className="take-scroll">
            {lastVisit && !review && !f.order.rows.length && (
              <div className="again-card pop">
                <p>{t(lang, 'cameBefore', { name: lastVisit.name, date: new Date(lastVisit.createdAt).toLocaleDateString(localeOf(lang), { day: 'numeric', month: 'short' }) })}</p>
                <div className="ask-btns">
                  <button className="btn primary" onClick={() => dispatchRef.current({ type: 'prefill', from: lastVisit })}>{t(lang, 'useLast')}</button>
                  <button className="btn ghost" onClick={() => setLastVisit(null)} aria-label={t(lang, 'cancel')}>✕</button>
                </div>
              </div>
            )}
            {heard ? (
              <>
                <Garments order={f.order} lang={lang} trade={f.trade} live flashKey={flashKey} check={review} onEdit={review && !checking ? startEdit : null} />
                <OrderCard order={f.order} lang={lang} mode={review ? 'review' : 'live'} missing={review ? missingFields(f.order) : []} onEdit={review && !checking ? startEdit : null} />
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
                <button className="btn listen-btn" onClick={() => say(readBack(f.order, lang, f.trade))} disabled={checking || reading || mic === 'listening'}><SpeakerIcon /><span>{t(lang, 'listen')}</span></button>
                {ball}
                <button className="btn primary" onClick={saveOrder} disabled={checking || aiBusy || !canSave(f.order)}>{t(lang, 'saveOrder')}</button>
              </div>
            ) : ball}
            <p className="take-caption" aria-live="polite">{caption}</p>
            {!review && !checking && <button className="type-link" onClick={() => setShowType((v) => !v)}>{t(lang, 'typeInstead')}</button>}
          </div>
          </>
          )}
        </main>
      </div>
    );
  }

  // ---------- ORDER SAVED: the slip ----------
  if (screen === 'flow' && flow) {
    const f = flow;
    const close = () => { flowRef.current = null; setFlow(null); goHome(); };
    const done = () => {
      const o = f.order;
      // the slip goes to the customer from the shop's WhatsApp Business number (once that is set up)
      if (o.phone) sendToCustomer('slip', o, { lang, shop: settings.shopName });
      close();
      if (o.phone) setToast('✓ ' + t(lang, 'sharedWa', { name: o.name || t(lang, 'customer') }));
    };
    const saveEdit = (next) => {
      learnFrom(f.order, next);
      const st = { ...f, order: next };
      flowRef.current = st;
      setFlow(st);
      updateOrders((prev) => prev.map((x) => (x.id === next.id ? { ...x, ...next } : x)));
      setEditing(false);
      beep(1);
    };
    return (
      <div className={`app ${editing ? '' : 'has-bar'}`}>
        {header('back', close)}
        <main className="page slip-page detail">
          <p className="saved-line pop"><i aria-hidden="true">✓</i><b>{t(lang, 'savedNo', { id: String(f.order.id).replace(/^N-/, '') })}</b></p>
          {editing
            ? <SlipEdit order={f.order} lang={lang} trade={f.trade} onSave={saveEdit} onCancel={() => setEditing(false)} />
            : (
              <>
                <OrderHead order={f.order} lang={lang} reading={mic === 'speaking'} onSay={() => (mic === 'speaking' ? stopSarvam() : say(readBack(f.order, lang, f.trade)))} />
                <Garments order={f.order} lang={lang} trade={f.trade} fold />
                <OrderCard order={f.order} lang={lang} />
              </>
            )}
        </main>
        {!editing && (
          <div className="editbar slipbar">
            <button className="round-btn" onClick={() => { stopSarvam(); setEditing(true); }} aria-label={t(lang, 'edit')}><PencilIcon /></button>
            <button className="btn primary grow" onClick={done}>{t(lang, 'done')}</button>
          </div>
        )}
      </div>
    );
  }

  // ---------- SAVED ORDER ----------
  if (screen === 'detail' && detail) {
    const dTrade = detail.trade || trade;
    const patch = (fn) => updateOrders((prev) => prev.map((x) => (x.id === detail.id ? fn(ensureItems(x)) : x)));
    const listening = mic === 'listening';
    const reading = mic === 'speaking';
    // handing the garment over means the rest of the money came in with it
    const setStatus = (st) => {
      patch((x) => {
        let payments = (x.payments || []).filter((p) => p.note !== 'on delivery');
        if (st === 'delivered') {
          const due = balanceOf({ ...x, payments });
          if (due > 0) payments = [...payments, { amount: due, at: new Date().toISOString(), note: 'on delivery' }];
        }
        return { ...x, status: st, payments };
      });
      beep(1);
      if (st === 'ready' && detail.phone) sendToCustomer('ready', { ...detail, status: st }, { lang, shop: settings.shopName });
      if (st === 'ready') setToast(detail.phone ? '✓ ' + t(lang, 'waSent', { name: detail.name }) : t(lang, 'waNoPhoneShort'));
    };
    const saveEdit = (next) => {
      learnFrom(detail, next);
      updateOrders((prev) => prev.map((x) => (x.id === detail.id ? { ...x, ...next, id: x.id, status: x.status, payments: x.payments } : x)));
      setEditing(false);
      beep(1);
      setToast('✓ ' + t(lang, 'updated'));
    };
    return (
      <div className={`app ${editing ? '' : 'has-bar'}`}>
        {header('back')}
        {banners}
        <main className="page detail">
          {!editing && <OrderHead order={detail} lang={lang} reading={reading} onSay={() => (reading ? stopSarvam() : say(readBack(detail, lang, dTrade)))} />}
          {!editing && <StatusCard order={detail} lang={lang} onPick={setStatus} />}
          {editing ? (
            <SlipEdit order={detail} lang={lang} trade={dTrade} onSave={saveEdit} onCancel={() => setEditing(false)} />
          ) : (
            <>
              <Garments order={detail} lang={lang} trade={dTrade} fold />
              <OrderCard order={detail} lang={lang} />
            </>
          )}
        </main>
        {!editing && (
          <div className="editbar micbar">
            <button className="round-btn" onClick={() => { stopSarvam(); setEditing(true); }} aria-label={t(lang, 'edit')}><PencilIcon /></button>
            <button className={`vbar-mic big ${listening ? 'on' : ''}`} disabled={aiBusy} aria-label={t(lang, 'speakChange')} aria-pressed={listening}
              onClick={() => { if (listening) endListening(); else if (mic === 'off') { stopSarvam(); modeRef.current = 'command'; startMic(); } }}><MicIcon /></button>
            <span />
            <p className="take-caption" aria-live="polite">{listening ? t(lang, 'listenChange') : aiBusy ? t(lang, 'updating') : t(lang, 'tapMicChange')}</p>
          </div>
        )}
      </div>
    );
  }

  // ---------- SETTINGS ----------
  if (screen === 'settings') {
    return (
      <div className="app">
        {header('back')}
        <main className="page">
          <h2 className="page-title">{t(lang, 'settings')}</h2>
          <div className="field">
            <span>{t(lang, 'appLanguage')}</span>
            <select value={lang} onChange={(e) => changeSetting('lang', e.target.value)} aria-label={t(lang, 'appLanguage')}>
              {LANGS.filter((l) => l.ready).map((l) => <option key={l.id} value={l.id}>{l.name}</option>)}
            </select>
          </div>
          <div className="field">
            <span>{t(lang, 'trade')}</span>
            <p className="fixed">{TRADES.find((x) => x.id === trade)?.icon} {TRADE_NAMES[lang][trade]}</p>
          </div>
          <label className="field">
            <span>{t(lang, 'shopName')}</span>
            <input value={settings.shopName} onChange={(e) => changeSetting('shopName', e.target.value)} />
          </label>
          <button className="btn danger wide fresh-btn" onClick={() => { if (window.confirm(t(lang, 'confirmReset'))) { resetAll(); window.location.reload(); } }}>{t(lang, 'startFresh')}</button>
        </main>
      </div>
    );
  }

  // nothing matched (for example a deleted order): go back to the list
  return (
    <div className="app">
      {header('back')}
      <main className="page"><button className="btn wide" onClick={goHome}>{t(lang, 'backHome')}</button></main>
    </div>
  );
}

/** The top of a saved order: name, a small read-aloud button, what is left to collect, and what and when. */
function OrderHead({ order, lang, reading, onSay }) {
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
function StatusCard({ order, lang, onPick }) {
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

/**
 * The order as boxes to type in. Who and the terms come first, together; then each garment
 * with its measurements. A measurement or a whole garment can be added; an emptied box is removed.
 */
function SlipEdit({ order, lang, trade, onSave, onCancel, strict = true, fillGaps = false }) {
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

/** "Shirt, Pant, Pant" becomes "Shirt, 2 Pants". */
function itemSummary(order, lang) {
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

