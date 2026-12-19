// Add passive touch listeners for potential performance improvement
document.addEventListener('touchstart', function() {}, { passive: true });
document.addEventListener('touchend', function() {}, { passive: true });
document.addEventListener('touchcancel', function() {}, { passive: true });

// DOM Elements
const encryptBtn = document.getElementById('encryptBtn');
const decryptBtn = document.getElementById('decryptBtn');
const inputText = document.getElementById('inputText');
const outputText = document.getElementById('outputText');
const actionBtn = document.getElementById('actionBtn');
const fileDropArea = document.getElementById('fileDropArea');
let fileInput = document.getElementById('fileInput');
const downloadFileArea = document.getElementById('downloadFileArea');
const password = document.getElementById('password');
const cipherSubtitle = document.getElementById('cipherSubtitle');
const cipherMenu = document.getElementById('cipherMenu');
const basicBtn = document.getElementById('basicBtn');
const maxBtn = document.getElementById('maxBtn');
const customBtn = document.getElementById('customBtn');
const title = document.querySelector('.title');

// File-size guard (bytes). Measured: incompressible files expand ~6-8x,
// and encryption holds the whole emoji ciphertext in memory (~60x peak memory)
// (58MB -> 3.5GB peak / 18s). Over the threshold we block, to avoid the tab being OOM-killed.
// No size blocking; encryption shows the predicted ciphertext size in the Output box.
const PREDICT_DEBOUNCE_MS = 250;

// Inline length cap for encryption results (string length = UTF-16 units).
// Measured (local Chrome, large viewport): 50k-char ciphertext in a textarea ~250ms worst frame, ~90ms decrypt;
// 300k-char decrypt ~340ms; 1.2M-char decrypt 10.8s with visible jank.
// So 50k is the cutoff: below it show full text + one-click copy, above it show a preview and suggest download.
const INLINE_CIPHER_LIMIT = 50000;

// v6 compression-skip whitelist: formats whose payload is already entropy-coded (media/archives),
// where deflate spends time for ~0 gain. This is an encryption-side policy hint only: the choice
// is recorded as the envelope's method byte and the decrypter honours that byte, never the name.
// A wrong entry here can only waste bytes/time, never break decryption.
// tar/bmp/wav/raw/svg are deliberately NOT on the list — they compress well.
const COMPRESS_SKIP_EXT = new Set([
    'jpg', 'jpeg', 'png', 'webp', 'heic', 'heif', 'avif',
    'mp4', 'm4v', 'mov', 'mkv', 'avi', 'webm', 'flv', 'ts', 'wmv',
    'mp3', 'aac', 'm4a', 'flac', 'ogg', 'opus', 'wma',
    'zip', '7z', 'rar', 'gz', 'bz2', 'xz', 'zst'
]);

function shouldSkipCompression(filename) {
    if (!filename) return false;
    const dot = filename.lastIndexOf('.');
    if (dot < 0 || dot === filename.length - 1) return false;
    return COMPRESS_SKIP_EXT.has(filename.slice(dot + 1).toLowerCase());
}
const container = document.querySelector('.container'); // Get container element

// New Option Groups
const optionAlgorithmContainer = document.getElementById('optionAlgorithm');
const optionKdfContainer = document.getElementById('optionKdf');
const optionArgon2MemContainer = document.getElementById('optionArgon2Mem');
const optionIterationsLabelEl = document.getElementById('optionIterationsLabel');
const optionArgon2MemLabelEl = document.getElementById('optionArgon2MemLabel');
const optionIterationsContainer = document.getElementById('optionIterations');
const optionBaseContainer = document.getElementById('optionBase');
const optionEmojiContainer = document.getElementById('optionEmojiVersion');

// Button groups
const inputButtons = {
    expand: document.getElementById('inputExpand'),
    paste: document.getElementById('inputPaste'),
    clear: document.getElementById('inputClear')
};

const outputButtons = {
    expand: document.getElementById('outputExpand'),
    copy: document.getElementById('outputCopy'),
    clear: document.getElementById('outputClear')
};

const passwordButtons = {
    copy: document.getElementById('passwordCopy'),
    paste: document.getElementById('passwordPaste'),
    clear: document.getElementById('passwordClear'),
    generate: document.getElementById('passwordGenerate')
};

// Mode state
let isEncryptMode = true;

// Smallest Emoji version per base (measured over the 13 libraries: min average bytes of the cheapest baseN glyphs).
// On ties pick the oldest version (same size, but older = better compatibility):
// - Base64-512: all 13 versions tie (cheapest glyphs identical) -> oldest v4.0
// - Base1024: v12.0-v18.0 tie (59x3B + 965x4B); earlier versions mix in 5-7 byte glyphs -> oldest v12.0
// - Base2048: v18.0 uniquely optimal (avg 5.48B; v4.0 up to 8.09B)
// Update this table from measurements when adding/removing Emoji versions.
const OPTIMAL_EMOJI_FOR_BASE = {
    Base64: 'Emoji-v4.0',
    Base128: 'Emoji-v4.0',
    Base256: 'Emoji-v4.0',
    Base512: 'Emoji-v4.0',
    Base1024: 'Emoji-v12.0',
    Base2048: 'Emoji-v18.0'
};

// ======== Presets: the three top buttons Standard / Max / Custom ========
const PRESET_STANDARD = { encrypt: 'AES-256-GCM', kdf: 'PBKDF2', iterations: 'Iterations-1M', argon2Mem: 'Argon2id-64', encode: 'Base1024', emoji: 'Emoji-v12.0' };
const PRESET_MAX = { encrypt: 'AES-256-GCM', kdf: 'Argon2id', iterations: 'Iterations-1M', argon2Mem: 'Argon2id-2048', encode: 'Base1024', emoji: 'Emoji-v12.0' };
// Custom's first-click defaults: AES + PBKDF2 100k + Base64 + Emoji v4.0; afterwards the last custom selection is remembered
const CUSTOM_DEFAULT_STATE = { encrypt: 'AES-256-GCM', kdf: 'PBKDF2', iterations: 'Iterations-100k', argon2Mem: 'Argon2id-64', encode: 'Base64', emoji: 'Emoji-v4.0' };
let activePreset = 'standard'; // 'standard' | 'max' | 'custom'
let customSnapshot = null;

// Cipher state (page-open default = Standard tier)
let currentEncrypt = PRESET_STANDARD.encrypt;
let currentIterations = PRESET_STANDARD.iterations;
let currentKdf = PRESET_STANDARD.kdf;
let currentArgon2Mem = PRESET_STANDARD.argon2Mem;
let currentEncode = PRESET_STANDARD.encode;
let currentEmoji = PRESET_STANDARD.emoji;

// Theme state: the stored value only exists after the user manually toggles
// the theme. With nothing stored, we follow the system preference (see the
// matchMedia listener near the theme-switch code).
function systemPrefersDark() {
    return !(window.matchMedia && window.matchMedia('(prefers-color-scheme: light)').matches);
}
let isDarkTheme = localStorage.getItem('theme')
    ? localStorage.getItem('theme') !== 'light'
    : systemPrefersDark();

// State for preserving content across modes
const encryptState = { input: '', output: '', password: '', cachedInputData: null, fullEncryptedOutput: null, outputParts: null, outputCompact: null };
// Mirror of emojiCipher.js's MAX_SINGLE_BLOB_BYTES: Chromium cannot read/stream/download
// one Blob above ~512 MiB (448 MiB works, 512 MiB fails with a network error). Above this
// ceiling outputs stay as Blob parts and are streamed to disk via File System Access.
const SAFE_SINGLE_BLOB_BYTES = 384 * 1024 * 1024;
// Pasted-text (no real file) encryption stores this filename in the envelope header;
// decryption shows the body inline for it (a real uploaded file shows "restored: name" instead).
const PASTED_TEXT_NAMES = new Set(['Text.txt']);
const decryptState = { input: '', output: '', password: '', cachedInputData: null, fullEncryptedOutput: null, outputBytes: null };

// Separate progress element variables for encrypt and decrypt state
let encryptProgressElement = null; 
let decryptProgressElement = null;

// Performance-related variables
let devicePerformanceLevel = null; // stores the device performance level
let optimalChunkSize = 500; // default medium value
let optimalDisplayChunkSize = 40; // default display chunk size
let optimalConcatChunkSize = 1000; // default string concat chunk size
let hasMeasuredPerformance = false; // whether performance has been measured

// Device performance detection
function detectDevicePerformance() {
    // Return the cached result if already measured
    if (devicePerformanceLevel !== null) {
        return devicePerformanceLevel;
    }
    
    const start = performance.now();
    
    // Run a simple benchmark
    let sum = 0;
    for (let i = 0; i < 1000000; i++) {
        sum += i;
    }
    
    // Add a string-processing test
    let str = "";
    for (let i = 0; i < 10000; i++) {
        str += "a";
    }
    
    // Also test array operations
    const arr = new Array(100000);
    for (let i = 0; i < 100000; i++) {
        arr[i] = i;
    }
    
    const duration = performance.now() - start;
    
    // Classify from the benchmark result
    if (duration < 30) {
        devicePerformanceLevel = 'high';
    } else if (duration < 80) {
        devicePerformanceLevel = 'medium';
    } else {
        devicePerformanceLevel = 'low';
    }
    
    return devicePerformanceLevel;
}

// Set the optimal chunk size from device performance
function getOptimalChunkSizes() {
    if (hasMeasuredPerformance) {
        return {
            processChunkSize: optimalChunkSize,
            displayChunkSize: optimalDisplayChunkSize,
            concatChunkSize: optimalConcatChunkSize
        };
    }
    
    const performance = detectDevicePerformance();
    
    switch (performance) {
        case 'high':
            optimalChunkSize = 5000;
            optimalDisplayChunkSize = 200;
            optimalConcatChunkSize = 10000;
            break;
        case 'medium':
            optimalChunkSize = 1000;
            optimalDisplayChunkSize = 100;
            optimalConcatChunkSize = 4000;
            break;
        case 'low':
            optimalChunkSize = 250;
            optimalDisplayChunkSize = 40;
            optimalConcatChunkSize = 1000;
            break;
        default:
            // Keep defaults unchanged
            break;
    }
    
    hasMeasuredPerformance = true;
    
    
    return {
        processChunkSize: optimalChunkSize,
        displayChunkSize: optimalDisplayChunkSize,
        concatChunkSize: optimalConcatChunkSize
    };
}

// Run one performance measurement on initial page load
document.addEventListener('DOMContentLoaded', () => {
    // Defer the measurement so the page finishes loading first
    setTimeout(() => {
        getOptimalChunkSizes();
    }, 1000);
    
    // ... other existing DOMContentLoaded handling ...
});

// Get references to the new spans in the combined button
const inputPasteBtn = document.getElementById('inputPaste');
const pasteTextSpan = inputPasteBtn.querySelector('.paste-text');
const copyTextSpan = inputPasteBtn.querySelector('.copy-text');
const pastedTextSpan = inputPasteBtn.querySelector('.pasted-text');
const copiedTextSpan = inputPasteBtn.querySelector('.copied-text');

// --- References for Password Combined Button ---
const passwordPasteBtn = document.getElementById('passwordPaste');
const pwdPasteTextSpan = passwordPasteBtn.querySelector('.paste-text');
const pwdCopyTextSpan = passwordPasteBtn.querySelector('.copy-text');
const pwdPastedTextSpan = passwordPasteBtn.querySelector('.pasted-text');
const pwdCopiedTextSpan = passwordPasteBtn.querySelector('.copied-text');

// --- References for Password Visibility Button ---
const passwordCopyBtn = document.getElementById('passwordCopy');
const emptyTextSpan = passwordCopyBtn.querySelector('.empty-text');
const showTextSpan = passwordCopyBtn.querySelector('.show-text');
const hideTextSpan = passwordCopyBtn.querySelector('.hide-text');

// Function to set the language - REMOVED (Now global: window.setLanguage)

// Function to toggle language dropdown - REMOVED (Now global: window.toggleLanguageDropdown)

// Helper function to close dropdowns - MODIFIED (Language part handled in language.js)
function closeDropdowns() {
    if (cipherMenu) cipherMenu.classList.remove('show');
    if (window.languageDropdown.classList.contains('show')) window.languageDropdown.classList.remove('show'); // Call global language dropdown if exists
    // The download choices menu belongs to the same family. Its dismiss path is the
    // document-level click listener, but the expand / show-hide toggles call
    // e.stopPropagation(), so that listener never fires for them and the menu stayed
    // open while the section they sit in reflowed. Closing it here gives those buttons
    // the same "click anywhere else ends the menu" behaviour as the rest of the page.
    closeDownloadMenu();
}

// Function to update the combined input button state (Paste/Copy)
function updateInputButtonState() {
    const isEmpty = inputText.value.trim() === '';
    
    // Set default state visibility
    pasteTextSpan.style.opacity = isEmpty ? '1' : '0';
    pasteTextSpan.style.pointerEvents = isEmpty ? 'auto' : 'none';
    copyTextSpan.style.opacity = isEmpty ? '0' : '1';
    copyTextSpan.style.pointerEvents = isEmpty ? 'none' : 'auto';

    // Ensure success states are hidden
    pastedTextSpan.style.opacity = '0';
    pastedTextSpan.style.pointerEvents = 'none';
    copiedTextSpan.style.opacity = '0';
    copiedTextSpan.style.pointerEvents = 'none';
    
    // Remove overall success class if present
    inputPasteBtn.classList.remove('is-success'); 
}

// Function to update the combined password button state (Paste/Copy)
function updatePasswordButtonState() {
    const isEmpty = password.value.trim() === '';

    // Set default state visibility
    pwdPasteTextSpan.style.opacity = isEmpty ? '1' : '0';
    pwdPasteTextSpan.style.pointerEvents = isEmpty ? 'auto' : 'none';
    pwdCopyTextSpan.style.opacity = isEmpty ? '0' : '1';
    pwdCopyTextSpan.style.pointerEvents = isEmpty ? 'none' : 'auto';

    // Ensure success states are hidden
    pwdPastedTextSpan.style.opacity = '0';
    pwdPastedTextSpan.style.pointerEvents = 'none';
    pwdCopiedTextSpan.style.opacity = '0';
    pwdCopiedTextSpan.style.pointerEvents = 'none';

    // Remove overall success class if present
    passwordPasteBtn.classList.remove('is-success');
    
    // Also reset the original Copy button (button 1)
    passwordButtons.copy.classList.remove('is-success'); 
}

// Function to update the password visibility button state
function updatePasswordVisibilityState() {
    const isEmpty = password.value.trim() === '';
    const isVisible = password.type === 'text';

    // Reset all states
    emptyTextSpan.style.opacity = '0';
    emptyTextSpan.style.pointerEvents = 'none';
    showTextSpan.style.opacity = '0';
    showTextSpan.style.pointerEvents = 'none';
    hideTextSpan.style.opacity = '0';
    hideTextSpan.style.pointerEvents = 'none';

    if (isEmpty) {
        // Show Empty state
        emptyTextSpan.style.opacity = '1';
        emptyTextSpan.style.pointerEvents = 'auto';
    } else if (isVisible) {
        // Show Hide state
        hideTextSpan.style.opacity = '1';
        hideTextSpan.style.pointerEvents = 'auto';
    } else {
        // Show Show state
        showTextSpan.style.opacity = '1';
        showTextSpan.style.pointerEvents = 'auto';
    }
}

// Update subtitle text
function updateSubtitle() {
    let shortEncrypt = String(currentEncrypt || '');
    if (shortEncrypt.startsWith('AES')) {
        shortEncrypt = 'AES';
    } else if (shortEncrypt.startsWith('ChaCha')) {
        shortEncrypt = 'ChaCha';
    }
    const isArgon = currentKdf === 'Argon2id';
    const kdfName = isArgon ? 'Argon2id' : 'PBKDF2';
    const kdfCost = isArgon
        ? String(currentArgon2Mem || 'Argon2id-64').replace('Argon2id-', '') + ' MB'
        : String(currentIterations || '').replace('Iterations-', '');
    cipherSubtitle.textContent = `| ${shortEncrypt} | ${kdfName} | ${kdfCost} | ${String(currentEncode || '')} | ${String(currentEmoji || '').replace('Emoji-', '')} |`;

}

// ======== Preset logic ========
function captureCustomState() {
    customSnapshot = {
        encrypt: currentEncrypt, kdf: currentKdf,
        iterations: currentIterations, argon2Mem: currentArgon2Mem,
        encode: currentEncode, emoji: currentEmoji
    };
}

function updatePresetButtons() {
    basicBtn.classList.toggle('active', activePreset === 'standard');
    maxBtn.classList.toggle('active', activePreset === 'max');
    customBtn.classList.toggle('active', activePreset === 'custom');
}

// Sync current state to all option rows + preset buttons + mutual-exclusion visibility + subtitle
function syncCipherOptionUI() {
    setActiveOption(optionAlgorithmContainer, currentEncrypt);
    setActiveOption(optionIterationsContainer, currentIterations);
    setActiveOption(optionBaseContainer, currentEncode);
    setActiveOption(optionEmojiContainer, currentEmoji);
    setActiveOption(optionKdfContainer, currentKdf);
    setActiveOption(optionArgon2MemContainer, currentArgon2Mem || 'Argon2id-64');
    updatePresetButtons();
    syncOptionExclusionState();
    updateSubtitle();
}

function applyPresetState(state, presetName) {
    currentEncrypt = state.encrypt;
    currentKdf = state.kdf;
    currentIterations = state.iterations;
    currentArgon2Mem = state.argon2Mem;
    currentEncode = state.encode;
    currentEmoji = state.emoji;
    activePreset = presetName;
    syncCipherOptionUI();
}

// Whether the current selection exactly matches a preset (compares only that KDF's cost: PBKDF2 iterations, Argon2id memory)
function matchesPreset(p) {
    if (currentEncrypt !== p.encrypt) return false;
    if (currentKdf !== p.kdf) return false;
    if (currentKdf === 'PBKDF2') {
        if (currentIterations !== p.iterations) return false;
    } else if (currentArgon2Mem !== p.argon2Mem) {
        return false;
    }
    return currentEncode === p.encode && currentEmoji === p.emoji;
}

// Called after any option change: light up Standard/Max on match; otherwise enter Custom and snapshot the selection
function recomputePresetFromOptions() {
    if (matchesPreset(PRESET_STANDARD)) {
        activePreset = 'standard';
    } else if (matchesPreset(PRESET_MAX)) {
        activePreset = 'max';
    } else {
        activePreset = 'custom';
        captureCustomState();
    }
    updatePresetButtons();
    updateSubtitle();
}

// Initialize menu state: page opens on Standard by default
function initializeMenuState() {
    customSnapshot = null;
    applyPresetState(PRESET_STANDARD, 'standard');
}

// Toggle the dropdown: the whole subtitle row is clickable (including blank space outside text/menu)
const subtitleContainerEl = cipherSubtitle.closest('.subtitle-container');
if (subtitleContainerEl) {
    subtitleContainerEl.addEventListener('click', (e) => {
        if (e.target.closest('#cipherMenu')) return; // clicking inside the menu does not toggle
        e.stopPropagation();
        cipherMenu.classList.toggle('show');
        // Close language dropdown if open
        if (window.languageDropdown && window.languageDropdown.classList.contains('show')) {
            window.languageDropdown.classList.remove('show');
        }
    });
}

// The three top buttons: Standard / Max / Custom
basicBtn.addEventListener('click', () => {
    applyPresetState(PRESET_STANDARD, 'standard');
    onEncryptionOptionsChanged();
});

maxBtn.addEventListener('click', () => {
    applyPresetState(PRESET_MAX, 'max');
    onEncryptionOptionsChanged();
});

customBtn.addEventListener('click', () => {
    if (activePreset === 'custom') return; // already Custom, don't reset the selection
    applyPresetState(customSnapshot || CUSTOM_DEFAULT_STATE, 'custom');
    onEncryptionOptionsChanged();
});

// Helper function to set the active button in an option group
function setActiveOption(container, value) {
    if (!container) return;
    const buttons = container.querySelectorAll('.mode-btn-menu');
    buttons.forEach(btn => {
        btn.classList.toggle('active', btn.dataset.value === value);
    });
}

// Adaptive single slot: PBKDF2 shows "Iteration Count", Argon2id shows "Argon2id Memory" in the same spot
// The Argon2id memory row is hidden by CSS (#optionArgon2Mem* display:none), so
// showing it writes the element's natural display value -- NOT '' (that would
// fall back to the CSS display:none and keep it hidden). The iterations row has
// no CSS display rule, so '' correctly reverts it to its natural value.
function syncKdfRowsVisibility() {
    const isArgon = currentKdf === 'Argon2id';
    if (optionIterationsLabelEl) optionIterationsLabelEl.style.display = isArgon ? 'none' : '';
    if (optionIterationsContainer) optionIterationsContainer.style.display = isArgon ? 'none' : '';
    if (optionArgon2MemLabelEl) optionArgon2MemLabelEl.style.display = isArgon ? 'block' : 'none';
    if (optionArgon2MemContainer) optionArgon2MemContainer.style.display = isArgon ? 'inline-flex' : 'none';
}

function syncOptionExclusionState() {
    // v4.0 has 2115 entries (>2048) and supports Base2048, so no version/base mutual exclusion is needed
    syncKdfRowsVisibility();
}

// Helper function to set up option group behavior
function setupOptionGroup(container, callback) {
    if (!container) return;
    container.addEventListener('click', (e) => {
        const targetButton = e.target.closest('.mode-btn-menu');
        if (!targetButton) return;

        const value = targetButton.dataset.value;
        if (!value) return;

        // Update active state within the group
        setActiveOption(container, value);

        // Call the callback to update the state variable (currentEncrypt or currentEncode)
        if (callback) {
            callback(value);
        }
        
        // Re-evaluate the preset after any option change (switch back on Standard/Max match, else record Custom)
        recomputePresetFromOptions();
        onEncryptionOptionsChanged();
    });
}

// Event listeners for new option groups
setupOptionGroup(optionKdfContainer, (value) => {
    currentKdf = value;
    if (value === 'Argon2id') {
        currentArgon2Mem = currentArgon2Mem || 'Argon2id-64';
        setActiveOption(optionArgon2MemContainer, currentArgon2Mem);
    }
    syncKdfRowsVisibility();
    updateSubtitle();
});

setupOptionGroup(optionArgon2MemContainer, (value) => {
    currentArgon2Mem = value;
    currentKdf = 'Argon2id';
    setActiveOption(optionKdfContainer, 'Argon2id');
    syncKdfRowsVisibility();
    updateSubtitle();
});

setupOptionGroup(optionAlgorithmContainer, (value) => {
    currentEncrypt = value;
    updateSubtitle();
});

setupOptionGroup(optionIterationsContainer, (value) => {
    currentIterations = value;
    updateSubtitle();
});

setupOptionGroup(optionBaseContainer, (value) => {
    currentEncode = value;
    // Selecting a base auto-switches to its smallest Emoji version; ties pick the oldest.
    const optimalVersion = OPTIMAL_EMOJI_FOR_BASE[value];
    if (optimalVersion && currentEmoji !== optimalVersion) {
        currentEmoji = optimalVersion;
        setActiveOption(optionEmojiContainer, currentEmoji);
    }
    updateSubtitle();
});

setupOptionGroup(optionEmojiContainer, (value) => {
    currentEmoji = value;
    // Every version's size-optimal base is Base1024 (alphabet = the 1024 cheapest glyphs of that version);
    // selecting any version auto-switches to Base1024; a manual base change is allowed until you re-select a version.
    currentEncode = 'Base1024';
    setActiveOption(optionBaseContainer, currentEncode);
});

// Close dropdown when clicking outside (Handles BOTH menus now)
document.addEventListener('click', (e) => {
    const target = e.target;

    // Close cipher menu if click is outside subtitle container AND not the subtitle itself
    if (cipherMenu && cipherSubtitle && !target.closest('.subtitle-container') && !target.isEqualNode(cipherSubtitle)) {
        cipherMenu.classList.remove('show');
    }

    // Close language menu if click is outside language selector AND not the language link itself
});

// Mode switch functionality
// IMPORTANT: Make isEncryptMode global so language.js can access it for switchMode call
window.isEncryptMode = isEncryptMode;
// IMPORTANT: Make switchMode global so language.js can call it
window.switchMode = switchMode;

// Toggle encrypt/decrypt mode: save current mode state, restore the target's, refresh placeholders and button states
function switchMode(mode, saveState = true) {
    const targetEncrypt = (mode === 'encrypt');

    if (saveState) {
        // Save the current mode's input/output/password
        if (isEncryptMode) {
            encryptState.input = inputText.value;
            encryptState.output = outputText.value;
            encryptState.password = password.value;
        } else {
            decryptState.input = inputText.value;
            decryptState.output = outputText.value;
            decryptState.password = password.value;
        }
    }

    isEncryptMode = targetEncrypt;
    window.isEncryptMode = isEncryptMode;
    // Invalidate any in-flight live preview when switching modes
    __livePreviewToken++;
    __livePreviewActive = false;

    // Button active states
    encryptBtn.classList.toggle('active', isEncryptMode);
    decryptBtn.classList.toggle('active', !isEncryptMode);

    // The main button icon follows the mode: encrypt / decrypt (two always-present spans, only the class toggles)
    actionBtn.classList.toggle('decrypt-mode', !isEncryptMode);

    // Accessible names (screen reader / hover) for icon-only buttons follow the mode
    const __actionLabel = (window.getTranslation
        ? window.getTranslation(isEncryptMode ? 'ariaEncryptMode' : 'ariaDecryptMode')
        : (isEncryptMode ? 'Encrypt' : 'Decrypt'));
    actionBtn.setAttribute('aria-label', __actionLabel);
    actionBtn.setAttribute('title', __actionLabel);

    // Restore the target mode's saved content.
    // Key: if that mode uploaded a file before, keep cachedInputData and restore the "uploaded" view,
    // otherwise the "Uploaded [xxx] (size)" display text would be treated as the content to encrypt/decrypt.
    const incomingState = isEncryptMode ? encryptState : decryptState;
    const cached = incomingState.cachedInputData;
    // A file is "in the box" in ANY of its storage forms: heap bytes (bytes), a heap
    // string (data), the decrypt-side streaming form (isStreamedFile) or the
    // encrypt-side streaming form (isStreamedEncryptFile: files over 8 MiB are kept as
    // a File handle only — data and bytes are BOTH null by design). Missing the last
    // form made big-file switch-back take the "plain text" branch: the box unlocked
    // (user could type into the "Uploaded [...]" caption) and the live preview then
    // treated that caption as the input text.
    const hasUploadedFile = !!(cached && (cached.data || cached.bytes
        || cached.isStreamedFile || cached.isStreamedEncryptFile));

    if (saveState) {
        if (hasUploadedFile) {
            inputText.value = incomingState.input || `Uploaded [${cached.filename}] (${cached.sizeInMB}MB)`;
            inputText.readOnly = true;
            inputText.classList.add('filename-display');
        } else {
            inputText.value = incomingState.input || '';
            inputText.readOnly = false;
            inputText.classList.remove('filename-display');
        }
        outputText.value = incomingState.output || '';
        password.value = incomingState.password || '';
    } else {
        // Don't save state (e.g. language switch): only sync read-only/filename styling, keep content
        if (hasUploadedFile) {
            inputText.readOnly = true;
            inputText.classList.add('filename-display');
        } else {
            inputText.readOnly = false;
            inputText.classList.remove('filename-display');
        }
    }
    // Note: never clear incomingState.cachedInputData here (the file would be lost on switch-back)

    // Placeholder text and data-translate-key
    const inputKey = isEncryptMode ? 'inputPlaceholderEncrypt' : 'inputPlaceholderDecrypt';
    const outputKey = isEncryptMode ? 'outputPlaceholderEncrypt' : 'outputPlaceholderDecrypt';
    inputText.setAttribute('data-translate-key', inputKey);
    inputText.placeholder = window.getTranslation(inputKey);
    outputText.setAttribute('data-translate-key', outputKey);
    outputText.placeholder = window.getTranslation(outputKey);

    // Refresh button and subtitle states
    updateSubtitle();
    updateInputButtonState();
    updatePasswordButtonState();
    updatePasswordVisibilityState();
    // Retire any in-flight prediction (it may finish after the mode changed and would
    // otherwise write its text into the other mode's Output box). Pending timers are
    // replaced by the target-mode schedule below.
    cancelPendingPredictions();
    // Both modes keep a read-only prediction when there is no real result yet. Refresh it on
    // switch-back: releasing a large cached result on the other mode clears its Output box, and
    // an uploaded file or typed plaintext should then show its preview/prediction again.
    if (isEncryptMode) {
        if (!hasEncryptCipherResult()) {
            if (hasUploadedFile) scheduleEncryptedSizePrediction();
            else if (inputText.value.trim()) scheduleLiveEmojiPreview();
        }
    } else {
        scheduleDecryptTimePrediction();
    }
}



// === Encrypted output size prediction (by current algorithm/base, shown in the Output box) ===
let __predictTimer = null;
let __predictSeq = 0;
async function estimateCompressedBytes(file) {
    // Whitelisted (already-compressed) extensions skip compression in v6: estimate at raw size
    if (shouldSkipCompression(file.name)) return { payload: file.size, skipCompress: true };
    // Sample the middle chunk and deflate it once to estimate the overall ratio (far more accurate than a guess)
    const sampleSize = Math.min(file.size, 2 * 1024 * 1024);
    if (!sampleSize) return { payload: 0, skipCompress: false };
    if (typeof CompressionStream === 'undefined') return { payload: file.size, skipCompress: false };
    try {
        const start = Math.max(0, Math.floor((file.size - sampleSize) / 2));
        const buf = await file.slice(start, start + sampleSize).arrayBuffer();
        const cs = new CompressionStream('deflate');
        const writer = cs.writable.getWriter();
        writer.write(new Uint8Array(buf));
        writer.close();
        const out = await new Response(cs.readable).arrayBuffer();
        const ratio = out.byteLength / sampleSize;
        // v6.1 probe fallback: the encryptor falls back to method=0 when deflate doesn't pay,
        // so a near-1.0 sample ratio means the real output is the RAW size (plus tags), not
        // ratio × size — predict the fallback outcome, otherwise the estimate undershoots.
        if (ratio >= 0.985) return { payload: file.size, skipCompress: false };
        return { payload: Math.min(file.size, Math.max(256, file.size * ratio)), skipCompress: false };
    } catch (e) {
        console.warn('Compression-ratio sampling failed, estimating uncompressed:', e);
        return { payload: file.size, skipCompress: false };
    }
}

function getPredictionOptions() {
    const algorithm = getSelectedOptionValue('algorithm');
    const baseValue = optionBaseValueMap[getSelectedOptionValue('base')] || 64;
    return { algorithm, baseValue };
}

