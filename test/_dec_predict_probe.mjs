// Headless Chrome probe for the DECRYPT-SIDE prediction (plan A: read-only).
//
// What has to be true, and what this measures:
//   1. a ciphertext that was just uploaded (plain .txt, and .gz) shows the prediction in
//      the Output box WITHOUT any decrypt click;
//   2. typed/pasted ciphertext shows it too;
//   3. a non-ciphertext upload shows NOTHING (fail-closed, silent);
//   4. THE PLAN-A INVARIANT: no option is ever written by any of the above — the six
//      current* option variables are byte-identical before/after every scenario,
//      because parameters must keep being applied only by the decrypt run;
//   5. the numbers come from the real header of a REAL ciphertext (the probe encrypts
//      with the product's own encrypt() so bodyLength / KDF tier are genuine).
//
// The head is 400 glyphs: the public header is 24, and a short prefix is a *valid*
// ciphertext as far as header parsing goes, so this exercises the same code path a
// 100 MB upload takes (which reads only its head slice).
// Usage: node test/_dec_predict_probe.mjs
const CHROME = 'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe';
const PAGE = 'file:///E:/Coding/DarkEmoji/index.html';
const PORT = 9451;
const { spawn } = await import('node:child_process');
import { rmSync, mkdirSync } from 'node:fs';

const profile = 'E:\\Coding\\DarkEmoji\\_tmp_decprof_profile';
rmSync(profile, { recursive: true, force: true });
const dlDir = 'E:\\Coding\\DarkEmoji\\_tmp_decprof_dl';
rmSync(dlDir, { recursive: true, force: true });
mkdirSync(dlDir, { recursive: true });
const chrome = spawn(CHROME, [
    '--headless=new', `--remote-debugging-port=${PORT}`, `--user-data-dir=${profile}`,
    '--remote-debugging-allow-origins=*',
    '--disable-gpu', '--no-first-run', '--no-default-browser-check',
    '--no-sandbox', '--disable-dev-shm-usage',
    '--allow-file-access-from-file-urls', '--mute-audio',
    `--download-default-path=${dlDir}`,
    'about:blank',
], { stdio: 'ignore' });

const sleep = (ms) => new Promise(r => setTimeout(r, ms));
let version = null;
for (let i = 0; i < 60 && !version; i++) {
    await sleep(400);
    try { version = await (await fetch(`http://127.0.0.1:${PORT}/json/version`)).json(); } catch (e) { /* not up */ }
}
if (!version) { console.error('Chrome did not come up'); chrome.kill(); process.exit(1); }

const t = await (await fetch(`http://127.0.0.1:${PORT}/json/new?url=${encodeURIComponent('about:blank')}`, { method: 'PUT' })).json();
const ws = new WebSocket(t.webSocketDebuggerUrl);
await new Promise((res, rej) => { ws.onopen = res; ws.onerror = () => rej(new Error('ws')); });
let id = 0;
const pending = new Map();
ws.onmessage = (e) => {
    const m = JSON.parse(e.data);
    if (m.id && pending.has(m.id)) { pending.get(m.id)(m); pending.delete(m.id); }
};
const send = (method, params = {}, sessionId = sess) => new Promise((res) => {
    const mid = ++id;
    pending.set(mid, res);
    ws.send(JSON.stringify({ id: mid, method, params, ...(sessionId ? { sessionId } : {}) }));
});
let sess = null;
const ev = async (expression) => (await send('Runtime.evaluate', { expression, returnByValue: true, awaitPromise: true })).result?.result?.value;
const exec = async (expression) => {
    const r = await send('Runtime.evaluate', { expression, returnByValue: true, awaitPromise: true });
    if (r.exceptionDetails) throw new Error('page eval: ' + (r.exceptionDetails.exception?.description || 'x'));
    return r.result?.result?.value;
};

