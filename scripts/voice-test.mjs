#!/usr/bin/env node
// Real-life voice test: plays a recorded shop conversation into the running app AS ITS MICROPHONE,
// exactly as a phone would hear it, taps the ball once at the end (as a tailor does), and prints
// what the app heard and the order slip it made. The recording is never cut or edited.
//
//   npm run dev                                   (in another terminal, with keys in .env.local)
//   npm run test:voice -- path/to/conversation.m4a [--expect expected.json] [--url http://localhost:5173/] [--query ?ear=old]
//
// Needs Google Chrome and ffmpeg. Chrome runs hidden with a fake microphone fed from the file.
// --expect compares the final slip with a JSON file of the right answers and exits 1 on any mismatch.
import { spawn, execFileSync } from 'node:child_process';
import { mkdtempSync, rmSync, readFileSync, writeFileSync, existsSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';

const args = process.argv.slice(2);
const opt = (name, dflt) => { const i = args.indexOf(name); return i >= 0 ? args[i + 1] : dflt; };
const audio = args.find((a, i) => !a.startsWith('--') && !(i > 0 && args[i - 1].startsWith('--')));
if (!audio || !existsSync(audio)) { console.error('Usage: npm run test:voice -- <recording> [--expect file.json] [--url http://localhost:5173/] [--query ?ear=old]'); process.exit(2); }
const url = opt('--url', 'http://localhost:5173/') + opt('--query', '');
const expectFile = opt('--expect');
const chromeBin = process.env.CHROME || ['/Applications/Google Chrome.app/Contents/MacOS/Google Chrome', '/usr/bin/google-chrome', '/usr/bin/chromium', '/usr/bin/chromium-browser'].find(existsSync);
if (!chromeBin) { console.error('Google Chrome not found. Set CHROME=/path/to/chrome'); process.exit(2); }

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const work = mkdtempSync(join(tmpdir(), 'naap-voice-'));
// Chrome's fake microphone reads plain 16-bit WAV only: same sound, different file type
const wav = join(work, 'mic.wav');
execFileSync('ffmpeg', ['-hide_banner', '-loglevel', 'error', '-y', '-i', resolve(audio), '-ac', '2', '-ar', '48000', '-c:a', 'pcm_s16le', '-map_metadata', '-1', '-bitexact', wav]);
const seconds = Number(execFileSync('ffprobe', ['-v', 'error', '-show_entries', 'format=duration', '-of', 'csv=p=0', wav]).toString().trim());

const port = 9300 + Math.floor(Math.random() * 600);
const chrome = spawn(chromeBin, [
  '--headless=new', `--remote-debugging-port=${port}`, `--user-data-dir=${join(work, 'profile')}`, '--no-first-run',
  '--use-fake-ui-for-media-stream', '--use-fake-device-for-media-stream', `--use-file-for-fake-audio-capture=${wav}%noloop`,
  '--disable-features=AudioServiceSandbox', // lets Chrome's audio service read the file
  '--autoplay-policy=no-user-gesture-required', '--mute-audio', 'about:blank',
], { stdio: 'ignore' });
const done = async (code) => {
  chrome.kill();
  await sleep(500); // Chrome may still be writing its temporary profile
  try { rmSync(work, { recursive: true, force: true }); } catch { /* the OS clears its temp folder anyway */ }
  process.exit(code);
};

let page;
for (let i = 0; i < 50 && !page; i++) { await sleep(300); try { page = (await (await fetch(`http://127.0.0.1:${port}/json`)).json()).find((t) => t.type === 'page'); } catch { /* starting */ } }
if (!page) { console.error('Chrome did not start'); await done(2); }
const ws = new WebSocket(page.webSocketDebuggerUrl);
await new Promise((r) => { ws.onopen = r; });
let seq = 0; const waiting = new Map();
ws.onmessage = (m) => { const j = JSON.parse(m.data); if (j.id && waiting.has(j.id)) { waiting.get(j.id)(j.result); waiting.delete(j.id); } };
const cdp = (method, params = {}) => new Promise((r) => { const n = ++seq; waiting.set(n, r); ws.send(JSON.stringify({ id: n, method, params })); });
const js = async (expr) => (await cdp('Runtime.evaluate', { expression: expr, awaitPromise: true, returnByValue: true }))?.result?.value;
const click = (text) => js(`(()=>{const b=[...document.querySelectorAll('button')].find(b=>b.textContent.includes(${JSON.stringify(text)})); b?.click(); return !!b})()`);

await cdp('Emulation.setDeviceMetricsOverride', { width: 390, height: 760, deviceScaleFactor: 1, mobile: true });
await cdp('Page.navigate', { url });
await sleep(2500);
// first run on a fresh browser: language and trade
if (await click('English')) { await sleep(400); await click('Tailoring'); await sleep(400); await click('Start'); await sleep(600); }
// note every piece of words the app gets back from Sarvam
await js(`(()=>{window.__live=[];const W=window.WebSocket;window.WebSocket=class extends W{constructor(...a){super(...a);this.addEventListener('message',(e)=>{try{const m=JSON.parse(e.data);if(m.event!=='transcript.partial')window.__live.push((performance.now()/1000).toFixed(1)+'s '+m.event+(m.text?' '+m.text:'')+(m.code?' '+m.code+' '+(m.message||''):''));}catch{}});this.addEventListener('close',(e)=>window.__live.push('closed '+e.code));}};})()`);
await js(`(()=>{window.__heard=[];const f=window.fetch;window.fetch=async(...a)=>{const r=await f(...a);try{if(String(a[0]).includes('api/stt')&&a[1]?.method==='POST'){const j=await r.clone().json();window.__heard.push((performance.now()/1000).toFixed(0)+'s  '+(j.text||'(nothing)'));}}catch{}return r};})()`);
if (!(await click('New order'))) { console.error('No "New order" button: is the app running and are both keys set?'); await done(2); }
const t0 = Date.now();
const at = () => `${((Date.now() - t0) / 1000).toFixed(0).padStart(3)}s`;
const slip = () => js(`(()=>{const t=(s)=>[...document.querySelectorAll(s)].map(e=>e.innerText.replace(/\\n+/g,' ')).join(' | ');return t('.fields .slot.filled')+' || '+t('.take-scroll .block')})()`);

console.log(`Playing ${audio} (${seconds.toFixed(0)} s) into the app's microphone…`);
let last = '';
while ((Date.now() - t0) / 1000 < seconds + 1.5) { await sleep(1000); const s = await slip(); if (s !== last) { console.log(at(), s); last = s; } }
console.log(at(), 'TAP (done)');
await js(`document.querySelector('.orb')?.click()`);
const tap = Date.now();
let ready = null;
for (let i = 0; i < 80 && !ready; i++) {
  await sleep(250);
  const cap = await js(`document.querySelector('.take-cap')?.innerText || ''`);
  if (/Reading back|Anything to change/.test(cap)) ready = (Date.now() - tap) / 1000;
}
const order = await js(`JSON.parse(localStorage.getItem('naap.draft.v2')||'null')?.order`);
console.log(`\nSlip ready ${ready === null ? 'NOT within 20 s' : ready.toFixed(1) + ' s'} after the tap.`);
console.log('\nWhat the app heard:\n' + (await js(`window.__heard.join('\\n')`)));
const live = await js(`window.__live.join('\\n')`);
if (live) console.log('\nLive link (Sarvam realtime):\n' + live);
const items = (order?.items || []).map((it, n) => ({ name: it.name, alteration: !!it.alteration, measurements: Object.fromEntries((order.rows || []).filter((r) => (r.it ?? 0) === n).map((r) => [r.label?.key || r.label?.text, r.value])) }));
const result = { name: order?.name || null, phone: order?.phone || null, price: order?.price ?? null, advance: order?.advance ?? null, delivery: order?.delivery || null, note: order?.note || null, items };
console.log('\nFinal slip:\n' + JSON.stringify(result, null, 2));
writeFileSync(join(process.cwd(), 'voice-test-result.json'), JSON.stringify(result, null, 2));
ws.close();

if (expectFile) {
  const want = JSON.parse(readFileSync(expectFile, 'utf8'));
  const bad = [];
  for (const k of ['name', 'phone', 'price', 'advance', 'delivery']) if (k in want && want[k] !== result[k]) bad.push(`${k}: expected ${want[k]}, got ${result[k]}`);
  for (const w of want.items || []) {
    const got = result.items.find((g) => g.name.toLowerCase() === w.name.toLowerCase());
    if (!got) { bad.push(`missing garment ${w.name}`); continue; }
    for (const [label, v] of Object.entries(w.measurements || {})) if (got.measurements[label] !== v) bad.push(`${w.name} ${label}: expected ${v}, got ${got.measurements[label]}`);
  }
  console.log(bad.length ? `\n✗ ${bad.length} wrong:\n  ${bad.join('\n  ')}` : '\n✓ Every expected detail is right.');
  await done(bad.length ? 1 : 0);
}
await done(ready === null ? 1 : 0);