// Human duration, locale-neutral: "0:07" (<1h) or "1:24:05" — no unit words needed per language.
function formatDurationShort(ms) {
    if (!Number.isFinite(ms) || ms < 0) return '?';
    const total = Math.max(1, Math.round(ms / 1000));
    const h = Math.floor(total / 3600), m = Math.floor((total % 3600) / 60), s = total % 60;
    const pad = (n) => String(n).padStart(2, '0');
    return h > 0 ? `${h}:${pad(m)}:${pad(s)}` : `${m}:${pad(s)}`;
}

// --- Duration calibration (measured on THIS device, never guessed from UA/hardware) ---
// The persistent worker holds ONE encrypt session; real encryption, the live preview and
// the calibration benchmarks all run encrypt() on it — serialize every entry point.
let __encSessionLock = Promise.resolve();
function withEncSessionLock(fn) {
    const run = __encSessionLock.then(fn, fn);
    __encSessionLock = run.then(() => {}, () => {});
    return run;
}

// Tiered sources, best wins: real encryption run (exact) > two-point micro-benchmark
// (empty run = KDF/setup fixed cost, 4 MiB run = streaming throughput, both through the
// REAL pipeline) > persisted previous-session numbers (TTL 7 days) > formula defaults.
// Fixed cost is tracked per KDF configuration (PBKDF2 iterations / Argon2id tier change
// it by orders of magnitude), throughput is configuration-independent.
const CALIB_STORE_KEY = 'darkemojiEncCalibV1';
const CALIB_TTL_MS = 7 * 24 * 3600 * 1000;
const CALIB_BENCH_BYTES = 4 * 1024 * 1024;
const __calib = {
    encBps: 6 * 1024 * 1024,          // streaming encrypt bytes/s (measured replaces this)
    decBps: 5 * 1024 * 1024,          // streaming decrypt bytes/s (measured replaces this)
    gzBps: 40 * 1024 * 1024,          // gzip bytes/s
    fixedMs: {},                      // per KDF-config key -> measured fixed cost
    benchKey: null,                   // which config encBps was measured under (session info)
    source: 'default',
};
// Rough pre-measurement estimate of the per-run fixed cost (KDF + setup), same order of
// magnitude across devices; replaced by the measured value as soon as it exists.
function currentKdfConfigKey() {
    // getSelectedOptionValue('kdf') already yields the tier: 'PBKDF2' or 'Argon2id-<MiB>'
    const kdf = getSelectedOptionValue('kdf');
    if (/^Argon2id-\d+$/.test(kdf)) return kdf;
    return `PBKDF2|${getSelectedOptionValue('iterations')}`;
}
// High-cost KDF tiers: Argon2id 1024/2048 MiB (1-2 GiB of memory for a single derivation;
// low-memory devices may fail or crash) and PBKDF2 50M iterations (several seconds per
// derivation). On these tiers the live preview and the background calibration never run a
// real KDF: the Output box shows the arithmetic size/time prediction only, with the tier
// warning appended. One uniform rule on every device (no device detection).
// Keys match currentKdfConfigKey(); the decrypt side composes 'PBKDF2|' + header.iterationKey.
const HIGH_COST_KDF_TIERS = {
    'Argon2id-1024': 'argon-1g',
    'Argon2id-2048': 'argon-2g',
    'PBKDF2|Iterations-50M': 'pbkdf2-50m',
};
function highCostKdfTier(kdfKey) {
    return HIGH_COST_KDF_TIERS[kdfKey] || null;
}
function currentHighCostKdfTier() {
    return highCostKdfTier(currentKdfConfigKey());
}
// Factual warning copy appended to predictions: both Argon2id tiers share one key ({0} = the
// memory size in GB), PBKDF2 50M has its own.
function highCostKdfWarning(tier) {
    if (tier === 'argon-1g') return window.getTranslation('predArgonMemWarn', '1');
    if (tier === 'argon-2g') return window.getTranslation('predArgonMemWarn', '2');
    if (tier === 'pbkdf2-50m') return window.getTranslation('predPbkdf2SlowWarn');
    return '';
}
function fixedCostEstimateMs(key) {
    const m = measuredFixedMs(key);
    if (m !== null) return m;
    const am = /^Argon2id-(\d+)$/.exec(key);
    if (am) return 150 + Number(am[1]) * 0.8; // 64 MiB ≈ 200ms desktop, 1 GiB ≈ 1s
    const im = /\|Iterations-(\d+)([kM]?)$/.exec(key);
    if (im) {
        const n = Number(im[1]) * (im[2] === 'M' ? 1000 : 1); // -> thousands of iterations
        return 150 + Math.max(0.1, n / 1000) * 120; // PBKDF2-SHA256 ≈ 120ms per 1M iterations
    }
    return 250;
}
function measuredFixedMs(key) {
    const v = __calib.fixedMs[key];
    return (typeof v === 'number' && v > 50 && v < 600000) ? v : null;
}
let __calibPromise = null;
const __calibReruns = new Set();
(function loadStoredCalib() {
    try {
        const raw = localStorage.getItem(CALIB_STORE_KEY);
        if (!raw) return;
        const c = JSON.parse(raw);
        if (!c || Date.now() - (c.ts || 0) > CALIB_TTL_MS) return;
        const enc = Number(c.encBps), gz = Number(c.gzBps), dec = Number(c.decBps);
        if (enc > 0.5 * 1024 * 1024 && enc < 50 * 1024 * 1024) { __calib.encBps = enc; __calib.source = 'stored'; }
        if (dec > 0.5 * 1024 * 1024 && dec < 50 * 1024 * 1024) __calib.decBps = dec;
        if (gz > 4 * 1024 * 1024 && gz < 800 * 1024 * 1024) __calib.gzBps = gz;
        if (c.fixedMs && typeof c.fixedMs === 'object') {
            for (const [k, v] of Object.entries(c.fixedMs)) {
                if (typeof v === 'number' && v > 50 && v < 600000) __calib.fixedMs[k] = v;
            }
        }
    } catch (e) { /* private mode etc.: defaults stay */ }
})();
function saveCalib() {
    try {
        localStorage.setItem(CALIB_STORE_KEY, JSON.stringify({
            encBps: __calib.encBps, decBps: __calib.decBps, gzBps: __calib.gzBps, fixedMs: __calib.fixedMs, ts: Date.now(),
        }));
    } catch (e) { /* ignore */ }
}
// Called after a REAL encryption succeeded: the true end-to-end rate refines throughput,
// and (for the config it ran under) it corroborates the fixed cost.
window.__applyRealEncryptRun = function (payloadBytes, ms, kdfKey) {
    if (!(payloadBytes > 2 * 1024 * 1024) || !(ms > 1000)) return;
    const fixed = measuredFixedMs(kdfKey) ?? fixedCostEstimateMs(kdfKey);
    const encBps = payloadBytes / Math.max(0.25, (ms - fixed) / 1000);
    if (encBps > 0.5 * 1024 * 1024 && encBps < 50 * 1024 * 1024) {
        __calib.encBps = encBps;
        __calib.source = 'real';
        saveCalib();
    }
};

// Same convention as __applyRealEncryptRun, on the decrypt side: a real decryption of a
// large ciphertext gives this device's true decode rate (baseN bit-stream + segmented
// AEAD), which is what the decrypt-side duration prediction divides bodyLength by.
// The KDF fixed cost is NOT subtracted: at this size it is noise.
window.__applyRealDecryptRun = function (cipherBytes, ms) {
    if (!(cipherBytes > 2 * 1024 * 1024) || !(ms > 1000)) return;
    const decBps = cipherBytes / Math.max(0.25, ms / 1000);
    if (decBps > 0.5 * 1024 * 1024 && decBps < 50 * 1024 * 1024) {
        __calib.decBps = decBps;
        saveCalib();
    }
};
async function timedEncrypt(bytes) {
    const t0 = performance.now();
    await withEncSessionLock(async () => {
        await encrypt({ filename: 'calib.bin', isBinary: true, bytes, compressionMethod: 2 }, '', {
            selectedAlgorithm: getSelectedOptionValue('algorithm'),
            selectedIterations: getSelectedOptionValue('iterations'),
            selectedBase: getSelectedOptionValue('base'),
            selectedKdf: getSelectedOptionValue('kdf'),
            selectedEmojiVersion: getSelectedOptionValue('emojiVersion')
        }, () => {});
    });
    return performance.now() - t0;
}
async function runCalibrationBenchmark(sampleBytes, measureThroughput) {
    const key = currentKdfConfigKey();
    if (highCostKdfTier(key)) return; // high-cost tiers never run a real KDF here (see ensureCalibration)
    if (measuredFixedMs(key) === null) {
        // Empty payload through the same pipeline = pure fixed cost (KDF + setup), measured
        // once per config and cached. High-cost tiers never reach this line (guard above):
        // their KDF cost stays the arithmetic estimate in fixedCostEstimateMs().
        const fixedMs = await timedEncrypt(new Uint8Array(0));
        if (fixedMs > 50 && fixedMs < 600000) __calib.fixedMs[key] = fixedMs;
    }
    if (measureThroughput && __calib.source !== 'real') {
        const bytes = sampleBytes && sampleBytes.length >= CALIB_BENCH_BYTES
            ? sampleBytes.slice(0, CALIB_BENCH_BYTES)
            : webcrypto.getRandomValues(new Uint8Array(CALIB_BENCH_BYTES));
        const fullMs = await timedEncrypt(bytes);
        const fixed = measuredFixedMs(key) ?? fixedCostEstimateMs(key);
        const encBps = (CALIB_BENCH_BYTES / Math.max(1, fullMs - fixed)) * 1000;
        if (encBps > 0.5 * 1024 * 1024 && encBps < 50 * 1024 * 1024) {
            __calib.encBps = encBps;
            __calib.source = 'bench';
            __calib.benchKey = key;
        }
        if (typeof CompressionStream !== 'undefined') {
            const g0 = performance.now();
            const cs = new CompressionStream('gzip');
            const w = cs.writable.getWriter();
            w.write(bytes); w.close();
            await new Response(cs.readable).blob();
            const gzBps = (CALIB_BENCH_BYTES / Math.max(1, performance.now() - g0)) * 1000;
            if (gzBps > 4 * 1024 * 1024 && gzBps < 800 * 1024 * 1024) __calib.gzBps = gzBps;
        }
    }
    saveCalib();
}
function ensureCalibration(fileForSample) {
    const key = currentKdfConfigKey();
    // High-cost tiers: arithmetic prediction only — no benchmark KDF run in the background
    if (highCostKdfTier(key)) return;
    const needFixed = measuredFixedMs(key) === null;
    const needThroughput = !__calibPromise && __calib.source !== 'real' && __calib.source !== 'bench';
    if (!needFixed && !needThroughput) return;
    if (needThroughput) {
        __calibPromise = (async () => {
            let sample = null;
            try {
                // Sample real file content: its compressibility shapes the measured rate
                if (fileForSample && fileForSample.size >= CALIB_BENCH_BYTES) {
                    const start = Math.max(0, Math.floor((fileForSample.size - CALIB_BENCH_BYTES) / 2));
                    sample = new Uint8Array(await fileForSample.slice(start, start + CALIB_BENCH_BYTES).arrayBuffer());
                }
            } catch (e) { /* random sample fallback */ }
            await runCalibrationBenchmark(sample, true);
        })().catch((e) => console.warn('Duration calibration failed (defaults kept):', e)).then(() => {
            scheduleEncryptedSizePrediction();
        });
    } else if (needFixed && !__calibReruns.has(key)) {
        // Throughput is already calibrated but this KDF config's fixed cost is unknown:
        // measure it in the background (estimate shown meanwhile). One attempt per config.
        __calibReruns.add(key);
        runCalibrationBenchmark(null, false)
            .then(() => scheduleEncryptedSizePrediction())
            .catch((e) => console.warn('KDF fixed-cost calibration failed:', e));
    }
}

async function updateEncryptedSizePrediction() {
    // Show the prediction in "encrypt mode + input present + no encryption result yet":
    // uploaded files always; typed text only on high-cost KDF tiers (all other tiers keep the
    // real live preview there). Never overwrite the box when a ciphertext already exists.
    const cachedInput = encryptState.cachedInputData;
    // Typed text has no cachedInputData (an uploaded file shows a read-only "Uploaded [...]" caption)
    const isPlainText = !cachedInput && !inputText.readOnly && inputText.value.trim().length > 0;
    if (!isEncryptMode) return;
    if (!cachedInput) {
        if (!isPlainText || !currentHighCostKdfTier()) return;
    } else if (!cachedInput.data && !cachedInput.bytes && !cachedInput.file) {
        return; // Large streamed files carry neither data nor bytes (only the File handle) — still predictable.
    }
    if (hasEncryptCipherResult()) return;

    const seq = ++__predictSeq;
    // True only while this run is still for the same mode/input and no result took the box.
    // (For typed text every edit re-schedules a prediction, which bumps __predictSeq.)
    const stillCurrent = () => isEncryptMode && seq === __predictSeq
        && encryptState.cachedInputData === cachedInput && !hasEncryptCipherResult();
    const { baseValue } = getPredictionOptions();
    const file = cachedInput ? (cachedInput.file || null) : null;
    if (cachedInput) ensureCalibration(file);
    let est = cachedInput ? cachedInput.estimatedCompressed : undefined; // { payload, skipCompress }

    if (file && est === undefined) {
        est = await estimateCompressedBytes(file);
        if (!stillCurrent() || !encryptState.cachedInputData) return;
        encryptState.cachedInputData.estimatedCompressed = est;
    }
    if (est === undefined) {
        // No original file reference: estimate from the text/byte length. Typed text uses the
        // same formula with the default filename (the encrypt pipeline names it Text.txt).
        const src = cachedInput || { data: inputText.value, filename: 'Text.txt' };
        const rawLen = src.bytes
            ? src.bytes.length
            : new TextEncoder().encode(src.data || '').length;
        est = { payload: rawLen + 6 + (String(src.filename || '').length * 3), skipCompress: false };
    }
    if (!stillCurrent()) return; // input/mode moved on while awaiting

    const compressedBytes = est.payload;
    const glyphs = compressedBytes * 8 / Math.log2(baseValue);
    // Body alphabet = the baseN cheapest glyphs of the current version; average bytes from the real subset;
    // plus the public header's 24 glyphs (fixed alphabet).
    let avgBytes = 4, headerAvgBytes = 4;
    try {
        const stats = await getAlphabetStats(currentEmoji, baseValue);
        if (stats && stats.avgBytes) avgBytes = stats.avgBytes;
        const headerStats = await getAlphabetStats(ENVELOPE_HEADER_ALPHABET_KEY, ENVELOPE_HEADER_BASE);
        if (headerStats && headerStats.avgBytes) headerAvgBytes = headerStats.avgBytes;
    } catch (e) { /* ignore: fall back to the default factor */ }
    if (!stillCurrent()) return;

    const rawBytes = glyphs * avgBytes + ENVELOPE_HEADER_CHARS * headerAvgBytes;

    // .gz download size: emoji text keeps ~1.8-2.2x UTF-8 overhead, deflate recovers most of it.
    // 0.55 is a measured-worst multiplier (random-ish payload lands at ~0.45); a number that is
    // too large is friendlier than one too small. Skip when the payload stays uncompressed AND
    // the text is already near-incompressible — but gz still helps pure-glyph text, so always show.
    const gzBytes = rawBytes * 0.55;

    // Durations from THIS device's calibration (see runCalibrationBenchmark / __applyRealEncryptRun)
    const payloadForTime = file ? file.size : compressedBytes;
    const encMs = fixedCostEstimateMs(currentKdfConfigKey()) + (payloadForTime / __calib.encBps) * 1000;
    // The gzip pass runs over the ciphertext bytes at deflate throughput (single-threaded, like the benchmark)
    const gzMs = (rawBytes / __calib.gzBps) * 1000;

    const fmtMB = (b) => {
        const mb = b / (1024 * 1024);
        return mb >= 0.1 ? mb.toFixed(1) : mb.toFixed(2);
    };
    // Three lines: title, then one line per download option (size + total time).
    // .txt time = the encryption itself; .gz time = encryption + the extra gzip pass
    // (users read this as "if I pick this option, everything takes about...",
    // so it must be the full cost, not the increment).
    const lines = [
        window.getTranslation('predTitle'),
        window.getTranslation('predLineRaw', fmtMB(rawBytes), formatDurationShort(encMs)),
        window.getTranslation('predLineGz', fmtMB(gzBytes), formatDurationShort(encMs + gzMs)),
    ];
    // High-cost tiers: append the factual warning about this tier's memory/time cost
    const warning = highCostKdfWarning(currentHighCostKdfTier());
    if (warning) lines.push(warning);
    const text = lines.join('\n');
    // Cache for the compress-download estimate shown in the menu/progress (same numbers)
    encryptState.predictedCipherBytes = rawBytes;
    encryptState.predictedGzMs = gzMs;
    if (!stillCurrent()) return;
    if (outputText.value === text) return;
    outputText.value = text;
}

function scheduleEncryptedSizePrediction() {
    __predictSeq++; // retire any in-flight calculation immediately, not just its timer
    if (__predictTimer) clearTimeout(__predictTimer);
    __predictTimer = setTimeout(() => { updateEncryptedSizePrediction().catch(e => console.warn('Prediction failed:', e)); }, PREDICT_DEBOUNCE_MS);
}

// === Encrypt state - live emoji preview for text input ===
// Active only when typing directly (no file upload); with a file uploaded the Output box shows the size prediction.
// The preview runs the full encryption pipeline (same algorithm/base/library), but with a random salt,
// so it only shows what it looks like; clicking Encrypt produces a different, real ciphertext.
let __livePreviewToken = 0;
let __livePreviewTimer = null;
let __livePreviewActive = false;
let __livePreviewBusy = false;     // run one preview at a time to avoid flooding the worker queue
let __livePreviewPending = false;  // input changed while running -> re-run once after it ends

// === Decrypt-side prediction (read-only: it NEVER writes any option) ===
// The public envelope header carries every parameter the decrypt run costs time with
// (KDF tier / iterations / base / version / bodyLength) and is decoded with the salt only,
// so a password-protected ciphertext is just as predictable at upload time as an
// unprotected one — the password decides which key is derived, never how long deriving
// it takes. Only the compression method is NOT public (it is the first plaintext byte of
// segment 0, inside the authenticated body), which is why the restored size is offered as
// a two-state band while the duration stays a real measurement.
let __decPredictTimer = null;
let __decPredictSeq = 0;
// Typical deflate ratio on ciphertext-like payloads; the inverse gives the "compressed"
// arm of the size band. Mirrors the encrypt side's single-ratio convention.
const DECRYPT_ASSUMED_RATIO = 0.55;

// Read the glyphs that make up the public header (24 of them) from whatever shape the
// current input has: streamed file head, in-memory text, or the live textarea.
function getCipherHeadText(maxChars = 2000) {
    const cached = decryptState.cachedInputData;
    if (cached) {
        if (cached.isStreamedFile) return String(cached.headText || '');
        if (cached.isPlainText && typeof cached.data === 'string') return cached.data.slice(0, maxChars);
        return '';
    }
    return String(inputText.value || '').slice(0, maxChars);
}

async function updateDecryptTimePrediction() {
    if (isEncryptMode) return;
    // A finished decryption already owns the Output box — never overwrite it
    if (decryptState.fullEncryptedOutput || decryptState.cachedOutputData || decryptState.outputBytes) return;
    const head = getCipherHeadText();
    if (head.trim().length < 64) return;                       // nothing to read yet
    const seq = ++__decPredictSeq;
    const params = await window.extractEncryptionParametersInWorker(head, () => {});
    if (isEncryptMode || seq !== __decPredictSeq) return;      // mode/input moved on, drop it
    if (decryptState.fullEncryptedOutput || decryptState.cachedOutputData || decryptState.outputBytes) return;
    const header = params && params.header;
    // Fail-closed: not a valid v7 envelope (or an unsupported version/index) => no line,
    // no alert. A plain .txt upload therefore stays completely silent.
    if (!header || !(header.bodyLength > 0)) return;

    const kdfKey = header.kdfKey;                              // 'Argon2id-256' | 'PBKDF2'
    // Same tier key shape as the encrypt side ('PBKDF2|Iterations-50M'): the fixed-cost
    // arithmetic and the high-cost tier lookup both key off it (PBKDF2 iterations live in
    // header.iterationKey, not in header.kdfKey).
    const tierKey = kdfKey === 'PBKDF2' ? `PBKDF2|${header.iterationKey}` : kdfKey;
    const kdfMs = fixedCostEstimateMs(tierKey);
    const streamMs = (header.bodyLength / __calib.decBps) * 1000;
    // The inflate arm is unknowable pre-decrypt (the method byte is encrypted) and its
    // ceiling is a few percent of the stream term, so it is folded into the band.
    let ms = kdfMs + streamMs;
    if (ms > 3000) ms *= 1.10;                                 // widen only when the digits are read as precise
    const maxMs = Math.max(ms, kdfMs + streamMs);

    const fmtMB = (b) => {
        const mb = b / (1024 * 1024);
        return mb >= 0.1 ? mb.toFixed(1) : mb.toFixed(2);
    };
    const lo = header.bodyLength;                              // uncompressed envelope: body == plaintext
    const hi = header.bodyLength / DECRYPT_ASSUMED_RATIO;      // compressed envelope: plaintext ≈ body / ratio
    const timeText = maxMs > ms ? `${formatDurationShort(ms)}–${formatDurationShort(maxMs)}` : formatDurationShort(ms);
    const lines = [
        window.getTranslation('decPredTitle'),
        window.getTranslation('decPredLine', fmtMB(lo), fmtMB(hi), timeText),
    ];
    if (header.hasPassword) lines.push(window.getTranslation('decPredNeedsPassword'));
    // High-cost KDF tier announced by the header: append the same factual warning
    const warning = highCostKdfWarning(highCostKdfTier(tierKey));
    if (warning) lines.push(warning);
    // A password the user has not typed yet cannot change these numbers (see above).
    const text = lines.join('\n');
    if (outputText.value === text) return;
    outputText.value = text;
}

function scheduleDecryptTimePrediction() {
    __decPredictSeq++; // retire any in-flight calculation immediately, not just its timer
    if (__decPredictTimer) clearTimeout(__decPredictTimer);
    __decPredictTimer = setTimeout(() => {
        updateDecryptTimePrediction().catch((e) => console.warn('Decrypt prediction failed:', e));
    }, PREDICT_DEBOUNCE_MS);
}

// Drop queued and in-flight predictions for both modes. Used when the input/mode changes or
// the box is cleared, so a slow calculation can never write stale text into the Output box.
function cancelPendingPredictions() {
    if (__predictTimer) { clearTimeout(__predictTimer); __predictTimer = null; }
    if (__decPredictTimer) { clearTimeout(__decPredictTimer); __decPredictTimer = null; }
    __predictSeq++;
    __decPredictSeq++;
}

// Preview/prediction text depends on the language: language.js calls this after a language switch
window.refreshPredictionText = function () {
    if (typeof scheduleEncryptedSizePrediction === 'function') scheduleEncryptedSizePrediction();
    if (typeof scheduleDecryptTimePrediction === 'function') scheduleDecryptTimePrediction();
};

function invalidateEncryptResult() {
    encryptState.fullEncryptedOutput = null;
    encryptState.outputChunks = null;
    encryptState.outputBlob = null;
    encryptState.outputParts = null;
    encryptState.outputCompact = null;
    encryptState.cipherTotalLength = 0;
    encryptState.predictedCipherBytes = 0;
    encryptState.predictedGzMs = 0;
    encryptState.output = '';
    try { outputCache.clearCacheFor('encrypt'); } catch (e) { /* ignore */ }
}

// Called when encryption options (algorithm/iterations/base/library/preset) actually change.
// Not on updateSubtitle: mode/language switches also go there and would wrongly discard an existing ciphertext.
function onEncryptionOptionsChanged() {
    if (!isEncryptMode) return;
    // The old ciphertext corresponds to old parameters; treat it as stale
    invalidateEncryptResult();
    outputText.value = ''; // drop the stale ciphertext/preview; prediction or live preview refills it
    __livePreviewActive = false;
    if (encryptState.cachedInputData) {
        // File uploaded: don't auto re-encrypt (could be hundreds of MB); re-show the size prediction instead
        scheduleEncryptedSizePrediction();
    } else {
        scheduleLiveEmojiPreview();
    }
}

let __livePreviewPromise = null;

function scheduleLiveEmojiPreview() {
    if (__livePreviewTimer) clearTimeout(__livePreviewTimer);
    __livePreviewToken++; // invalidate the still-running preview
    // High-cost KDF tiers: a preview would run the real KDF (seconds, or gigabytes of memory
    // that low-memory devices may not survive) — skip it and show the arithmetic size/time
    // prediction instead (updateEncryptedSizePrediction appends the tier warning).
    if (currentHighCostKdfTier()) {
        scheduleEncryptedSizePrediction();
        return;
    }
    // Debounce 100ms to coalesce keystrokes. 0 works too (no queue when busy), but every keypress triggers a full encrypt;
    // ~30-60ms at 100k iterations and tens of seconds at 50M — pure waste that also occupies the worker.
    __livePreviewTimer = setTimeout(() => {
        __livePreviewPromise = runLiveEmojiPreview(__livePreviewToken).catch(() => {});
    }, 100);
}

// Called before copy/download: cancel the queued preview and wait for the in-flight one,
// so the exported content matches what is displayed (not overwritten mid-export by a new-salt result).
// Clearing input discards the uploaded file cache, queued/in-flight predictions, and the
// current mode's result, so nothing can "come back" after switch-back or clear.
function onInputCleared() {
    outputText.value = '';
    __livePreviewToken++;
    if (__livePreviewTimer) { clearTimeout(__livePreviewTimer); __livePreviewTimer = null; }
    __livePreviewActive = false;
    cancelPendingPredictions();
    const currentState = isEncryptMode ? encryptState : decryptState;
    currentState.cachedInputData = null;
    currentState.input = '';
    if (isEncryptMode) {
        invalidateEncryptResult();
    } else {
        invalidateDecryptResult();
    }
    outputButtons.copy.classList.remove('is-success');
}

// A new file was chosen (or the old input is being replaced): retire queued/in-flight
// previews and predictions, drop the stale result, and blank the Output box immediately.
function beginFreshInput() {
    cancelPendingPredictions();
    __livePreviewToken++;
    if (__livePreviewTimer) { clearTimeout(__livePreviewTimer); __livePreviewTimer = null; }
    __livePreviewActive = false;
    outputText.value = '';
    const currentState = isEncryptMode ? encryptState : decryptState;
    currentState.cachedInputData = null;
    currentState.input = '';
    if (isEncryptMode) invalidateEncryptResult(); else invalidateDecryptResult();
}

// Decrypt twin of invalidateEncryptResult(): a NEW ciphertext arrived, so the previous
// DECRYPT result is stale — drop it (state + cache) so the Output box is free for the new
// file's read-only prediction. Without this, a finished decrypt keeps the Output-box
// guard (updateDecryptTimePrediction's "a finished decryption already owns the box")
// latched and the new upload shows no prediction until the input is cleared by hand.
// Callers that change the input clear the Output box separately so no stale text stays.
function invalidateDecryptResult() {
    __decPredictSeq++;                       // retire any in-flight prediction
    decryptState.cachedOutputData = null;
    decryptState.outputBytes = null;
    decryptState.fullEncryptedOutput = null;
    decryptState.output = '';
    try { outputCache.clearCacheFor('decrypt'); } catch (e) { /* ignore */ }
}

// Size of a decrypt output-held object (Blob, Uint8Array, or array of parts).
function outputBytesSize(ob) {
    if (!ob) return 0;
    if (Array.isArray(ob)) return blobPartsBytes(ob);
    return ob.size || ob.byteLength || 0;
}

// A new Encrypt/Decrypt click is a fresh operation: drop the current mode's previous
// result and any large cached result of the other mode. Otherwise stale Blob parts /
// compact buffers survive mode switches and can stack against the private-mode 2 GB
// Blob ceiling (or double the compact memory peak). Small string results of the other
// mode are kept; they cannot threaten the Blob ceiling.
function releasePreviousResultCaches(startingMode) {
    if (startingMode === 'encrypt') invalidateEncryptResult(); else invalidateDecryptResult();
    const other = startingMode === 'encrypt' ? decryptState : encryptState;
    const otherLarge = !!(other.outputBlob
        || (other.outputParts && other.outputParts.length)
        || other.outputCompact
        || outputBytesSize(other.outputBytes) > 64 * 1024 * 1024);
    if (otherLarge) {
        if (startingMode === 'encrypt') invalidateDecryptResult(); else invalidateEncryptResult();
    }
}

// Does the CURRENT input have a real completed encrypt/decrypt result behind it?
// The live text preview counts: it runs the FULL pipeline with the real params and
// a fresh salt, so its ciphertext is exactly what a Encrypt click would produce.
// Size/time PREDICTIONS never count — they are read-only notes and must not be
// downloadable (the user rule: never download the Output box's prediction text).
function hasChunkedEncryptResult() {
    return !!(encryptState.outputBlob
        || encryptState.outputCompact
        || (encryptState.outputParts && encryptState.outputParts.length)
        || (encryptState.outputChunks && encryptState.outputChunks.length));
}

function hasEncryptCipherResult() {
    return !!(encryptState.fullEncryptedOutput || hasChunkedEncryptResult());
}

function hasRealResultForCurrentInput() {
    if (isEncryptMode) return hasEncryptCipherResult();
    return !!(decryptState.cachedOutputData || decryptState.outputBytes || decryptState.fullEncryptedOutput);
}

// Which refusal copy does a blocked Download deserve?
// An EMPTY page (no text, no uploaded file) gets the long-standing "nothing to
// download" copy — telling someone whose boxes are both blank to "click Encrypt
// first" reads as nonsense. The "click Encrypt/Decrypt first" copy is reserved for
// the real case it was made for: the user DID enter content and has not run the
// job on it. The emptiness test is the same one the action button uses everywhere
// (!inputText.value.trim()); an uploaded file shows 'Uploaded [...]' in the box,
// so it counts as input there too.
function downloadBlockKey() {
    const state = isEncryptMode ? encryptState : decryptState;
    const hasInput = !!inputText.value.trim() || !!state.cachedInputData;
    if (!hasInput) return 'alertNoContentToDownload';
    return isEncryptMode ? 'alertNeedEncrypt' : 'alertNeedDecrypt';
}

async function settleLivePreview() {
    if (__livePreviewTimer) { clearTimeout(__livePreviewTimer); __livePreviewTimer = null; }
    __livePreviewToken++;      // the in-flight preview discards its result because the token expired
    __livePreviewPending = false;
    if (__livePreviewPromise) {
        try { await __livePreviewPromise; } catch (e) { /* ignore */ }
        __livePreviewPromise = null;
    }
}