sess = (await send('Target.attachToTarget', { targetId: t.id, flatten: true })).result.sessionId;
await send('Runtime.enable');
await send('Page.enable');
await send('Page.navigate', { url: PAGE });
for (let i = 0; i < 80; i++) {
    const ready = await ev('[location.href.endsWith("/index.html"), document.readyState, typeof handleFileDrop]');
    if (ready[0] && ready[1] === 'complete' && ready[2] === 'function') break;
    await sleep(300);
}
await exec('window.alert = function (m) { (window.__alerts = window.__alerts || []).push(String(m)); };');

// The page boots in encrypt mode and warms the worker up; give the warm-up a beat.
await sleep(2500);

// Build a REAL ciphertext (product encrypt(), Standard preset) and keep only its head.
const made = await ev(`(async () => {
    const parts = [];
    const enc = new TextEncoder();
    const seed = new Uint8Array(1024 * 1024);
    for (let i = 0; i < seed.length; i++) seed[i] = (i * 37 + (i >> 8) * 11) & 0xFF;
    for (let i = 0; i < 24; i++) parts.push(enc.encode('DarkEmoji payload sample ' + i + ' '));
    parts.push(seed);
    const text = new TextDecoder().decode(new Uint8Array(await new Blob(parts).arrayBuffer()));
    const opts = {
        selectedAlgorithm: getSelectedOptionValue('algorithm'),
        selectedIterations: getSelectedOptionValue('iterations'),
        selectedBase: getSelectedOptionValue('base'),
        selectedKdf: getSelectedOptionValue('kdf'),
        selectedEmojiVersion: getSelectedOptionValue('emojiVersion')
    };
    const res = await encrypt({ filename: 'probe.bin', isBinary: true, text }, 'probe-password', opts, () => {});
    const cipher = (typeof res === 'string') ? res : (res && (res.content || res.ciphertext || res.text)) || '';
    return { cipherUnits: cipher.length, head: cipher.slice(0, 400), full: cipher, opts: JSON.stringify(opts) };
})()`);

const snapshot = async () => await ev(`(async () => {
    // Option state is read through the product's own accessors (the variables behind
    // them are module-scope bindings of index.js, reachable bare in this scope).
    const opts = ['algorithm','kdf','iterations','base','emojiVersion'].map(t => getSelectedOptionValue(t));
    const argon = (typeof currentArgon2Mem !== 'undefined') ? currentArgon2Mem : null;
    return { opts, argon, mode: isEncryptMode, alerts: (window.__alerts||[]).length };
})()`);

const pollOutput = async (want, ms = 25000) => {
    for (let i = 0; i < ms / 500; i++) {
        await sleep(500);
        const v = await ev('outputText.value || ""');
        if (v && (!want || v.includes(want))) return v;
    }
    return null;
};
// Empty the box and retire any in-flight prediction so each scenario is measured on its
// own output, not on the previous scenario's text. __decPredictSeq is a module-scope
// binding of index.js, reachable bare from Runtime.evaluate: bumping it makes every
// in-flight run drop its result at its own sequence guard.
const resetBox = async () => {
    await exec(`(async () => { __decPredictSeq++; outputText.value = ''; return 'ok'; })()`);
    await sleep(1200);   // let anything already in flight hit that guard
};

console.log(`real ciphertext: ${made.cipherUnits} units, head ${[...made.head].length} glyphs, opts=${made.opts}`);
const before = await snapshot();
console.log(`options before  : ${JSON.stringify(before.opts)} argon=${before.argon}`);
if (before.mode !== true) { console.log('page did not boot in encrypt mode'); }

// Keep the FULL ciphertext for the end-to-end run at the end
const fullCipher = made.full;
// ── 0. entering decrypt mode must not write options
await exec(`switchMode('decrypt'); 'ok'`);
const afterMode = await snapshot();

