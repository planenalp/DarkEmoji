// ── notify.js: the page's single floating-hint channel ────────────────────────
// Extracted from index.js (2026-12-18) so every page shares one hint system:
// the same look, the same lifetime tiers, the same hover-pause, one stylesheet.
// Depends on nothing at load time. notify(key, ...) calls window.getTranslation
// at CALL time (provided by language.js); pages without language.js use
// notifyRaw(message) directly.
//
// Loading order (index.html): language.js -> notify.js -> index.js.
//
// Styling (including the theme-aware yellow/black inversion) lives in
// .dark-emoji-toast / #darkEmojiToastContainer in index.css, so the toast
// repaints with the theme instead of using hardcoded colors.

// ---- showToast: lightweight floating hint ----
// opts: { duration: ms base lifetime (default 3000),
//   scaleByLength: true adds +1s per 25 message chars (long RU/KO copies) }.
function showToast(message, type = 'info', opts = {}) {
    try {
        let container = document.getElementById('darkEmojiToastContainer');
        if (!container) {
            container = document.createElement('div');
            container.id = 'darkEmojiToastContainer';
            document.body.appendChild(container);
        }
        const toast = document.createElement('div');
        toast.className = 'dark-emoji-toast';
        // 'type' is kept for call-site compatibility (info / error / warning);
        // all variants share the same theme-inverted look, so it only lands as
        // a data attribute for debugging.
        toast.dataset.toastType = type;
        toast.textContent = message;
        container.appendChild(toast);
        requestAnimationFrame(() => { toast.classList.add('visible'); });

        let lifetime = opts.duration || 3000;
        if (opts.scaleByLength) {
            lifetime += Math.ceil(String(message).length / 25) * 1000;
        }
        let remaining = lifetime;
        let startedAt = Date.now();
        let timer = null;
        let paused = false;
        const dismiss = () => {
            toast.classList.remove('visible');
            setTimeout(() => toast.remove(), 250);
            unwatch();
        };
        const arm = () => {
            if (timer) return;
            paused = false;
            startedAt = Date.now();
            timer = setTimeout(() => { timer = null; dismiss(); }, Math.max(120, remaining));
        };
        arm();
        // Hover-pause WITHOUT taking pointer events: the toast must stay
        // click-through (it floats over the title/mode-button row), so element
        // pointerenter/leave never fire (pointer-events:none). Hit-test the
        // pointer against its rect on document pointermove instead.
        const over = (e) => {
            const r = toast.getBoundingClientRect();
            return e.clientX >= r.left && e.clientX <= r.right && e.clientY >= r.top && e.clientY <= r.bottom;
        };
        const onMove = (e) => {
            if (!document.contains(toast)) return;
            if (over(e)) {
                if (paused) return;
                paused = true;
                if (timer) { clearTimeout(timer); timer = null; }
                remaining -= Date.now() - startedAt;   // keep what the user did not see
            } else if (paused) {
                arm();
            }
        };
        const onLeave = () => { if (paused) arm(); };
        const unwatch = () => {
            document.removeEventListener('pointermove', onMove, true);
            document.removeEventListener('pointerleave', onLeave, true);
        };
        document.addEventListener('pointermove', onMove, true);
        document.addEventListener('pointerleave', onLeave, true);
    } catch (e) {
        console.error('showToast failed:', e);
    }
}
window.showToast = showToast;

// ── notify(): the single alert channel (user decision 2026-12-18) ─────────────
// Every "popup" message of the page (the 26 former alert() sites) flows through
// the top yellow-on-black toast, so nothing ever demands an OK click again.
// All of them are pure notifications (the site uses ZERO confirm dialogs), so
// nothing is lost by dropping modality.
// Tiered lifetime (user-approved):
//   - routine failures (copy/paste/download/read/no-input...)  -> 3s
//   - messages the user must ACT on (file type, password required, self-check
//     failure, gzip unsupported, base64 conversion)              -> 6s
//   - long messages scale +1s per 25 chars (six languages: RU is verbose)
// Hover-pause (desktop): pointing at a toast freezes its countdown; leaving
// resumes with the remaining time — the guarantee alert() gave ("you are
// guaranteed to see it") is preserved for pointer devices without modality.
const NOTIFY_LONG_KEYS = new Set([
    'alertFileTypeNotTxt', 'alertPasswordRequired', 'alertEncryptSelfCheckFailed',
    'alertGzipUnsupported', 'alertBase64ToBinaryFailed',
    'alertEncryptError', 'alertDecryptError', 'alertUnexpectedError'
]);
// Raw-message path: composites like `${getTranslation('alertEncryptError')}:
// ${error.message}` pass the finished string. Same log + toast, 6s tier.
function notifyRaw(message, opts = {}) {
    try {
        const text = String(message);
        // Observability log (test probes read it; a capped string array, no
        // production behaviour depends on it).
        const a = (window.__alerts = window.__alerts || []);
        a.push(text);
        if (a.length > 100) a.shift();
        showToast(text, 'warning', { duration: 6000, scaleByLength: true, ...opts });
    } catch (e) {
        console.error('notifyRaw failed:', e);
    }
}
window.notifyRaw = notifyRaw;
function notify(key, ...args) {
    notifyRaw(window.getTranslation(key, ...args), {
        duration: NOTIFY_LONG_KEYS.has(key) ? 6000 : 3000
    });
}
window.notify = notify;