async function runLiveEmojiPreview(token) {
    if (!isEncryptMode) return;
    if (currentHighCostKdfTier()) { scheduleEncryptedSizePrediction(); return; } // high-cost tiers: prediction only, never a real KDF
    if (encryptState.cachedInputData) return;        // file uploaded: use the size prediction
    if (actionBtn.disabled) return;                  // a real encrypt/decrypt is in progress
    if (__livePreviewBusy) {                         // previous run unfinished: don't queue, flag for a re-run
        __livePreviewPending = true;
        return;
    }
    const text = inputText.value;
    if (!text.trim()) {
        // Input cleared: clear the Output box when there is no real ciphertext
        if (!hasEncryptCipherResult()) {
            outputText.value = '';
        }
        __livePreviewActive = false;
        return;
    }

    // Use exactly the same parameters as a real encryption (no iteration cap):
    // the preview is a valid, decryptable ciphertext consistent with the selected parameters.
    const previewOptions = {
        selectedAlgorithm: getSelectedOptionValue('algorithm'),
        selectedIterations: getSelectedOptionValue('iterations'),
        selectedBase: getSelectedOptionValue('base'),
        selectedKdf: getSelectedOptionValue('kdf'),
        selectedEmojiVersion: getSelectedOptionValue('emojiVersion')
    };

    let result;
    __livePreviewBusy = true;
    try {
        result = await withEncSessionLock(() => encrypt({ filename: 'Text.txt', isBinary: false, text }, password.value, previewOptions, () => {}));
    } catch (e) {
        console.warn('Live preview failed:', e);
        __livePreviewBusy = false;
        if (__livePreviewPending) { __livePreviewPending = false; scheduleLiveEmojiPreview(); }
        return;
    }
    __livePreviewBusy = false;
    if (__livePreviewPending) { __livePreviewPending = false; scheduleLiveEmojiPreview(); }
    if (token !== __livePreviewToken) return;        // input changed meanwhile, discard
    if (!isEncryptMode || encryptState.cachedInputData || actionBtn.disabled) return;

    const isBlob = !!(result && result.blobified);
    const isChunked = !!(result && result.isChunked);
    let head = isBlob ? '' : (isChunked ? ((result.chunks && result.chunks[0]) || '') : (result || ''));
    const total = (isBlob || isChunked) ? (result.length || 0) : (result || '').length;
    if (isBlob) {
        if (typeof result.head === 'string') head = result.head;
        else if (result.blob) {
            try { head = await result.blob.slice(0, 2048).text(); } catch (e) { head = ''; }
        }
    }

    if (total > INLINE_CIPHER_LIMIT) {
        // Over the 50000-char cap: show a preview (first 100 glyphs + count)
        let preview = '';
        let count = 0;
        const segmenter = new Intl.Segmenter(undefined, { granularity: 'grapheme' });
        for (const seg of segmenter.segment(head)) {
            if (count >= 100) break;
            preview += seg.segment;
            count++;
        }
        outputText.value = `${window.getTranslation('previewLabel', 100, total)}\n${preview}...`;
    } else {
        outputText.value = head;   // within 50000: show in full
    }

    // The preview is itself a valid ciphertext: write it to state so copy/download work directly (no extra Encrypt click)
    encryptState.fullEncryptedOutput = isChunked ? null : result;
    encryptState.outputChunks = (isChunked && !isBlob) ? (result.chunks || []) : null;
    encryptState.outputBlob = (isBlob && result.blob) ? result.blob : null;
    encryptState.outputParts = (isBlob && result.parts) ? result.parts : null;
    encryptState.outputCompact = (isBlob && result.compact) ? result : null;
    encryptState.cipherTotalLength = total;
    encryptState.output = outputText.value;
    if (!isChunked) {
        try { outputCache.setOriginalText(result); } catch (e) { /* ignore */ }
    }
    __livePreviewActive = true;
}

// Scroll-to-top helper combining several methods for maximum compatibility
function scrollToTop() {
    const paddingTop = parseFloat(getComputedStyle(document.body).paddingTop);
  
    // Pick the scroll container: document.documentElement, then document.body, then window
    const scrollContainer =
      document.documentElement.scrollHeight > document.documentElement.clientHeight
        ? document.documentElement
        : document.body.scrollHeight > document.body.clientHeight
        ? document.body
        : window;
  
    // Perform the scroll, offsetting the padding-top
    scrollContainer.scrollTo({
      top: -paddingTop,
      behavior: 'smooth'
    });
}

function collapseAllTextareas() {
    if (inputText.classList.contains('expanded')) {
        inputText.classList.remove('expanded');
        inputButtons.expand.classList.remove('is-success');
        container.classList.remove('input-expanded');
        inputText.blur(); // Optional: remove focus
    }
    if (outputText.classList.contains('expanded')) {
        outputText.classList.remove('expanded');
        outputButtons.expand.classList.remove('is-success');
        container.classList.remove('output-expanded');
        outputText.blur(); // Optional: remove focus
    }
    
    // Use the new scroll function
    scrollToTop();
}

// Event listeners for mode switching
encryptBtn.addEventListener('click', () => {
    if (isEncryptMode) {
        collapseAllTextareas();
        if (!inputText.value.trim()) {
            notify('alertNoInput'); // Use global translation
            return;
        }
        // --- MODIFIED: Trigger action button click instead of showing JSON ---
        actionBtn.click(); 
        // --- End Modification ---

    } else {
        switchMode('encrypt');
    }
});

decryptBtn.addEventListener('click', () => {
    if (!isEncryptMode) {
        collapseAllTextareas();
        if (!inputText.value.trim()) {
            notify('alertNoInput'); // Use global translation
            return;
        }
        
        // Try extracting/setting parameters before the actionBtn click - this logic moved into the actionBtn handler
        /*
        let inputContent = '';
        if (decryptState.cachedInputData) {
            try {
                inputContent = await base64ToUnicode(decryptState.cachedInputData.data);
            } catch (error) {
                console.error("Failed to decode uploaded file content:", error);
                inputContent = inputText.value;
            }
        } else {
            inputContent = inputText.value;
        }
        
        // Test the emoji-extraction logic
        // testEmojiExtraction(inputContent); // REMOVE - Redundant
        
        const encryptionParams = extractEncryptionParametersFromSalt(inputContent);
        if (encryptionParams) {
            setDecryptionOptions(encryptionParams);
        } else {
        }
        */
        
        // --- MODIFIED: Trigger actionBtn click instead of placeholder ---
        actionBtn.click(); 
        // --- End Modification ---

    } else {
        switchMode('decrypt');
    }
});

// Copy text to clipboard (Adapted for Input)
async function copyInputToClipboard() {
    if (!inputText.value) return false; // Indicate failure if empty

    try {
        // Add loading state
        inputPasteBtn.classList.add('is-processing');
        
        // Small delay to let the UI update
        await new Promise(resolve => setTimeout(resolve, 10));
        
        await navigator.clipboard.writeText(inputText.value);
        
        // Remove loading state
        inputPasteBtn.classList.remove('is-processing');
        
        return true; // Indicate success
    } catch (err) {
        console.error('Failed to copy input text: ', err);
        notify('alertCopyTextFailed');
        
        // Remove loading state on error too
        inputPasteBtn.classList.remove('is-processing');
        
        return false; // Indicate failure
    }
}

// Latest paste attempt per textarea (unique token), so a late-arriving
// clipboard read from an abandoned attempt never overwrites a newer one.
const latestPasteAttempt = new WeakMap();

// Paste text from clipboard (Return success indicator)
async function pasteFromClipboard(textarea) {
    // Find the corresponding paste button element
    let pasteButton = null;
    
    if (textarea === inputText) {
        pasteButton = inputPasteBtn;
    } else if (textarea === password) {
        pasteButton = passwordPasteBtn;
    }
    
    // Add loading state
    if (pasteButton) {
        pasteButton.classList.add('is-processing');
    }
    
    const attempt = Symbol('paste-attempt');
    latestPasteAttempt.set(textarea, attempt);
    const clearProcessing = () => {
        if (pasteButton) {
            pasteButton.classList.remove('is-processing');
        }
    };
    
    try {
        // Process paste asynchronously in a microtask to avoid freezing the UI
        await new Promise(resolve => setTimeout(resolve, 10));
        
        const readPromise = navigator.clipboard.readText();
        
        // iOS Safari quirk: if the user ignores or dismisses the system
        // "Paste" confirmation bubble, the readText() promise never settles
        // (neither resolves nor rejects), which used to leave the button
        // spinning until a page reload. Race it against a 5s deadline that
        // only stops the spinner -- the pending promise is kept below so a
        // late tap on the bubble still fills the field.
        let timedOut = false;
        let timeoutId;
        const deadline = new Promise(resolve => {
            timeoutId = setTimeout(() => { timedOut = true; resolve(undefined); }, 5000);
        });
        
        const text = await Promise.race([readPromise, deadline]);
        clearTimeout(timeoutId);
        
        if (!timedOut) {
            // A newer paste attempt for this field superseded this one: its
            // result already owns the field, so drop this stale read.
            if (latestPasteAttempt.get(textarea) !== attempt) return false;
            // Check if text was actually read (clipboard might be empty or denied)
            if (typeof text === 'string') {
                clearProcessing();
                textarea.value = text;
                // Manually trigger input event AFTER changing value
                textarea.dispatchEvent(new Event('input', { bubbles: true }));
                return true; // Indicate success
            }
            
            clearProcessing();
            return false; // Indicate failure (no text read)
        }
        
        // Timed out: stop the spinner, but keep listening. If the still
        // pending read resolves later (user tapped the iOS "Paste" bubble
        // late), fill the field then -- unless a newer paste attempt for the
        // same field has superseded this one.
        clearProcessing();
        readPromise.then(lateText => {
            if (latestPasteAttempt.get(textarea) !== attempt) return;
            // Only fill while the field is still untouched: if the user typed
            // something manually after the timeout, a late bubble tap must not
            // overwrite it.
            if (textarea.value === '' && typeof lateText === 'string' && lateText !== '') {
                textarea.value = lateText;
                textarea.dispatchEvent(new Event('input', { bubbles: true }));
            }
        }).catch(() => { /* late permission denial: nothing to do */ });
        
        return false; // Indicate the paste has not completed within the deadline
    } catch (err) {
        clearProcessing();
        
        if (textarea === password) {
            console.error('Failed to paste password: ', err);
             // Avoid alert if it's just a lack of text/permission denied gracefully
            if (!err.message.includes('permission')) { 
                notify('alertPastePasswordFailed'); 
            }
        } else {
            console.error('Failed to paste text: ', err);
            // Avoid alert if it's just a lack of text/permission denied gracefully
            if (!err.message.includes('permission')) { 
                notify('alertPasteTextFailed'); 
            }
        }
        return false; // Indicate failure
    }
}


// Clear textarea
function clearTextarea(textarea) {
    const wasEmpty = textarea.value.trim() === '';
    
    // Clear the textarea regardless
    textarea.value = '';
    
    // Reset button states based on which textarea is being cleared
    if (textarea === outputText) {
        // Reset copy button state for output
        outputButtons.copy.classList.remove('is-success');
    } else if (textarea === inputText) {
        // Reset paste button state for input - NOW handled by updateInputButtonState
        // inputButtons.paste.classList.remove('is-success'); 
        // --- ADDED: Update the combined button state --- 
        updateInputButtonState();
        // --- END ADDED ---
    }
    
    if (wasEmpty) {
        // If it was already empty, show the query text
        if (textarea === inputText) {
            inputButtons.clear.classList.add('is-query');
            setTimeout(() => {
                inputButtons.clear.classList.remove('is-query');
            }, 500); // Remove after 0.5s
        } else if (textarea === outputText) {
            outputButtons.clear.classList.add('is-query');
            setTimeout(() => {
                outputButtons.clear.classList.remove('is-query');
            }, 500); // Remove after 0.5s
        }
    } else {
        // If it had content, show the success text
        if (textarea === inputText) {
            inputButtons.clear.classList.add('is-success');
            setTimeout(() => {
                inputButtons.clear.classList.remove('is-success');
            }, 500); // Remove after 0.5s
        } else if (textarea === outputText) {
            outputButtons.clear.classList.add('is-success');
            setTimeout(() => {
                outputButtons.clear.classList.remove('is-success');
            }, 500); // Remove after 0.5s
        }
    }
}

// Input button event listeners
inputButtons.expand.addEventListener('click', (e) => {
    e.stopPropagation();
    closeDropdowns(); // Close dropdowns when expanding/collapsing
    const isExpanding = !inputText.classList.contains('expanded');
    const inputHadFocus = document.activeElement === inputText; // Check focus BEFORE changing anything

    // If output is expanded, collapse it first
    if (outputText.classList.contains('expanded')) {
        outputText.classList.remove('expanded');
        outputButtons.expand.classList.remove('is-success');
        container.classList.remove('output-expanded');
    }

    // Toggle input expansion
    inputText.classList.toggle('expanded', isExpanding); // Use toggle with force argument
    inputButtons.expand.classList.toggle('is-success', isExpanding);
    container.classList.toggle('input-expanded', isExpanding);

    if (isExpanding) {
        // NEW: If expanding on mobile AND input had focus, trigger resize logic if handler exists
        if (isMobileDevice() && inputHadFocus && elementWithActiveResizeListener === inputText && currentViewportResizeHandler) {
            // Use a short timeout to allow the 'expanded' class CSS transitions/layout to apply first
            setTimeout(currentViewportResizeHandler, 50);
        }
    } else {
        inputText.blur();
        // Scroll to top when collapsing
        scrollToTop();
        // Ensure styles are reset when collapsing (blur handler also helps, but good to be explicit)
        const sectionElement = inputText.closest('.input-section');
        if (sectionElement) {
            sectionElement.style.maxHeight = '';
            sectionElement.style.overflowY = '';
        }
    }
});

// Combined Input Button (Paste/Copy) click listener
inputPasteBtn.addEventListener('click', async () => {
    const isEmpty = inputText.value.trim() === '';
    let success = false;

    if (isEmpty) {
        // --- PASTE LOGIC ---
        // No need to add the is-processing class here; pasteFromClipboard already handles it
        success = await pasteFromClipboard(inputText);
        if (success) {
            // Show 'Pasted' temporarily
            pasteTextSpan.style.opacity = '0';
            copyTextSpan.style.opacity = '0';
            pastedTextSpan.style.opacity = '1';
            copiedTextSpan.style.opacity = '0';
            pastedTextSpan.style.pointerEvents = 'auto';
            
            inputPasteBtn.classList.add('is-success'); // Add success class

            // After 0.5s, revert based on current content
            setTimeout(() => {
                updateInputButtonState(); // This will show Copy if content exists now
            }, 500);
        } else {
           // Handle paste failure? (Optional: show an error state?)
           // For now, just ensure it stays in Paste mode
           updateInputButtonState();
        }
    } else {
        // --- COPY LOGIC ---
        success = await copyInputToClipboard();
        if (success) {
            // Show 'Copied' temporarily
            pasteTextSpan.style.opacity = '0';
            copyTextSpan.style.opacity = '0';
            pastedTextSpan.style.opacity = '0';
            copiedTextSpan.style.opacity = '1';
            copiedTextSpan.style.pointerEvents = 'auto';
            
            inputPasteBtn.classList.add('is-success'); // Add success class

            // After 0.5s, revert to Copy state
            setTimeout(() => {
                 updateInputButtonState();
            }, 500);
        }
    }
});

inputButtons.clear.addEventListener('click', () => {
    // Re-enable input and remove special display class before clearing
    inputText.readOnly = false;
    inputText.classList.remove('filename-display');

    // If input is expanded, collapse it when clearing
    if (inputText.classList.contains('expanded')) {
        inputText.classList.remove('expanded');
        inputButtons.expand.classList.remove('is-success');
        container.classList.remove('input-expanded');
    }
    clearTextarea(inputText);
    inputText.blur();
    onInputCleared();

    // Use the new scroll function
    scrollToTop();
});

// Output button event listeners
outputButtons.expand.addEventListener('click', (e) => {
    e.stopPropagation();
    closeDropdowns(); // Close dropdowns when expanding/collapsing
    const isExpanding = !outputText.classList.contains('expanded');
    const outputHadFocus = document.activeElement === outputText; // Check focus BEFORE changing anything

    // If input is expanded, collapse it first
    if (inputText.classList.contains('expanded')) {
        inputText.classList.remove('expanded');
        inputButtons.expand.classList.remove('is-success');
        container.classList.remove('input-expanded');
    }

    // Toggle output expansion
    outputText.classList.toggle('expanded', isExpanding); // Use toggle with force argument
    outputButtons.expand.classList.toggle('is-success', isExpanding);
    container.classList.toggle('output-expanded', isExpanding);

    if (isExpanding) {
        // NEW: If expanding on mobile AND output had focus, trigger resize logic if handler exists
        if (isMobileDevice() && outputHadFocus && elementWithActiveResizeListener === outputText && currentViewportResizeHandler) {
             // Use a short timeout to allow the 'expanded' class CSS transitions/layout to apply first
            setTimeout(currentViewportResizeHandler, 50);
        }
    } else {
        outputText.blur();
        // Scroll to top when collapsing
        scrollToTop();
        // Ensure styles are reset when collapsing (blur handler also helps, but good to be explicit)
        const sectionElement = outputText.closest('.output-section');
        if (sectionElement) {
            sectionElement.style.maxHeight = '';
            sectionElement.style.overflowY = '';
        }
    }
});

outputButtons.copy.addEventListener('click', async () => {
    // Let the live preview settle first: what is exported must match what is displayed
    await settleLivePreview();

    // A decrypted binary has no text (only raw bytes); copying is pointless, guide to download instead
    if (!isEncryptMode && decryptState.outputBytes) {
        showToast(window.getTranslation('alertBinaryUseDownload'), 'info');
        return;
    }

    // Update the button's visual state immediately for instant feedback
    outputButtons.copy.classList.add('is-processing');
    
    // Process the copy asynchronously in a microtask to avoid freezing the UI
    setTimeout(async () => {
        try {
            // Chunked/blobified ciphertext (large file) can't be joined into one string; treat as "too long"
            if (isEncryptMode && hasChunkedEncryptResult()) {
                outputButtons.copy.classList.remove('is-processing');
                notify('alertCopyTooLarge', encryptState.cipherTotalLength || 0);
                return;
            }

            // Try to get the full content from several sources
            let textToCopy = null;
            
            // 1. Try outputCache first
            textToCopy = outputCache.getOriginalText();
            
            // 2. If not in cache, try the full-content variable in state
            if (!textToCopy) {
                if (isEncryptMode && encryptState.fullEncryptedOutput) {
                    textToCopy = encryptState.fullEncryptedOutput;
                } else if (!isEncryptMode && decryptState.fullEncryptedOutput) {
                    textToCopy = decryptState.fullEncryptedOutput;
                } else {
                    // 3. If no full content is recorded, use what is currently displayed
                    textToCopy = outputText.value;
                }
            }
            
            if (!textToCopy) {
                // Nothing to copy
                outputButtons.copy.classList.remove('is-processing');
                outputButtons.copy.classList.add('is-query');
                setTimeout(() => outputButtons.copy.classList.remove('is-query'), 500);
                return;
            }
            
            // Don't copy over-long encryption results to the clipboard:
            // pasting that much emoji into the decrypt box stalls the main thread (1.2M chars = 10.8s),
            // so guide the user to download a file and drag it into the decrypt window instead.
            if (isEncryptMode && textToCopy.length > INLINE_CIPHER_LIMIT) {
                outputButtons.copy.classList.remove('is-processing');
                notify('alertCopyTooLarge', textToCopy.length);
                return;
            }

            // Check whether chunked handling is needed
            const isLargeContent = textToCopy.length > 100000; // over 100k chars counts as large
            
            // Check for a processed Blob cache
            let cachedBlob = outputCache.getProcessedBlob();
            
            // Handle small content directly
            if (!isLargeContent) {
                await navigator.clipboard.writeText(textToCopy);
                outputButtons.copy.classList.remove('is-processing');
                outputButtons.copy.classList.add('is-success');
                setTimeout(() => outputButtons.copy.classList.remove('is-success'), 500);
                return;
            }
            
            // For large content, process in segments
            // 1. Let the UI update first
            await new Promise(resolve => setTimeout(resolve, 10));
            
            // 2. Check and use the cached Blob, or create a new one
            if (!cachedBlob) {
                cachedBlob = new Blob([textToCopy], {type: 'text/plain'});
                outputCache.setProcessedBlob(cachedBlob);
            }
            
            // 3. Write with the modern clipboard API
            const data = [new ClipboardItem({'text/plain': cachedBlob})];
            await navigator.clipboard.write(data);
            
            outputButtons.copy.classList.remove('is-processing');
            outputButtons.copy.classList.add('is-success');
            setTimeout(() => outputButtons.copy.classList.remove('is-success'), 500);
        } catch (err) {
            console.error('Copy failed:', err);
            
            // Fallback: try the legacy method
            try {
                // Create a temporary textarea element
                const tempElement = document.createElement('textarea');
                
                // Try to get the full content from several sources
                let textToCopy = outputCache.getOriginalText();
                if (!textToCopy) {
                    if (isEncryptMode && encryptState.fullEncryptedOutput) {
                        textToCopy = encryptState.fullEncryptedOutput;
                    } else if (!isEncryptMode && decryptState.fullEncryptedOutput) {
                        textToCopy = decryptState.fullEncryptedOutput;
                    } else {
                        textToCopy = outputText.value;
                    }
                }
                    
                tempElement.value = textToCopy;
                document.body.appendChild(tempElement);
                tempElement.select();
                document.execCommand('copy');
                document.body.removeChild(tempElement);
                
                outputButtons.copy.classList.remove('is-processing');
                outputButtons.copy.classList.add('is-success');
                setTimeout(() => outputButtons.copy.classList.remove('is-success'), 500);
            } catch (fallbackErr) {
                console.error('Fallback copy also failed:', fallbackErr);
                notify('alertCopyFailed');
                outputButtons.copy.classList.remove('is-processing');
            }
        }
    }, 10);
});

outputButtons.clear.addEventListener('click', () => {
    // If output is expanded, collapse it when clearing
    if (outputText.classList.contains('expanded')) {
        outputText.classList.remove('expanded');
        outputButtons.expand.classList.remove('is-success');
        container.classList.remove('output-expanded');
    }
    clearTextarea(outputText);

    // Clearing the Output box discards the current mode's result too: otherwise the hidden
    // result would stay downloadable/copyable while the box looks empty, and large buffers
    // would stay in memory. Pending previews/predictions are retired so the box stays empty
    // until the input changes or a mode switch re-shows the read-only prediction/preview.
    cancelPendingPredictions();
    __livePreviewToken++;
    if (__livePreviewTimer) { clearTimeout(__livePreviewTimer); __livePreviewTimer = null; }
    __livePreviewActive = false;
    if (isEncryptMode) invalidateEncryptResult(); else invalidateDecryptResult();

    outputText.blur();
    
    // Use the new scroll function
    scrollToTop();
});

// Add input listeners to reset button state
inputText.addEventListener('input', () => {
    // Update the Paste/Copy button state whenever input changes
    updateInputButtonState(); 
    // Original logic for resetting other buttons (if any) can remain
    // inputButtons.paste.classList.remove('is-success'); // This line is now handled by updateInputButtonState
});

// Clear cache if user types directly into input
inputText.addEventListener('input', () => {
    const currentState = isEncryptMode ? encryptState : decryptState;
    currentState.cachedInputData = null;
    if (!inputText.value.trim()) {
        // Input cleared: clear output in sync
        onInputCleared();
        return;
    }
    if (isEncryptMode) {
        // Input changed: the previous ciphertext is stale; switch to live preview
        invalidateEncryptResult();
        outputText.value = '';
        __livePreviewActive = false;
        scheduleLiveEmojiPreview();
    } else {
        // Typed/pasted ciphertext: read-only header prediction in the Output box.
        // No option is written here — parameters keep being auto-applied by the
        // decrypt run itself (the click-time extraction).
        // A new ciphertext in the box makes the previous DECRYPT result stale; drop it
        // (and any in-flight prediction) so stale output cannot linger if the new input
        // turns out not to be a valid envelope (no prediction will be written).
        invalidateDecryptResult();
        outputText.value = '';
        scheduleDecryptTimePrediction();
    }
});

// Ensure all button clicks prevent default behavior and focus loss
const allActionButtons = [
    inputButtons.expand, inputButtons.paste, inputButtons.clear, // Re-add expand
    outputButtons.expand, outputButtons.copy, outputButtons.clear, // Re-add expand
    passwordButtons.copy, passwordButtons.paste, passwordButtons.clear, passwordButtons.generate
];

allActionButtons.forEach(button => {
    button.addEventListener('mousedown', (e) => {
        // Prevent click causing blur 
        e.preventDefault();
    });
});

// Simplified focus handling (keep existing)
inputText.addEventListener('focus', () => {
    // Add highlight when the textarea gains focus
    inputText.closest('.input-section').classList.add('focused');
});

inputText.addEventListener('blur', () => {
    // Remove highlight immediately when the textarea loses focus
    inputText.closest('.input-section').classList.remove('focused');
});

outputText.addEventListener('focus', () => {
    // Add highlight when the textarea gains focus
    outputText.closest('.output-section').classList.add('focused');
});

outputText.addEventListener('blur', () => {
    // Remove highlight immediately when the textarea loses focus
    outputText.closest('.output-section').classList.remove('focused');
});

// Add focus handling to the password box (consistent with input/output boxes)
password.addEventListener('focus', () => {
    // Add highlight when the password box gains focus
    password.closest('.password-section').classList.add('focused');
});

password.addEventListener('blur', () => {
    // Remove highlight immediately when the password box loses focus
    password.closest('.password-section').classList.remove('focused');
});

password.addEventListener('input', () => {
    // Reset related button states and save the password when its content changes
    passwordButtons.copy.classList.remove('is-success');
    passwordButtons.paste.classList.remove('is-success');
    passwordButtons.generate.classList.remove('is-success');
    // Save the password to the current mode's state
    if (isEncryptMode) {
        encryptState.password = password.value;
        // The password participates in key derivation: previous results are invalid.
        // A prediction-only box stays as is; a real ciphertext/live preview is cleared
        // and recomputed.
        const hadResult = hasEncryptCipherResult();
        invalidateEncryptResult();
        if (hadResult) outputText.value = '';
        __livePreviewActive = false;
        if (encryptState.cachedInputData) {
            scheduleEncryptedSizePrediction();
        } else {
            scheduleLiveEmojiPreview();
        }
    } else {
        decryptState.password = password.value;
        // The password participates in key derivation: a result made with the old
        // password must no longer be downloadable (applyPasswordValue dispatches
        // 'input', so paste/generate paths land here too). Clear old plaintext from
        // the box and restore the read-only header prediction; a box that already
        // shows only that prediction (no result) is kept as is.
        const hadResult = !!(decryptState.fullEncryptedOutput || decryptState.cachedOutputData || decryptState.outputBytes);
        invalidateDecryptResult();
        if (hadResult) {
            outputText.value = '';
            scheduleDecryptTimePrediction();
        }
    }
});

// File drop functionality
// Drop zone: the whole input area (textarea + button-bar blank space) accepts files, not just the Select-or-Drop button.
// The three normal buttons (Expand / Paste / Clear) are excluded; "Select or Drop" still works.
const inputSection = document.querySelector('.input-section');
let fileDragDepth = 0;

// Only take over for file drags; keep native behavior when dragging selected text
function isFileDragEvent(e) {
    const types = e.dataTransfer && e.dataTransfer.types;
    return !!types && Array.prototype.indexOf.call(types, 'Files') !== -1;
}

// Exclude the normal action buttons (Select or Drop is a div, not excluded)
function isExcludedDropTarget(target) {
    return !!(target && typeof target.closest === 'function' && target.closest('button'));
}

function setFileDragState(active) {
    if (inputSection) inputSection.classList.toggle('drag-over', active);
    if (fileDropArea) fileDropArea.classList.toggle('highlight', active);
}

async function handleFileDrop(e) {
    e.preventDefault();
    fileDragDepth = 0;
    setFileDragState(false);

    const file = e.dataTransfer.files[0];
    if (file) {
        // Add processing state for visual feedback
        fileDropArea.classList.add('is-processing');
        
        const fileName = file.name;
        const fileExtension = fileName.split('.').pop().toLowerCase();
        const currentState = isEncryptMode ? encryptState : decryptState;
        // The chosen file is the input from this moment on (read succeeds or fails):
        // any previous result belongs to the OLD input — drop it and blank the box now.
        beginFreshInput();

        if (isEncryptMode) {
            try {
                // Read the file in segments
                const processedData = await readFileInChunks(file);
                currentState.cachedInputData = processedData;
                // New file: the previous ciphertext is stale (otherwise the box keeps the old one and prediction is skipped)
                if (isEncryptMode) {
                    invalidateEncryptResult();
                    __livePreviewActive = false;
                    scheduleEncryptedSizePrediction();
                }
                inputText.value = `Uploaded [${processedData.filename}] (${processedData.sizeInMB}MB)`;
                inputText.readOnly = true;
                inputText.classList.add('filename-display');
                if (isEncryptMode) scheduleEncryptedSizePrediction();
                    } catch (error) {
                console.error('Error processing file:', error);
                         if (!isStopError(error)) notify('alertReadFileError', error.message || String(error));
                         inputText.value = '';
                         inputText.readOnly = false;
                         inputText.classList.remove('filename-display');
                         currentState.cachedInputData = null;
                    } finally {
                        // Remove processing state when complete
                        fileDropArea.classList.remove('is-processing');
            }
        } else {
            // Decrypt Mode: only .txt and .gz ciphertext containers are accepted
            if (fileExtension === 'txt' || fileExtension === 'gz') {
                    try {
                    const processedData = await readFileInChunks(file);
                    currentState.cachedInputData = processedData;
                    inputText.value = `Uploaded [${processedData.filename}] (${processedData.sizeInMB}MB)`;
                    inputText.readOnly = true;
                    inputText.classList.add('filename-display');
                    // Read-only header prediction (never writes an option): the Output box
                    // shows the expected restore time/size as soon as the file is in.
                    // (The previous DECRYPT result was already dropped at the top of this
                    // handler, so the Output-box "finished decrypt owns the box" guard
                    // no longer blocks the new file's prediction.)
                    scheduleDecryptTimePrediction();
                    } catch (error) {
                    console.error('Error processing file:', error);
                    if (!isStopError(error)) notify('alertReadFileError', error.message || String(error));
                    inputText.value = '';
                        inputText.readOnly = false;
                        inputText.classList.remove('filename-display');
                        currentState.cachedInputData = null;
                    } finally {
                        // Remove processing state when complete
                        fileDropArea.classList.remove('is-processing');
                    }
            } else {
                // Show the "unsupported file type" error for anything that is not .txt / .gz
                notify('alertFileTypeNotTxt');
                inputText.value = '';
                inputText.readOnly = false;
                inputText.classList.remove('filename-display');
                currentState.cachedInputData = null;
                // Remove processing state immediately for invalid files
                fileDropArea.classList.remove('is-processing');
            }
        }
        // Clear file input value AFTER processing/error to allow re-selection
        fileInput.value = '';
    }
}