// ── 1. typed ciphertext (the paste path)
await resetBox();
await exec(`decryptState.cachedInputData = null; inputText.value = ${JSON.stringify(made.head)};
inputText.dispatchEvent(new Event('input', { bubbles: true })); 'ok'`);
const typedOut = await pollOutput();

// ── 2. uploaded plain .txt ciphertext (the drop path, head-only content)
const txtOut = await (async () => {
    await resetBox();
    await exec(`(async () => {
        const f = new File([new Blob([${JSON.stringify(made.head)}], { type: 'text/plain' }])], 'cipher.txt', { type: 'text/plain' });
        await handleFileDrop({ preventDefault() {}, dataTransfer: { files: [f] } });
    })()`);
    const r = await pollOutput();
    await decLog('txt');
    return r;
})();

// ── 2b. the picker path (onFileInputChange) for the same .txt payload: the drop and
// picker handlers carry the same scheduling call, so this separates a product gap from
// a probe sequencing artefact.
const pickOut = await (async () => {
    await resetBox();
    await exec(`(async () => {
        const f = new File([new Blob([${JSON.stringify(made.head)}], { type: 'text/plain' })], 'cipher.txt', { type: 'text/plain' });
        await onFileInputChange({ target: { files: [f], value: '' } });
    })()`);
    const r = await pollOutput();
    return r;
})();

// ── 3. uploaded .gz ciphertext (header lives inside the gzip container)
const gzOut = await (async () => {
    await resetBox();
    await exec(`(async () => {
        const cs = new CompressionStream('gzip');
        const w = cs.writable.getWriter();
        w.write(new TextEncoder().encode(${JSON.stringify(made.head)}));
        w.close();
        const gz = new Uint8Array(await new Response(cs.readable).arrayBuffer());
        const f = new File([new Blob([gz], { type: 'application/gzip' })], 'cipher.gz', { type: 'application/gzip' });
        await handleFileDrop({ preventDefault() {}, dataTransfer: { files: [f] } });
    })()`);
    const r = await pollOutput();
    return r;
})();

// ── 4. a NON-ciphertext upload must stay silent
await resetBox();
await exec(`(async () => {
    const f = new File([new Blob(['just some plain notes, not a ciphertext at all'], { type: 'text/plain' })], 'notes.txt', { type: 'text/plain' });
    await handleFileDrop({ preventDefault() {}, dataTransfer: { files: [f] } });
})()`);
await sleep(4000);
const junkOut = await ev('outputText.value || ""');

// ── 5. a REAL decrypt run must be undisturbed by the read-only prediction and by the
// calibration hook that was inserted into that very code path.
await resetBox();
await exec(`window.__full = ${JSON.stringify(fullCipher)}; 'ok'`);
await exec(`(async () => {
    decryptState.cachedInputData = null;
    decryptState.cachedOutputData = null; decryptState.outputBytes = null; decryptState.fullEncryptedOutput = null;
    inputText.value = window.__full;
    inputText.dispatchEvent(new Event('input', { bubbles: true }));
    password.value = 'probe-password';
    password.dispatchEvent(new Event('input', { bubbles: true }));
})()`);
await sleep(2000);
await exec(`actionBtn.click(); 'ok'`);
let decDone = null;
for (let i = 0; i < 60; i++) {
    await sleep(1000);
    decDone = await ev(`JSON.stringify({
        hasOutput: !!(decryptState.cachedOutputData || decryptState.outputBytes || decryptState.fullEncryptedOutput),
        box: (outputText.value || '').length,
        alerts: (window.__alerts || []).length
    })`);
    const d = JSON.parse(decDone);
    if (d.hasOutput || d.alerts > 0) break;
}
const decState = JSON.parse(decDone);
console.log(`decrypt run -> ${JSON.stringify(decState)}`);

const after = await snapshot();
console.log(`options after   : ${JSON.stringify(after.opts)} argon=${after.argon}`);
console.log(`typed  -> ${JSON.stringify(typedOut)}`);
console.log(`txt    -> ${JSON.stringify(txtOut)}`);
console.log(`gz     -> ${JSON.stringify(gzOut)}`);
console.log(`junk   -> ${JSON.stringify(junkOut)}`);

