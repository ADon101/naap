import { useCallback, useEffect, useRef, useState } from 'react';
import { beep, chime } from './sounds.js';
import { startFlow, handle, canSave, hasData } from './flow/flow.js';
import { aiStatus, askAi, mergeAi } from './flow/ai.js';
import { SarvamEar, sarvamStatus, sarvamSpeak, stopSarvam, canRecord } from './sarvam.js';
import { VadEar } from './vadEar.js';
import { LiveEar } from './liveEar.js';
import { learnFrom } from './flow/learn.js';
import { sendToCustomer } from './flow/whatsapp.js';
import { t, LANGS } from './flow/i18n.js';
import { readMeasurements, readBack, balanceOf, ensureItems } from './flow/format.js';
import { loadOrders, saveOrders, saveDraft, resetAll, loadSettings, saveSettings, nextId, findOrders } from './flow/store.js';
import { sampleOrders } from './flow/samples.js';
import Setup from './Setup.jsx';
import { Header, Banners } from './screens/parts.jsx';
import HomeScreen from './screens/HomeScreen.jsx';
import TakeOrderScreen from './screens/TakeOrderScreen.jsx';
import SlipScreen from './screens/SlipScreen.jsx';
import OrderScreen from './screens/OrderScreen.jsx';
import SettingsScreen from './screens/SettingsScreen.jsx';

// This file holds the app's state and its voice and AI flow; each screen's layout is in src/screens/.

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

  function openSettings() {
    setToast('');
    stopMic();
    stopSarvam();
    modeRef.current = 'none';
    setScreen('settings');
  }
  const header = (left, onBack) => (
    <Header lang={lang} toast={toast} onToastClose={() => setToast('')} menu={left === 'menu'} onMenu={openSettings} onBack={onBack || goHome} />
  );
  const banners = (
    <Banners lang={lang} online={online} keysChecked={keysChecked} sarvamOn={sarvamOn} aiOn={aiOn}
      voiceKey={voiceKey} canRecord={canRecord} micBlocked={micBlocked} voiceDown={voiceDown} />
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

  // ---------- ORDERS LIST ----------
  if (screen === 'home') {
    const findListening = mic === 'listening';
    return (
      <HomeScreen lang={lang} header={header('menu')} banners={banners} orders={orders}
        findText={findText} setFindText={setFindText} findListening={findListening} matches={matches}
        onFindMic={() => { if (findListening) endListening(); else { stopSarvam(); modeRef.current = 'find'; startMic(); } }}
        onOpen={openDetail} onNewOrder={pressNewOrder} />
    );
  }

  // ---------- TAKING AN ORDER, then the check page ----------
  if (screen === 'flow' && flow && flow.step !== 'slip') {
    const f = flow;
    return (
      <TakeOrderScreen lang={lang} header={header('back', leaveOrder)} banners={banners}
        flow={f} mic={mic} checking={checking} aiBusy={aiBusy} editing={editing} flashKey={flashKey}
        heardWords={ai.current.all.length > 0}
        showType={showType} onToggleType={() => setShowType((v) => !v)} typed={typed} setTyped={setTyped} onTyped={onTyped}
        lastVisit={lastVisit} onUseLast={() => dispatchRef.current({ type: 'prefill', from: lastVisit })} onDismissLast={() => setLastVisit(null)}
        onTapBall={tapBall} onListen={() => say(readBack(f.order, lang, f.trade))} onSave={saveOrder}
        onStartEdit={() => {
          stopSarvam();
          if (mic === 'listening') endListening();
          setShowType(false);
          setEditing(true);
        }}
        onApplyEdit={(next) => {
          const st = { ...f, order: next };
          flowRef.current = st;
          setFlow(st);
          ai.current.base = next; // anything said afterwards builds on the typed values
          saveDraft(st);
          setEditing(false);
          beep(1);
        }}
        onCancelEdit={() => setEditing(false)} />
    );
  }

  // ---------- ORDER SAVED: the slip ----------
  if (screen === 'flow' && flow) {
    const f = flow;
    const close = () => { flowRef.current = null; setFlow(null); goHome(); };
    return (
      <SlipScreen lang={lang} header={header('back', close)} order={f.order} trade={f.trade}
        reading={mic === 'speaking'} editing={editing}
        onSay={() => (mic === 'speaking' ? stopSarvam() : say(readBack(f.order, lang, f.trade)))}
        onEdit={() => { stopSarvam(); setEditing(true); }}
        onCancelEdit={() => setEditing(false)}
        onSaveEdit={(next) => {
          learnFrom(f.order, next);
          const st = { ...f, order: next };
          flowRef.current = st;
          setFlow(st);
          updateOrders((prev) => prev.map((x) => (x.id === next.id ? { ...x, ...next } : x)));
          setEditing(false);
          beep(1);
        }}
        onDone={() => {
          const o = f.order;
          // the slip goes to the customer from the shop's WhatsApp Business number (once that is set up)
          if (o.phone) sendToCustomer('slip', o, { lang, shop: settings.shopName });
          close();
          if (o.phone) setToast('✓ ' + t(lang, 'sharedWa', { name: o.name || t(lang, 'customer') }));
        }} />
    );
  }

  // ---------- SAVED ORDER ----------
  if (screen === 'detail' && detail) {
    const dTrade = detail.trade || trade;
    const patch = (fn) => updateOrders((prev) => prev.map((x) => (x.id === detail.id ? fn(ensureItems(x)) : x)));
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
    return (
      <OrderScreen lang={lang} header={header('back')} banners={banners} order={detail} trade={dTrade}
        mic={mic} aiBusy={aiBusy} editing={editing}
        onSay={() => (mic === 'speaking' ? stopSarvam() : say(readBack(detail, lang, dTrade)))}
        onStatus={setStatus}
        onEdit={() => { stopSarvam(); setEditing(true); }}
        onCancelEdit={() => setEditing(false)}
        onSaveEdit={(next) => {
          learnFrom(detail, next);
          updateOrders((prev) => prev.map((x) => (x.id === detail.id ? { ...x, ...next, id: x.id, status: x.status, payments: x.payments } : x)));
          setEditing(false);
          beep(1);
          setToast('✓ ' + t(lang, 'updated'));
        }}
        onMic={() => { if (mic === 'listening') endListening(); else if (mic === 'off') { stopSarvam(); modeRef.current = 'command'; startMic(); } }} />
    );
  }

  // ---------- SETTINGS ----------
  if (screen === 'settings') {
    return (
      <SettingsScreen lang={lang} header={header('back')} trade={trade} shopName={settings.shopName}
        onChange={changeSetting}
        onReset={() => { if (window.confirm(t(lang, 'confirmReset'))) { resetAll(); window.location.reload(); } }} />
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