async function onFileInputChange(e) {
    const file = e.target.files[0];
    if (file) {
        // Add processing state for visual feedback
        fileDropArea.classList.add('is-processing');
        
        const fileName = file.name;
        const fileExtension = fileName.split('.').pop().toLowerCase();
        const currentState = isEncryptMode ? encryptState : decryptState;
        // A picked file replaces the current input immediately (read succeeds or fails):
        // drop the stale result, blank the Output box, and cancel pending predictions.
        beginFreshInput();

        if (isEncryptMode) {
            try {
                // Read the file in segments
                const processedData = await readFileInChunks(file);
                currentState.cachedInputData = processedData;
                // New file: the previous ciphertext is stale (otherwise the box keeps the old one and prediction is skipped)
                if (isEncryptMode) {
                    invalidateEncryptResult();
                    __livePreviewActive = false;
                    scheduleEncryptedSizePrediction();
                }
                inputText.value = `Uploaded [${processedData.filename}] (${processedData.sizeInMB}MB)`;
                inputText.readOnly = true;
                inputText.classList.add('filename-display');
                if (isEncryptMode) scheduleEncryptedSizePrediction();
                    } catch (error) {
                console.error('Error processing file:', error);
                         if (!isStopError(error)) notify('alertReadFileError', error.message || String(error));
                        inputText.value = '';
                        inputText.readOnly = false;
                        inputText.classList.remove('filename-display');
                        currentState.cachedInputData = null;
                    } finally {
                        // Remove processing state when complete
                        fileDropArea.classList.remove('is-processing');
                    }
            } else {
            // Decrypt Mode: only .txt and .gz ciphertext containers are accepted
            if (fileExtension === 'txt' || fileExtension === 'gz') {
                    try {
                    const processedData = await readFileInChunks(file);
                    currentState.cachedInputData = processedData;
                    if (isEncryptMode) {
                        invalidateEncryptResult();
                        __livePreviewActive = false;
                        scheduleEncryptedSizePrediction();
                    }
                    inputText.value = `Uploaded [${processedData.filename}] (${processedData.sizeInMB}MB)`;
                    inputText.readOnly = true;
                    inputText.classList.add('filename-display');
                    // Read-only header prediction (never writes an option): the Output box
                    // shows the expected restore time/size as soon as the file is in.
                    // A NEW file makes the previous DECRYPT result stale — drop it (state +
                    // cache + any in-flight prediction) so the Output-box "finished decrypt
                    // owns the box" guard no longer blocks the new file's prediction.
                    invalidateDecryptResult();
                    scheduleDecryptTimePrediction();
                    } catch (error) {
                    console.error('Error processing file:', error);
                         if (!isStopError(error)) notify('alertReadFileError', error.message || String(error));
                         inputText.value = '';
                         inputText.readOnly = false;
                         inputText.classList.remove('filename-display');
                         currentState.cachedInputData = null;
                    } finally {
                        // Remove processing state when complete
                        fileDropArea.classList.remove('is-processing');
            }
        } else {
                // Show the "unsupported file type" error for anything that is not .txt / .gz
                notify('alertFileTypeNotTxt');
                inputText.value = '';
                        inputText.readOnly = false;
                        inputText.classList.remove('filename-display');
                        currentState.cachedInputData = null;
                // Remove processing state immediately for invalid files
                fileDropArea.classList.remove('is-processing');
            }
        }
        // Clear file input value AFTER processing/error to allow re-selection
        fileInput.value = '';
        // On iOS a file input sometimes refuses to reopen the picker after one selection:
        // swap in a fresh input after each use so the next click is always a "clean" element.
        rebuildFileInput();
    }
}

function bindFileInputChange(el) {
    if (el) el.addEventListener('change', onFileInputChange);
}

// Replace the old input with a same-attribute, same-position new one (clears WebKit's cached state)
function rebuildFileInput() {
    if (!fileInput || !fileInput.parentNode) return fileInput;
    const fresh = document.createElement('input');
    fresh.type = 'file';
    fresh.id = 'fileInput';
    fresh.className = 'file-input';
    if (fileInput.hasAttribute('accept')) fresh.setAttribute('accept', fileInput.getAttribute('accept'));
    fileInput.parentNode.replaceChild(fresh, fileInput);
    fileInput = fresh;
    bindFileInputChange(fresh);
    return fresh;
}

bindFileInputChange(fileInput);

if (inputSection) {
    inputSection.addEventListener('dragenter', (e) => {
        if (!isFileDragEvent(e) || isExcludedDropTarget(e.target)) return;
        e.preventDefault();
        fileDragDepth++;
        setFileDragState(true);
    });

    inputSection.addEventListener('dragover', (e) => {
        if (!isFileDragEvent(e)) return;
        if (isExcludedDropTarget(e.target)) {
            // No files over the buttons, and no highlight
            setFileDragState(false);
            return;
        }
        e.preventDefault(); // must prevent default, otherwise the browser opens the file
        e.dataTransfer.dropEffect = 'copy';
        if (!inputSection.classList.contains('drag-over')) setFileDragState(true);
    });

    inputSection.addEventListener('dragleave', (e) => {
        if (!isFileDragEvent(e)) return;
        // Use a counter to cancel dragenter/dragleave jitter between children
        fileDragDepth = Math.max(0, fileDragDepth - 1);
        if (fileDragDepth === 0) setFileDragState(false);
    });

    inputSection.addEventListener('drop', (e) => {
        if (!isFileDragEvent(e) || isExcludedDropTarget(e.target)) return;
        handleFileDrop(e);
    });
}

// Dropped outside the input area: prevent the browser opening the file (would lose page state) and clear highlight
window.addEventListener('dragover', (e) => {
    if (isFileDragEvent(e)) e.preventDefault();
});
window.addEventListener('drop', (e) => {
    if (!isFileDragEvent(e)) return;
    e.preventDefault();
    fileDragDepth = 0;
    setFileDragState(false);
});
window.addEventListener('dragend', () => {
    fileDragDepth = 0;
    setFileDragState(false);
});

// Clicks in the file-selection area go to the native input.
// Note: don't set fileInput.value = '' here — on iOS, clearing it in the same tick the picker opens
// can make the system abandon the open; clear the value only after the change handler runs.

// Save file functionality
// ---------------------------------------------------------------------------
// Download filename template
// Supports ComfyUI-style %date:format% placeholders, evaluated at click time,
// so every save gets a distinct filename and won't overwrite the previous one.
//   Available format tokens: yyyy yy MM M dd d hh mm ss SSS
//   Example: 'DarkEmoji-%date:yyyyMMddhhmmss%.txt' -> DarkEmoji-20261212013153.txt
//         'DarkEmoji-%date:yyyy-MM-dd_hh-mm-ss%.txt' -> DarkEmoji-2026-12-12_01-31-53.txt
// To change the naming style, edit this one line.
const DOWNLOAD_FILENAME_TEMPLATE = 'DarkEmoji-%date:yyyyMMddhhmmss%.txt';

function padNumber(num, len) {
    return String(num).padStart(len, '0');
}

/**
 * Format a date by pattern (match long tokens first so MM isn't replaced by M)
 * @param {Date} date
 * @param {string} pattern
 * @returns {string}
 */
function formatDateByPattern(date, pattern) {
    const tokens = {
        yyyy: String(date.getFullYear()),
        yy: String(date.getFullYear()).slice(-2),
        MM: padNumber(date.getMonth() + 1, 2),
        M: String(date.getMonth() + 1),
        dd: padNumber(date.getDate(), 2),
        d: String(date.getDate()),
        hh: padNumber(date.getHours(), 2),
        mm: padNumber(date.getMinutes(), 2),
        ss: padNumber(date.getSeconds(), 2),
        SSS: padNumber(date.getMilliseconds(), 3)
    };
    return pattern.replace(/yyyy|SSS|yy|MM|dd|hh|mm|ss|M|d/g, (token) =>
        Object.prototype.hasOwnProperty.call(tokens, token) ? tokens[token] : token
    );
}

/**
 * Parse %date:...% placeholders in the filename template
 * @param {string} template e.g. 'DarkEmoji-%date:yyyyMMddhhmmss%.txt'
 * @param {Date} [now] Injected time, for testing
 * @returns {string} A filename usable directly in a.download
 */