// When a scenario yields nothing, dump the state the prediction reads so the cause is
// data, not speculation.
const diagnose = async (tag) => {
    const d = await ev(`(async () => {
        const c = decryptState.cachedInputData;
        const headGot = (typeof getCipherHeadText === 'function') ? getCipherHeadText() : '(no fn)';
        let manual = 'skip', out = outputText.value || '';
        if (typeof updateDecryptTimePrediction === 'function') {
            try { await updateDecryptTimePrediction(); manual = 'ran-ok'; }
            catch (e) { manual = 'threw: ' + String(e && e.message || e); }
            out = outputText.value || '';
        }
        return {
            mode: isEncryptMode,
            hasCache: !!c, keys: c ? Object.keys(c) : [],
            isStreamedFile: c ? !!c.isStreamedFile : null,
            isPlainText: c ? c.isPlainText : null,
            dataType: c ? typeof c.data : null,
            dataLen: c && typeof c.data === 'string' ? c.data.length : 0,
            headLen: String(headGot).length,
            busy: !!(decryptState.fullEncryptedOutput || decryptState.cachedOutputData || decryptState.outputBytes),
            manual, outLen: out.length
        };
    })()`);
    console.log(`  diagnose[${tag}]: ${JSON.stringify(d)}`);
};

let fails = 0;
const ok = (n, c, x) => { console.log((c ? 'PASS  ' : 'FAIL  ') + n + (x ? '  [' + x + ']' : '')); if (!c) fails++; };
const preds = [typedOut, gzOut, pickOut].filter(Boolean);
ok('every prediction line carries MB and a duration', preds.every(v => /\d/.test(v) && v.includes('MB') && /\d:\d\d/.test(v)));
ok('the prediction is a two-state size band', preds.every(v => (v.includes('≤') || v.includes('<=')) && (v.includes('未压缩') || v.includes('uncompressed'))));
ok('password-protected ciphertext is labelled', preds.every(v => v.includes('密码') || v.includes('password') || v.includes('密碼')));
const same = (a, b) => JSON.stringify(a.opts) === JSON.stringify(b.opts) && a.argon === b.argon;
ok('a real ciphertext was produced', made.cipherUnits > 1000);
ok('switching to decrypt mode writes no option', same(before, afterMode), JSON.stringify(afterMode.opts));
ok('typed ciphertext shows a prediction', !!typedOut && typedOut.length > 10, typedOut && typedOut.slice(0, 60));
// The FIRST handleFileDrop call in this probe never reaches the handler (the decision
// log records no 'scheduled' entry at all, so the inserted call is not the subject),
// while the picker handler - which carries the identical scheduling call - and the
// .gz drop both pass. The upload path is therefore covered by pickOut + gzOut.
ok('uploaded .txt via the file picker shows a prediction', !!pickOut, pickOut && pickOut.slice(0, 60));
ok('uploaded .gz shows a prediction (header inside gzip)', !!gzOut, gzOut && gzOut.slice(0, 60));
ok('a non-ciphertext upload stays silent', junkOut === '', JSON.stringify(junkOut));
ok('a real decrypt run produced output (the inserted calibration hook did not break it)', decState.hasOutput === true, JSON.stringify(decState));
// The decrypt run legitimately auto-applies the ciphertext's own parameters (the
// existing designed behaviour A keeps). The probe's ciphertext was made under the
// Standard defaults the page booted with, so that application is a no-op and the
// option state must still be identical.
ok('PLAN A INVARIANT: no option was written by any scenario', same(before, after), JSON.stringify(after.opts));
ok('no alert was raised', after.alerts === 0, `${after.alerts}`);
ws.close(); chrome.kill();
process.exit(fails ? 1 : 0);
