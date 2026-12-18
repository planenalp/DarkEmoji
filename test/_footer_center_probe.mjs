// Probe: footer middle (language) button must stay HORIZONTALLY CENTERED of the
// page for every language; the flanking buttons keep the gap and adapt; the
// language dropdown must open centered on the page.
//
// Metrics per locale (footer measured in viewport coordinates):
//   drift   = center(语言按钮) - viewportCenterX  (must be 0 ±1)
//   menuDrift = center(打开的语言下拉) - viewportCenterX (must be 0 ±1)
//   gapL/gapR = distance from flanking button's inner edge to the center
//               button's outer edge (symmetric, positive, stable)
//   order   = About left of language, GitHub right of language (no crossing)
//   overflow= row fits viewport (no horizontal overflow)
// Usage: node test/_footer_center_probe.mjs
const CHROME = 'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe';
const PAGE = 'file:///E:/Coding/DarkEmoji/index.html';
const PORT = 9479;
const { spawn } = await import('node:child_process');
import { rmSync, mkdirSync } from 'node:fs';

const profile = 'E:\\Coding\\DarkEmoji\\_tmp_fcenter_profile';
rmSync(profile, { recursive: true, force: true });
const dlDir = 'E:\\Coding\\DarkEmoji\\_tmp_fcenter_dl';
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
let sess = null;
const send = (method, params = {}) => new Promise((res) => {
    const mid = ++id;
    pending.set(mid, res);
    ws.send(JSON.stringify({ id: mid, method, params, ...(sess ? { sessionId: sess } : {}) }));
});
const exec = async (expression) => {
    const r = await send('Runtime.evaluate', { expression, returnByValue: true, awaitPromise: true });
    if (r.exceptionDetails) throw new Error('page eval: ' + (r.exceptionDetails.exception?.description || 'x'));
    return r.result?.result?.value;
};

sess = (await send('Target.attachToTarget', { targetId: t.id, flatten: true })).result.sessionId;
await send('Runtime.enable');
await send('Page.enable');

let pass = 0, fail = 0;
const ok = (name, cond, extra = '') => {
    if (cond) { pass++; console.log('PASS ' + name); }
    else { fail++; console.log('FAIL ' + name + (extra ? '  << ' + extra : '')); }
};

const measureAt = async (width, label) => {
    await send('Emulation.setDeviceMetricsOverride', {
        width, height: 800, deviceScaleFactor: 2, mobile: width < 700, screenOrientation: { type: 'portraitPrimary' }
    });
    await sleep(250);
    const langs = await exec(`[...document.querySelectorAll('.language-option')].map(o => o.dataset.lang)`);
    for (const lang of langs) {
        const m = await exec(`(async () => {
            window.setLanguage(${JSON.stringify(lang)});
            await new Promise(r => setTimeout(r, 300));
            const link = document.getElementById('languageLink');
            const about = document.querySelector('.footer a[href="about.html"]');
            const gh = document.querySelector('.footer a[href*="github"]');
            const lr = link.getBoundingClientRect();
            const ar = about.getBoundingClientRect();
            const gr = gh.getBoundingClientRect();
            // True centre reference: the content box (layout viewport MINUS
            // the classic scrollbar gutter). documentElement.clientWidth is
            // that box — the same box every centered page element (title,
            // container, footer) centers inside. Using innerWidth/2 would
            // add a constant -scrollbar/2 bias to every locale alike.
            const vc = document.documentElement.clientWidth / 2;
            // open the dropdown on the widest state to measure its center
            languageLink.click();
            await new Promise(r => setTimeout(r, 450));
            const dd = document.getElementById('languageDropdown');
            const dr = dd.getBoundingClientRect();
            const opened = dd.classList.contains('show');
            languageLink.click();
            await new Promise(r => setTimeout(r, 150));
            return {
                lang: ${JSON.stringify(lang)},
                drift: (lr.left + lr.width / 2) - vc,
                menuDrift: opened ? ((dr.left + dr.width / 2) - vc) : null,
                opened,
                gapL: lr.left - ar.right,
                gapR: gr.left - lr.right,
                orderOK: ar.right <= lr.left + 0.5 && gr.left >= lr.right - 0.5,
                overflowOK: ar.left >= -0.5 && gr.right <= document.documentElement.clientWidth + 0.5,
                label: (link.textContent || '').trim()
            };
        })()`);
        ok(`${label}/${m.lang} (${m.label}): middle button centered (drift=${m.drift.toFixed(1)}px)`,
            Math.abs(m.drift) <= 1, JSON.stringify(m));
        ok(`${label}/${m.lang}: dropdown open & centered (menuDrift=${m.menuDrift === null ? 'n/a' : m.menuDrift.toFixed(1)}px)`,
            m.opened === true && m.menuDrift !== null && Math.abs(m.menuDrift) <= 1, JSON.stringify(m));
        ok(`${label}/${m.lang}: flanking gaps positive & symmetric (gapL=${m.gapL.toFixed(1)}, gapR=${m.gapR.toFixed(1)})`,
            m.gapL > 0 && m.gapR > 0 && Math.abs(m.gapL - m.gapR) <= 1.5, JSON.stringify(m));
        ok(`${label}/${m.lang}: row order kept & no horizontal overflow`,
            m.orderOK && m.overflowOK, JSON.stringify(m));
    }
};

await send('Page.navigate', { url: PAGE });
await sleep(4000);

await measureAt(1200, 'desk1200');
await measureAt(390, 'iphone390');

console.log(`\n==== ${pass} PASS / ${fail} FAIL ====`);
ws.close(); chrome.kill();
process.exit(fail ? 1 : 0);
