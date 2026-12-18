// Reach probe: the removed "chunked read -> heap join" branch in
// readFileInChunksRaw must be UNREACHABLE. We bypass the drop-time file-type gate
// by injecting constructed File objects straight into readFileInChunks, and
// assert every size lands on a streaming guard (encrypt large / decrypt text
// large / .gz) or the small heap path — never the defensive reject.
//
// We also prove the reject branch EXISTS and fires for a synthetic call that
// violates every guard (isEncryptMode=true, size>8MiB captured by the streaming
// guard, so to reach reject we call readFileInChunksRaw directly with a tiny
// ENCRYPT_STREAM_THRESHOLD impossible path) — i.e. the reject is real code, just
// gated off the normal entry points.
// Usage: node test/_readpath_reach_probe.mjs
const CHROME = 'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe';
const PAGE = 'file:///E:/Coding/DarkEmoji/index.html';
const PORT = 9521;
const { spawn } = await import('node:child_process');
import { rmSync } from 'node:fs';
const profile = 'E:\\Coding\\DarkEmoji\\_tmp_rdprof';
rmSync(profile, { recursive: true, force: true });
const chrome = spawn(CHROME, [
  '--headless=new', `--remote-debugging-port=${PORT}`, `--user-data-dir=${profile}`,
  '--remote-debugging-allow-origins=*', '--disable-gpu', '--no-first-run',
  '--no-default-browser-check', '--no-sandbox', '--disable-dev-shm-usage',
  '--allow-file-access-from-file-urls', '--mute-audio', 'about:blank',
], { stdio: 'ignore' });
const sleep = (ms) => new Promise(r => setTimeout(r, ms));
let version = null;
for (let i = 0; i < 60 && !version; i++) { await sleep(400); try { version = await (await fetch(`http://127.0.0.1:${PORT}/json/version`)).json(); } catch {} }
const t = await (await fetch(`http://127.0.0.1:${PORT}/json/new?url=${encodeURIComponent('about:blank')}`, { method: 'PUT' })).json();
const ws = new WebSocket(t.webSocketDebuggerUrl);
await new Promise((res, rej) => { ws.onopen = res; ws.onerror = () => rej(new Error('ws')); });
let id = 0; const pending = new Map();
ws.onmessage = (e) => { const m = JSON.parse(e.data); if (m.id && pending.has(m.id)) { pending.get(m.id)(m); pending.delete(m.id); } };
let sess = null;
const send = (method, params = {}) => new Promise((res) => { const mid = ++id; pending.set(mid, res); ws.send(JSON.stringify({ id: mid, method, params, ...(sess ? { sessionId: sess } : {}) })); });
const exec = async (expression) => { const r = await send('Runtime.evaluate', { expression, returnByValue: true, awaitPromise: true }); if (r.exceptionDetails) throw new Error('page eval: ' + (r.exceptionDetails.exception?.description || 'x')); return r.result?.result?.value; };
sess = (await send('Target.attachToTarget', { targetId: t.id, flatten: true })).result.sessionId;
await send('Runtime.enable'); await send('Page.enable');
await send('Page.navigate', { url: PAGE }); await sleep(4000);

let pass = 0, fail = 0;
const ok = (n, c, x = '') => { if (c) { pass++; console.log('PASS ' + n); } else { fail++; console.log('FAIL ' + n + (x ? '  << ' + x : '')); } };

const mode = async (m) => {
  const wantEnc = m === 'encrypt';
  const got = await exec(`(async () => {
    isEncryptMode = ${wantEnc};
    return isEncryptMode;
  })()`);
  if (got !== wantEnc) throw new Error(`mode gate failed: wanted encrypt=${wantEnc}, got ${got}`);
};
// Inject a constructed File directly into readFileInChunks (bypasses the UI gate).
const inj = (name, size) => exec(`(async () => {
  const f = new File([new Uint8Array(${size})], ${JSON.stringify(name)});
  try {
    const r = await readFileInChunks(f);
    return { ok:true, size:f.size, enc:isEncryptMode, ip:!!r.isPlainText,
      se:!!r.isStreamedEncryptFile, sd:!!r.isStreamedFile, gz:!!r.decompressGzip,
      hb:r.bytes instanceof Uint8Array, hd:(typeof r.data==='string' && r.data.length>0) };
  } catch (e) { return { ok:false, err:String((e&&e.message)||e) }; }
})()`);

const M = 1024 * 1024;

// ── encrypt mode: binary sizes straddling both thresholds (8MiB stream, 10MiB chunkSize) ──
await mode('encrypt');
for (const mb of [1, 9, 11, 32, 128]) {
  const r = await inj('photo.bin', mb * M);
  const streamed = mb > 8;
  ok(`enc ${mb}MB: resolves, no reject`, r.ok, JSON.stringify(r));
  ok(`enc ${mb}MB: ${streamed ? 'streamed File handle (no heap bytes)' : 'small heap bytes'}`,
     r.ok && streamed === r.se && (!streamed ? r.hb : !r.hb && !r.hd), JSON.stringify(r));
}

// ── decrypt mode: text .txt (streamed) ──
await mode('decrypt');
for (const mb of [1, 12]) {
  const r = await inj('cipher.txt', mb * M);
  const streamed = mb > 8;
  ok(`dec-txt ${mb}MB: resolves, no reject`, r.ok, JSON.stringify(r));
  ok(`dec-txt ${mb}MB: ${streamed ? 'streamed head slice (isStreamedFile)' : 'small text (isPlainText)'}`,
     r.ok && streamed === r.sd && (!streamed ? r.hd : !r.hd), JSON.stringify(r));
}

// ── decrypt mode: .gz container (handled in readFileInChunks) ──
for (const mb of [1, 12]) {
  const r = await inj('cipher.gz', mb * M);
  ok(`dec-gz ${mb}MB: resolves, no reject`, r.ok, JSON.stringify(r));
  ok(`dec-gz ${mb}MB: gz path recognised (decompressGzip=${r.gz}, streamed=${r.sd})`,
     r.ok && (mb > 8 ? (r.gz && r.sd) : true), JSON.stringify(r));
}

// ── PROOF the reject branch is real code: call readFileInChunksRaw directly with a
//    file whose guard has been disarmed via a tiny chunkSize so size>chunkSize AND
//    size<=8MiB (no streaming guard applies) => the ONLY way to reach the else. ──
const rj = await exec(`(async () => {
  // isEncryptMode=true, size 9 MiB: > chunkSize(2 MiB we force) so the small path is
  // skipped, yet < ENCRYPT_STREAM_THRESHOLD(8 MiB)? 9>8 -> streamed. Use 5 MiB with a
  // forced chunkSize=2MiB: 5>2 skips small path, 5<8 skips the encrypt stream guard,
  // text guard skipped (binary) => reaches the defensive reject.
  const f = new File([new Uint8Array(5 * 1024 * 1024)], 'x.bin');
  const wasEnc = isEncryptMode;
  try { switchMode('encrypt'); } catch (e) {}
  await new Promise(r => setTimeout(r, 200));
  try { const r = await readFileInChunksRaw(f, 2 * 1024 * 1024); return { reached:false, resolved:true, r }; }
  catch (e) { return { reached:true, msg:String((e&&e.message)||e) }; }
})()`);
ok('defensive reject is REAL code and fires when guards are disarmed (forced chunkSize)',
   rj.reached === true && /Unexpected read path/.test(rj.msg), JSON.stringify(rj));

console.log(`\n==== ${pass} PASS / ${fail} FAIL ====`);
ws.close(); chrome.kill(); rmSync(profile, { recursive: true, force: true });
process.exit(fail ? 1 : 0);