function resolveDownloadFilename(template, now = new Date()) {
    let name = String(template || '').replace(/%date:([^%]+)%/g, (_, pattern) =>
        formatDateByPattern(now, pattern)
    );
    // Replace illegal filename chars (Windows reserved chars) to avoid silent rename or save failure
    name = name.replace(/[\\/:*?"<>|]/g, '-').trim();
    if (!name || name === '.txt') {
        name = `DarkEmoji-${formatDateByPattern(now, 'yyyyMMddhhmmss')}.txt`;
    }
    return name;
}

// iOS download via the share sheet (root fix, iPhone-field-verified):
// on iOS, going through the <a download> blob machinery (Safari's download
// UI or Chrome-iOS's own download manager) leaves stale modal state in the
// browser shell that kills every later file-picker open in the same
// document until a page reload (WebKit Bug 321847 family; Chrome-iOS
// crbug 1027058 family). navigator.share({files}) hands the file to a
// DIFFERENT presentation controller, so that broken state machine is never
// entered. Returns true when the share sheet took over (including the user
// dismissing it); false means the caller must fall back to the classic
// anchor download (non-iOS, old iOS without file sharing, or share failed
// -- e.g. an expired user gesture). Pass files ONLY: mixing text/url
// payload with files fails on some iOS builds (WebKit Bug 316518).
async function iosShareViaSheet(blob, fileName) {
    try {
        const isIOS = /iPhone|iPad|iPod/.test(navigator.userAgent)
            || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1); // iPadOS 13+
        if (!isIOS) return false;
        const file = new File([blob], fileName, { type: blob.type || 'application/octet-stream' });
        if (!(navigator.canShare && navigator.canShare({ files: [file] }))) return false;
        await navigator.share({ files: [file] });
        return true;
    } catch (err) {
        if (err && err.name === 'AbortError') return true; // user closed the sheet: handled
        console.warn('navigator.share failed, using anchor download:', err);
        return false;
    }
}

// ── Huge-output streaming helpers ──────────────────────────────────────────
// Chromium fails to read/download a single Blob above ~512 MiB. Outputs bigger than
// SAFE_SINGLE_BLOB_BYTES therefore stay as an array of parts (Blob, or Uint8Array once
// a streamed plaintext sinks switches off Blobs past 1 GiB) and are written straight to a
// user-chosen file through the File System Access API.
function isBlobPartItem(part) {
    return (typeof Blob !== 'undefined' && part instanceof Blob)
        || part instanceof Uint8Array
        || part instanceof ArrayBuffer;
}
function isBlobParts(parts) {
    return Array.isArray(parts) && parts.length > 0 && isBlobPartItem(parts[0]);
}
function blobPartsBytes(parts) {
    let n = 0;
    for (const p of parts) n += (typeof Blob !== 'undefined' && p instanceof Blob) ? p.size : (p && (p.byteLength || p.length)) || 0;
    return n;
}
async function pickSaveWritable(suggestedName, types) {
    if (typeof window.showSaveFilePicker !== 'function') return null;
    try {
        const opts = { suggestedName };
        if (types) opts.types = types;
        const handle = await window.showSaveFilePicker(opts);
        return await handle.createWritable();
    } catch (e) {
        if (e && e.name === 'AbortError') return null; // user cancelled the dialog
        throw e;
    }
}
// onProgress(doneBytes, totalBytes), when given, sees every chunk that reached the
// File System Access writable: the byte counter behind the download progress bar.
// A cooperative stop is checked at each chunk boundary (the bar's stop button).
async function writeBlobPartsToWritable(writable, parts, chunkBytes = 8 * 1024 * 1024, hooks = null) {
    let written = 0;
    const enc = new TextEncoder();
    const total = hooks && hooks.totalBytes > 0 ? hooks.totalBytes : blobPartsBytes(parts);
    const step = () => {
        if (hooks && hooks.shouldStop && hooks.shouldStop()) throw new Error(DOWNLOAD_STOPPED);
        if (hooks && hooks.onProgress) hooks.onProgress(written, total);
    };
    step();
    for (const p of parts) {
        if (typeof Blob !== 'undefined' && p instanceof Blob) {
            for (let off = 0; off < p.size; off += chunkBytes) {
                const end = Math.min(off + chunkBytes, p.size);
                await writable.write(new Uint8Array(await p.slice(off, end).arrayBuffer()));
                written += end - off;
                step();
            }
        } else if (p instanceof Uint8Array) {
            for (let off = 0; off < p.length; off += chunkBytes) {
                const end = Math.min(off + chunkBytes, p.length);
                await writable.write(p.subarray(off, end));
                written += end - off;
                step();
            }
        } else if (p instanceof ArrayBuffer) {
            const view = new Uint8Array(p);
            for (let off = 0; off < view.length; off += chunkBytes) {
                const end = Math.min(off + chunkBytes, view.length);
                await writable.write(view.subarray(off, end));
                written += end - off;
                step();
            }
        } else if (typeof p === 'string') {
            await writable.write(p);
            written += enc.encode(p).length;
            step();
        } else if (p) {
            await writable.write(p);
        }
    }
    return written;
}

// close() is the browser's completion boundary for a File System Access write. Only after
// it resolves is the file fully flushed, committed and released by the browser, so it can
// be opened/dragged by other apps or read back immediately. Finishing the UI earlier (e.g.
// when the target path first appears) leaves the file busy and later reads fail with
// NotReadableError, so callers must await this before reporting success.
async function finalizePickedWritable(writable) {
    await writable.close();
}
// Cooperative-stop sentinel for a download job the user cancelled from the progress
// bar. Like the encrypt/decrypt jobs' __STOPPED__ it is NOT a failure: the caller ends
// the job silently (no alert) and shows no success state.
const DOWNLOAD_STOPPED = '__DOWNLOAD_STOPPED__';
function isDownloadStopError(error) {
    return String((error && error.message) || error || '').includes(DOWNLOAD_STOPPED);
}

// Write bytes to an accepted save dialog behind the shared download progress bar.
//   write(hooks)  -> performs the writes, reporting every byte through hooks.onProgress
// After the last byte the bar enters the finalizing state (full, NOT green, text
// 'progressFinalizing', controls disabled) and the file is closed: Chromium's close()
// is the completion boundary (flush + commit + scan, measured ~19s on GB-scale files),
// so the bar may only go green when it resolves. A failed/aborted close walks the bar
// back to 0% and rethrows so the caller reports the real problem.
async function saveWithProgress(dp, writable, write) {
    dp.showBar();          // the save dialog is accepted - the job (and the bar) start here
    try {
        await write({
            onProgress: (done, total) => dp.showFeedProgress(done, total),
            shouldStop: () => dp.state.cancelRequested
        });
        dp.beginFinalizing();
        await writable.close();
        dp.markPhaseDone();
        dp.finishBar(true);
    } catch (e) {
        // The writable is left to the caller's abort(); the bar must not stay up.
        dp.resetBarToZero();
        dp.dismissBarAfterReset(600);
        throw e;
    }
}

async function saveBlobPartsWithPicker(parts, fileName, types, dp = null) {
    const writable = await pickSaveWritable(fileName, types);
    if (!writable) return false;
    try {
        if (dp) {
            await saveWithProgress(dp, writable,
                (hooks) => writeBlobPartsToWritable(writable, parts, 8 * 1024 * 1024,
                    { totalBytes: blobPartsBytes(parts), ...hooks }));
        } else {
            await writeBlobPartsToWritable(writable, parts);
            await finalizePickedWritable(writable);
        }
    } catch (e) {
        try { await writable.abort(); } catch (e2) { /* ignore */ }
        throw e;
    }
    return true;
}

// Huge ciphertext download (Blob parts, no mega-Blob): stream straight to disk.
// Streaming a multi-GB ciphertext to a chosen file is a long job: it runs behind the
// shared download progress bar, which tracks the bytes that reached the file, then
// holds the non-green 'finalizing' state across Chromium's close() and goes green only
// when the file is committed and released.
async function downloadBlobPartsCiphertext(parts) {
    const dp = createDownloadProgress();
    try {
        const name = resolveDownloadFilename(DOWNLOAD_FILENAME_TEMPLATE);
        if (typeof window.showSaveFilePicker === 'function') {
            const saved = await saveBlobPartsWithPicker(parts, name, [
                { description: 'Text', accept: { 'text/plain': ['.txt'] } }
            ], dp);
            if (!saved) {
                downloadFileArea.classList.remove('is-processing');
                return;
            }
            finishDownloadUI();
            return;
        }
        // Fallback for browsers without File System Access: assemble as the old path did.
        // (No bar: assembling a Blob hands the file to the browser synchronously, and the
        // browser's own download manager reports the save from there on.)
        downloadChunkedCiphertext(parts);
    } catch (e) {
        if (isDownloadStopError(e)) {
            // Bar already walked back to 0% in saveWithProgress: end silently, no green.
            downloadFileArea.classList.remove('is-processing');
            return;
        }
        console.error('Blob-parts download failed:', e);
        notify('alertDownloadFailed');
        downloadFileArea.classList.remove('is-processing');
    }
}

// Write a compact ciphertext result (huge output) as UTF-8 glyph text to the chosen file.
// Expansion is streaming: only a few MiB of glyph bytes are live at any moment.
// The expected final file size: the compact bytes expand to (totalBits / bitsPerChar)
// glyphs, and each glyph costs an average of (sum of its UTF-8 lengths / alphabet size)
// bytes. Exact enough for a byte-driven progress bar (it is a rate, not a byte count).
function compactGlyphExpectedBytes(result) {
    let compactBytes = result.compactBytes || 0;
    if (!compactBytes) for (const pt of result.compactParts) compactBytes += pt.length;
    let glyphSum = 0;
    for (const g of result.alphabet) glyphSum += new TextEncoder().encode(g).length;
    const avgGlyphBytes = glyphSum / result.alphabet.length;
    return Math.round(compactBytes * 8 / result.bitsPerChar * avgGlyphBytes)
        + (result.headerChars ? new TextEncoder().encode(result.headerChars).length : 0);
}

// onProgress(doneBytes, totalBytes) sees every glyph-text chunk that reached the
// writable; a cooperative stop is checked per compact part (the bar's stop button).
async function writeCompactGlyphsToWritable(writable, result, hooks = null) {
    let written = 0;
    const total = (hooks && hooks.totalBytes > 0) ? hooks.totalBytes : compactGlyphExpectedBytes(result);
    const step = () => {
        if (hooks && hooks.shouldStop && hooks.shouldStop()) throw new Error(DOWNLOAD_STOPPED);
        if (hooks && hooks.onProgress) hooks.onProgress(written, total);
    };
    if (result.headerChars) {
        const h = new TextEncoder().encode(result.headerChars);
        await writable.write(h);
        written += h.length;
        step();
    }
    const exp = createGlyphByteExpander(result.alphabet, result.bitsPerChar);
    for (const part of result.compactParts) {
        step();
        for (const c of exp.push(part)) { await writable.write(c); written += c.length; }
    }
    for (const c of exp.finish()) { await writable.write(c); written += c.length; }
    step();
    return written;
}

// Huge ciphertext kept as compact cipher bytes: expand to glyph text while writing to disk.
async function downloadCompactCiphertext(result) {
    try {
        const name = resolveDownloadFilename(DOWNLOAD_FILENAME_TEMPLATE);
        if (typeof window.showSaveFilePicker === 'function') {
            const dp = createDownloadProgress();
            const writable = await pickSaveWritable(name, [
                { description: 'Text', accept: { 'text/plain': ['.txt'] } }
            ]);
            if (!writable) {
                downloadFileArea.classList.remove('is-processing');
                return;
            }
            try {
                // Byte-driven bar over the streamed glyph expansion, finalizing across
                // close(), green only on the committed file (see saveWithProgress).
                await saveWithProgress(dp, writable,
                    (hooks) => writeCompactGlyphsToWritable(writable, result,
                        { totalBytes: compactGlyphExpectedBytes(result), ...hooks }));
            } catch (e) {
                try { await writable.abort(); } catch (e2) { /* ignore */ }
                throw e;
            }
            finishDownloadUI();
            return;
        }
        // Browsers without File System Access: expand into Blob parts and use an anchor download.
        const parts = [];
        if (result.headerChars) parts.push(new TextEncoder().encode(result.headerChars));
        const exp = createGlyphByteExpander(result.alphabet, result.bitsPerChar);
        for (const part of result.compactParts) for (const c of exp.push(part)) parts.push(c);
        for (const c of exp.finish()) parts.push(c);
        const blob = new Blob(parts, { type: 'text/plain;charset=utf-8' });
        if (await iosShareViaSheet(blob, name)) { finishDownloadUI(); return; }
        const url = URL.createObjectURL(blob);
        const a = document.createElement('a');
        a.href = url; a.download = name;
        document.body.appendChild(a);
        a.click();
        document.body.removeChild(a);
        setTimeout(() => URL.revokeObjectURL(url), 60000);
        finishDownloadUI();
    } catch (e) {
        if (isDownloadStopError(e)) {
            downloadFileArea.classList.remove('is-processing');
            return;
        }
        console.error('Compact download failed:', e);
        notify('alertDownloadFailed');
        downloadFileArea.classList.remove('is-processing');
    }
}

// Blobified-ciphertext download: the Blob is already assembled by the chunk sink during
// encryption (never heap-resident), so this only names it and hands it to the browser.
async function downloadBlobCiphertext(blob) {
    try {
        const name = resolveDownloadFilename(DOWNLOAD_FILENAME_TEMPLATE);
        if (await iosShareViaSheet(blob, name)) {
            finishDownloadUI();
            return;
        }
        const url = URL.createObjectURL(blob);
        const a = document.createElement('a');
        a.href = url;
        a.download = name;
        document.body.appendChild(a);
        a.click();
        document.body.removeChild(a);
        setTimeout(() => URL.revokeObjectURL(url), 60000);
        // Same success feedback as every other download branch (the anchor click is
        // synchronous, so the hand-off to the browser is complete at this point).
        finishDownloadUI();
    } catch (e) {
        console.error('Blob download failed:', e);
        notify('alertDownloadFailed');
        downloadFileArea.classList.remove('is-processing');
    }
}

// Shared success UI after a download was handed to the browser.
function finishDownloadUI() {
    downloadFileArea.classList.remove('is-processing');
    downloadFileArea.classList.add('is-success');
    setTimeout(() => downloadFileArea.classList.remove('is-success'), 500);
}

// Chunked-ciphertext download: the Blob is assembled from string chunks, avoiding any single giant allocation
async function downloadChunkedCiphertext(chunks) {
    try {
        const blob = new Blob(chunks, { type: 'text/plain;charset=utf-8' });
        // Same naming as every other encrypted output: DarkEmoji-<timestamp>.txt
        // (this path used to build "darkemoji-<n>-chars.txt" — a leftover from early
        // debug tooling; the char count leaks input size and looks like a different format)
        const name = resolveDownloadFilename(DOWNLOAD_FILENAME_TEMPLATE);
        if (await iosShareViaSheet(blob, name)) {
            finishDownloadUI();
            return;
        }
        const url = URL.createObjectURL(blob);
        const a = document.createElement('a');
        a.href = url;
        a.download = name;
        document.body.appendChild(a);
        a.click();
        document.body.removeChild(a);
        setTimeout(() => URL.revokeObjectURL(url), 60000);
        // Same success feedback as every other download branch (the anchor click is
        // synchronous, so the hand-off to the browser is complete at this point).
        finishDownloadUI();
    } catch (e) {
        console.error('Chunked download failed:', e);
        notify('alertDownloadFailed');
        downloadFileArea.classList.remove('is-processing');
    }
}

// ============ Download popup menu (raw / compressed .gz, styled as 3-row stack) ====
// Encrypt-mode ciphertext offers two entries: raw .txt (instant) and compressed .gz
// (streams the ciphertext through gzip first: ~2x smaller, costs one deflate pass).
// Decrypt-mode output keeps the direct single-click download — the restored file is
// whatever it was; re-wrapping it in .gz behind the user's back would change the artifact.
// The menu is position:fixed and JS-aligned to the download cell: inside the section
// it would be clipped by .output-section/.button-group overflow:hidden (the invisible
// popup made the button look dead). Same width/height as the cell => a seamless
// 3-row button stack at any zoom.
const downloadMenu = document.getElementById('downloadMenu');
const downloadOptRaw = document.getElementById('downloadOptRaw');
const downloadOptGzip = document.getElementById('downloadOptGzip');

function positionDownloadMenu() {
    if (!downloadMenu) return false;
    const rect = downloadFileArea.getBoundingClientRect();
    const group = downloadFileArea.parentElement;
    const sec = downloadFileArea.closest('.output-section');
    // The menu is a pure CSS overlay now: it sets NO coordinates at all, so it can
    // never drift from the cell at any DPR, browser zoom or iOS pinch zoom (the old
    // fixed+JS version measured once at open time and went stale under zoom).
    // The only thing left to decide is whether the section is tall enough to show it:
    // .output-section keeps overflow:hidden for the collapse animation, so a menu that
    // would poke above the section gets clipped. In that case keep the button a plain
    // direct download - never a dead button.
    const groupH = group ? group.getBoundingClientRect().height : rect.height + 2;
    const menuH = rect.height * 2 + 1; // two rows + the 1px line above the first one
    const room = sec ? sec.clientHeight - groupH : 0;
    if (rect.width < 2 || rect.height < 2 || room < menuH) { closeDownloadMenu(); return false; }
    // Long translations in a narrow column: shrink the font instead of ellipsizing
    for (const opt of [downloadOptRaw, downloadOptGzip]) {
        if (!opt) continue;
        opt.style.fontSize = '';
        let fs = parseFloat(getComputedStyle(opt).fontSize) || 14;
        while (opt.scrollWidth > opt.clientWidth && fs > 10) {
            fs -= 0.5;
            opt.style.fontSize = `${fs}px`;
        }
    }
    return true;
}

function openDownloadMenu() {
    if (!positionDownloadMenu()) return false;
    downloadMenu.classList.add('show');
    // Small hint on the gz entry when we know what it will cost (from the live prediction)
    if (downloadOptGzip && encryptState.predictedGzMs > 1500) {
        downloadOptGzip.title = window.getTranslation('downloadOptGzipHint', formatDurationShort(encryptState.predictedGzMs));
    } else if (downloadOptGzip) {
        downloadOptGzip.removeAttribute('title');
    }
    // MUST return true: the click handler only skips the direct download when the
    // menu actually opened. Without this the menu opened for one frame and the raw
    // download ran anyway (user report: "menu never appears, just downloads").
    return true;
}
function closeDownloadMenu() {
    downloadMenu && downloadMenu.classList.remove('show');
}
// fixed coords go stale on scroll/resize — re-anchor while open (also on section collapse)
window.addEventListener('resize', () => {
    if (downloadMenu && downloadMenu.classList.contains('show')) positionDownloadMenu();
});
window.addEventListener('scroll', () => {
    if (downloadMenu && downloadMenu.classList.contains('show')) closeDownloadMenu();
}, true);

// Instant press feedback for the download cell and both menu rows.
// The inherited 0.3s color transition made quick taps end before the color
// visibly moved (the press state only appeared when dragging outside first —
// the long-press case the user noticed); JS class covers mobile browsers
// where :active is flaky once pointer-events or overlays change mid-press.
for (const pressEl of [downloadFileArea, downloadOptRaw, downloadOptGzip]) {
    if (!pressEl) continue;
    pressEl.addEventListener('pointerdown', () => pressEl.classList.add('is-pressed'));
    const clearPressed = () => pressEl.classList.remove('is-pressed');
    pressEl.addEventListener('pointerup', clearPressed);
    pressEl.addEventListener('pointercancel', clearPressed);
    pressEl.addEventListener('pointerleave', clearPressed);
}
// Safety net: the download path adds .is-processing (pointer-events:none) right at
// click time, so the element's own pointerup can be retargeted away and never clear
// the class — a stuck dark button. Clear all press states on any document pointerup.
document.addEventListener('pointerup', () => {
    document.querySelectorAll('.is-pressed').forEach((el) => el.classList.remove('is-pressed'));
});

// ── Shared DOWNLOAD progress bar ──────────────────────────────────────────────
// The single progress-bar controller for every file-producing download job (the
// compressed .gz download and the direct/restore downloads). It is deliberately the
// SAME widget as the encrypt/decrypt bars: same container class and markup, same
// bottom control row (resume / pause / stop), same smoothing (the displayed value
// chases the target at a fixed rate so a fast stage never looks like a jump), same
// rules for the two terminal states — green only after the job really produced the
// file, and any stop/failure animates the bar back down to 0% instead of freezing it
// at a fake percentage.
//
// PHASES (the target is the fraction of the work that is really done — the bar is
// never allowed to appear in the job's last instants already at 100%):
//   feed  : bytes/units accepted  / total            -> climbs to 99.5
//   drain : an owed tail is draining                -> 99.5 -> 99.95
//   done  : 100
// For a File System Access write the caller then goes through the finalizing state
// (see beginFinalizing): the bar is full but NOT green, the text reads
// 'progressFinalizing' and the controls are disabled — the bytes are on disk while
// Chromium's close() is still flushing/committing/scanning the file (measured ~19s on
// GB-scale outputs). Only once close() resolves does finishBar(true) turn it green and
// release the download button, so the bar never reports a save that is not over.
//
// showBar() is NOT called at construction: every caller mounts the bar at its own
// "the work begins" instant (for a File System Access save that is right after the
// save dialog, so a cancelled dialog never flashed a bar).
function createDownloadProgress() {
    const __lblFinalizing = (window.getTranslation ? window.getTranslation('progressFinalizing') : 'Finalizing file…');
    const state = {
        cancelRequested: false,   // stop button: the job must end (see GZIP_CANCELLED / isStopError)
        frozen: false,            // pause button: the bar stops moving, the job keeps its state
        failed: false,            // stop/failure: discard late progress (parity with __progressFailed)
        finalizing: false,        // browser close() in flight: bytes written, file not yet committed/released
        phase: 'feed',
        fedFrac: 0,               // fraction of the source that entered the pipeline
        drainOut: 0,              // bytes of the owed tail that have drained
        tailEstimate: 0,          // what the pipeline still owed when feeding ended (measured)
        targetPct: 0,             // where the job really is
        displayedPct: 0,          // what the bar shows (chases targetPct)
        animTimer: null,
        barEl: null
    };
    const PROGRESS_TICK_MS = 60;  // same cadence/step as the encrypt/decrypt bars
    const PROGRESS_MAX_STEP = 4;
    const renderBar = () => {
        if (!state.barEl) return;
        const fill = state.barEl.querySelector('.progress-bar-fill');
        const text = state.barEl.querySelector('.progress-text');
        if (fill) fill.style.width = `${state.displayedPct}%`;
        if (text && !state.finalizing) text.textContent = `${Math.floor(state.displayedPct)}%`;
    };
    const animateBar = () => {
        if (state.animTimer || state.frozen || state.cancelRequested || state.failed) return;
        state.animTimer = setInterval(() => {
            const target = Math.min(100, Math.max(0, state.targetPct));
            if (state.displayedPct >= target) { clearInterval(state.animTimer); state.animTimer = null; return; }
            const gap = target - state.displayedPct;
            const step = Math.min(gap, target >= 100 ? 12 : (gap > 30 ? PROGRESS_MAX_STEP * 1.5 : PROGRESS_MAX_STEP));
            state.displayedPct = Math.min(target, state.displayedPct + step);
            renderBar();
        }, PROGRESS_TICK_MS);
    };
    // The bar's target, from the phase state. Monotonic (never walks back) exactly
    // like updateProgress() in the encrypt/decrypt path.
    const setTargetFromPhase = () => {
        if (state.failed) return;   // a stopped/failed job must not push the walking-down bar back up
        let v = 0;
        if (state.phase === 'feed') v = state.fedFrac * 99.5;
        else if (state.phase === 'drain') {
            // What the pipeline still owes is not knowable in advance, so it is measured
            // once when feeding ends; approach 100 asymptotically and let 'done' close the gap.
            const x = Math.min(1, state.drainOut / Math.max(64, state.tailEstimate));
            v = 99.5 + (1 - Math.exp(-3 * x)) * 0.5;
        }
        else if (state.phase === 'done') v = 100;
        if (v <= state.targetPct) return;
        state.targetPct = v;
        animateBar();
    };
    const showBar = () => {
        state.barEl = createProgressBarShell();
        // State shows as a button highlight only (defaults to resume/playing)
        const setControlActive = (action) => {
            state.barEl.querySelectorAll('.progress-ctrl-btn').forEach((b) => {
                b.classList.toggle('active', b.dataset.action === action);
            });
        };
        state.barEl.querySelectorAll('.progress-ctrl-btn').forEach((btn) => {
            btn.addEventListener('click', () => {
                if (state.finalizing) return; // close() cannot be cancelled once started
                const action = btn.dataset.action;
                setControlActive(action);
                if (action === 'pause') {
                    state.frozen = true;
                    if (state.animTimer) { clearInterval(state.animTimer); state.animTimer = null; }
                } else if (action === 'resume') {
                    state.frozen = false;
                    animateBar();
                } else if (action === 'stop') {
                    if (state.animTimer) { clearInterval(state.animTimer); state.animTimer = null; }
                    // Start the walk back to 0% AT THE CLICK INSTANT. Setting only
                    // cancelRequested would leave the bar parked at its last value
                    // until the job notices the cancel at the next work-unit boundary,
                    // which reads as a dead bar.
                    resetBarToZero();
                }
            });
        });
        // Same mount point as every other progress bar in the app
        (document.querySelector('.container') || document.body).appendChild(state.barEl);
        state.barEl.style.display = 'flex';
        setTimeout(() => state.barEl && state.barEl.classList.add('visible'), 10);
        return state.barEl;
    };
    // Stop/failure path: drop the green state and animate back to 0%, then remove.
    // CRITICAL: the animation draws against the element it was handed (`el`), NOT
    // against the `state.barEl` field. The callers detach it (set it to null) right
    // after calling this, and renderBar() bails with `if (!state.barEl) return` — so a
    // reset that routed through renderBar() painted zero frames and the bar visibly
    // froze in place, then faded out. That is the "no walk-back-to-zero" symptom: the
    // code existed all along and was silently neutralized by its own guard.
    const resetBarToZero = () => {
        // Idempotent: the stop button and the catch block both call it. When the walk
        // down is already running, restarting it would add a fresh 500ms in the middle.
        if (state.failed && state.animTimer) return;
        if (state.animTimer) { clearInterval(state.animTimer); state.animTimer = null; }
        state.failed = true;              // late progress must not revive the bar
        state.frozen = false;
        state.cancelRequested = true;     // stop == cancel (parity with the encrypt bar's stop)
        state.finalizing = false;
        state.targetPct = 0;
        const el = state.barEl;
        if (!el) return;
        el.querySelector('.progress-bar-fill')?.classList.remove('completed');
        el.querySelector('.progress-text')?.classList.remove('completed');
        const start = state.displayedPct;
        const paint = (v) => {
            const fill = el.querySelector('.progress-bar-fill');
            const text = el.querySelector('.progress-text');
            if (fill) fill.style.width = `${v}%`;
            if (text) text.textContent = `${Math.floor(v)}%`;
        };
        if (start <= 0) { paint(0); return; }
        const startTime = Date.now();
        const DURATION = 500;             // same 500ms ease-out as resetProgressToZero()
        state.animTimer = setInterval(() => {
            const k = Math.min(1, (Date.now() - startTime) / DURATION);
            const eased = 1 - Math.pow(1 - k, 2);
            // ceil so the ease-out tail does not show 0% early; 0% lands at the 500ms end
            state.displayedPct = Math.ceil(start * (1 - eased));
            paint(state.displayedPct);
            if (k >= 1) { clearInterval(state.animTimer); state.animTimer = null; }
        }, 30);
    };
    // Fade the bar out and remove it, N ms after a reset animation was started.
    const dismissBarAfterReset = (delay) => {
        const el = state.barEl; state.barEl = null;
        if (!el) return;
        setTimeout(() => {
            el.classList.remove('visible');
            setTimeout(() => el.remove(), 300);
        }, delay);
    };
    // The green terminal state: 100% + completed, then removed. Called ONLY when the
    // job really handed the finished file over (for a File System Access save: after
    // close() resolved), never while the browser is still committing the file.
    const finishBar = (ok) => {
        if (!state.barEl) return;
        if (ok) {
            state.targetPct = 100;
            state.displayedPct = 100;
            renderBar();
            state.barEl.querySelector('.progress-bar-fill')?.classList.add('completed');
            state.barEl.querySelector('.progress-text')?.classList.add('completed');
        }
        if (state.animTimer) { clearInterval(state.animTimer); state.animTimer = null; }
        const el = state.barEl; state.barEl = null;
        setTimeout(() => {
            el.classList.remove('visible');
            setTimeout(() => el.remove(), 300);
        }, 500);
    };
    // The byte units are on disk / the pipeline drained, the file is handed over, and
    // the bar goes FULL but not green: the text shows 'progressFinalizing' and the
    // controls are disabled. Used before a File System Access close() (which cannot be
    // cancelled) and before the browser commits an anchor download.
    const beginFinalizing = () => {
        state.finalizing = true;
        if (state.animTimer) { clearInterval(state.animTimer); state.animTimer = null; }
        state.displayedPct = 100;
        state.targetPct = 100;
        if (state.barEl) {
            const fill = state.barEl.querySelector('.progress-bar-fill');
            const text = state.barEl.querySelector('.progress-text');
            if (fill) fill.style.width = '100%';
            if (text) text.textContent = __lblFinalizing;
            state.barEl.querySelectorAll('.progress-ctrl-btn').forEach((b) => { b.disabled = true; });
        }
    };
    // feed-phase progress from a done/total byte (or unit) count.
    const showFeedProgress = (done, total) => {
        if (!(total > 0)) return;
        state.fedFrac = Math.min(1, done / total);
        setTargetFromPhase();
    };
    // The feed is over; `tailBytes` is what the pipeline still owes (measured, not guessed).
    const enterDrain = (tailBytes) => {
        state.tailEstimate = tailBytes;
        state.phase = 'drain';
        setTargetFromPhase();
    };
    // The job produced its file: the target may go to 100.
    const markPhaseDone = () => {
        state.phase = 'done';
        setTargetFromPhase();
    };
    const advanceDrain = (bytes) => {
        state.drainOut += Math.max(0, bytes);
        setTargetFromPhase();
    };
    return {
        state,
        showBar, renderBar, animateBar, setTargetFromPhase,
        showFeedProgress, enterDrain, advanceDrain, markPhaseDone,
        beginFinalizing, resetBarToZero, dismissBarAfterReset, finishBar
    };
}

// Stream any ciphertext source (string | chunk array | Blob) through gzip and save as .gz.
// Memory stays flat at any size: reads stream in ~4 MiB slices, compressed output streams
// into Blob parts, and a bounded queue keeps the pipe under backpressure.
async function downloadCiphertextAsGzip(source) {
    // The gzip container replaces the .txt suffix outright (DarkEmoji-<ts>.gz, not
    // DarkEmoji-<ts>.txt.gz): the payload is a ciphertext either way, so keeping .txt
    // in front of .gz states a format that is not there.
    const name = resolveDownloadFilename(DOWNLOAD_FILENAME_TEMPLATE).replace(/\.txt$/i, '') + '.gz';
    downloadFileArea.classList.remove('is-processing');
    downloadFileArea.classList.add('is-processing');
    const compactSrc = (source && source.__compactCipher) ? source.__compactCipher : null;
    const sourceBlobParts = isBlobParts(source) ? source : null;
    const streamingToFile = !!(sourceBlobParts || compactSrc) && typeof window.showSaveFilePicker === 'function';
    let gzWritable = null;
    if (streamingToFile) {
        try {
            gzWritable = await pickSaveWritable(name, [
                { description: 'Gzip archive', accept: { 'application/gzip': ['.gz'] } }
            ]);
            if (!gzWritable) {
                downloadFileArea.classList.remove('is-processing');
                return;
            }
        } catch (e) {
            console.error('Gzip save picker failed:', e);
            downloadFileArea.classList.remove('is-processing');
            notify('alertDownloadFailed');
            return;
        }
    }
    // ── Progress bar: the SAME widget as the encrypt/decrypt bars and the
    // direct/restore downloads (shared controller: createDownloadProgress).
    // The target is the fraction of the SOURCE that has entered the compression
    // pipe — an honest live measure: the writer is gated on desiredSize
    // (backpressure), so bytes accepted ≈ bytes the engine has digested.
    //   feed  : source bytes accepted / source total   -> climbs to 99.5
    //   drain : the engine's owed tail is draining      -> 99.5 -> 99.95
    //   done  : 100 (job produced the file)
    const dp = createDownloadProgress();
    const state = dp.state;
    const cancelRequested = () => state.cancelRequested;   // read-only view for the loops
    const frozen = () => state.frozen;
    const barPhase = () => state.phase;
    const showBar = dp.showBar;
    const setTargetFromPhase = dp.setTargetFromPhase;
    const finishBar = dp.finishBar;
    const resetBarToZero = dp.resetBarToZero;
    const dismissBarAfterReset = dp.dismissBarAfterReset;
    const beginFinalizing = dp.beginFinalizing;
    // THE CLICK INSTANT: the bar is mounted before any compression work exists.
    // Compression is the long step of this job, so creating the bar from the first
    // progress callback — the old behaviour — made it appear in the job's last
    // instants, i.e. after all the work the user could see was already finished.
    showBar();
    try {

        // Feed: async generator over the source
        async function* feedChunks() {
            if (compactSrc) {
                // Expand compact cipher bytes to UTF-8 glyph text on the fly.
                const exp = createGlyphByteExpander(compactSrc.alphabet, compactSrc.bitsPerChar);
                if (compactSrc.headerChars) yield new TextEncoder().encode(compactSrc.headerChars);
                for (const part of compactSrc.compactParts) {
                    if (cancelRequested()) throw new Error('GZIP_CANCELLED');
                    for (const c of exp.push(part)) {
                        if (cancelRequested()) throw new Error('GZIP_CANCELLED');
                        yield c;
                    }
                }
                for (const c of exp.finish()) {
                    if (cancelRequested()) throw new Error('GZIP_CANCELLED');
                    yield c;
                }
                return;
            }
            if (typeof source === 'string') {
                const STEP = 4 * 1024 * 1024;
                for (let off = 0; off < source.length; off += STEP) {
                    if (cancelRequested()) throw new Error('GZIP_CANCELLED');
                    yield source.slice(off, Math.min(off + STEP, source.length));
                }
            } else if (Array.isArray(source)) {
                for (const c of source) {
                    if (cancelRequested()) throw new Error('GZIP_CANCELLED');
                    if (!c) continue;
                    if (typeof Blob !== 'undefined' && c instanceof Blob) {
                        // Each part is itself small (< ~512 MiB), so slicing it is safe.
                        for (let off = 0; off < c.size; off += GZ_CHUNK) {
                            if (cancelRequested()) throw new Error('GZIP_CANCELLED');
                            yield new Uint8Array(await c.slice(off, Math.min(off + GZ_CHUNK, c.size)).arrayBuffer());
                        }
                    } else if (c instanceof Uint8Array) {
                        for (let off = 0; off < c.length; off += GZ_CHUNK) {
                            if (cancelRequested()) throw new Error('GZIP_CANCELLED');
                            yield c.subarray(off, Math.min(off + GZ_CHUNK, c.length));
                        }
                    } else if (c instanceof ArrayBuffer) {
                        const view = new Uint8Array(c);
                        for (let off = 0; off < view.length; off += GZ_CHUNK) {
                            if (cancelRequested()) throw new Error('GZIP_CANCELLED');
                            yield view.subarray(off, Math.min(off + GZ_CHUNK, view.length));
                        }
                    } else {
                        yield c;
                    }
                }
            } else if (typeof Blob !== 'undefined' && source instanceof Blob) {
                for (let off = 0; off < source.size; off += GZ_CHUNK) {
                    if (cancelRequested()) throw new Error('GZIP_CANCELLED');
                    yield new Uint8Array(await source.slice(off, Math.min(off + GZ_CHUNK, source.size)).arrayBuffer());
                }
            } else if (source && typeof source.stream === 'function') {
                const rd = source.stream().getReader();
                for (;;) {
                    if (cancelRequested()) { try { rd.cancel(); } catch (e) {} throw new Error('GZIP_CANCELLED'); }
                    const { done, value } = await rd.read();
                    if (done) break;
                    if (value) yield value;
                }
            }
        }

        const enc = new TextEncoder();
        let sourceBytes = 0;
        // Progress denominator in UTF-8 bytes: Blob parts know their real sizes; compact
        // results estimate the expanded glyph text from their cipher-byte total; for
        // string/chunk sources the recorded length is UTF-16 units (~3.4 bytes/unit).
        let rawTotal;
        if (compactSrc) {
            let compactBytes = compactSrc.compactBytes || 0;
            if (!compactBytes) for (const p of compactSrc.compactParts) compactBytes += p.length;
            let glyphSum = 0;
            for (const g of compactSrc.alphabet) glyphSum += enc.encode(g).length;
            const avgGlyphBytes = glyphSum / compactSrc.alphabet.length;
            const totalBits = compactBytes * 8;
            const totalGlyphs = Math.floor(totalBits / compactSrc.bitsPerChar) + ((totalBits % compactSrc.bitsPerChar) ? 1 : 0);
            rawTotal = enc.encode(compactSrc.headerChars || '').length + Math.round(totalGlyphs * avgGlyphBytes);
        } else {
            rawTotal = isBlobParts(source) ? blobPartsBytes(source)
                : (typeof Blob !== 'undefined' && source instanceof Blob) ? source.size
                : Math.round((encryptState.cipherTotalLength || encryptState.predictedCipherBytes || 0) * 3.4);
        }

        // ── The compression itself runs in a DedicatedWorker (src/js/gzWorker.js)
        // whenever one can be created. Two independent reasons, both measured:
        //   1. a CompressionStream on the MAIN thread occupies it fully — a page probe
        //      measured 2.9s of compression during which requestAnimationFrame ran 0
        //      times, a 20ms setInterval ran 0 times and a MutationObserver fired 0
        //      times. This bar's own smoothing timer, its DOM writes and its three
        //      buttons are starved with everything else, so no bar-side design can make
        //      it move during the work. Off-thread, the main thread stays free.
        //   2. a DedicatedWorker has its own V8 page-heap ceiling (the main thread's is
        //      ~4GB regardless of installed RAM — the reason a 128GB machine still
        //      crashed mid-compression); the deflate pipeline's live state now lives
        //      against that ceiling.
        // The main-thread path below is KEPT as a fallback: createWorkerCompat needs
        // src/js/worker-sources.js (the file:// mirror) and worker-created browsers,
        // so it can legitimately fail and the download must still work.
        const GZ_CHUNK = 4 * 1024 * 1024;
        let gzWorker = null;
        if (typeof createWorkerCompat === 'function' && typeof Worker !== 'undefined') {
            try {
                gzWorker = await createWorkerCompat('./src/js/gzWorker.js', 'gzWorker');
            } catch (e) {
                console.warn('gzip download: worker unavailable, falling back to the main thread:', e && e.message);
                gzWorker = null;
            }
        }
        // Feed the worker; its {op:'fed'} ack is the backpressure gate (one chunk in
        // flight), and 'consumed' is the bytes it has FULLY digested — a stricter and
        // more honest numerator than "bytes accepted into a pipe".
        const runOnWorker = async () => {
            const w = gzWorker;
            let seq = 0;
            let ack = null;
            let jobErr = null;
            let gzBlob = null;
            let lastOut = 0;
            let writeChain = Promise.resolve();
            let writeError = null;
            w.onmessage = (e) => {
                const m = e.data || {};
                if (m.op === 'fed') {
                    sourceBytes = m.consumed;
                    if (barPhase() === 'feed' && rawTotal) dp.showFeedProgress(m.consumed, rawTotal);
                    if (ack) { const a = ack; ack = null; a.res(m); }
                } else if (m.op === 'out') {
                    // Drain phase: the engine's output arrives in real pieces, which is
                    // the fine-grained counter once the source is gone.
                    if (barPhase() === 'drain') dp.advanceDrain(Math.max(0, m.outBytes - lastOut));
                    lastOut = m.outBytes;
                } else if (m.op === 'chunk') {
                    // Streaming mode: write each compressed batch straight to the chosen file.
                    const bytes = new Uint8Array(m.bytes);
                    writeChain = writeChain.then(async () => {
                        if (!writeError && gzWritable) {
                            try {
                                await gzWritable.write(bytes);
                            } catch (err) { writeError = err; }
                        }
                        w.postMessage({ op: 'chunkAck' });
                    });
                } else if (m.op === 'done') {
                    gzBlob = m.blob || null;
                    if (ack) { const a = ack; ack = null; a.res(null); }
                } else if (m.op === 'err') {
                    jobErr = new Error('gzip worker: ' + m.message);
                    if (ack) { const a = ack; ack = null; a.rej(jobErr); }
                }
            };
            const send = (msg) => new Promise((res, rej) => {
                ack = { res, rej };
                w.postMessage(msg);
            });
            const waitDone = () => new Promise((res, rej) => { ack = { res, rej }; });
            try {
                for await (const chunk of feedChunks()) {
                    const bytes = typeof chunk === 'string' ? enc.encode(chunk) : chunk;
                    // Pause: a real pause, not a frozen picture — while paused the job
                    // stops handing bytes over, so the worker drains and idles.
                    while (frozen() && !cancelRequested()) await new Promise(r => setTimeout(r, 60));
                    if (cancelRequested()) throw new Error('GZIP_CANCELLED');
                    await send({ op: 'feed', bytes, seq: ++seq, streamOut: streamingToFile });
                    if (jobErr) throw jobErr;
                }
                // The engine's owed tail (the buffered final deflate block + the 8-byte
                // gzip trailer) is bounded by one chunk of output; measured by the worker.
                dp.enterDrain(256 * 1024);
                w.postMessage({ op: 'drain', seq: ++seq });
                await waitDone();
                await writeChain;
                if (writeError) throw writeError;
                if (jobErr) throw jobErr;
            } finally {
                // The stop button and every exit path end the worker's life here: no
                // half-compressed file, no leaked thread.
                try { w.terminate(); } catch (e) { /* already gone */ }
                gzWorker = null;
            }
            if (cancelRequested()) throw new Error('GZIP_CANCELLED');
            return gzBlob;
        };
        // Fallback: the same pipeline on the main thread. Identical bytes, identical
        // bar semantics — the only difference is that the UI (bar included) cannot
        // repaint while the compression runs, because it is the thread being occupied.
        const runOnMainThread = async () => {
            const cs = new CompressionStream('gzip');
            const writer = cs.writable.getWriter();
            const reader = cs.readable.getReader();
            const parts = [];
            const pumpPromise = (async () => {
                for (;;) {
                    const { done, value } = await reader.read();
                    if (done) break;
                    if (streamingToFile) {
                        await gzWritable.write(value);
                    } else {
                        parts.push(value);
                    }
                    if (barPhase() === 'drain') dp.advanceDrain(value.length);
                }
            })();
            try {
                for await (const chunk of feedChunks()) {
                    const bytes = typeof chunk === 'string' ? enc.encode(chunk) : chunk;
                    sourceBytes += bytes.length;
                    while (frozen() && !cancelRequested()) await new Promise(r => setTimeout(r, 60));
                    if (cancelRequested()) throw new Error('GZIP_CANCELLED');
                    await writer.write(bytes);
                    if (rawTotal) dp.showFeedProgress(sourceBytes, rawTotal);
                }
                dp.enterDrain(Math.max(64, (writer.desiredSize === null ? 0 : writer.desiredSize) + 16));
                await writer.close();
                await pumpPromise;
            } catch (e) {
                // A stream left half-fed must not keep its queue alive.
                try { writer.abort().catch(() => {}); } catch (e2) { /* already closed */ }
                throw e;
            }
            if (cancelRequested()) throw new Error('GZIP_CANCELLED');
            return streamingToFile ? null : new Blob(parts, { type: 'application/gzip' });
        };

        state.phase = 'feed';
        const usedWorker = !!gzWorker;
        const gzBlob = usedWorker ? await runOnWorker() : await runOnMainThread();
        if (streamingToFile) {
            // close() is the browser's completion boundary. When all bytes are written the
            // target path may already show its full size while Chromium is still flushing /
            // committing / scanning it (close() can stay pending for many seconds on GB-scale
            // outputs). Until close() resolves the file is still held by the browser and
            // reading it from outside fails with NotReadableError, so the bar explicitly
            // shows a non-green "finalizing" state (controls disabled) and only reports
            // success — 100% green, bar hidden, button released — after close() resolves.
            beginFinalizing();
            await gzWritable.close();
            gzWritable = null;
            state.finalizing = false;
            dp.markPhaseDone();
            finishBar(true);
            finishDownloadUI();
            return;
        }
        dp.markPhaseDone();

        if (await iosShareViaSheet(gzBlob, name)) {
            finishBar(true);
            finishDownloadUI();
            return;
        }
        const url = URL.createObjectURL(gzBlob);
        const a = document.createElement('a');
        a.href = url; a.download = name; a.style.display = 'none';
        document.body.appendChild(a);
        a.click();
        setTimeout(() => {
            document.body.removeChild(a);
            URL.revokeObjectURL(url);
            rebuildFileInput();
        }, 100);
        // The hand-off to the browser is done now: finish the bar synchronously so the
        // completed state is never racing the job's resolved promise (the 500 ms hide
        // delay inside finishBar still lets the green 100% state be seen).
        finishBar(true);
        finishDownloadUI();
    } catch (e) {
        state.finalizing = false;
        // The stop button: not a failure the user has to be warned about, and the bar
        // walks back down to 0% (same convention as a stopped encryption). The walk
        // usually already started at the click (see the stop handler); resetBarToZero
        // is idempotent and the removal below keeps its full 500ms window.
        if (state.cancelRequested || String(e && e.message).includes('GZIP_CANCELLED')) {
            if (gzWritable) { const w = gzWritable; gzWritable = null; try { await w.abort(); } catch (e2) { /* ignore */ } }
            resetBarToZero();
            dismissBarAfterReset(600);
            downloadFileArea.classList.remove('is-processing');
            // Parity with a stopped encryption/decryption (failProgress): the bar walks back
            // to 0% and NO success state is shown. A file the user cancelled was never
            // produced (the writable is aborted, the partial .gz is discarded), so the
            // download button must not flash the green "saved" state for it.
            return;
        }
        if (gzWritable) { const w = gzWritable; gzWritable = null; try { await w.abort(); } catch (e2) { /* ignore */ } }
        console.error('Compressed (.gz) download failed:', e);
        // Same as failProgress() in the encrypt/decrypt path: the bar is animated back
        // to 0% (never left at a half-way value, never turned green) and only then removed.
        resetBarToZero();
        dismissBarAfterReset(700);
        downloadFileArea.classList.remove('is-processing');
        notify('alertDownloadFailed');
    }
}

// Route the current encrypt-mode ciphertext to the gzip path; null when unavailable.
function getCipherSourceForGzip() {
    if (encryptState.outputCompact) return { __compactCipher: encryptState.outputCompact };
    if (encryptState.outputParts && encryptState.outputParts.length) return encryptState.outputParts;
    if (encryptState.outputBlob) return encryptState.outputBlob;
    if (encryptState.outputChunks && encryptState.outputChunks.length) return encryptState.outputChunks;
    if (encryptState.fullEncryptedOutput) return encryptState.fullEncryptedOutput;
    return null;
}

if (downloadOptRaw) downloadOptRaw.addEventListener('click', (e) => {
    e.stopPropagation();
    closeDownloadMenu();
    performDownloadRaw();
});
if (downloadOptGzip) downloadOptGzip.addEventListener('click', (e) => {
    e.stopPropagation();
    closeDownloadMenu();
    const src = getCipherSourceForGzip();
    if (!src) {
        // Same rule as the raw path: input changed and nothing was re-encrypted
        // (empty page keeps the classic "nothing to download" copy).
        notify(downloadBlockKey());
        return;
    }
    if (typeof CompressionStream === 'undefined') {
        notify('alertGzipUnsupported');
        return;
    }
    downloadCiphertextAsGzip(src);
});
// Dismiss the menu on any click outside it. Registered in the CAPTURE phase on
// document: many handlers on the page call e.stopPropagation() (the three mode
// buttons' presets, the cipher-menu row, the language link, the section toggles,
// the theme title...), and a bubble-phase document listener never runs for those
// clicks - the menu stayed open over all of them. Capture runs before any target
// handler, so no stopPropagation() on the page can suppress it, and "click
// anywhere outside the menu closes it" finally holds for every position.
document.addEventListener('click', (e) => {
    if (!downloadMenu || !downloadMenu.classList.contains('show')) return;
    // Clicks inside the download cell (re-open / toggle) and inside the menu's own
    // rows are handled by their own listeners; do not act on them here.
    if (downloadFileArea.contains(e.target) || downloadMenu.contains(e.target)) return;
    closeDownloadMenu();
}, true);
document.addEventListener('keydown', (e) => {
    if (e.key === 'Escape') closeDownloadMenu();
});

downloadFileArea.addEventListener('click', () => {
    // Encrypt mode + an actual ciphertext result: pop the two-option menu above the
    // cell. If there is no room above (cell near the viewport top), fall through to
    // a plain direct download — the button must never appear dead.
    if (isEncryptMode && getCipherSourceForGzip()) {
        if (downloadMenu && downloadMenu.classList.contains('show')) {
            closeDownloadMenu();
            return;
        }
        if (openDownloadMenu()) return;
    }
    closeDownloadMenu();
    performDownloadRaw();
});

function performDownloadRaw() {
    // Give immediate visual feedback
    downloadFileArea.classList.add('is-processing');
    
    // Process download logic in a microtask to avoid freezing the UI
    setTimeout(async () => {
        // settleLivePreview() below cancels any queued preview update; remember whether
        // one was coming so the stale-block path can re-arm it (otherwise "type text,
        // click download too early" would toast forever — the preview got eaten).
        const hadPendingPreview = !!__livePreviewTimer || __livePreviewBusy;
        try {
            // Let the live preview settle first: what is exported must match what is displayed
            await settleLivePreview();

            // User-approved rule: the Output box may hold stale content (the previous
            // result) or just the read-only prediction note after an input change. Only a
            // completed Encrypt/Decrypt run for the CURRENT input may be downloaded —
            // otherwise toast + stop, never auto-run the job the user did not click.
            if (!hasRealResultForCurrentInput()) {
                notify(downloadBlockKey());
                if (hadPendingPreview && isEncryptMode && !encryptState.cachedInputData) scheduleLiveEmojiPreview();
                downloadFileArea.classList.remove('is-processing');
                return;
            }

            // Try to get the full content from several sources
            let contentToDownload = null;

            // 0a. Blobified ciphertext (huge file): the Blob is already assembled — download directly
            if (isEncryptMode && encryptState.outputBlob) {
                downloadBlobCiphertext(encryptState.outputBlob);
                return;
            }
            // 0a2. Huge ciphertext kept as Blob parts (one Blob above ~512 MiB cannot be
            // downloaded in Chromium): stream the parts straight to a chosen file.
            if (isEncryptMode && encryptState.outputParts && encryptState.outputParts.length) {
                downloadBlobPartsCiphertext(encryptState.outputParts);
                return;
            }
            // 0a3. Huge ciphertext kept as compact cipher bytes in memory: expand to glyph
            // text while streaming straight to the chosen file (incognito-safe).
            if (isEncryptMode && encryptState.outputCompact) {
                downloadCompactCiphertext(encryptState.outputCompact);
                return;
            }

            // 0b. Chunked ciphertext (large file): assemble the Blob from the chunk array, never join into one string
            const chunkedForDownload = isEncryptMode ? encryptState.outputChunks : null;
            if (chunkedForDownload && chunkedForDownload.length) {
                downloadChunkedCiphertext(chunkedForDownload);
                return;
            }

            // Decrypted binary: assemble the Blob from raw bytes directly (no base64 string).
            // v6 streamed plaintext keeps an array of parts — Blob accepts them natively.
            let binaryBytes = null;
            let binaryParts = null;
            let binaryBlob = null;
            let binaryBlobParts = null;
            if (!isEncryptMode && decryptState.outputBytes) {
                if (decryptState.outputBytes instanceof Uint8Array) binaryBytes = decryptState.outputBytes;
                else if (Array.isArray(decryptState.outputBytes)) {
                    if (isBlobParts(decryptState.outputBytes)) binaryBlobParts = decryptState.outputBytes;
                    else binaryParts = decryptState.outputBytes;
                }
                else if (decryptState.outputBytes instanceof Blob) binaryBlob = decryptState.outputBytes;
            }

            // 1. Try outputCache first
            if (!binaryBytes && !binaryParts && !binaryBlob && !binaryBlobParts) contentToDownload = outputCache.getOriginalText();
            
            // 2. If not in cache, try the full-content variable in state
            if (!contentToDownload && !binaryBytes && !binaryParts && !binaryBlob && !binaryBlobParts) {
                if (isEncryptMode && encryptState.fullEncryptedOutput) {
                    contentToDownload = encryptState.fullEncryptedOutput;
                } else if (!isEncryptMode && decryptState.fullEncryptedOutput) {
                    contentToDownload = decryptState.fullEncryptedOutput;
                } else {
                    // 3. If no full content is recorded, use what is currently displayed
                    contentToDownload = outputText.value;
                }
            }
            
            if (!contentToDownload && !binaryBytes && !binaryParts && !binaryBlob && !binaryBlobParts) {
                // If there is nothing to download, show a hint
        notify('alertNoContentToDownload');
                downloadFileArea.classList.remove('is-processing');
        return;
    }

            // Set the download filename (encrypt mode uses a timestamped template to avoid overwriting)
            let fileName = resolveDownloadFilename(DOWNLOAD_FILENAME_TEMPLATE);
            let fileType = 'text/plain'; // default to text type
            let isBase64Binary = false; // whether this is binary data converted from Base64
            
            // Check whether decrypt mode and whether it is a binary file
            if (!isEncryptMode && decryptState.cachedOutputData) {
                fileName = decryptState.cachedOutputData.filename || 'decrypted.txt';
                
                // Get the content-type flag from cache or state
                isBase64Binary = outputCache.getIsBase64Binary() || 
                                (decryptState.cachedOutputData && decryptState.cachedOutputData.isBase64Binary);
            
                // Check the extension to determine file type and handling
                const fileExt = fileName.split('.').pop().toLowerCase();
                // Consistent with the decrypt side: only explicit text extensions are treated as text;
                // everything else (heic/m4v/avif/jfif/dng/cr2/mts/apk/epub, etc.) is restored exactly as binary.
                const TEXT_LIKE_EXT = new Set([
                    'txt', 'text', 'md', 'markdown', 'rst', 'log', 'csv', 'tsv',
                    'json', 'jsonl', 'xml', 'yml', 'yaml', 'toml', 'ini', 'conf', 'cfg', 'properties', 'env',
                    'html', 'htm', 'xhtml', 'css', 'scss', 'less', 'js', 'mjs', 'cjs', 'ts', 'tsx', 'jsx',
                    'py', 'rb', 'php', 'go', 'rs', 'java', 'kt', 'swift', 'c', 'h', 'cpp', 'hpp', 'cs',
                    'sh', 'bash', 'bat', 'cmd', 'ps1', 'sql', 'tex', 'bib', 'diff', 'patch',
                    'srt', 'vtt', 'ass', 'ssa', 'nfo', 'cue', 'rtf', 'adoc', 'org'
                ]);
                if (!TEXT_LIKE_EXT.has(fileExt) || isBase64Binary) {
                    // Set the isBase64Binary flag to ensure binary handling
                    isBase64Binary = true;
                    
                    // Set the appropriate MIME type from the extension
                    const mimeTypes = {
                        // image formats
                        'pdf': 'application/pdf',
                        'png': 'image/png',
                        'jpg': 'image/jpeg',
                        'jpeg': 'image/jpeg',
                        'gif': 'image/gif',
                        'bmp': 'image/bmp',
                        'tiff': 'image/tiff',
                        'webp': 'image/webp',
                        'svg': 'image/svg+xml',
                        'ico': 'image/x-icon',
                        // audio formats
                        'mp3': 'audio/mpeg',
                        'wav': 'audio/wav',
                        'ogg': 'audio/ogg',
                        'flac': 'audio/flac',
                        'aac': 'audio/aac',
                        'm4a': 'audio/mp4',
                        'wma': 'audio/x-ms-wma',
                        // video formats
                        'mp4': 'video/mp4',
                        'avi': 'video/x-msvideo',
                        'mkv': 'video/x-matroska',
                        'mov': 'video/quicktime',
                        'wmv': 'video/x-ms-wmv',
                        'flv': 'video/x-flv',
                        'webm': 'video/webm',
                        '3gp': 'video/3gpp',
                        // compression and archive formats
                        'zip': 'application/zip',
                        'rar': 'application/vnd.rar',
                        '7z': 'application/x-7z-compressed',
                        'tar': 'application/x-tar',
                        'gz': 'application/gzip',
                        'bz2': 'application/x-bzip2',
                        'xz': 'application/x-xz',
                        // document formats
                        'doc': 'application/msword',
                        'docx': 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
                        'xls': 'application/vnd.ms-excel',
                        'xlsx': 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
                        'ppt': 'application/vnd.ms-powerpoint',
                        'pptx': 'application/vnd.openxmlformats-officedocument.presentationml.presentation',
                        'odt': 'application/vnd.oasis.opendocument.text',
                        'ods': 'application/vnd.oasis.opendocument.spreadsheet',
                        'odp': 'application/vnd.oasis.opendocument.presentation',
                        // executables and scripts
                        'exe': 'application/vnd.microsoft.portable-executable',
                        'dll': 'application/x-msdownload',
                        'so': 'application/octet-stream',
                        'dmg': 'application/x-apple-diskimage',
                        'app': 'application/octet-stream',
                        'msi': 'application/x-msi',
                        'bin': 'application/octet-stream',
                        'jar': 'application/java-archive',
                        // other binary formats
                        'iso': 'application/x-iso9660-image',
                        'torrent': 'application/x-bittorrent',
                        'dat': 'application/octet-stream',
                        'db': 'application/octet-stream',
                        'sqlite': 'application/x-sqlite3',
                        'mdb': 'application/x-msaccess',
                        'accdb': 'application/x-msaccess',
                        'psd': 'image/vnd.adobe.photoshop',
                        'ai': 'application/postscript',
                        'eps': 'application/postscript'
                    };
            
                    // Get the MIME type for the extension; fall back to a generic binary type
                    fileType = mimeTypes[fileExt] || 'application/octet-stream';
                }
            }
            else if (isEncryptMode) {
                fileName = resolveDownloadFilename(DOWNLOAD_FILENAME_TEMPLATE);
            }
            
            // Huge restored binary kept as Blob parts: stream straight to disk, never
            // merge. A GB-scale restore runs behind the shared download progress bar
            // (byte-tracked, then the non-green finalizing state across close()).
            if (isBase64Binary && binaryBlobParts) {
                if (blobPartsBytes(binaryBlobParts) > SAFE_SINGLE_BLOB_BYTES && typeof window.showSaveFilePicker === 'function') {
                    const dp = createDownloadProgress();
                    try {
                        const saved = await saveBlobPartsWithPicker(binaryBlobParts, fileName, null, dp);
                        if (!saved) { downloadFileArea.classList.remove('is-processing'); return; }
                        finishDownloadUI();
                        return;
                    } catch (e) {
                        if (isDownloadStopError(e)) {
                            downloadFileArea.classList.remove('is-processing');
                            return;
                        }
                        console.error('Blob-parts download failed:', e);
                        notify('alertDownloadFailed');
                        downloadFileArea.classList.remove('is-processing');
                        return;
                    }
                }
                binaryParts = binaryBlobParts;
                binaryBlobParts = null;
            }

            // Create the appropriate Blob
            let downloadBlob;
            
            if (isBase64Binary && binaryBlob) {
                // GB-scale streamed plaintext already lives in a Blob (heap-independent): reuse it.
                // fileType is only a label here; the Blob bytes are what matters (re-wrap is free).
                downloadBlob = binaryBlob.type === fileType ? binaryBlob : binaryBlob.slice(0, binaryBlob.size, fileType);
            } else if (isBase64Binary && (binaryBytes || binaryParts)) {
                // The decrypted output is raw bytes: Blob directly, no base64 (saves a 1.33x giant string).
                // Streamed plaintext (v6) hands us the parts array as-is — no concatenation needed.
                downloadBlob = new Blob(binaryParts || [binaryBytes], { type: fileType });
            } else if (isBase64Binary) {
                // Legacy path: content exists as a base64 string
                try {
                    
                    // Ensure we have a valid Base64 string
                    // First check the string looks like valid Base64
                    let base64Content = contentToDownload;
                    
                    // Fix: custom safe Base64 decode (async)
                    const safeBase64ToArrayBuffer = async (base64) => {
                        try {
                            // Try direct handling, which may work for simple Base64 strings
                            const binaryString = await base64ToBinary(base64);
                            const bytes = new Uint8Array(binaryString.length);
                            for (let i = 0; i < binaryString.length; i++) {
                                bytes[i] = binaryString.charCodeAt(i);
                }
                            return bytes;
                        } catch (e) {
                            console.warn("Standard Base64 decode failed, trying a more robust method:", e);
                            
                            // If the standard method fails, try TextDecoder/TextEncoder
                            try {
                                // First convert a possibly-Unicode string to the standard Base64 charset
                                // Strip all non-Base64 characters
                                base64 = base64.replace(/[^A-Za-z0-9+/=]/g, '');
                                
                                // Process in chunks to avoid memory issues on large files
                                const chunks = [];
                                const chunkSize = 1024 * 1024; // 1MB chunks
                                
                                for (let i = 0; i < base64.length; i += chunkSize) {
                                    const chunk = base64.slice(i, i + chunkSize);
                                    // Use standard atob decode (async)
                                    const binaryChunk = await base64ToBinary(chunk);
                                    const bytesChunk = new Uint8Array(binaryChunk.length);
                                    for (let j = 0; j < binaryChunk.length; j++) {
                                        bytesChunk[j] = binaryChunk.charCodeAt(j);
                }
                                    chunks.push(bytesChunk);
                                }
                                
                                // Merge all chunks
                                let totalLength = 0;
                                for (const chunk of chunks) {
                                    totalLength += chunk.length;
                                }
                                
                                const result = new Uint8Array(totalLength);
                                let offset = 0;
                                for (const chunk of chunks) {
                                    result.set(chunk, offset);
                                    offset += chunk.length;
                                }
                                
                                return result;
                            } catch (innerError) {
                                console.error("Robust Base64 decode also failed:", innerError);
                                throw new Error(`Failed to decode Base64 content: ${innerError.message}`);
                            }
                        }
                    };
                    
                    // Use the enhanced Base64 decode (async)
                    const bytes = await safeBase64ToArrayBuffer(base64Content);
                    downloadBlob = new Blob([bytes], { type: fileType });
                } catch (error) {
                    console.error("Base64-to-binary conversion failed:", error);
                    notify('alertBase64ToBinaryFailed');
                    downloadFileArea.classList.remove('is-processing');
                    return;
                }
            } else {
                // For text files, create the Blob directly from the content
                downloadBlob = new Blob([contentToDownload], { type: fileType });
            }
            
            // iOS: hand the file to the share sheet first. On success the
            // <a download>/blob machinery never runs, so the browser-shell
            // modal-state poison that kills the file picker cannot start.
            if (await iosShareViaSheet(downloadBlob, fileName)) {
                finishDownloadUI();
                return;
            }

            // Anchor download (desktop/Android, or iOS share unavailable)
            // Create a temporary URL via URL.createObjectURL
            const url = URL.createObjectURL(downloadBlob);
            
            // Create the download link and simulate a click
    const a = document.createElement('a');
    a.href = url;
            a.download = fileName;
            a.style.display = 'none';
    document.body.appendChild(a);
    a.click();
            
            // Remove after a delay to ensure the download started
            setTimeout(() => {
    document.body.removeChild(a);
    URL.revokeObjectURL(url);
                // On iOS, after closing the Blob-download system panel, the native file input becomes un-openable.
                // Swap in a fresh input when the download ends (measured: only a page refresh used to recover).
                rebuildFileInput();
                downloadFileArea.classList.remove('is-processing');
                
                // Show the success state
                downloadFileArea.classList.add('is-success');
                setTimeout(() => {
                    downloadFileArea.classList.remove('is-success');
                }, 500);
            }, 100);
            
        } catch (error) {
            console.error('Download failed:', error);
            notify('alertDownloadFailed');
            downloadFileArea.classList.remove('is-processing');
        }
    }, 10);
}

// Size tail of the restored-file caption. The input box labels an uploaded file as
// "Uploaded [name] (NN.NN MB)" (sizeInMB = bytes / 1MiB, two decimals, no space);
// the decrypt Output box uses the identical tail, so a restored file reads
// "已还原 [movie.mp4] (123.45 MB)". Byte counts come from decrypt(): the worker's
// decompressed total for streamed runs, the byte-array length (or the UTF-8 length
// of the decoded text) for every run that lands in memory.
function restoredCaptionSizeSuffix(byteCount) {
    if (typeof byteCount !== 'number' || !(byteCount >= 0)) return '';
    return ` (${(byteCount / (1024 * 1024)).toFixed(2)}MB)`;
}

// Build the "Restored [name] (NN.NNMB)" caption for one decrypt result, shared by
// every display path (streamed / in-memory, current mode / mode-switched) so the
// size tail can never drift between decryption shapes.
function buildRestoredCaption(decryptResult) {
    return window.getTranslation('restoredLabel', decryptResult.filename)
        + restoredCaptionSizeSuffix(decryptResult.plainTotalBytes);
}

// Action button click handler
actionBtn.addEventListener('click', async () => { // Make the handler async
    // Real operation starts: cancel any in-flight live preview; the real result takes over the Output box
    __livePreviewToken++;
    __livePreviewActive = false;
    // Reset the worker's control flags (clear any stop/pause left from the previous operation)
    if (typeof window.__sendWorkerControl === 'function') window.__sendWorkerControl('reset');
    collapseAllTextareas();
    if (!inputText.value.trim()) {
        notify('alertNoInput'); // Use global translation
        return;
    }
    
    // Record the starting mode so results are attributed correctly
    const startingMode = isEncryptMode ? 'encrypt' : 'decrypt';
    // Release stale result caches before this operation starts accumulating new output.
    releasePreviousResultCaches(startingMode);
    // If the previous progress bar hasn't faded out yet, reset the button highlight to play/resume
    const __staleProgressEl = startingMode === 'encrypt' ? encryptProgressElement : decryptProgressElement;
    if (__staleProgressEl) {
        __staleProgressEl.querySelectorAll('.progress-ctrl-btn').forEach(b => {
            b.classList.toggle('active', b.dataset.action === 'resume');
        });
    }
    const currentModeState = isEncryptMode ? encryptState : decryptState;
    
    // Declare progress variables first so they exist before use
    let currentProgressValue = 0;
    // Smooth progress: the target (currentProgressValue) may jump far at once,
    // the displayed value catches up at a fixed rate to avoid a sudden leap or a stuck value.
    const PROGRESS_TICK_MS = 60;
    const PROGRESS_MAX_STEP = 4;   // advance at most 4% per tick
    let __progressFrozen = false;
    // The task is already failed/aborted: discard any late progress callbacks,
    // otherwise a late worker progress would push the reset bar back up (even to a green 100%).
    let __progressFailed = false;
    let displayedProgressValue = 0;
    let progressAnimTimer = null;
    const renderProgress = (el, v) => {
        const fill = el.querySelector('.progress-bar-fill');
        const text = el.querySelector('.progress-text');
        if (fill) fill.style.width = `${v}%`;
        if (text) text.textContent = `${Math.floor(v)}%`;
    };
    // The green "completed" style is only allowed after a result is actually produced (see markProgressCompleted)
    const clearProgressCompleted = (el) => {
        if (!el) return;
        const fill = el.querySelector('.progress-bar-fill');
        const text = el.querySelector('.progress-text');
        if (fill) fill.classList.remove('completed');
        if (text) text.classList.remove('completed');
    };
    const markProgressCompleted = (el) => {
        if (!el) return;
        const fill = el.querySelector('.progress-bar-fill');
        const text = el.querySelector('.progress-text');
        if (fill) fill.classList.add('completed');
        if (text) text.classList.add('completed');
    };
    const getProgressElement = () => (startingMode === 'encrypt' ? encryptProgressElement : decryptProgressElement);
    const animateProgress = (el) => {
        if (progressAnimTimer || __progressFrozen || __progressFailed) return;
        progressAnimTimer = setInterval(() => {
            const target = Math.min(100, Math.max(0, currentProgressValue));
            if (displayedProgressValue >= target) {
                clearInterval(progressAnimTimer);
                progressAnimTimer = null;
                return;
            }
            const gap = target - displayedProgressValue;
            const step = Math.min(gap, target >= 100 ? 12 : (gap > 30 ? PROGRESS_MAX_STEP * 1.5 : PROGRESS_MAX_STEP));
            displayedProgressValue = Math.min(target, displayedProgressValue + step);
            renderProgress(el, displayedProgressValue);
        }, PROGRESS_TICK_MS);
    };

    // On stop/failure, animate the bar back to 0% (not a misleading 100%, and not an instant reset)
    const resetProgressToZero = (el) => {
        // Task already finished: ignore late progress and drop the green completed state immediately
        __progressFailed = true;
        clearProgressCompleted(el);
        if (progressAnimTimer) { clearInterval(progressAnimTimer); progressAnimTimer = null; }
        __progressFrozen = false;
        currentProgressValue = 0;
        const start = displayedProgressValue;
        if (start <= 0) { if (el) renderProgress(el, 0); return; }
        const startTime = Date.now();
        const DURATION = 500; // reset animation is uniformly 500ms
        progressAnimTimer = setInterval(() => {
            const tms = Date.now() - startTime;
            const k = Math.min(1, tms / DURATION);
            const eased = 1 - Math.pow(1 - k, 2); // ease-out: fast then slow
            // Use ceil so the ease-out tail doesn't show 0% early; 0% lands exactly at the 500ms end
            displayedProgressValue = Math.ceil(start * (1 - eased));
            if (el) renderProgress(el, displayedProgressValue);
            if (k >= 1) { clearInterval(progressAnimTimer); progressAnimTimer = null; }
        }, 30);
    };
    // Every "task didn't succeed" exit (error dialog, wrong/missing password, invalid input, user stop) goes here:
    // animate the bar back to 0% and never show the green completed state.
    const failProgress = () => resetProgressToZero(getProgressElement());
    // For early returns (before try/finally): fade back to 0% then remove, so no bar lingers
    const dismissProgressBar = () => {
        const el = getProgressElement();
        if (!el) return;
        setTimeout(() => {
            el.classList.remove('visible');
            setTimeout(() => {
                el.remove();
                if (startingMode === 'encrypt') {
                    if (encryptProgressElement === el) encryptProgressElement = null;
                } else {
                    if (decryptProgressElement === el) decryptProgressElement = null;
                }
            }, 300);
        }, 500);
    };
    const updateProgress = (progress, subtask = '', extraInfo = null) => {
        // Task failed/aborted: discard late progress so it can't push the resetting bar back up
        if (__progressFailed) return;
        // Ensure progress only ever increases, unless it's the final 100% which should always be shown.
        if (progress < currentProgressValue && progress < 100) {
            return; // Ignore progress updates that would cause a jump back, unless it's 100%
        }
        currentProgressValue = Math.max(currentProgressValue, progress); // Update to the new highest progress reported
        
        // Pick the right progress element by the starting mode
        let progressElement = startingMode === 'encrypt' ? encryptProgressElement : decryptProgressElement;
        
        if (!progressElement) {
            // Create and insert the progress bar element - remove the subtask-text element
            progressElement = createProgressBarShell();
            // State is expressed by button highlight only: default play/resume; clicking highlights that one
            const setControlActive = (action) => {
                progressElement.querySelectorAll('.progress-ctrl-btn').forEach(b => {
                    b.classList.toggle('active', b.dataset.action === action);
                });
            };
            progressElement.querySelectorAll('.progress-ctrl-btn').forEach(btn => {
                btn.addEventListener('click', () => {
                    const action = btn.dataset.action;
                    setControlActive(action);
                    if (action === 'pause') {
                        // Freeze the progress animation immediately so it visually "stops" without waiting for the worker
                        if (progressAnimTimer) { clearInterval(progressAnimTimer); progressAnimTimer = null; }
                        __progressFrozen = true;
                    } else if (action === 'resume') {
                        __progressFrozen = false;
                        animateProgress(progressElement);
                    } else if (action === 'stop') {
                        if (progressAnimTimer) { clearInterval(progressAnimTimer); progressAnimTimer = null; }
                        __progressFrozen = true;
                    }
                    if (typeof window.__sendWorkerControl === 'function') {
                        window.__sendWorkerControl(action);
                    }
                });
            });
            document.querySelector('.container').appendChild(progressElement);
            
            // Update the global progress bar reference
            if (startingMode === 'encrypt') {
                encryptProgressElement = progressElement;
            } else {
                decryptProgressElement = progressElement;
            }
            
            // Once shown, the bar stays until the task ends and finally / dismissProgressBar() fades it out.
            // No longer shown/hidden by UI mode — otherwise a mid-task mode switch would hide it until the next progress event.
            progressElement.style.display = 'flex';
            // Fade in; use setTimeout so the visible class is added after the DOM updates
            setTimeout(() => {
                progressElement.classList.add('visible');
            }, 10);
        }
        
        // After the target updates, animate the displayed value toward it (no instant jump)
        animateProgress(progressElement);

        // Note: no longer apply the green completed style just because progress >= 100.
        // Reaching 100% only means the stage finished, not success (wrong password / JSON errors can happen after 100%).
        // Green is set only by markProgressCompleted() after a real result; failure always calls failProgress() back to 0%.

        // Remove subtask-text related code
        // No longer handle subtask/extraInfo display
    };

    // Show initial progress immediately, without waiting for decryption to start
    // v6.2: the whole main-thread prelude (input read + header parse) is instantaneous for any
    // file size, so it occupies 1..3 only; decrypt()'s own mapping continues at 3..5 (KDF/hkdf)
    // and the linear body band starts at 5.
    updateProgress(1, 'Processing...');

    let preDecodedInputForDecrypt = null; // Variable to store pre-decoded input for decryption
    // Whether encryption parameters (salt/algorithm/etc.) were recognized from the input.
    // Distinguishes "correct structure but wrong key (bad password)" from "input is not a ciphertext at all".
    let decryptCipherRecognized = false;
    // The public header parsed during parameter extraction (reused on decrypt to save a parse)
    let parsedEnvelopeForAction = null;

    // In decrypt mode, try to extract and set parameters (only once)
    if (!isEncryptMode) {
        // Progress to 1%: starting to prepare input decoding
        updateProgress(1, 'Preparing to decode input');
        let inputContentForParamExtraction = '';
        if (currentModeState.cachedInputData && (currentModeState.cachedInputData.data || currentModeState.cachedInputData.isStreamedFile)) {
            if (currentModeState.cachedInputData.isStreamedFile) {
                // Large-ciphertext streaming: recognize parameters from the file head only (header is at the front)
                inputContentForParamExtraction = currentModeState.cachedInputData.headText || '';
                preDecodedInputForDecrypt = null;
                updateProgress(3, 'Extracting parameters from the file tail');
            } else if (currentModeState.cachedInputData.isPlainText) {
                // A text file is already read as text (ciphertext .txt); use directly, no base64 decode needed
                inputContentForParamExtraction = currentModeState.cachedInputData.data;
                preDecodedInputForDecrypt = inputContentForParamExtraction;
                updateProgress(3, 'Using text input');
            } else try {
                // Decode asynchronously in the Worker to avoid UI jank
                actionBtn.disabled = true; // disable the button while decoding
                actionBtn.classList.add('is-loading');
                updateSubtitle('Decoding file content...');
                
                // Progress to 1%: decoding
                updateProgress(1, 'Decoding input file');

                inputContentForParamExtraction = await base64ToUnicodeInWorker(currentModeState.cachedInputData.data, (progress, subtask, extraInfo) => {
                    // Decoding maps to 1%-2% of overall progress (v6.2 prelude compression)
                    if (progress > 0) {
                        const mappedProgress = 1 + Math.floor(progress * 0.01);
                        updateProgress(mappedProgress, 'decodingBase64', extraInfo);
                    }
                });
                
                preDecodedInputForDecrypt = inputContentForParamExtraction; // Store for later use
                updateSubtitle('File content decoded');
                
                // Progress to 2%: decoding done
                updateProgress(2, 'Decoding complete');

            } catch (error) {
                console.error("Worker decode of uploaded file content failed (param extraction):", error);
                showToast(window.getTranslation('toastDecodeFileFailed'), 'error');
                // On decode failure, we may need to fall back or notify the user
                inputContentForParamExtraction = inputText.value; // fall back to the textarea, which may not be desired
                actionBtn.disabled = false;
                actionBtn.classList.remove('is-loading');
                updateSubtitle('');
                // Aborted: reset the bar to 0% and fade out (not yet in try/finally, so finish manually)
                failProgress();
                dismissProgressBar();
                return; // stop further actions
            }
        } else {
            inputContentForParamExtraction = inputText.value;
            // Progress to 3%: using input text directly, skip decoding
            updateProgress(3, 'Using text input');
        }

        // Continue only after successfully obtaining content for parameter extraction
        if (inputContentForParamExtraction) {
            try {
                actionBtn.disabled = true; // disable the button while extracting parameters
                actionBtn.classList.add('is-loading');
                updateSubtitle('Extracting encryption parameters...');
                
                // Progress to 3%: starting parameter extraction
                updateProgress(3, 'Extracting parameters');
        
                const encryptionParams = await extractEncryptionParametersInWorker(inputContentForParamExtraction, (progress, subtask, extraInfo) => {
                    // Parameter extraction maps to 3%-4% of overall progress (24-glyph header parse)
                    if (progress > 0) {
                        const mappedProgress = 3 + Math.floor(progress * 0.01);
                        updateProgress(mappedProgress, subtask, extraInfo);
                    }
                    
                    // Log progress simply, without referencing the outer updateProgress
                    if (subtask && progress % 25 === 0) {
                    }
                    
                    // Log only when there is an emoji count
                    if (extraInfo && extraInfo.info && extraInfo.info.emojiCount) {
                    }
                });

        if (encryptionParams) {
                    decryptCipherRecognized = true; // the input is structurally a valid ciphertext
                    setDecryptionOptions(encryptionParams); // set UI options
                    currentModeState.extractedSalt = null;
                    parsedEnvelopeForAction = encryptionParams.header || null;
                    // A no-password ciphertext ignores any typed password: warn right away,
                    // before the (potentially slow) decryption actually starts.
                    if (parsedEnvelopeForAction && parsedEnvelopeForAction.hasPassword === false
                        && password.value && password.value.length > 0) {
                        showToast(window.getTranslation('toastPasswordIgnored'), 'info');
                    }
                    updateSubtitle('Encryption parameters extracted');
                    // Progress to 4%: parameter extraction complete
                    updateProgress(4, 'Parameters extracted');
                     // Could cache a decoded copy here to avoid re-decoding
                    preDecodedInputForDecrypt = inputContentForParamExtraction;
        } else {
                    console.warn("Could not extract valid encryption parameters. Not an encrypted file, or unsupported format.");
                    // No more orange toast (too intrusive): log only; decryption still tries with the UI parameters
                    updateSubtitle('Parameter extraction failed');
                    // Advance to 4% even when extraction fails
                    updateProgress(4, 'Using default parameters');
                }
            } catch (error) {
                console.error("Error extracting encryption parameters:", error);
                showToast(window.getTranslation('toastParamsExtractError'), 'error');
                updateSubtitle('Parameter extraction error');
                // On error, advance to 4% and continue
                updateProgress(4, 'Extraction error, using defaults');
        }
        } else {
            // Nothing to extract; still advance to 4%
            updateProgress(4, 'Nothing to extract');
        }
        // After extraction/decode, restore the button (unless an error already returned early)
        actionBtn.disabled = false;
        actionBtn.classList.remove('is-loading');
        // updateSubtitle(''); // decide whether to clear the subtitle

    } else {
        // In encrypt mode, clear any extracted salt (if present)
        currentModeState.extractedSalt = null;
        preDecodedInputForDecrypt = null; // clear the pre-decoded input
        // Encrypt mode also shows initial progress immediately
        updateProgress(1, 'Preparing to encrypt'); // prelude band starts at 1 (v6.2 remap)
    }

    // Disable the button and show loading before actually running encrypt/decrypt
    actionBtn.disabled = true;
    actionBtn.classList.add('is-loading'); // Add loading visual state
    
    // No longer clear output early: keep the size prediction/live preview while encrypting,
    // and overwrite it with the result once encryption produces the emoji.
    
    // updateProgress is already defined at the top of the function
    
    try {
        // Run the operation for the current mode
    if (isEncryptMode) {
        // Non-blocking hint for big originals (v6): shown on EVERY client past the threshold —
        // processing a huge file can take a long time or die on browser memory limits on any
        // device (the old touch-based "mobile" probe also lit up on touchscreens/pens, so the
        // gate was dropped on purpose and the copy is now device-neutral).
        {
            const ci = encryptState.cachedInputData;
            const rawSize = ci ? (ci.file ? ci.file.size : (ci.bytes ? ci.bytes.length : new TextEncoder().encode(ci.data || inputText.value || '').length)) : new TextEncoder().encode(inputText.value || '').length;
            if (rawSize > 100 * 1024 * 1024) {
                showToast(window.getTranslation('toastHugeFile'), 'info');
            }
        }
        // 1. Assemble content: text as UTF-8 raw bytes, binary as raw bytes (no base64 wrapping)
        const encInput = (() => {
            if (encryptState.cachedInputData && encryptState.cachedInputData.isPlainText) {
                return {
                    filename: encryptState.cachedInputData.filename || 'Text.txt',
                    isBinary: false,
                    text: encryptState.cachedInputData.data || ''
                };
            }
            if (encryptState.cachedInputData) {
                const c = encryptState.cachedInputData;
                if (c.isStreamedEncryptFile && c.file) {
                    // Big file: stream from the File handle during Feed (never heap-resident).
                    return {
                        filename: c.filename || 'file.bin',
                        isBinary: !c.isText,
                        file: c.file,
                        streamFromFile: true
                    };
                }
                return {
                    filename: c.filename || 'file.bin',
                    // .txt/.md/.json etc. keep "text" semantics (restored as readable UTF-8 on decrypt),
                    // but the content is encrypted as raw bytes, not a giant string.
                    isBinary: !c.isText,
                    bytes: c.bytes || null,
                    text: (c.bytes ? undefined : (c.data || ''))
                };
            }
            return { filename: 'Text.txt', isBinary: false, text: inputText.value };
        })();
        // v6 compression policy: whitelisted (already-compressed) formats skip deflate entirely
        encInput.compressionMethod = shouldSkipCompression(encInput.filename) ? 0 : 2;

            // 2. Collect the user's settings (options)
            try {
                // Get the encryption settings
                const encryptionOptions = {
                    selectedAlgorithm: getSelectedOptionValue('algorithm'),
                    selectedIterations: getSelectedOptionValue('iterations'),
                    selectedBase: getSelectedOptionValue('base'),
                    selectedKdf: getSelectedOptionValue('kdf'),
                    selectedEmojiVersion: getSelectedOptionValue('emojiVersion')
                };
                
                // 3. Run encryption
                const encryptedResult = await withEncSessionLock(() => encrypt(encInput, password.value, encryptionOptions, updateProgress));
                // A result was actually produced: now allow the green completed state
                markProgressCompleted(getProgressElement());
                // Feed the real end-to-end rate back into the duration calibration
                try {
                    if (typeof window.__applyRealEncryptRun === 'function') {
                        window.__applyRealEncryptRun(window.__lastEncryptPayloadBytes || 0, window.__lastEncryptDurationMs || 0, currentKdfConfigKey());
                    }
                } catch (e) { /* calibration is best-effort */ }

                // Result shapes: string (small) | { chunks, length, isChunked } (large)
                // | { blob, length, isChunked, blobified } (huge: kept as a Blob, never a string).
                const isBlobCipher = !!(encryptedResult && encryptedResult.blobified);
                const isChunkedCipher = !!(encryptedResult && encryptedResult.isChunked);
                const cipherChunks = (isChunkedCipher && !isBlobCipher) ? encryptedResult.chunks : null;
                const cipherTotalLength = encryptedResult.length;

                // Head text for the 100-glyph preview: chunks -> first chunk; blob -> read ~4KB slice.
                let cipherHead = '';
                if (isBlobCipher) {
                    if (typeof encryptedResult.head === 'string') {
                        cipherHead = encryptedResult.head;
                    } else if (encryptedResult.blob) {
                        try {
                            cipherHead = await encryptedResult.blob.slice(0, 2048).text();
                        } catch (e) {
                            console.warn('Ciphertext blob head read failed:', e);
                            cipherHead = '';
                        }
                    }
                } else if (isChunkedCipher) {
                    cipherHead = encryptedResult.chunks[0] || '';
                } else {
                    cipherHead = encryptedResult;
                }

                // Preview text shared by both branches below
                const buildPreview = () => {
                    let preview = '';
                    let count = 0;
                    const previewLimit = 100;
                    try {
                        const segmenter = new Intl.Segmenter(undefined, { granularity: 'grapheme' });
                        for (const segment of segmenter.segment(cipherHead)) {
                            if (count >= previewLimit) break;
                            preview += segment.segment;
                            count++;
                        }
                    } catch (e) {
                        console.warn("Intl.Segmenter unavailable, falling back to truncation:", e);
                        preview = cipherHead.substring(0, 100);
                    }
                    return `${window.getTranslation('previewLabel', 100, cipherTotalLength)}\n${preview}...`;
                };

                // 4. Process and display the encryption result
                if (startingMode === 'encrypt' && isEncryptMode) { // ensure the user hasn't switched modes

                    // Store the full result for download (chunk array / Blob / Blob parts — never a giant string)
                    encryptState.outputChunks = cipherChunks;
                    encryptState.outputBlob = (isBlobCipher && encryptedResult.blob) ? encryptedResult.blob : null;
                    encryptState.outputParts = (isBlobCipher && encryptedResult.parts) ? encryptedResult.parts : null;
                    encryptState.outputCompact = (isBlobCipher && encryptedResult.compact) ? encryptedResult : null;
                    encryptState.cipherTotalLength = cipherTotalLength;
                    encryptState.fullEncryptedOutput = isChunkedCipher ? null : encryptedResult;

                    // For very long results, show only the first 100 emoji as a preview
                    if (cipherTotalLength > INLINE_CIPHER_LIMIT) {
                        const previewText = buildPreview();
                        outputText.value = previewText;

                        // Save the preview to state so it shows when the user returns to encrypt mode
                        encryptState.output = previewText;
                    } else {
                        // Short result: show directly (blobs are always huge; unreachable here, but safe)
                        outputText.value = isChunkedCipher ? cipherHead : encryptedResult;

                        // Save to state
                        encryptState.output = outputText.value;
                    }

                    // Cache the raw result (no whole-string cache for chunks/blob)
                    if (!isChunkedCipher) outputCache.setOriginalText(encryptedResult);

                    // Show a success hint
                } else {

                    // Save the result to state even if the user switched modes
                    encryptState.outputChunks = cipherChunks;
                    encryptState.outputBlob = (isBlobCipher && encryptedResult.blob) ? encryptedResult.blob : null;
                    encryptState.outputParts = (isBlobCipher && encryptedResult.parts) ? encryptedResult.parts : null;
                    encryptState.outputCompact = (isBlobCipher && encryptedResult.compact) ? encryptedResult : null;
                    encryptState.cipherTotalLength = cipherTotalLength;
                    encryptState.fullEncryptedOutput = isChunkedCipher ? null : encryptedResult;

                    // For very long results, generate preview text to save to state
                    if (cipherTotalLength > INLINE_CIPHER_LIMIT) {
                        encryptState.output = buildPreview();
                    } else {
                        encryptState.output = isChunkedCipher ? cipherHead : encryptedResult;
                    }

                    // Cache the raw result (no whole-string cache for chunks/blob)
                    if (!isChunkedCipher) outputCache.setOriginalText(encryptedResult);
                }
            } catch (error) {
                console.error('Encryption error:', error);
                // User clicked "Stop": abort silently, no error dialog
                if (String(error && error.message || '').includes('__STOPPED__')) {
                    actionBtn.disabled = false;
                    actionBtn.classList.remove('is-loading');
                    failProgress();
                    return;
                }
                const encErrMsg = String(error && error.message || '');
                if (encErrMsg.startsWith('SELF_CHECK_FAILED')) {
                    // Encrypt self-check failed: rather than hand out a broken ciphertext, produce nothing
                    console.error('Encryption self-check failed:', encErrMsg);
                    notify('alertEncryptSelfCheckFailed');
                } else {
                    notifyRaw(`${window.getTranslation('alertEncryptError')}: ${error.message}`);
                }
                if (startingMode === 'encrypt' && isEncryptMode) {
                    outputText.value = ''; // clear output only if still in encrypt mode
                }
                // Encryption failed (self-check / worker error): after the dialog, reset the bar to 0%
                failProgress();
            }
        } else {
            // Decrypt mode
            // 0. Non-blocking heads-up for huge ciphertexts (v6.1): same toast as the encrypt side.
            //    Threshold is higher than encrypt (500 MB ciphertext ≈ 150 MB+ recovered file):
            //    decrypting is more forgiving than encrypting (output goes out as Blob parts), so
            //    only really big inputs deserve the warning.
            {
                const dc = decryptState.cachedInputData;
                const cipherSize = dc && dc.file ? dc.file.size : 0;
                if (cipherSize > 500 * 1024 * 1024) {
                    showToast(window.getTranslation('toastHugeFile'), 'info');
                }
            }
            // 1. Get the input content
            let inputToDecrypt = '';
            let streamSourceForDecrypt = null;
            if (decryptState.cachedInputData && decryptState.cachedInputData.isStreamedFile) {
                // Streaming decrypt: content is read from the File into the worker in chunks; the main thread never holds it all
                streamSourceForDecrypt = {
                    file: decryptState.cachedInputData.file,
                    totalBytes: decryptState.cachedInputData.file.size,
                    headText: decryptState.cachedInputData.headText || '',
                    decompressGzip: !!decryptState.cachedInputData.decompressGzip
                };
                inputToDecrypt = ''; // placeholder only, not used in actual decryption
            } else if (preDecodedInputForDecrypt !== null) {
                // Use the input that was already decoded for parameter extraction
                inputToDecrypt = preDecodedInputForDecrypt;
            } else if (decryptState.cachedInputData && decryptState.cachedInputData.data) { // Fallback, should ideally not be needed if preDecoded is set
                try {
                    inputToDecrypt = decryptState.cachedInputData.isPlainText
                        ? decryptState.cachedInputData.data
                        : await base64ToUnicode(decryptState.cachedInputData.data);
                    console.warn("Decryption performed a fallback decode, which may indicate a logic issue.");
                } catch (error) {
                    console.error("Decode of uploaded file content failed (decrypt fallback):", error);
                    inputToDecrypt = inputText.value; // Further fallback
                }
            } else {
                inputToDecrypt = inputText.value; // For direct text input not from file
                    }
            
            // Check input validity
            if (!streamSourceForDecrypt && !inputToDecrypt.trim()) {
                notify('alertNoInput');
            actionBtn.disabled = false;
            actionBtn.classList.remove('is-loading');
                failProgress();
                return;
            }
            
            // 2. Collect decryption settings
            try {
                const decryptionOptions = {
                    selectedAlgorithm: getSelectedOptionValue('algorithm'),
                    selectedIterations: getSelectedOptionValue('iterations'),
                    selectedBase: getSelectedOptionValue('base'),
                    selectedKdf: getSelectedOptionValue('kdf'),
                    selectedEmojiVersion: getSelectedOptionValue('emojiVersion')
                };
            
                // 3. Run decryption - with the user's password or one built from the two trailing emoji
                
                // Get the extracted salt
                // Ensure encryptionParams is defined (it may not exist in some cases)
                // Parameter extraction may have set encryptionParams to null, so guard here
                // Declare this as a local so it is accessible in this scope
                // Calibration feed for the decrypt-side duration prediction: the byte count
                // this run actually consumed (the uploaded file, else the header's body).
                const __decRunT0 = performance.now();
                const __decRunBytes = (decryptState.cachedInputData && decryptState.cachedInputData.file
                    && decryptState.cachedInputData.file.size)
                    ? decryptState.cachedInputData.file.size
                    : ((parsedEnvelopeForAction && parsedEnvelopeForAction.bodyLength) || 0);
                const decryptResult = streamSourceForDecrypt
                    ? await decrypt(null, password.value, decryptionOptions, updateProgress, parsedEnvelopeForAction, streamSourceForDecrypt)
                    : await decrypt(inputToDecrypt, password.value, decryptionOptions, updateProgress, parsedEnvelopeForAction);
                // Reached only on success (a failure throws above): record the real rate
                window.__applyRealDecryptRun(__decRunBytes, performance.now() - __decRunT0);
                // A result was actually produced: now allow the green completed state
                markProgressCompleted(getProgressElement());

                // 4. Display the decryption result
                if (startingMode === 'decrypt' && !isEncryptMode) { // ensure the user hasn't switched modes
                    if (decryptResult.streamed) {
                        // v6 large plaintext: bytes arrived as streamed parts (or a Blob for GB
                        // scales), never one giant string. Treat as a file: download uses them directly.
                        decryptState.outputBytes = decryptResult.bytesBlob || decryptResult.bytesParts || null;
                        decryptState.cachedOutputData = {
                            content: '',
                            filename: decryptResult.filename,
                            isBase64Binary: true, // raw-bytes download path (parts Blob), not a text string
                            isStreamedParts: true
                        };
                        decryptState.fullEncryptedOutput = null;
                        outputCache.setOriginalText('');
                        outputCache.setIsBase64Binary(true);
                        outputCache.setCustomFilename(decryptResult.filename);
                        const restoredMessage = buildRestoredCaption(decryptResult);
                        outputText.value = restoredMessage;
                        decryptState.output = restoredMessage;
                    } else {
                    // Store the decrypted content and filename (binary also keeps raw bytes for Blob download)
                    decryptState.outputBytes = decryptResult.bytes || null;
                    decryptState.cachedOutputData = {
                        content: decryptResult.content,
                        filename: decryptResult.filename,
                        isBase64Binary: decryptResult.isBase64Binary
                    };
                    
                    // Save the decrypted content to state and cache
                    decryptState.fullEncryptedOutput = decryptResult.content;
                    outputCache.setOriginalText(decryptResult.content);
                    outputCache.setIsBase64Binary(decryptResult.isBase64Binary); // set the cached content type
                    
                    // Save the original filename to cache
                    outputCache.setCustomFilename(decryptResult.filename);
                    
                    // Decide what to show from filename and type
                    if (PASTED_TEXT_NAMES.has(decryptResult.filename) && !decryptResult.isBase64Binary) {
                        outputText.value = decryptResult.content;
                        decryptState.output = decryptResult.content; // save full content for display
                    } else {
                        const restoredMessage = buildRestoredCaption(decryptResult);
                        outputText.value = restoredMessage;
                        decryptState.output = restoredMessage; // save the restore info to state
                    }
                    }
                } else {
                    
                    // Save the result to state even if the user switched modes
                    if (decryptResult.streamed) {
                        decryptState.outputBytes = decryptResult.bytesBlob || decryptResult.bytesParts || null;
                        decryptState.cachedOutputData = {
                            content: '',
                            filename: decryptResult.filename,
                            isBase64Binary: true,
                            isStreamedParts: true
                        };
                        decryptState.fullEncryptedOutput = null;
                        outputCache.setOriginalText('');
                        outputCache.setIsBase64Binary(true);
                        outputCache.setCustomFilename(decryptResult.filename);
                        decryptState.output = buildRestoredCaption(decryptResult);
                    } else {
                    decryptState.outputBytes = decryptResult.bytes || null;
                    decryptState.cachedOutputData = {
                        content: decryptResult.content,
                        filename: decryptResult.filename,
                        isBase64Binary: decryptResult.isBase64Binary
                    };
                    
                    decryptState.fullEncryptedOutput = decryptResult.content;
                    outputCache.setOriginalText(decryptResult.content);
                    outputCache.setIsBase64Binary(decryptResult.isBase64Binary); // set the cached content type
                    outputCache.setCustomFilename(decryptResult.filename);

                    // Update decryptState.output so it displays correctly when switching back
                    if (PASTED_TEXT_NAMES.has(decryptResult.filename) && !decryptResult.isBase64Binary) {
                        decryptState.output = decryptResult.content;
                    } else {
                        decryptState.output = buildRestoredCaption(decryptResult);
                    }
                    }
                }
        } catch (error) {
                console.error('Decryption error:', error);

                // User clicked "Stop": abort silently, no error dialog
                if (String(error && error.message || '').includes('__STOPPED__')) {
                    actionBtn.disabled = false;
                    actionBtn.classList.remove('is-loading');
                    failProgress();
                    return;
                }

                // Ciphertext uses a password but none was entered: detected before decoding, give a clear hint
                if (String(error && error.message || '').includes('PASSWORD_REQUIRED')) {
                    notify('alertPasswordRequired');
                    if (startingMode === 'decrypt' && !isEncryptMode) {
                        // The prediction stays (see restoreDecryptPrediction): a missing
                        // password does not change the public header it is read from.
                        restoreDecryptPrediction();
                    }
                    actionBtn.disabled = false;
                    actionBtn.classList.remove('is-loading');
                    // Task failed: after the dialog, reset the bar to 0% (no green completed state)
                    failProgress();
                    return;
                }

                // The input file could not be read at all (locked/removed/permission):
                // report the real problem instead of blaming the password/ciphertext.
                if (error && error.name === 'NotReadableError') {
                    notify('alertReadFileError', error.message || String(error));
                    if (startingMode === 'decrypt' && !isEncryptMode) restoreDecryptPrediction();
                    actionBtn.disabled = false;
                    actionBtn.classList.remove('is-loading');
                    failProgress();
                    return;
                }

                // The raw worker error (e.g. "decoded data too short (5 bytes)", "OperationError:")
                // is a downstream symptom of a bad password; showing it raw only confuses, so use an actionable hint.
                const enteredPassword = (password.value || '').trim().length > 0;
                let friendlyMessage;
                if (decryptCipherRecognized) {
                    friendlyMessage = window.getTranslation(
                        enteredPassword ? 'alertDecryptWrongPassword' : 'alertDecryptMissingPassword'
                    );
                } else {
                    friendlyMessage = window.getTranslation('alertDecryptInvalidCipher');
                }
                notifyRaw(`${window.getTranslation('alertDecryptError')}: ${friendlyMessage}`);
            if (startingMode === 'decrypt' && !isEncryptMode) {
                    // A wrong password (or invalid ciphertext) does not change the public
                    // header, so the read-only prediction is just as true after the failure:
                    // keep it (restoreDecryptPrediction re-schedules it) instead of blanking.
                    restoreDecryptPrediction();
            }
                // Wrong password / invalid ciphertext: also a failure; after the dialog, back to 0%
                failProgress();
            }
        }
    } catch (error) {
        console.error('Unexpected error:', error);
        notifyRaw(`${window.getTranslation('alertUnexpectedError')}: ${error.message}`);
        failProgress();
        } finally {
        // Remove the mode's progress bar
        const progressToRemove = startingMode === 'encrypt' ? encryptProgressElement : decryptProgressElement;
        if (progressToRemove) {
            setTimeout(() => {
                // Add the fade-out effect
                progressToRemove.classList.remove('visible');
                // Wait for the transition before removing the element from the DOM
            setTimeout(() => {
                progressToRemove.remove();
                if (startingMode === 'encrypt') {
                    encryptProgressElement = null;
                } else {
                    decryptProgressElement = null;
                }
                }, 300); // wait for the transition to finish
            }, 500); // 500ms delay so the 100% state has time to show
        }
        
        // Re-enable the button
            actionBtn.disabled = false;
            actionBtn.classList.remove('is-loading');
    }
});



// Initialize on page load - MODIFIED
document.addEventListener('DOMContentLoaded', () => {
    initializeMenuState();
    updateSubtitle();
    syncOptionExclusionState();

    // Warm-up: on load, fetch the library + create the Worker + register the library, removing first-input wait
    try {
        if (typeof preloadEmojiLibraryForCurrentVersion === 'function') {
            preloadEmojiLibraryForCurrentVersion(currentEmoji).catch(() => {});
        }
    } catch (e) { /* ignore warm-up errors */ }

    updateInputButtonState(); 
    updatePasswordButtonState(); 
    updatePasswordVisibilityState(); 

    // Row width is fixed by CSS (100% rows + flex); buttons no longer set min-width from text

    // Apply initial language setting - REMOVED (Handled in language.js)

    // Language Selector Logic - REMOVED (Handled in language.js)
});

// Initialize mode - Needs to run after language is set

// Theme switching: a manual toggle becomes the user's stored choice and
// overrides system following from then on.
//
// The switch is a cross-fade between the two fully rendered states (View
// Transitions API) instead of a 0.3s CSS color interpolation. Interpolation
// is what used to "flicker": background animates dark->yellow while text
// animates yellow->dark, so mid-transition both pass through the same
// midtone and the text vanishes for a moment (measured: title contrast
// drops to ~51% mid-switch). A cross-fade composites two full-contrast
// snapshots, so contrast never collapses. Browsers without the API get an
// instant switch, which also has no flicker.
function applyThemeAttribute(dark) {
    const set = () => document.documentElement.setAttribute('data-theme', dark ? 'dark' : 'light');
    if (document.startViewTransition) {
        const vt = document.startViewTransition(() => {
            document.documentElement.classList.add('theme-bypass');
            set();
        });
        vt.finished.finally(() => {
            document.documentElement.classList.remove('theme-bypass');
        });
    } else {
        document.documentElement.classList.add('theme-bypass');
        set();
        // Keep the bypass until the new colors have painted, then restore
        // normal hover/press transitions.
        requestAnimationFrame(() => requestAnimationFrame(() => {
            document.documentElement.classList.remove('theme-bypass');
        }));
    }
}

title.addEventListener('click', () => {
    isDarkTheme = !isDarkTheme;
    localStorage.setItem('theme', isDarkTheme ? 'dark' : 'light');
    applyThemeAttribute(isDarkTheme);
});

// Follow live system preference changes while the user has no stored choice
// (auto mode). Once a choice is stored, system changes are ignored.
if (window.matchMedia) {
    const darkQuery = window.matchMedia('(prefers-color-scheme: dark)');
    const onSystemThemeChange = (e) => {
        if (localStorage.getItem('theme')) return; // user chose manually: don't follow
        isDarkTheme = e.matches;
        applyThemeAttribute(isDarkTheme);
    };
    if (darkQuery.addEventListener) darkQuery.addEventListener('change', onSystemThemeChange);
    else if (darkQuery.addListener) darkQuery.addListener(onSystemThemeChange); // older Safari
}

// Initialize theme
document.documentElement.setAttribute('data-theme', isDarkTheme ? 'dark' : 'light');

// Let non-native clickable elements with tabindex="0" + role="button" respond to Enter/Space
document.addEventListener('keydown', (e) => {
    if (e.key !== 'Enter' && e.key !== ' ') return;
    const el = e.target;
    if (el && el.getAttribute && el.getAttribute('role') === 'button' && el.hasAttribute('tabindex')) {
        e.preventDefault();
        el.click();
    }
});

// === Keyboard navigation: ESC closes the dropdown, focus-out auto-closes, arrow keys move focus ===

// Text controls (inputs/password/textarea) keep native arrow-key cursor movement; not intercepted
function __isTextControl(el) {
    if (!el) return false;
    const tag = el.tagName;
    if (tag === 'TEXTAREA' || tag === 'SELECT' || el.isContentEditable) return true;
    if (tag === 'INPUT') {
        const t = (el.type || '').toLowerCase();
        return ['text', 'password', 'search', 'email', 'url', 'number', 'tel',
                'date', 'time', 'datetime-local', 'month', 'week'].includes(t);
    }
    return false;
}

// Collect currently visible, focusable elements (DOM order ~ Tab order)
function __getFocusablePool() {
    const els = document.querySelectorAll('a[href], button, input, textarea, select, [tabindex]');
    return Array.from(els).filter(el => {
        if (el.disabled || el.tabIndex < 0) return false;
        const cs = window.getComputedStyle(el);
        if (cs.display === 'none' || cs.visibility === 'hidden') return false;
        // Explicitly exclude options in a collapsed dropdown: visibility stays "visible" during the 0.3s close animation,
        // so they must not be mistaken for focusable items by arrow navigation.
        const dd = el.closest ? el.closest('.dropdown-menu, .language-dropdown') : null;
        if (dd && !dd.classList.contains('show')) return false;
        return true;
    });
}

// Element center point
function __center(el) {
    const r = el.getBoundingClientRect();
    return { x: r.left + r.width / 2, y: r.top + r.height / 2 };
}

// Vertical tolerance for the same "row" (same-row buttons share a center y; adjacent rows differ by >36px)
const __ROW_GAP = 20;

// Horizontal movement: find the nearest left/right neighbor within the current row only
function __findHorizontal(dir, pool) {
    const cur = document.activeElement;
    const c = __center(cur);
    let best = null, bestScore = Infinity;
    for (const el of pool) {
        if (el === cur) continue;
        const p = __center(el);
        if (Math.abs(p.y - c.y) > __ROW_GAP) continue; // must be the same row
        const dx = p.x - c.x;
        let score = Infinity;
        if (dir === 'left' && dx < 0) score = -dx;
        else if (dir === 'right' && dx > 0) score = dx;
        if (score < bestScore) { bestScore = score; best = el; }
    }
    return best;
}

// Vertical movement: lock the nearest row above/below first, then pick the horizontally nearest element in it.
// On Up, if the nearest row is a textarea (arrow keys get "swallowed"), skip it to the row above,
// so navigating up from a button below the textarea reaches the button above without getting stuck.
function __findVertical(dir, pool) {
    const cur = document.activeElement;
    const c = __center(cur);

    // All candidates in the target direction (sorted by vertical distance)
    const items = [];
    for (const el of pool) {
        if (el === cur) continue;
        const p = __center(el);
        const dy = p.y - c.y;
        if (dir === 'down' && dy <= 1) continue;   // must be directly below
        if (dir === 'up' && dy >= -1) continue;    // must be directly above
        items.push({ el, dist: Math.abs(dy), dx: Math.abs(p.x - c.x) });
    }
    if (!items.length) return null;

    // The nearest "row"
    let minDist = Math.min(...items.map(i => i.dist));
    let row = items.filter(i => i.dist <= minDist + __ROW_GAP);

    // Up: skip rows that are pure textareas
    if (dir === 'up') {
        const rowEls = row.map(i => i.el);
        if (rowEls.length && rowEls.every(el => __isTextControl(el))) {
            const excluded = new Set(rowEls);
            const rest = items.filter(i => !excluded.has(i.el));
            if (!rest.length) return null;
            minDist = Math.min(...rest.map(i => i.dist));
            row = rest.filter(i => i.dist <= minDist + __ROW_GAP);
        }
    }

    row.sort((a, b) => a.dx - b.dx);
    return row[0].el;
}

// ESC: close the dropdown and return focus to its trigger button
document.addEventListener('keydown', (e) => {
    if (e.key !== 'Escape') return;
    if (cipherMenu && cipherMenu.classList.contains('show')) {
        cipherMenu.classList.remove('show');
        if (cipherSubtitle) cipherSubtitle.focus({ preventScroll: true });
        e.preventDefault();
        e.stopPropagation();
    } else if (window.languageDropdown && window.languageDropdown.classList.contains('show')) {
        window.languageDropdown.classList.remove('show');
        const ll = document.getElementById('languageLink');
        if (ll) ll.focus({ preventScroll: true });
        e.preventDefault();
        e.stopPropagation();
    }
});

// Auto-close the menu when focus moves outside it (e.g. Tab out)
document.addEventListener('focusin', (e) => {
    const t = e.target;
    const langLink = document.getElementById('languageLink');
    if (cipherMenu && cipherMenu.classList.contains('show') &&
        !cipherMenu.contains(t) && t !== cipherSubtitle) {
        cipherMenu.classList.remove('show');
    }
    if (window.languageDropdown && window.languageDropdown.classList.contains('show') &&
        !window.languageDropdown.contains(t) && t !== langLink) {
        window.languageDropdown.classList.remove('show');
    }
});

// Arrow keys: move focus (except text controls). When the menu is open and focused inside, restrict to menu options.
document.addEventListener('keydown', (e) => {
    const dirMap = { ArrowLeft: 'left', ArrowRight: 'right', ArrowUp: 'up', ArrowDown: 'down' };
    const dir = dirMap[e.key];
    if (!dir) return;

    const el = document.activeElement;
    if (!el || __isTextControl(el)) return; // keep native cursor movement

    const cipherOpen = cipherMenu && cipherMenu.classList.contains('show');
    const langOpen = window.languageDropdown && window.languageDropdown.classList.contains('show');

    let scope = null;
    if (cipherOpen && cipherMenu.contains(el)) scope = cipherMenu;
    else if (langOpen && window.languageDropdown.contains(el)) scope = window.languageDropdown;

    const all = __getFocusablePool();
    const pool = scope ? all.filter(x => scope.contains(x)) : all;
    if (pool.indexOf(el) === -1) return;

    // Up/down = between rows; left/right = within a row
    const next = (dir === 'up' || dir === 'down')
        ? __findVertical(dir, pool)
        : __findHorizontal(dir, pool);
    if (next) {
        e.preventDefault();
        next.focus();
    }
});

// --- New Function: Copy Password ---
async function copyPasswordToClipboard() {
    if (!password.value) return false; // Indicate failure if empty
    try {
        // Add loading state
        passwordButtons.copy.classList.add('is-processing');
        
        // Small delay to let the UI update
        await new Promise(resolve => setTimeout(resolve, 10));
        
        await navigator.clipboard.writeText(password.value);
        
        // Remove loading state
        passwordButtons.copy.classList.remove('is-processing');
        
        return true; // Indicate success
    } catch (err) {
        console.error('Failed to copy password: ', err);
        notify('alertCopyPasswordFailed');
        
        // Remove loading state on error too
        passwordButtons.copy.classList.remove('is-processing');
        
        return false; // Indicate failure
    }
}

// Combined Password Button (Button 2 - Paste/Copy) click listener
passwordPasteBtn.addEventListener('click', async () => {
    const isEmpty = password.value.trim() === '';
    let success = false;

    if (isEmpty) {
        // --- PASTE LOGIC ---
        // No need to add the is-processing class here; pasteFromClipboard already handles it
        success = await pasteFromClipboard(password);
        if (success) {
            // Show 'Pasted' temporarily
            pwdPasteTextSpan.style.opacity = '0';
            pwdCopyTextSpan.style.opacity = '0';
            pwdPastedTextSpan.style.opacity = '1';
            pwdCopiedTextSpan.style.opacity = '0';
            pwdPastedTextSpan.style.pointerEvents = 'auto';
            passwordPasteBtn.classList.add('is-success');

            setTimeout(() => {
                updatePasswordButtonState(); // Shows 'Copy' if content exists
            }, 500);
        } else {
            updatePasswordButtonState(); // Stay in 'Paste' on failure
        }
    } else {
        // --- COPY LOGIC ---
        success = await copyPasswordToClipboard(); 
        if (success) {
            // Show 'Copied' temporarily
            pwdPasteTextSpan.style.opacity = '0';
            pwdCopyTextSpan.style.opacity = '0';
            pwdPastedTextSpan.style.opacity = '0';
            pwdCopiedTextSpan.style.opacity = '1';
            pwdCopiedTextSpan.style.pointerEvents = 'auto';
            passwordPasteBtn.classList.add('is-success');
            
            // Also reset the original copy button's success state
            passwordButtons.copy.classList.remove('is-success');

            setTimeout(() => {
                updatePasswordButtonState(); // Revert to 'Copy'
            }, 500);
        }
    }
    // Reset Generate button state if paste/copy occurred
    if (success) {
        passwordButtons.generate.classList.remove('is-success');
        // Save password to current mode state
        if (isEncryptMode) {
            encryptState.password = password.value;
        } else {
            decryptState.password = password.value;
        }
    }
});

// Clear the password
passwordButtons.clear.addEventListener('click', () => {
    const wasEmpty = password.value.trim() === '';
    applyPasswordValue('');
    if (isEncryptMode) {
        encryptState.password = '';
    } else {
        decryptState.password = '';
    }
    
    // Update combined button state AFTER clearing
    updatePasswordButtonState(); 
    
    if (wasEmpty) {
        passwordButtons.clear.classList.add('is-query');
        setTimeout(() => passwordButtons.clear.classList.remove('is-query'), 500);
    } else {
        passwordButtons.clear.classList.add('is-success');
        setTimeout(() => passwordButtons.clear.classList.remove('is-success'), 500);
    }
    
    // Reset Generate button state
    passwordButtons.generate.classList.remove('is-success');
    password.blur();
    
    // Use the new scroll function
    scrollToTop();
});

// Programmatic password changes (Generate / Clear): setting .value doesn't fire input,
// which would leave stale ciphertext/live preview. Fire one synthetic input event here.
function applyPasswordValue(value) {
    password.value = value;
    password.dispatchEvent(new Event('input', { bubbles: true }));
}

// Generate a random password
// Easter egg: the first Generate after each page load yields this fixed phrase; later clicks are random again.
const __passwordGeneratedOnce = { encrypt: false, decrypt: false };
passwordButtons.generate.addEventListener('click', () => {
    const modeKey = isEncryptMode ? 'encrypt' : 'decrypt';
    let generatedPassword;
    if (!__passwordGeneratedOnce[modeKey]) {
        generatedPassword = "It's a secret of my heart.";
        __passwordGeneratedOnce[modeKey] = true;
    } else {
        // Generate a 20-char strong random password (letters + digits + 24 symbols for high entropy)
        const length = 20;
        const charset = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789!@#$%^&*()_+[]{}|;:,.<>?';
        generatedPassword = '';
        const randomValues = new Uint32Array(length);
        window.crypto.getRandomValues(randomValues);
        for (let i = 0; i < length; i++) {
            generatedPassword += charset[randomValues[i] % charset.length];
        }
    }
    applyPasswordValue(generatedPassword);
    // Keep it hidden (no auto-reveal, no auto-copy) to avoid shoulder-surfing or clipboard capture
    password.type = 'password';

    if (isEncryptMode) {
        encryptState.password = password.value;
    } else {
        decryptState.password = password.value;
    }
    passwordButtons.generate.classList.add('is-success');
    
    // Update combined button state AFTER generating
    updatePasswordButtonState(); 
    // Update the visibility button state
    updatePasswordVisibilityState(); 
    
    // Revert to the Generate state after 0.5s
    setTimeout(() => {
        passwordButtons.generate.classList.remove('is-success');
    }, 500);
});

// Password input listener
password.addEventListener('input', () => {
    // Update the Paste/Copy button state whenever input changes
    updatePasswordButtonState(); 
    // Reset Generate button state
    passwordButtons.generate.classList.remove('is-success');
    // Save password to current mode state
    if (isEncryptMode) {
        encryptState.password = password.value;
    } else {
        decryptState.password = password.value;
    }
});

// --- Mobile input auto-scroll to keep the cursor centered ---

function isMobileDevice() {
    // Detect mainly by touch support
    return ('ontouchstart' in window || navigator.maxTouchPoints > 0);
}

// Whether to respect the system "reduce motion" preference (disables smooth scroll)
function prefersReducedMotion() {
    return !!(window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches);
}



// Store the resize handler reference for removal
let currentViewportResizeHandler = null;
let elementWithActiveResizeListener = null;
let currentViewportCleanup = null;

// Above this char count, stop the "mirror measurement" of cursor height:
// it is an O(n) copy + layout that stalls the main thread on long text/landscape.
const MOBILE_CARET_MEASURE_LIMIT = 60000;

// When the on-screen keyboard is up, the focused field's top edge is aligned
// to this many px below the top of the visible (above-keyboard) area.
const KEYBOARD_TOP_GAP = 10;

// Scroll the cursor to roughly the middle; instant=true skips smooth scroll (rotation/keyboard pop-in)
function ensureCursorVisibleInTextarea(textarea, { instant = false } = {}) {
    if (!textarea || typeof textarea.selectionStart === 'undefined') return;
    if (!textarea.value || textarea.selectionStart === 0) return;

    const style = window.getComputedStyle(textarea);
    if (style.overflowY !== 'auto' && style.overflowY !== 'scroll') return;

    const boxHeight = textarea.clientHeight;
    if (boxHeight <= 0) return;

    const behavior = (instant || prefersReducedMotion()) ? 'auto' : 'smooth';
    const value = textarea.value;
    const caret = textarea.selectionStart;

    // Long text: only handle the common "cursor near the end" case; don't disturb otherwise
    if (value.length > MOBILE_CARET_MEASURE_LIMIT) {
        if (caret >= value.length - 200) {
            const maxTop = textarea.scrollHeight - boxHeight;
            if (Math.abs(maxTop - textarea.scrollTop) < 8) return;
            textarea.scrollTo({ top: maxTop, behavior });
        }
        return;
    }

    // Short text: measure the pre-cursor height with an off-screen mirror
    const tempSpan = document.createElement('span');
    tempSpan.style.position = 'absolute';
    tempSpan.style.visibility = 'hidden';
    tempSpan.style.whiteSpace = 'pre-wrap';
    tempSpan.style.wordWrap = 'break-word';
    tempSpan.style.overflow = 'hidden';
    tempSpan.style.width = `${textarea.clientWidth}px`;
    tempSpan.style.font = style.font;
    tempSpan.style.paddingLeft = style.paddingLeft;
    tempSpan.style.paddingRight = style.paddingRight;
    tempSpan.textContent = value.substring(0, caret);

    document.body.appendChild(tempSpan);
    const cursorHeight = tempSpan.offsetHeight;
    document.body.removeChild(tempSpan);

    const idealTop = Math.max(0, cursorHeight - boxHeight / 2);
    // Skip tiny deltas: pointless smooth scroll looks jittery on iOS
    if (Math.abs(idealTop - textarea.scrollTop) < 8) return;
    textarea.scrollTo({ top: idealTop, behavior });
}

function handleMobileInputFocus(event) {
    if (!isMobileDevice()) {
        return; // Non-mobile devices skip
    }

    const focusedElement = event.target;
    const vv = window.visualViewport;
    if (!vv) return;

    // On fast focus switches, tear down the previous listeners first to avoid multiple handlers fighting
    if (currentViewportCleanup) {
        currentViewportCleanup();
        currentViewportCleanup = null;
    }

    const sectionElement = focusedElement.closest('.input-section') || focusedElement.closest('.output-section') || focusedElement.closest('.password-section');
    if (!sectionElement) return;

    let lastWidth = vv.width;
    let rafId = 0;
    let debounceId = 0;
    let caretId = 0;

    // Keyboard-show/hide feedback-loop guard (seen on iPhone with the iOS
    // "Paste" bubble open): shrinking the section can make Safari dismiss
    // the keyboard, restoring it makes Safari re-show the keyboard, whose
    // viewport resize re-runs the layout -> the box bottom oscillates at
    // high frequency. If the keyboard state keeps flipping, freeze the
    // layout as-is until the field is blurred.
    let lastKeyboardVisible = null;
    let layoutFrozen = false;
    const kbFlips = [];

    const resetSection = () => {
        sectionElement.style.maxHeight = '';
        sectionElement.style.overflowY = '';
    };

    const applyLayout = (instantScroll) => {
        if (document.activeElement !== focusedElement || layoutFrozen) return;

        const isTextarea = focusedElement.tagName === 'TEXTAREA';

        const keyboardVisible = window.innerHeight > vv.height + 50;
        if (lastKeyboardVisible !== null && keyboardVisible !== lastKeyboardVisible) {
            const now = Date.now();
            kbFlips.push(now);
            while (kbFlips.length && now - kbFlips[0] > 1500) kbFlips.shift();
            if (kbFlips.length >= 3) {
                // Rapid oscillation: stop reacting; keep the last layout so the
                // page neither shrinks nor scrolls until the next focus.
                layoutFrozen = true;
                return;
            }
        }
        lastKeyboardVisible = keyboardVisible;

        if (!keyboardVisible) {
            resetSection();
            return;
        }

        // Only an expanded textarea is tall enough to need clipping to the
        // visible area; short fields (password, collapsed textarea) keep their
        // natural height and just get aligned.
        if (isTextarea && focusedElement.classList.contains('expanded')) {
            // Write maxHeight only when it really changes, to avoid a layout on every resize
            const target = Math.max(160, Math.round(vv.height - KEYBOARD_TOP_GAP));
            const current = parseFloat(sectionElement.style.maxHeight) || 0;
            if (Math.abs(current - target) > 4) {
                sectionElement.style.maxHeight = `${target}px`;
                sectionElement.style.overflowY = 'auto';
            }
        } else {
            resetSection();
        }

        // Align: the field's top edge sits KEYBOARD_TOP_GAP px below the top of
        // the visible (above-keyboard) area — a fixed, predictable target.
        // scroll-margin-top on the fields (index.css) makes block:'start' land
        // exactly on the gap instead of flush at the top. When the keyboard is
        // up, the visual viewport shares its top edge with the layout viewport
        // (vv.offsetTop is only non-zero while pinch-zoomed), so subtracting it
        // keeps the math correct in that edge case too.
        const rect = focusedElement.getBoundingClientRect();
        const visualTop = rect.top - (vv.offsetTop || 0);
        const delta = visualTop - KEYBOARD_TOP_GAP;
        if (Math.abs(delta) > 6) {
            // Smooth for keyboard pop-in; instant for rotation (smooth scroll
            // mid-rotation fights the orientation animation and lands wrong).
            const behavior = instantScroll ? 'auto' : 'smooth';
            focusedElement.scrollIntoView({ behavior, block: 'start' });
        }

        if (!isTextarea) return;
        if (caretId) clearTimeout(caretId);
        caretId = setTimeout(() => {
            caretId = 0;
            ensureCursorVisibleInTextarea(focusedElement, { instant: instantScroll });
        }, instantScroll ? 0 : 80);
    };

    const onViewportResize = () => {
        // A width change (24px threshold) is treated as an orientation switch; iOS fires many resizes,
        // so wait for layout to settle before acting, or every one reflows and re-scrolls.
        const widthChanged = Math.abs(vv.width - lastWidth) > 24;
        lastWidth = vv.width;

        if (rafId) cancelAnimationFrame(rafId);
        if (debounceId) clearTimeout(debounceId);
        rafId = requestAnimationFrame(() => {
            rafId = 0;
            debounceId = setTimeout(() => {
                debounceId = 0;
                applyLayout(widthChanged);
            }, widthChanged ? 220 : 70);
        });
    };

    // visualViewport lags after iOS rotation; re-run after orientationchange
    const onOrientationChange = () => {
        lastWidth = -1; // force a "width change" pass
        onViewportResize();
    };

    const cleanup = () => {
        vv.removeEventListener('resize', onViewportResize);
        window.removeEventListener('orientationchange', onOrientationChange);
        if (rafId) { cancelAnimationFrame(rafId); rafId = 0; }
        if (debounceId) { clearTimeout(debounceId); debounceId = 0; }
        if (caretId) { clearTimeout(caretId); caretId = 0; }
        resetSection();
        focusedElement.removeEventListener('blur', onBlur);
    };

    const onBlur = () => {
        if (currentViewportCleanup === cleanup) {
            currentViewportCleanup = null;
            currentViewportResizeHandler = null;
            elementWithActiveResizeListener = null;
        }
        cleanup();
    };

    currentViewportResizeHandler = onViewportResize;
    elementWithActiveResizeListener = focusedElement;
    currentViewportCleanup = cleanup;

    vv.addEventListener('resize', onViewportResize);
    window.addEventListener('orientationchange', onOrientationChange);
    focusedElement.addEventListener('blur', onBlur);

    // First entry: measure again after the keyboard animation starts
    setTimeout(() => applyLayout(false), 120);
}

// Add focus listeners to the fields that need handling
inputText.addEventListener('focus', handleMobileInputFocus);
outputText.addEventListener('focus', handleMobileInputFocus); // Output may need it too
// Single-line password box too: it was the one most often left under the keyboard
password.addEventListener('focus', handleMobileInputFocus);

// --- End: mobile input auto-scroll --- 

// Password visibility toggle button click handler
passwordCopyBtn.addEventListener('click', (e) => {
    // Stop propagation to avoid accidental interaction
    e.preventDefault();
    e.stopPropagation();
    closeDropdowns(); // Close dropdowns when toggling visibility
    
    const isEmpty = password.value.trim() === '';
    if (isEmpty) return; // Do nothing if empty

    const isVisible = password.type === 'text';
    const cursorPosition = password.selectionStart;
    const scrollPosition = password.scrollLeft;
    
    // Record the current focus state
    const hadFocus = document.activeElement === password;
    
    // Use requestAnimationFrame to run on the next frame
    requestAnimationFrame(() => {
        password.type = isVisible ? 'password' : 'text';
        // Restore cursor and scroll position on the next frame
        requestAnimationFrame(() => {
            // Restore the cursor position only if it was focused before
            if (hadFocus) {
                password.setSelectionRange(cursorPosition, cursorPosition);
                password.scrollLeft = scrollPosition;
            } else if (document.activeElement === password) {
                // If it wasn't focused before but is now, remove focus
                password.blur();
            }
        });
    });
    
    // Update button state with transition
    if (isVisible) {
        // Switching to hidden (Show state)
        hideTextSpan.style.opacity = '0';
        hideTextSpan.style.pointerEvents = 'none';
        showTextSpan.style.opacity = '1';
        showTextSpan.style.pointerEvents = 'auto';
    } else {
        // Switching to visible (Hide state)
        showTextSpan.style.opacity = '0';
        showTextSpan.style.pointerEvents = 'none';
        hideTextSpan.style.opacity = '1';
        hideTextSpan.style.pointerEvents = 'auto';
    }
});

// Update password visibility state when password changes
password.addEventListener('input', () => {
    updatePasswordVisibilityState();
    // Also update the Paste/Copy button state
    updatePasswordButtonState();
    // Reset Generate button state
    passwordButtons.generate.classList.remove('is-success');
    // Save password to current mode state
    if (isEncryptMode) {
        encryptState.password = password.value;
    } else {
        decryptState.password = password.value;
    }
});

// Initialize password visibility state
updatePasswordVisibilityState();

// Update password visibility state when clearing
passwordButtons.clear.addEventListener('click', () => {
    // ... existing code ...
    updatePasswordVisibilityState();
    // ... existing code ...
});

// Update password visibility state when generating
passwordButtons.generate.addEventListener('click', () => {
    // ... existing code ...
    updatePasswordVisibilityState();
    // ... existing code ...
});

// Prevent password form submission
document.getElementById('passwordForm').addEventListener('submit', function(e) {
    e.preventDefault();
});

// A FAILED decrypt (wrong password / missing password / invalid input) used to blank the
// Output box. For a prediction that is exactly wrong - the header is public, so the
// prediction is just as true after a failed attempt as before it. The box keeps its text;
// re-scheduling the read-only prediction rewrites it only if something genuinely moved.
function restoreDecryptPrediction() {
    if (isEncryptMode) return;
    if (decryptState.cachedOutputData || decryptState.outputBytes || decryptState.fullEncryptedOutput) return;
    scheduleDecryptTimePrediction();
}

// Make cipherMenu globally accessible for language.js toggle/close functions
window.cipherMenu = cipherMenu;

// --- Helper Functions for Unicode Safe Base64 ---
function _base64ToUnicode_sync(base64) {
    try {
        // 1. Decode Base64 to binary string
        const binaryString = atob(base64);
        const len = binaryString.length;
        // 2. Convert binary string to Uint8Array
        const bytes = new Uint8Array(len);
        for (let i = 0; i < len; i++) {
            bytes[i] = binaryString.charCodeAt(i);
        }
        // 3. Decode UTF-8 bytes to string
        const decoder = new TextDecoder(); // Defaults to 'utf-8'
        return decoder.decode(bytes);
    } catch (error) {
        console.error("Error decoding Base64 to Unicode:", error);
         // Re-throw to allow caller-specific error handling
        throw new Error('Failed to decode Base64 content.');
    }
}

// Async Worker version - this is the primary function
async function base64ToUnicode(base64) {
    try {
        // Check whether window.base64ToUnicodeInWorker exists
        if (typeof window.base64ToUnicodeInWorker === 'function') {
            return await window.base64ToUnicodeInWorker(base64);
        } else {
            console.warn("Worker base64ToUnicodeInWorker unavailable, falling back to sync");
            return _base64ToUnicode_sync(base64);
        }
    } catch (error) {
        console.error("Worker Base64-to-Unicode failed:", error);
        console.warn("Falling back to the sync version");
        return _base64ToUnicode_sync(base64);
    }
}

// Note: the old equalizeRowButtonWidths was removed — rows are fixed 100% width, buttons flex, no text-based min-width.

// Add more event listeners so the cursor stays visible while typing
inputText.addEventListener('input', () => {
    // Existing code unchanged
    // Update the Paste/Copy button state whenever input changes
    updateInputButtonState(); 
    // Original logic for resetting other buttons (if any) can remain
    
});



document.head.insertAdjacentHTML('beforeend', `
<style>
.is-processing {
    opacity: 0.7;
    pointer-events: none;
    position: relative;
}
.is-processing::after {
    content: "";
    position: absolute;
    width: 1em;
    height: 1em;
    border: 2px solid rgba(255, 255, 255, 0.3);
    border-top-color: var(--primary-color, #333);
    border-radius: 50%;
    top: calc(50% - 0.5em);
    left: calc(50% - 0.5em);
    animation: spin 0.8s linear infinite;
}
@keyframes spin {
    0% { transform: rotate(0deg); }
    100% { transform: rotate(360deg); }
}

/* Add progress bar animation */
.progress-bar-container {
    opacity: 0;
    transition: opacity 0.3s ease;
}
.progress-bar-container.visible {
    opacity: 1;
}
</style>
`);

// Near the existing state-management variables
// New shared output-cache object
const outputCache = {
    encrypt: {
        originalText: null,
        processedBlob: null,
        lastLength: 0,
        isBase64Binary: false  // whether this is base64-encoded binary data
    },
    decrypt: {
        originalText: null,
        processedBlob: null,
        lastLength: 0,
        isBase64Binary: false, // whether this is base64-encoded binary data
        customFilename: null   // the custom filename
    },
    // Get the current mode's cache
    getCurrentCache() {
        return isEncryptMode ? this.encrypt : this.decrypt;
    },
    // Get the original text
    getOriginalText() {
        const currentCache = this.getCurrentCache();
        return currentCache.originalText;
    },
    // Set the original text
    setOriginalText(text) {
        const currentCache = this.getCurrentCache();
            currentCache.originalText = text;
        currentCache.processedBlob = null; // clear the old processed result
        currentCache.lastLength = text.length;
    },
    // Get the processed Blob
    getProcessedBlob() {
        const currentCache = this.getCurrentCache();
        return currentCache.processedBlob;
    },
    // Set the processed Blob
    setProcessedBlob(blob) {
        const currentCache = this.getCurrentCache();
        currentCache.processedBlob = blob;
    },
    // Clear the current mode's cache
    clearCache() {
        this.clearCacheFor(isEncryptMode ? 'encrypt' : 'decrypt');
    },
    clearCacheFor(mode) {
        const cache = this[mode];
        if (!cache) return;
        cache.originalText = null;
        cache.processedBlob = null;
        cache.lastLength = 0;
    },
    // Get the custom filename
    getCustomFilename() {
        if (!isEncryptMode && this.decrypt.customFilename) {
            return this.decrypt.customFilename;
        }
        return null;
    },
    // Set the custom filename
    setCustomFilename(filename) {
        if (!isEncryptMode) {
            this.decrypt.customFilename = filename;
        }
    },
    // Set the cached content type
    setIsBase64Binary(isBase64Binary) {
        this.encrypt.isBase64Binary = isBase64Binary;
        this.decrypt.isBase64Binary = isBase64Binary;
    },
    // Get the cached content type
    getIsBase64Binary() {
        // Read the current mode's flag (it used to always return encrypt's, wrong in decrypt mode)
        return this.getCurrentCache().isBase64Binary;
    }
};


// Helper to get the currently selected value of an option group
function getSelectedOptionValue(optionType) {
    switch (optionType) {
        case 'algorithm':
            return currentEncrypt || 'AES-256-GCM';
        case 'kdf':
            return currentKdf === 'Argon2id' ? (currentArgon2Mem || 'Argon2id-64') : 'PBKDF2';
        case 'iterations':
            return currentIterations || 'Iterations-100k';
        case 'base':
            return currentEncode || 'Base64';
        case 'emojiVersion':
            return currentEmoji || 'Emoji-v4.0';
        default:
            console.warn(`Unsupported option type: ${optionType}`);
            return null;
    }
}

// Whether an extension is plain text: encryption uses it to pick the container content type (text UTF-8 / binary).
// Same criteria as the historical decrypt side: everything outside these extensions is binary.
const TEXT_FILE_EXTENSIONS = new Set([
    'txt', 'text', 'md', 'markdown', 'rst', 'log', 'csv', 'tsv',
    'json', 'jsonl', 'xml', 'yml', 'yaml', 'toml', 'ini', 'conf', 'cfg', 'properties', 'env',
    'html', 'htm', 'xhtml', 'css', 'scss', 'less', 'sass',
    'js', 'mjs', 'cjs', 'ts', 'tsx', 'jsx', 'vue', 'svelte',
    'py', 'rb', 'php', 'go', 'rs', 'java', 'kt', 'kts', 'swift', 'm', 'mm',
    'c', 'h', 'cc', 'cpp', 'cxx', 'hpp', 'cs', 'sh', 'bash', 'zsh', 'fish', 'bat', 'cmd', 'ps1',
    'sql', 'graphql', 'gql', 'proto', 'tex', 'bib', 'diff', 'patch',
    'srt', 'vtt', 'ass', 'ssa', 'sub', 'nfo', 'cue', 'rtf', 'adoc', 'org'
]);

function isTextFileName(name) {
    const ext = String(name || '').split('.').pop().toLowerCase();
    return TEXT_FILE_EXTENSIONS.has(ext);
}

// The three progress-bar control buttons: all use inline SVG.
// On iPhone, U+23F8/U+23F9 render as colored emoji; only ▶ is pure black,
// so this relies on currentColor vector shapes instead of fonts.
const PROGRESS_CTRL_ICONS = {
    resume: '<svg viewBox="0 0 24 24" focusable="false" aria-hidden="true"><path d="M8 4.6v14.8L19.6 12z"/></svg>',
    pause: '<svg viewBox="0 0 24 24" focusable="false" aria-hidden="true"><rect x="6.4" y="4.8" width="4" height="14.4" rx="1.2"/><rect x="13.6" y="4.8" width="4" height="14.4" rx="1.2"/></svg>',
    stop: '<svg viewBox="0 0 24 24" focusable="false" aria-hidden="true"><rect x="5.6" y="5.6" width="12.8" height="12.8" rx="2.2"/></svg>'
};

// One bar = the fill/text shell plus the three control buttons. Both bar creators
// (createDownloadProgress and the encrypt/decrypt run bar in updateProgress) build
// through this, so the DOM structure lives in exactly one place.
function createProgressBarShell() {
    const container = document.createElement('div');
    container.className = 'progress-bar-container';
    container.innerHTML = `
        <div class="progress-bar">
            <div class="progress-bar-fill" style="width: 0%"></div>
        </div>
        <div class="progress-text">0%</div>
    `;
    // Control-button accessible names/hover follow the language (read once at creation)
    container.appendChild(createProgressControls({
        resume: window.getTranslation ? window.getTranslation('progressResume') : 'Resume',
        pause: window.getTranslation ? window.getTranslation('progressPause') : 'Pause',
        stop: window.getTranslation ? window.getTranslation('progressStop') : 'Stop'
    }));
    return container;
}

function createProgressControls(labels, activeAction = 'resume') {
    const wrap = document.createElement('div');
    wrap.className = 'progress-controls';
    [['resume', labels && labels.resume], ['pause', labels && labels.pause], ['stop', labels && labels.stop]]
        .forEach(([action, label]) => {
            const btn = document.createElement('button');
            btn.type = 'button';
            btn.className = 'progress-ctrl-btn' + (action === activeAction ? ' active' : '');
            btn.dataset.action = action;
            if (label) {
                btn.title = label;
                btn.setAttribute('aria-label', label);
            }
            btn.innerHTML = PROGRESS_CTRL_ICONS[action];
            wrap.appendChild(btn);
        });
    return wrap;
}

// User-initiated stop (worker or upload read) uses this flag; callers handle it silently
function isStopError(error) {
    return String((error && error.message) || error || '').includes('__STOPPED__');
}


// Function to read a file in segments
// Async wrapper: transparently inflates gzipped ciphertext (.gz downloads, detected by
// extension OR the 1F 8B magic) before the decrypt pipeline sees it. Encrypt mode never touches this.
async function readFileInChunks(file, chunkSize = 10 * 1024 * 1024) {
    if (!isEncryptMode) {
        let isGz = /\.gz$/i.test(file.name);
        if (!isGz) {
            try {
                const u = new Uint8Array(await file.slice(0, 2).arrayBuffer());
                isGz = u.length === 2 && u[0] === 0x1F && u[1] === 0x8B;
            } catch (e) { isGz = false; }
        }
        if (isGz) {
            const STREAM_TEXT_THRESHOLD = 8 * 1024 * 1024;
            if (file.size > STREAM_TEXT_THRESHOLD) {
                // Large gz ciphertext: the decrypt loop inflates it while streaming; here only the
                // inflated head prefix is needed (public header sits at the very front).
                const result = {
                    filename: file.name, file, data: null,
                    sizeInMB: (file.size / (1024 * 1024)).toFixed(2),
                    isPlainText: false, isStreamedFile: true, decompressGzip: true, headText: ''
                };
                try {
                    const ds = new DecompressionStream('gzip');
                    const w = ds.writable.getWriter();
                    const rd = ds.readable.getReader();
                    w.write(new Uint8Array(await file.slice(0, 65536).arrayBuffer()));
                    // Deliberately truncated input: the stream errors AFTER yielding its prefix —
                    // expected, the prefix is everything parameter extraction needs.
                    w.close().catch(() => {});
                    const td = new TextDecoder('utf-8');
                    for (;;) {
                        try {
                            const { done, value } = await rd.read();
                            if (done) break;
                            result.headText += td.decode(value, { stream: true });
                        } catch (e) { break; }
                    }
                } catch (e) {
                    console.warn('gz head probe failed:', e);
                }
                return result;
            }
            // Small gz ciphertext: inflate fully here, with a gzip-bomb cap (our own outputs
            // inflate to ~2x; a hostile few-MB .gz could claim gigabytes).
            const GZ_INFLATE_CAP = 512 * 1024 * 1024;
            let bytes = new Uint8Array(await file.arrayBuffer());
            if (bytes[0] === 0x1F && bytes[1] === 0x8B) {
                const ds = new DecompressionStream('gzip');
                const w = ds.writable.getWriter();
                const rd = ds.readable.getReader();
                w.write(bytes);
                w.close();
                const out = [];
                let outTotal = 0;
                for (;;) {
                    const { done, value } = await rd.read();
                    if (done) break;
                    outTotal += value.length;
                    if (outTotal > GZ_INFLATE_CAP) {
                        try { rd.cancel(); w.abort(new Error('GZ_BOMB')); } catch (e) { /* ignore */ }
                        throw new Error(window.getTranslation('alertGzipTooLarge'));
                    }
                    out.push(value);
                }
                const plain = new Uint8Array(outTotal);
                let o = 0;
                for (const p of out) { plain.set(p, o); o += p.length; }
                bytes = plain;
            }
            return {
                filename: file.name, file,
                data: new TextDecoder('utf-8').decode(bytes),
                sizeInMB: (file.size / (1024 * 1024)).toFixed(2),
                isPlainText: true
            };
        }
    }
    return readFileInChunksRaw(file, chunkSize);
}

function readFileInChunksRaw(file, chunkSize = 10 * 1024 * 1024) {
    return new Promise((resolve, reject) => {
        // Large-file handling begins

        const sizeMB = file.size / (1024 * 1024);
        // Note: no more "file too large" toasts. Encrypt mode shows the predicted size in the Output box.
        
        // Get the file extension
        const fileExtension = file.name.split('.').pop().toLowerCase();
        const isTextFile = isTextFileName(file.name);
        const reader = new FileReader();
        const result = {
            filename: file.name,
            file: file,
            data: '',
            sizeInMB: (file.size / (1024 * 1024)).toFixed(2),
            isPlainText: false // true means data is already text (no base64 decode needed)
        };
        
        // Large files in ENCRYPT mode: don't copy them into the JS heap at all. The File handle
        // is kept and encrypt() reads it slice by slice (same policy the decrypt side uses for
        // huge ciphertexts). Two GB-scale heap piles are eliminated per 1.7GB file: the upload
        // copy here and the ciphertext string pile after encrypting.
        const ENCRYPT_STREAM_THRESHOLD = 8 * 1024 * 1024;
        if (isEncryptMode && file.size > ENCRYPT_STREAM_THRESHOLD) {
            result.data = null;
            result.bytes = null;
            result.file = file;
            result.isStreamedEncryptFile = true;
            result.isText = isTextFile;
            resolve(result);
            return;
        }

        // Large text ciphertext in decrypt mode: don't read it as a string; only the tail is used for params,
        // and the worker decodes as it reads (a 1.8GB ciphertext can't fit in one JS string).
        const STREAM_TEXT_THRESHOLD = 8 * 1024 * 1024;
        if (!isEncryptMode && isTextFile && file.size > STREAM_TEXT_THRESHOLD) {
            // The public header is at the front: read a small head slice to recognize params/password flag
            const headBytes = Math.min(64 * 1024, file.size);
            const reader2 = new FileReader();
            reader2.onload = () => {
                result.data = null;
                result.isStreamedFile = true;
                result.file = file;
                result.headText = String(reader2.result || '');
                resolve(result);
            };
            reader2.onerror = () => reject(reader2.error || new Error('Failed to read file head'));
            reader2.readAsText(file.slice(0, headBytes), 'utf-8');
            return;
        }

        // For small files, use DataURL directly for speed regardless of format
        if (file.size <= chunkSize) {
            if (!isEncryptMode && isTextFile) {
                // Text files (e.g. a ciphertext .txt) are read as text directly:
                // base64 costs +33% and then decode back; for large ciphertexts that's a whole extra copy in memory.
                reader.onload = (e) => {
                    result.data = e.target.result;
                    result.isPlainText = true;
                    resolve(result);
                };
                reader.onerror = () => reject(reader.error || new Error('Failed to read text file'));
                reader.readAsText(file, 'utf-8');
                return;
            }

            reader.onload = (e) => {
                try {
                    result.data = null;
                    result.bytes = new Uint8Array(e.target.result);
                    result.isText = isTextFile;
                    resolve(result);
                } catch (error) {
                    console.error('Error processing file bytes:', error);
                    reject(error);
                }
            };
            reader.readAsArrayBuffer(file);
        } else {
            /* Defensive net. This replaces the old "chunked read -> join into ONE
               Uint8Array/string" branch, removed as dead code: every file bigger
               than chunkSize is already captured above by a streaming guard —
               encrypt >8MiB keeps the File handle (isStreamedEncryptFile),
               decrypt text >8MiB reads only the header slice (isStreamedFile),
               .gz containers are handled in readFileInChunks, and non-.txt/.gz
               drops are rejected by the UI gate before reading. Reaching this
               line means some guard changed: reject loudly instead of ever
               handing the caller a half-read result. */
            reject(new Error(`Unexpected read path for a ${file.size}-byte file (chunkSize ${chunkSize})`));
        }
    });
}



function _base64ToBinary_sync(base64) {
    try {
        return atob(base64);
    } catch (error) {
        console.error("Error decoding Base64 to binary:", error);
        throw new Error('Failed to decode Base64 to binary data.');
    }
}


async function base64ToBinary(base64) {
    try {
        // Check whether window.base64ToBinaryInWorker exists
        if (typeof window.base64ToBinaryInWorker === 'function') {
            return await window.base64ToBinaryInWorker(base64);
        } else {
            console.warn("Worker base64ToBinaryInWorker unavailable, falling back to sync");
            return _base64ToBinary_sync(base64);
        }
    } catch (error) {
        console.error("Worker Base64-to-binary failed:", error);
        console.warn("Falling back to the sync version");
        return _base64ToBinary_sync(base64);
    }
}

// Function to set UI options
function setDecryptionOptions(options) {
  if (!options) return false;
  
  const {
    selectedAlgorithm,
    selectedIterations,
    selectedBase,
    selectedEmojiVersion,
    selectedKdf = 'PBKDF2'
  } = options;
  
  // Update the current option value
  currentEncrypt = selectedAlgorithm;
  currentIterations = selectedIterations;
  currentEncode = selectedBase;
  currentEmoji = selectedEmojiVersion;
  if (selectedKdf && String(selectedKdf).startsWith('Argon2id')) {
    currentKdf = 'Argon2id';
    currentArgon2Mem = String(selectedKdf).includes('-') ? selectedKdf : 'Argon2id-64';
  } else {
    currentKdf = 'PBKDF2';
  }
  
  // Update the UI option
  setActiveOption(optionAlgorithmContainer, selectedAlgorithm);
  setActiveOption(optionIterationsContainer, selectedIterations);
  setActiveOption(optionBaseContainer, selectedBase);
  setActiveOption(optionEmojiContainer, selectedEmojiVersion);
  setActiveOption(optionKdfContainer, currentKdf);
  setActiveOption(optionArgon2MemContainer, currentArgon2Mem);
  syncKdfRowsVisibility();
  
  syncOptionExclusionState();
  recomputePresetFromOptions();
  return true;
}

