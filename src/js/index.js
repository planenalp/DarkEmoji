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
const defaultBtn = document.getElementById('defaultBtn');
const customBtn = document.getElementById('customBtn');
const title = document.querySelector('.title');

// 文件大小护栏（字节）。实测：不可压缩文件的密文长度约为原文件的 6~8 倍，
// 且加密过程中需要把整段 emoji 密文读进内存，峰值内存约为原文件的 60 倍
// （58MB → 峰值 3.5GB / 18 秒）。超过阈值直接拦截，避免标签页被 OOM 杀掉。
// 不做任何大小拦截；加密时在 Output 框内展示按当前参数预测的密文体积。
const PREDICT_DEBOUNCE_MS = 250;

// 加密结果的“内联”长度上限（按字符串长度 = UTF-16 单元数计）。
// 实测（本机 Chrome，大视口）：5 万字符密文塞入文本框最坏长帧约 250ms、解密约 90ms；
// 30 万字符解密约 340ms；120 万字符解密要 10.8 秒并明显卡顿。
// 因此以 5 万为界：以内直接显示全文并允许一键复制，超过则显示预览并引导下载文件。
const INLINE_CIPHER_LIMIT = 50000;
const container = document.querySelector('.container'); // Get container element

// New Option Groups
const optionAlgorithmContainer = document.getElementById('optionAlgorithm');
const optionIterationsContainer = document.getElementById('optionIterations');
const optionBaseContainer = document.getElementById('optionBase');
const optionEmojiContainer = document.getElementById('optionEmojiVersion');
const optionDummyEmojiContainer = document.getElementById('optionDummyEmoji'); // ADDED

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
let isDefaultMode = true;
let isCopying = false; // Flag to prevent expansion during copy

// Cipher state
let currentEncrypt = 'AES-256-GCM';
let currentIterations = 'Iterations-100k'; // ADDED Iterations state
let currentEncode = 'Base64';
let currentEmoji = 'Emoji-v13.1'; // CHANGED DEFAULT
let currentDummyEmoji = 'DummyEmoji-0%'; // ADDED Dummy Emoji state & % suffix

// Theme state
let isDarkTheme = localStorage.getItem('theme') !== 'light'; // Default to dark unless explicitly light

// State for preserving content across modes
const encryptState = { input: '', output: '', password: '', cachedInputData: null, fullEncryptedOutput: null };
const decryptState = { input: '', output: '', password: '', cachedInputData: null, fullEncryptedOutput: null, outputBytes: null };

// 为加密和解密状态分别创建进度元素变量
let encryptProgressElement = null; 
let decryptProgressElement = null;

// 性能优化相关变量
let devicePerformanceLevel = null; // 将存储设备性能级别
let optimalChunkSize = 500; // 默认中等值
let optimalDisplayChunkSize = 40; // 默认显示分块大小
let optimalConcatChunkSize = 1000; // 默认字符串拼接块大小
let hasMeasuredPerformance = false; // 是否已经测量过性能

// 设备性能检测函数
function detectDevicePerformance() {
    // 如果已经测量过，直接返回缓存的结果
    if (devicePerformanceLevel !== null) {
        return devicePerformanceLevel;
    }
    
    const start = performance.now();
    
    // 执行简单的基准测试
    let sum = 0;
    for (let i = 0; i < 1000000; i++) {
        sum += i;
    }
    
    // 加入字符串处理测试
    let str = "";
    for (let i = 0; i < 10000; i++) {
        str += "a";
    }
    
    // 再测试一下数组操作
    const arr = new Array(100000);
    for (let i = 0; i < 100000; i++) {
        arr[i] = i;
    }
    
    const duration = performance.now() - start;
    
    // 根据性能测试结果分类
    if (duration < 30) {
        devicePerformanceLevel = 'high';
    } else if (duration < 80) {
        devicePerformanceLevel = 'medium';
    } else {
        devicePerformanceLevel = 'low';
    }
    
    return devicePerformanceLevel;
}

// 根据设备性能设置最佳块大小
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
            // 保持默认值不变
            break;
    }
    
    hasMeasuredPerformance = true;
    
    
    return {
        processChunkSize: optimalChunkSize,
        displayChunkSize: optimalDisplayChunkSize,
        concatChunkSize: optimalConcatChunkSize
    };
}

// 初始页面加载时进行一次性能测量
document.addEventListener('DOMContentLoaded', () => {
    // 延迟进行性能测量，让页面先加载完成
    setTimeout(() => {
        getOptimalChunkSizes();
    }, 1000);
    
    // ... 其他现有的DOMContentLoaded处理代码 ...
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

// Language Elements - REMOVED (Moved to language.js)
// const languageLink = document.getElementById('languageLink');
// const languageDropdown = document.getElementById('languageDropdown');
// const languageOptions = languageDropdown.querySelectorAll('.language-option');

// Translations - REMOVED (Moved to language.js)
// const translations = { ... };

// Language State - REMOVED (Managed in language.js)
// let currentLanguage = localStorage.getItem('language') || 'en';

// Helper function to get translation - REMOVED (Now global: window.getTranslation)
// function getTranslation(key, lang = currentLanguage) { ... }

// Function to set the language - REMOVED (Now global: window.setLanguage)
// function setLanguage(lang) { ... }

// Function to toggle language dropdown - REMOVED (Now global: window.toggleLanguageDropdown)
// function toggleLanguageDropdown(e) { ... }

// Helper function to close dropdowns - MODIFIED (Language part handled in language.js)
function closeDropdowns() {
    if (cipherMenu) cipherMenu.classList.remove('show');
    if (window.languageDropdown.classList.contains('show')) window.languageDropdown.classList.remove('show'); // Call global language dropdown if exists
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
    // EXTENDED Subtitle to include DummyEmoji
    cipherSubtitle.textContent = `| ${shortEncrypt} | ${String(currentIterations || '').replace('Iterations-', '')} | ${String(currentEncode || '').replace('Base', '')} | ${String(currentDummyEmoji || '').replace('DummyEmoji-', '').replace('%', '')}% | ${String(currentEmoji || '').replace('Emoji-', '')} |`; // Keep % in display

}

// Initialize menu state
function initializeMenuState() {
    // Set Default as active
    defaultBtn.classList.add("active");
    customBtn.classList.remove("active");
    isDefaultMode = true;
    
    // Set AES-256-GCM, Base64, and Emoji-v13.1 as active by default in HTML
    // No need for JS to set initial active state for these anymore
    // setActiveOption(optionCipherContainer, "AES-256-GCM");
    // setActiveOption(optionBaseContainer, "Base64");
}

// Toggle dropdown menu
cipherSubtitle.addEventListener("click", (e) => {
    e.stopPropagation();
    cipherMenu.classList.toggle("show");
    // Close language dropdown if open
    if (window.languageDropdown.classList.contains('show')) {
        window.languageDropdown.classList.remove('show');
    }
});

// Mode switching for Default/Custom
defaultBtn.addEventListener("click", () => {
    // Always switch to default mode and set defaults
    currentEncrypt = "AES-256-GCM";
    currentIterations = "Iterations-100k"; // ADDED
    currentEncode = "Base64";
    currentEmoji = "Emoji-v13.1"; // CHANGED DEFAULT
    currentDummyEmoji = 'DummyEmoji-0%'; // ADDED Default with %
    switchCipherMode("default");
    onEncryptionOptionsChanged();
});

customBtn.addEventListener("click", () => {
    // Set the desired defaults for Custom mode FIRST
    currentEncrypt = 'AES-256-GCM';
    currentIterations = 'Iterations-1M'; // Custom default Iterations
    currentEncode = 'Base2048';
    currentEmoji = 'Emoji-v15.1'; // Keep this custom default or change if needed
    currentDummyEmoji = 'DummyEmoji-5%'; // CHANGED Custom Default to 5%
    
    // Now switch the mode; it will use the values set above
    switchCipherMode("custom");
    onEncryptionOptionsChanged();
});

function switchCipherMode(mode) {
    isDefaultMode = mode === "default";
    
    // Update button states
    defaultBtn.classList.toggle('active', isDefaultMode);
    customBtn.classList.toggle('active', !isDefaultMode);
    
    // Update custom option visibility based on mode
    // (Add logic here if custom options should be hidden/disabled in default mode)
    // For now, we assume they remain visible/enabled
    
    if (isDefaultMode) {
        // Reset to default values
        currentEncrypt = 'AES-256-GCM';
        currentIterations = 'Iterations-100k'; // ADDED
        currentEncode = 'Base64';
        currentEmoji = 'Emoji-v13.1'; // CHANGED DEFAULT
        currentDummyEmoji = 'DummyEmoji-0%'; // ADDED Default with %
        
        // Select the default options visually in the custom sections
        setActiveOption(optionAlgorithmContainer, 'AES-256-GCM');
        setActiveOption(optionIterationsContainer, 'Iterations-100k'); // ADDED
        setActiveOption(optionBaseContainer, 'Base64');
        setActiveOption(optionEmojiContainer, 'Emoji-v13.1'); // CHANGED DEFAULT
        setActiveOption(optionDummyEmojiContainer, 'DummyEmoji-0%'); // ADDED Default with %
    } else {
        // When switching to custom, ensure the current selections are visually active
        setActiveOption(optionAlgorithmContainer, currentEncrypt);
        setActiveOption(optionIterationsContainer, currentIterations); // ADDED
        setActiveOption(optionBaseContainer, currentEncode);
        setActiveOption(optionEmojiContainer, currentEmoji); // ADDED
        setActiveOption(optionDummyEmojiContainer, currentDummyEmoji); // ADDED
    }
        
    syncOptionExclusionState();
    updateSubtitle();
}

// Helper function to set the active button in an option group
function setActiveOption(container, value) {
    if (!container) return;
    const buttons = container.querySelectorAll('.mode-btn-menu');
    buttons.forEach(btn => {
        btn.classList.toggle('active', btn.dataset.value === value);
    });
}

// === Output Base 2048 ↔ Emoji Version v4.0 互斥 ===
// v4.0 词库的 emoji 数量凑不够 Base2048 需要的 2048 个，两者不能同时生效：
//  - 选中 2048 → v4.0 选项文字变黑；若当前正是 v4.0，则自动改选 v5.0
//  - 选中 v4.0 → 2048 选项文字变黑；若当前正是 2048，则自动改选 1024
//  - 选回其它选项 → 对方的文字颜色恢复
// 注意：变黑只是视觉提示，选项仍然可点（点了就走上面的自动改选逻辑）。
const BASE_2048 = 'Base2048';
const BASE_1024 = 'Base1024';
const EMOJI_V4 = 'Emoji-v4.0';
const EMOJI_V5 = 'Emoji-v5.0';

function syncOptionExclusionState() {
    if (optionBaseContainer) {
        const b2048 = optionBaseContainer.querySelector(`[data-value="${BASE_2048}"]`);
        if (b2048) b2048.classList.toggle('option-unavailable', currentEmoji === EMOJI_V4);
    }
    if (optionEmojiContainer) {
        const v40 = optionEmojiContainer.querySelector(`[data-value="${EMOJI_V4}"]`);
        if (v40) v40.classList.toggle('option-unavailable', currentEncode === BASE_2048);
    }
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
        
        // --- NEW LOGIC: Check for Default combination --- 
        if (currentEncrypt === 'AES-256-GCM' && 
            currentIterations === 'Iterations-100k' && // ADDED check
            currentEncode === 'Base64' && 
            currentEmoji === 'Emoji-v13.1' &&
            currentDummyEmoji === 'DummyEmoji-0%') { // CHANGED DEFAULT CHECK with %
            // If the current combination *is* the default, switch to Default mode.
            // switchCipherMode will update buttons and subtitle.
            switchCipherMode('default');
        } else {
            // If the current combination is *not* the default, ensure we are in Custom mode.
            if (isDefaultMode) {
                // If we were previously in Default mode, switch to Custom.
                // switchCipherMode will update buttons and subtitle.
                switchCipherMode('custom');
            } else {
                // If we were already in Custom mode, the mode doesn't change,
                // but the subtitle needs updating to reflect the new selection.
                updateSubtitle();
            }
        }
        // --- END NEW LOGIC ---
        onEncryptionOptionsChanged();
    });
}

// Event listeners for new option groups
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
    // 互斥：选中 2048 时 v4.0 不可用；若当前正是 v4.0，自动改选 v5.0
    if (value === BASE_2048 && currentEmoji === EMOJI_V4) {
        currentEmoji = EMOJI_V5;
        setActiveOption(optionEmojiContainer, currentEmoji);
    }
    syncOptionExclusionState();
    updateSubtitle();
});

setupOptionGroup(optionEmojiContainer, (value) => {
    currentEmoji = value;
    // 互斥：选中 v4.0 时 2048 不可用；若当前正是 2048，自动改选 1024
    if (value === EMOJI_V4 && currentEncode === BASE_2048) {
        currentEncode = BASE_1024;
        setActiveOption(optionBaseContainer, currentEncode);
    }
    syncOptionExclusionState();
    updateSubtitle();
});

setupOptionGroup(optionDummyEmojiContainer, (value) => { // ADDED
    currentDummyEmoji = value;
    updateSubtitle();
});

// Close dropdown when clicking outside (Handles BOTH menus now)
document.addEventListener('click', (e) => {
    const target = e.target;

    // Close cipher menu if click is outside subtitle container AND not the subtitle itself
    if (cipherMenu && cipherSubtitle && !target.closest('.subtitle-container') && !target.isEqualNode(cipherSubtitle)) {
        cipherMenu.classList.remove('show');
    }

    // Close language menu if click is outside language selector AND not the language link itself
    // MOVED TO language.js
    // if (window.languageDropdown && window.languageLink && !target.closest('.language-selector') && !target.isEqualNode(window.languageLink)) {
    //     window.languageDropdown.classList.remove('show');
    // }
});

// Mode switch functionality
// IMPORTANT: Make isEncryptMode global so language.js can access it for switchMode call
window.isEncryptMode = isEncryptMode;
// IMPORTANT: Make switchMode global so language.js can call it
window.switchMode = switchMode;

// 切换加/解密模式：保存当前模式状态、恢复目标模式状态、刷新占位文案与按钮态
function switchMode(mode, saveState = true) {
    const targetEncrypt = (mode === 'encrypt');

    if (saveState) {
        // 保存当前模式的输入/输出/密码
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
    // 切换模式时作废进行中的实时预览
    __livePreviewToken++;
    __livePreviewActive = false;

    // 按钮激活态
    encryptBtn.classList.toggle('active', isEncryptMode);
    decryptBtn.classList.toggle('active', !isEncryptMode);

    // 底部主按钮图标随模式切换：加密 🔒 / 解密 🔓（两个 span 常驻，只切 class）
    actionBtn.classList.toggle('decrypt-mode', !isEncryptMode);

    // 无文字图标按钮的可访问名称（读屏 / 悬停提示）随模式更新
    const __actionLabel = (window.getTranslation
        ? window.getTranslation(isEncryptMode ? 'ariaEncryptMode' : 'ariaDecryptMode')
        : (isEncryptMode ? 'Encrypt' : 'Decrypt'));
    actionBtn.setAttribute('aria-label', __actionLabel);
    actionBtn.setAttribute('title', __actionLabel);

    // 恢复目标模式之前保存的内容。
    // 关键：如果该模式此前上传过文件，必须保留 cachedInputData 并恢复“已上传”视图，
    // 否则输入框里的 "Uploaded [xxx] (size)" 这行展示文本会被当成正文去加密/解密。
    const incomingState = isEncryptMode ? encryptState : decryptState;
    const cached = incomingState.cachedInputData;
    const hasUploadedFile = !!(cached && (cached.data || cached.bytes || cached.isStreamedFile));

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
        // 不保存状态（例如语言切换）：只同步只读/文件名样式，内容保持不动
        if (hasUploadedFile) {
            inputText.readOnly = true;
            inputText.classList.add('filename-display');
        } else {
            inputText.readOnly = false;
            inputText.classList.remove('filename-display');
        }
    }
    // 注意：这里绝不能清空 incomingState.cachedInputData（切回来会丢文件）

    // 占位文案与 data-translate-key
    const inputKey = isEncryptMode ? 'inputPlaceholderEncrypt' : 'inputPlaceholderDecrypt';
    const outputKey = isEncryptMode ? 'outputPlaceholderEncrypt' : 'outputPlaceholderDecrypt';
    inputText.setAttribute('data-translate-key', inputKey);
    inputText.placeholder = window.getTranslation(inputKey);
    outputText.setAttribute('data-translate-key', outputKey);
    outputText.placeholder = window.getTranslation(outputKey);

    // 刷新按钮与副标题状态
    updateSubtitle();
    updateInputButtonState();
    updatePasswordButtonState();
    updatePasswordVisibilityState();
}



// === 加密输出体积预测（按当前算法/基数/Dummy 比例，显示在 Output 框） ===
let __predictTimer = null;
let __predictSeq = 0;
let __emojiUnitStatsCache = null;

// 统计当前表情库平均“每字形簇占用多少 UTF-16 单元 / 多少 UTF-8 字节”，
// 用于把“会生成多少个 emoji”换算成“文件多少 MB”。
function getEmojiUnitStats(emojiLibrary) {
    if (__emojiUnitStatsCache && __emojiUnitStatsCache.version === (window.currentEmojiVersionForStats || '') && __emojiUnitStatsCache.size === emojiLibrary.length) {
        return __emojiUnitStatsCache;
    }
    const encoder = new TextEncoder();
    const segmenter = new Intl.Segmenter(undefined, { granularity: 'grapheme' });
    let units = 0, utf8 = 0, count = 0;
    const step = Math.max(1, Math.floor(emojiLibrary.length / 600)); // 抽样 600 个足够稳定
    for (let i = 0; i < emojiLibrary.length; i += step) {
        const e = emojiLibrary[i];
        if (typeof e !== 'string' || !e) continue;
        let u = 0;
        for (const _ of segmenter.segment(e)) u += _.segment.length;
        units += u; utf8 += encoder.encode(e).length; count++;
    }
    const stats = {
        unitsPerGlyph: count ? units / count : 5.3,
        utf8PerUnit: count ? utf8 / Math.max(1, units) : 2.15,
        version: window.currentEmojiVersionForStats || '',
        size: emojiLibrary.length
    };
    __emojiUnitStatsCache = stats;
    return stats;
}

async function estimateCompressedBytes(file) {
    // 取中段样本做一次真实 gzip，估算整体压缩率（比拍脑袋的比例准得多）
    const sampleSize = Math.min(file.size, 2 * 1024 * 1024);
    if (!sampleSize) return 0;
    if (typeof CompressionStream === 'undefined') return file.size;
    try {
        const start = Math.max(0, Math.floor((file.size - sampleSize) / 2));
        const buf = await file.slice(start, start + sampleSize).arrayBuffer();
        const cs = new CompressionStream('gzip');
        const writer = cs.writable.getWriter();
        writer.write(new Uint8Array(buf));
        writer.close();
        const out = await new Response(cs.readable).arrayBuffer();
        const ratio = out.byteLength / sampleSize;
        return Math.min(file.size, Math.max(256, file.size * ratio));
    } catch (e) {
        console.warn('压缩率采样失败，按不压缩估算:', e);
        return file.size;
    }
}

function getPredictionOptions() {
    const algorithm = getSelectedOptionValue('algorithm');
    const baseValue = optionBaseValueMap[getSelectedOptionValue('base')] || 64;
    const dummyPct = parseInt(String(getSelectedOptionValue('dummyEmoji')).replace(/[^0-9]/g, ''), 10) || 0;
    return { algorithm, baseValue, dummyPct };
}

async function updateEncryptedSizePrediction() {
    // 只在“加密模式 + 已上传文件 + 还没有加密结果”时展示预测
    // 已有加密结果（单串或分片）时不要用预测覆盖输出框
    const cachedInput = encryptState.cachedInputData;
    if (!isEncryptMode || !cachedInput || (!cachedInput.data && !cachedInput.bytes)) return;
    if (encryptState.fullEncryptedOutput || (encryptState.outputChunks && encryptState.outputChunks.length)) return;

    const seq = ++__predictSeq;
    const { baseValue, dummyPct } = getPredictionOptions();
    const file = encryptState.cachedInputData.file || null;
    let compressedBytes = encryptState.cachedInputData.estimatedCompressedBytes;

    if (file && compressedBytes === undefined) {
        compressedBytes = await estimateCompressedBytes(file);
        encryptState.cachedInputData.estimatedCompressedBytes = compressedBytes;
    }
    if (compressedBytes === undefined) {
        // 没有原始文件引用时：按缓存的文本/字节长度估算
        const rawLen = cachedInput.bytes
            ? cachedInput.bytes.length
            : new TextEncoder().encode(cachedInput.data || '').length;
        compressedBytes = rawLen + 6 + (String(cachedInput.filename || '').length * 3);
    }
    if (seq !== __predictSeq) return; // 期间又变了，丢弃这次结果

    const glyphs = (compressedBytes * 8 / Math.log2(baseValue)) * (1 + dummyPct / 100);
    let stats = { unitsPerGlyph: 5.3, utf8PerUnit: 2.15 };
    try {
        if (typeof currentEmojiLibrary !== 'undefined' && currentEmojiLibrary && currentEmojiLibrary.length) {
            stats = getEmojiUnitStats(currentEmojiLibrary);
        }
    } catch (e) { /* 忽略：用默认系数 */ }

    const chars = glyphs * stats.unitsPerGlyph;
    const outMB = (chars * stats.utf8PerUnit) / (1024 * 1024);

    const shown = outMB >= 0.1 ? outMB.toFixed(1) : outMB.toFixed(2);
    const text = window.getTranslation('outputSizePrediction', shown, String(baseValue), String(dummyPct));
    if (encryptState.fullEncryptedOutput || (encryptState.outputChunks && encryptState.outputChunks.length)) return;
    outputText.value = text;
}

function scheduleEncryptedSizePrediction() {
    if (__predictTimer) clearTimeout(__predictTimer);
    __predictTimer = setTimeout(() => { updateEncryptedSizePrediction().catch(e => console.warn('预测失败:', e)); }, PREDICT_DEBOUNCE_MS);
}

// === 加密状态 · 文本输入的实时 Emoji 预览 ===
// 仅在“未上传文件、直接打字输入”时生效；上传文件时 Output 框显示的是体积预测。
// 预览用的是完整加密流程（同样的算法/基数/干扰/表情库），但盐值是随机的，
// 所以它只代表“长什么样”，点击加密后生成的是另一份正式密文。
let __livePreviewToken = 0;
let __livePreviewTimer = null;
let __livePreviewActive = false;
let __livePreviewBusy = false;     // 同一时刻只跑一个预览，避免把 worker 排队塞满
let __livePreviewPending = false;  // 运行期间输入又变了 → 结束后补跑一次

// 预览/预测文案依赖语言：切换语言后由 language.js 调用
window.refreshPredictionText = function () {
    if (typeof scheduleEncryptedSizePrediction === 'function') scheduleEncryptedSizePrediction();
};

function invalidateEncryptResult() {
    encryptState.fullEncryptedOutput = null;
    encryptState.outputChunks = null;
    encryptState.cipherTotalLength = 0;
    encryptState.output = '';
    try { outputCache.setOriginalText(''); } catch (e) { /* 忽略 */ }
}

// 加密选项（算法/迭代/基数/干扰/表情库/Default-Custom）真正发生变化时调用。
// 注意不能挂在 updateSubtitle 上：模式切换、语言切换也会走那里，误作废会丢掉已生成的密文。
function onEncryptionOptionsChanged() {
    if (!isEncryptMode) return;
    // 旧密文对应旧参数，视为过期
    invalidateEncryptResult();
    __livePreviewActive = false;
    if (encryptState.cachedInputData) {
        // 上传文件：不自动重加密（可能上百 MB），改为重新显示按新参数预测的体积
        scheduleEncryptedSizePrediction();
    } else {
        scheduleLiveEmojiPreview();
    }
}

let __livePreviewPromise = null;

function scheduleLiveEmojiPreview() {
    if (__livePreviewTimer) clearTimeout(__livePreviewTimer);
    __livePreviewToken++; // 让上一轮仍在跑的预览作废
    // 防抖 100ms：合并连续敲击。设为 0 也能工作（忙时不排队），只是每次敲键都会触发一次完整加密，
    // 对 100k 迭代约 30~60ms、50M 迭代可达十几秒，纯属浪费且会占用 worker。
    __livePreviewTimer = setTimeout(() => {
        __livePreviewPromise = runLiveEmojiPreview(__livePreviewToken).catch(() => {});
    }, 100);
}

// 复制/下载前调用：停掉排队中的预览并等在途那次结束，
// 保证“导出的就是当前显示的那一份”，不会在导出途中被新盐值的结果覆盖。
// 清空输入时同步清空输出，避免旧结果残留在输出框
function onInputCleared() {
    outputText.value = '';
    __livePreviewToken++;
    if (__livePreviewTimer) { clearTimeout(__livePreviewTimer); __livePreviewTimer = null; }
    __livePreviewActive = false;
    if (isEncryptMode) {
        invalidateEncryptResult();
    } else {
        decryptState.cachedOutputData = null;
        decryptState.outputBytes = null;
        decryptState.fullEncryptedOutput = null;
        decryptState.output = '';
        try { outputCache.setOriginalText(''); } catch (e) { /* 忽略 */ }
    }
    outputButtons.copy.classList.remove('is-success');
}

async function settleLivePreview() {
    if (__livePreviewTimer) { clearTimeout(__livePreviewTimer); __livePreviewTimer = null; }
    __livePreviewToken++;      // 在途预览跑完后会因 token 过期而丢弃结果
    __livePreviewPending = false;
    if (__livePreviewPromise) {
        try { await __livePreviewPromise; } catch (e) { /* 忽略 */ }
        __livePreviewPromise = null;
    }
}

async function runLiveEmojiPreview(token) {
    if (!isEncryptMode) return;
    if (encryptState.cachedInputData) return;        // 上传文件：走体积预测
    if (actionBtn.disabled) return;                  // 正在正式加/解密
    if (__livePreviewBusy) {                         // 上一轮还没跑完：不排队，记下来补跑
        __livePreviewPending = true;
        return;
    }
    const text = inputText.value;
    if (!text.trim()) {
        // 输入清空：没有正式密文时把 Output 框清干净
        if (!encryptState.fullEncryptedOutput && !(encryptState.outputChunks && encryptState.outputChunks.length)) {
            outputText.value = '';
        }
        __livePreviewActive = false;
        return;
    }

    // 用与正式加密完全相同的参数（不再封顶迭代次数）：
    // 预览产出的就是一份合法、可解密、与所选参数一致的密文。
    const previewOptions = {
        selectedAlgorithm: getSelectedOptionValue('algorithm'),
        selectedIterations: getSelectedOptionValue('iterations'),
        selectedBase: getSelectedOptionValue('base'),
        selectedDummyEmoji: getSelectedOptionValue('dummyEmoji'),
        selectedEmojiVersion: getSelectedOptionValue('emojiVersion')
    };

    let result;
    __livePreviewBusy = true;
    try {
        result = await encrypt({ filename: 'content.txt', isBinary: false, text }, password.value, previewOptions, () => {});
    } catch (e) {
        console.warn('实时预览失败:', e);
        __livePreviewBusy = false;
        if (__livePreviewPending) { __livePreviewPending = false; scheduleLiveEmojiPreview(); }
        return;
    }
    __livePreviewBusy = false;
    if (__livePreviewPending) { __livePreviewPending = false; scheduleLiveEmojiPreview(); }
    if (token !== __livePreviewToken) return;        // 期间输入又变了，丢弃
    if (!isEncryptMode || encryptState.cachedInputData || actionBtn.disabled) return;

    const isChunked = !!(result && result.isChunked);
    const head = isChunked ? ((result.chunks && result.chunks[0]) || '') : (result || '');
    const total = isChunked ? (result.length || 0) : (result || '').length;

    if (total > INLINE_CIPHER_LIMIT) {
        // 超过 50000 字符上限：缩略显示（前 100 个字形 + 计数）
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
        outputText.value = head;   // 50000 以内：完整显示
    }

    // 预览本身就是一份合法密文：写入状态，让“复制/下载”直接可用（不再需要点一次加密）
    encryptState.fullEncryptedOutput = isChunked ? null : result;
    encryptState.outputChunks = isChunked ? (result.chunks || []) : null;
    encryptState.cipherTotalLength = total;
    encryptState.output = outputText.value;
    if (!isChunked) {
        try { outputCache.setOriginalText(result); } catch (e) { /* 忽略 */ }
    }
    __livePreviewActive = true;
}

// 滚动到页面顶部的函数，结合多种方法确保最大兼容性
function scrollToTop() {
    const paddingTop = parseFloat(getComputedStyle(document.body).paddingTop);
  
    // 选择滚动容器：优先 document.documentElement，其次 document.body，最后 window
    const scrollContainer =
      document.documentElement.scrollHeight > document.documentElement.clientHeight
        ? document.documentElement
        : document.body.scrollHeight > document.body.clientHeight
        ? document.body
        : window;
  
    // 执行滚动，抵消 padding-top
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
    
    // 使用新的滚动函数
    scrollToTop();
}

// Event listeners for mode switching
encryptBtn.addEventListener('click', () => {
    if (isEncryptMode) {
        collapseAllTextareas();
        if (!inputText.value.trim()) {
            alert(window.getTranslation('alertNoInput')); // Use global translation
            return;
        }
        // --- MODIFIED: Trigger action button click instead of showing JSON ---
        actionBtn.click(); 
        // --- End Modification ---

        // REMOVED: Redundant requestSubmit, handled by actionBtn handler
        // if (password.value) {
        //     document.getElementById('passwordForm').requestSubmit();
        // }
    } else {
        switchMode('encrypt');
    }
});

decryptBtn.addEventListener('click', () => {
    if (!isEncryptMode) {
        collapseAllTextareas();
        if (!inputText.value.trim()) {
            alert(window.getTranslation('alertNoInput')); // Use global translation
            return;
        }
        
        // 在触发actionBtn点击前先尝试提取和设置参数 - 这部分逻辑将移到actionBtn的处理器中
        /*
        let inputContent = '';
        if (decryptState.cachedInputData) {
            try {
                inputContent = await base64ToUnicode(decryptState.cachedInputData.data);
            } catch (error) {
                console.error("解码上传文件内容失败:", error);
                inputContent = inputText.value;
            }
        } else {
            inputContent = inputText.value;
        }
        
        // 测试emoji提取逻辑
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

        // REMOVED: Redundant requestSubmit, handled by actionBtn handler
        // if (password.value) {
        //     document.getElementById('passwordForm').requestSubmit();
        // }
    } else {
        switchMode('decrypt');
    }
});

// Copy text to clipboard (Adapted for Input)
async function copyInputToClipboard() {
    if (!inputText.value) return false; // Indicate failure if empty

    try {
        // 添加loading状态
        inputPasteBtn.classList.add('is-processing');
        
        // 轻微延迟让UI更新
        await new Promise(resolve => setTimeout(resolve, 10));
        
        await navigator.clipboard.writeText(inputText.value);
        
        // 移除loading状态
        inputPasteBtn.classList.remove('is-processing');
        
        return true; // Indicate success
    } catch (err) {
        console.error('Failed to copy input text: ', err);
        alert(window.getTranslation('alertCopyTextFailed'));
        
        // 出错时也移除loading状态
        inputPasteBtn.classList.remove('is-processing');
        
        return false; // Indicate failure
    }
}

// 读取剪贴板带超时：iOS 在“需要先点系统 Paste 小菜单”的状态下，
// navigator.clipboard.readText() 可能一直不 settle，表现就是按钮永远转圈。
// 超时按失败处理，并把用户引导到长按粘贴。
function readClipboardTextWithTimeout(timeoutMs = 6000) {
    return new Promise((resolve, reject) => {
        let settled = false;
        const timer = setTimeout(() => {
            if (settled) return;
            settled = true;
            reject(new Error('CLIPBOARD_TIMEOUT'));
        }, timeoutMs);
        const finish = (fn, value) => {
            if (settled) return;
            settled = true;
            clearTimeout(timer);
            fn(value);
        };
        try {
            Promise.resolve(navigator.clipboard.readText()).then(
                text => finish(resolve, text),
                err => finish(reject, err)
            );
        } catch (err) {
            finish(reject, err);
        }
    });
}

// Paste text from clipboard (Return success indicator)
async function pasteFromClipboard(textarea) {
    // 找到对应的paste按钮元素
    let pasteButton = null;
    
    if (textarea === inputText) {
        pasteButton = inputPasteBtn;
    } else if (textarea === password) {
        pasteButton = passwordPasteBtn;
    }
    
    // 添加loading状态
    if (pasteButton) {
        pasteButton.classList.add('is-processing');
    }
    
    try {
        // 使用微任务异步处理粘贴，避免UI卡死
        await new Promise(resolve => setTimeout(resolve, 10));
        
        const text = await readClipboardTextWithTimeout();
        // Check if text was actually read (clipboard might be empty or denied)
        if (typeof text === 'string') { 
        textarea.value = text;
            // Manually trigger input event AFTER changing value
            textarea.dispatchEvent(new Event('input', { bubbles: true })); 
            
            // 移除loading状态
            if (pasteButton) {
                pasteButton.classList.remove('is-processing');
            }
            return true; // Indicate success
        }
        
        // 移除loading状态
        if (pasteButton) {
            pasteButton.classList.remove('is-processing');
        }
        return false; // Indicate failure (no text read)
    } catch (err) {
        // 移除loading状态
        if (pasteButton) {
            pasteButton.classList.remove('is-processing');
        }
        
        if (String((err && err.message) || '').includes('CLIPBOARD_TIMEOUT')) {
            // 系统没有把内容交给网页：不要报错弹窗，直接告诉用户可以长按粘贴
            if (pasteButton) pasteButton.classList.remove('is-processing');
            showToast(window.getTranslation('toastPasteManual'), 'info');
            return false;
        }

        if (textarea === password) {
            console.error('Failed to paste password: ', err);
             // Avoid alert if it's just a lack of text/permission denied gracefully
            if (!err.message.includes('permission')) { 
                alert(window.getTranslation('alertPastePasswordFailed')); 
            }
        } else {
            console.error('Failed to paste text: ', err);
            // Avoid alert if it's just a lack of text/permission denied gracefully
            if (!err.message.includes('permission')) { 
                alert(window.getTranslation('alertPasteTextFailed')); 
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
        // inputText.focus(); // Removed focus call
    } else {
        inputText.blur();
        // 折叠时滚动到顶部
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
        // 不需要再这里添加is-processing类，pasteFromClipboard函数中已处理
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

    // 使用新的滚动函数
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
        // outputText.focus(); // Removed focus call
    } else {
        outputText.blur();
        // 折叠时滚动到顶部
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
    // 先让实时预览稳定下来：导出的必须是当前显示的那份
    await settleLivePreview();

    // 二进制文件解密后没有文本内容（只有原始字节），复制没有意义，引导去下载
    if (!isEncryptMode && decryptState.outputBytes) {
        showToast(window.getTranslation('alertBinaryUseDownload'), 'info');
        return;
    }

    // 立即更新按钮视觉状态，提供即时反馈
    outputButtons.copy.classList.add('is-processing');
    
    // 使用微任务异步处理复制操作，避免UI卡死
    setTimeout(async () => {
        try {
            // 分片密文（大文件）无法合成单体字符串，直接按“过长”处理
            if (isEncryptMode && encryptState.outputChunks && encryptState.outputChunks.length) {
                outputButtons.copy.classList.remove('is-processing');
                alert(window.getTranslation('alertCopyTooLarge', encryptState.cipherTotalLength || 0));
                return;
            }

            // 从多个来源中尝试获取完整内容
            let textToCopy = null;
            
            // 1. 首先尝试从outputCache获取
            textToCopy = outputCache.getOriginalText();
            
            // 2. 如果缓存中没有，尝试从状态中的完整内容变量获取
            if (!textToCopy) {
                if (isEncryptMode && encryptState.fullEncryptedOutput) {
                    textToCopy = encryptState.fullEncryptedOutput;
                } else if (!isEncryptMode && decryptState.fullEncryptedOutput) {
                    textToCopy = decryptState.fullEncryptedOutput;
                } else {
                    // 3. 如果没有完整内容的记录，则使用当前显示的内容
                    textToCopy = outputText.value;
                }
            }
            
            if (!textToCopy) {
                // 没有内容可复制
                outputButtons.copy.classList.remove('is-processing');
                outputButtons.copy.classList.add('is-query');
                setTimeout(() => outputButtons.copy.classList.remove('is-query'), 500);
                return;
            }
            
            // 加密结果过长时不再复制到剪贴板：
            // 这种体量的 emoji 粘进解密框会把主线程顶住（实测 120 万字符解密要 10.8 秒），
            // 改为引导用户下载成文件、再拖进解密窗口。
            if (isEncryptMode && textToCopy.length > INLINE_CIPHER_LIMIT) {
                outputButtons.copy.classList.remove('is-processing');
                alert(window.getTranslation('alertCopyTooLarge', textToCopy.length));
                return;
            }

            // 检查是否需要分片处理
            const isLargeContent = textToCopy.length > 100000; // 10万字符以上视为大量数据
            
            // 检查是否有已处理的Blob缓存
            let cachedBlob = outputCache.getProcessedBlob();
            
            // 对于小内容直接处理
            if (!isLargeContent) {
                await navigator.clipboard.writeText(textToCopy);
                outputButtons.copy.classList.remove('is-processing');
                outputButtons.copy.classList.add('is-success');
                setTimeout(() => outputButtons.copy.classList.remove('is-success'), 500);
                return;
            }
            
            // 对于大内容则分段处理
            // 1. 首先让UI更新
            await new Promise(resolve => setTimeout(resolve, 10));
            
            // 2. 检查并使用缓存的Blob或创建新的Blob
            if (!cachedBlob) {
                cachedBlob = new Blob([textToCopy], {type: 'text/plain'});
                outputCache.setProcessedBlob(cachedBlob);
            }
            
            // 3. 使用现代剪贴板API写入数据
            const data = [new ClipboardItem({'text/plain': cachedBlob})];
            await navigator.clipboard.write(data);
            
            outputButtons.copy.classList.remove('is-processing');
            outputButtons.copy.classList.add('is-success');
            setTimeout(() => outputButtons.copy.classList.remove('is-success'), 500);
        } catch (err) {
            console.error('复制失败:', err);
            
            // 降级方案：尝试使用传统方法
            try {
                // 创建临时textarea元素
                const tempElement = document.createElement('textarea');
                
                // 从多个来源中尝试获取完整内容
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
                console.error('降级复制也失败:', fallbackErr);
                alert(window.getTranslation('alertCopyFailed'));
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
    
    // 清除当前模式的输出缓存
    outputCache.clearCache();
    
    outputText.blur();
    
    // 使用新的滚动函数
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
        // 输入被清空：同步清空输出
        onInputCleared();
        return;
    }
    if (isEncryptMode) {
        // 输入变了：之前那次的密文已失效，改为实时预览
        invalidateEncryptResult();
        __livePreviewActive = false;
        scheduleLiveEmojiPreview();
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
    // 文本框获得焦点时，添加高亮
    inputText.closest('.input-section').classList.add('focused');
});

inputText.addEventListener('blur', () => {
    // 文本框失去焦点时，立即移除高亮
    inputText.closest('.input-section').classList.remove('focused');
});

outputText.addEventListener('focus', () => {
    // 文本框获得焦点时，添加高亮
    outputText.closest('.output-section').classList.add('focused');
});

outputText.addEventListener('blur', () => {
    // 文本框失去焦点时，立即移除高亮
    outputText.closest('.output-section').classList.remove('focused');
});

// 为密码框添加焦点事件处理（与输入/输出框保持一致）
password.addEventListener('focus', () => {
    // 密码框获得焦点时，添加高亮
    password.closest('.password-section').classList.add('focused');
});

password.addEventListener('blur', () => {
    // 密码框失去焦点时，立即移除高亮
    password.closest('.password-section').classList.remove('focused');
});

password.addEventListener('input', () => {
    // 当密码框内容改变时，重置相关按钮状态并保存密码
    passwordButtons.copy.classList.remove('is-success');
    passwordButtons.paste.classList.remove('is-success');
    passwordButtons.generate.classList.remove('is-success');
    // 保存密码到当前模式状态
    if (isEncryptMode) {
        encryptState.password = password.value;
        // 密码参与密钥派生：之前的结果失效
        invalidateEncryptResult();
        __livePreviewActive = false;
        if (encryptState.cachedInputData) {
            scheduleEncryptedSizePrediction();
        } else {
            scheduleLiveEmojiPreview();
        }
    } else {
        decryptState.password = password.value;
    }
});

// File drop functionality
// 拖拽区域：整个输入区（文本框 + 按钮条空白处）都接收文件，不再只限于 Select or Drop 小按钮。
// 三个普通按钮（Expand / Paste / Clear）被排除，`Select or Drop` 仍然有效。
const inputSection = document.querySelector('.input-section');
let fileDragDepth = 0;

// 只在拖入“文件”时接管；拖动文本框里选中的文字时保持浏览器原生行为
function isFileDragEvent(e) {
    const types = e.dataTransfer && e.dataTransfer.types;
    return !!types && Array.prototype.indexOf.call(types, 'Files') !== -1;
}

// 排除普通操作按钮（Select or Drop 是 div，不在排除范围内）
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
        currentState.cachedInputData = null; // Clear cache initially

        if (isEncryptMode) {
            try {
                // 使用分段读取处理文件
                const processedData = await readFileInChunks(file);
                currentState.cachedInputData = processedData;
                // 新文件进来：上一次生成的密文已失效（否则输出框会一直显示旧密文、预测也被跳过）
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
                         if (!isStopError(error)) alert(window.getTranslation('alertReadFileError', error.message || String(error)));
                         inputText.value = '';
                         inputText.readOnly = false;
                         inputText.classList.remove('filename-display');
                         currentState.cachedInputData = null;
                    } finally {
                        // Remove processing state when complete
                        fileDropArea.classList.remove('is-processing');
            }
        } else {
            // Decrypt Mode: Only allow .txt files
            if (fileExtension === 'txt') {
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
                    } catch (error) {
                    console.error('Error processing file:', error);
                    if (!isStopError(error)) alert(window.getTranslation('alertReadFileError', error.message || String(error)));
                    inputText.value = '';
                        inputText.readOnly = false;
                        inputText.classList.remove('filename-display');
                        currentState.cachedInputData = null;
                    } finally {
                        // Remove processing state when complete
                        fileDropArea.classList.remove('is-processing');
                    }
            } else {
                // Show error for non-.txt files in decrypt mode
                alert(window.getTranslation('alertFileTypeNotTxt'));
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

// iOS 上“选择器打开过”这件事没有直接事件：用 click 标记 + window focus 兜底，
// 面板被取消（没选文件）时也要把 input 复位，否则下一次点击会被系统吞掉，要点两次。
let filePickerPending = false;

async function onFileInputChange(e) {
    filePickerPending = false;
    const file = e.target.files[0];
    if (file) {
        // Add processing state for visual feedback
        fileDropArea.classList.add('is-processing');
        
        const fileName = file.name;
        const fileExtension = fileName.split('.').pop().toLowerCase();
        const currentState = isEncryptMode ? encryptState : decryptState;
        currentState.cachedInputData = null; // Clear cache initially

        if (isEncryptMode) {
            try {
                // 使用分段读取处理文件
                const processedData = await readFileInChunks(file);
                currentState.cachedInputData = processedData;
                // 新文件进来：上一次生成的密文已失效（否则输出框会一直显示旧密文、预测也被跳过）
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
                         if (!isStopError(error)) alert(window.getTranslation('alertReadFileError', error.message || String(error)));
                        inputText.value = '';
                        inputText.readOnly = false;
                        inputText.classList.remove('filename-display');
                        currentState.cachedInputData = null;
                    } finally {
                        // Remove processing state when complete
                        fileDropArea.classList.remove('is-processing');
                    }
            } else {
            // Decrypt Mode: Only allow .txt files
            if (fileExtension === 'txt') {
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
                    } catch (error) {
                    console.error('Error processing file:', error);
                         if (!isStopError(error)) alert(window.getTranslation('alertReadFileError', error.message || String(error)));
                         inputText.value = '';
                         inputText.readOnly = false;
                         inputText.classList.remove('filename-display');
                         currentState.cachedInputData = null;
                    } finally {
                        // Remove processing state when complete
                        fileDropArea.classList.remove('is-processing');
            }
        } else {
                // Show error for non-.txt files in decrypt mode
                alert(window.getTranslation('alertFileTypeNotTxt'));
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
        // iOS 上 file input 选中过一次后有时会拒绝再次唤起选择器：
        // 每次用完立刻换成一个全新的 input，下一次点击一定是“干净”的元素。
        rebuildFileInput();
    }
}

function bindFileInputChange(el) {
    if (!el) return;
    el.addEventListener('change', onFileInputChange);
    // 现代 Safari 支持 cancel（面板被取消）；不支持时靠 window focus 兜底
    el.addEventListener('cancel', () => {
        filePickerPending = false;
        resetFileInputAfterPicker();
    });
    el.addEventListener('click', () => { filePickerPending = true; });
}

// 选择器关闭后（无论有没有选文件）复位：失焦 + 换一个新 input。
// iOS 里“已获得焦点的 file input 再被点”不会再次唤起面板，这一步就是治“要点两次”。
function resetFileInputAfterPicker() {
    setTimeout(() => {
        try { fileInput.blur(); } catch (e) { /* 忽略 */ }
        rebuildFileInput();
    }, 0);
}

window.addEventListener('focus', () => {
    if (!filePickerPending) return;
    filePickerPending = false;
    resetFileInputAfterPicker();
});

// 用同属性、同位置的新 input 替换旧的（清掉 WebKit 里缓存的内部状态）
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
            // 按钮上方不接受文件，也不显示高亮
            setFileDragState(false);
            return;
        }
        e.preventDefault(); // 必须阻止默认行为，否则浏览器会打开文件
        e.dataTransfer.dropEffect = 'copy';
        if (!inputSection.classList.contains('drag-over')) setFileDragState(true);
    });

    inputSection.addEventListener('dragleave', (e) => {
        if (!isFileDragEvent(e)) return;
        // 用计数器抵消子元素之间的 dragenter/dragleave 抖动
        fileDragDepth = Math.max(0, fileDragDepth - 1);
        if (fileDragDepth === 0) setFileDragState(false);
    });

    inputSection.addEventListener('drop', (e) => {
        if (!isFileDragEvent(e) || isExcludedDropTarget(e.target)) return;
        handleFileDrop(e);
    });
}

// 拖到输入区以外时：阻止浏览器直接打开文件（会丢掉当前页面状态），并清掉高亮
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

// 点击前先让已聚焦的 input 失焦：iOS 对“已聚焦的 file input”点击不会再次唤起面板
fileDropArea.addEventListener('pointerdown', () => {
    if (document.activeElement === fileInput) {
        try { fileInput.blur(); } catch (e) { /* 忽略 */ }
    }
}, true);

// 文件选择区域的点击交给原生 input 处理。
// 注意：这里不要再写 fileInput.value = ''——在 iOS 上，选择器弹出的同一拍里清空 value
// 有可能让系统直接放弃这次唤起；value 的清空统一放在 change 处理完之后做。

// Save file functionality
// ---------------------------------------------------------------------------
// 下载文件名模板
// 支持 ComfyUI 风格的 %date:格式% 占位符，在“点击下载”的瞬间按当前时间求值，
// 因此每次保存都会得到不同的文件名，不会覆盖上一次的结果。
//   可用格式符号：yyyy yy MM M dd d hh mm ss SSS
//   示例：'DarkEmoji-%date:yyyyMMddhhmmss%.txt' -> DarkEmoji-20261212013153.txt
//         'DarkEmoji-%date:yyyy-MM-dd_hh-mm-ss%.txt' -> DarkEmoji-2026-12-12_01-31-53.txt
// 想改命名风格，只要改这一行即可。
const DOWNLOAD_FILENAME_TEMPLATE = 'DarkEmoji-%date:yyyyMMddhhmmss%.txt';

function padNumber(num, len) {
    return String(num).padStart(len, '0');
}

/**
 * 按模式格式化日期（先匹配长符号，避免 MM 被 M 抢先替换）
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
 * 解析文件名模板中的 %date:...% 占位符
 * @param {string} template 例如 'DarkEmoji-%date:yyyyMMddhhmmss%.txt'
 * @param {Date} [now] 注入时间，便于测试
 * @returns {string} 可直接用于 a.download 的文件名
 */
function resolveDownloadFilename(template, now = new Date()) {
    let name = String(template || '').replace(/%date:([^%]+)%/g, (_, pattern) =>
        formatDateByPattern(now, pattern)
    );
    // 替换文件名非法字符（Windows 保留字符），避免浏览器静默改名或保存失败
    name = name.replace(/[\\/:*?"<>|]/g, '-').trim();
    if (!name || name === '.txt') {
        name = `DarkEmoji-${formatDateByPattern(now, 'yyyyMMddhhmmss')}.txt`;
    }
    return name;
}

// 分片密文下载：Blob 由多个字符串分片拼装，避免任何单点巨型字符串分配
function debugLogDownloadChunks(chunks) {
    try {
        const blob = new Blob(chunks, { type: 'text/plain;charset=utf-8' });
        const url = URL.createObjectURL(blob);
        const a = document.createElement('a');
        const total = chunks.reduce((n, c) => n + c.length, 0);
        const name = `darkemoji-${total}-chars.txt`;
        a.href = url;
        a.download = name;
        document.body.appendChild(a);
        a.click();
        document.body.removeChild(a);
        setTimeout(() => URL.revokeObjectURL(url), 60000);
        setTimeout(() => downloadFileArea.classList.remove('is-processing'), 600);
    } catch (e) {
        console.error('分片下载失败:', e);
        alert(window.getTranslation('alertDownloadFailed'));
        downloadFileArea.classList.remove('is-processing');
    }
}

downloadFileArea.addEventListener('click', () => {
    // 立即提供视觉反馈
    downloadFileArea.classList.add('is-processing');
    
    // 使用微任务处理下载逻辑，避免UI卡死
    setTimeout(async () => {
        try {
            // 先让实时预览稳定下来：导出的必须是当前显示的那份
            await settleLivePreview();

            // 从多个来源中尝试获取完整内容
            let contentToDownload = null;

            // 0. 分片密文（大文件）：直接用分片数组拼 Blob，绝不合成为单体字符串
            const chunkedForDownload = isEncryptMode ? encryptState.outputChunks : null;
            if (chunkedForDownload && chunkedForDownload.length) {
                debugLogDownloadChunks(chunkedForDownload);
                return;
            }

            // 解密出的二进制：直接用原始字节拼 Blob（不经过 base64 字符串）
            const binaryBytes = (!isEncryptMode && decryptState.outputBytes instanceof Uint8Array)
                ? decryptState.outputBytes
                : null;

            // 1. 首先尝试从outputCache获取
            if (!binaryBytes) contentToDownload = outputCache.getOriginalText();
            
            // 2. 如果缓存中没有，尝试从状态中的完整内容变量获取
            if (!contentToDownload && !binaryBytes) {
                if (isEncryptMode && encryptState.fullEncryptedOutput) {
                    contentToDownload = encryptState.fullEncryptedOutput;
                } else if (!isEncryptMode && decryptState.fullEncryptedOutput) {
                    contentToDownload = decryptState.fullEncryptedOutput;
                } else {
                    // 3. 如果没有完整内容的记录，则使用当前显示的内容
                    contentToDownload = outputText.value;
                }
            }
            
            if (!contentToDownload && !binaryBytes) {
                // 如果没有内容可下载，则提示
        alert(window.getTranslation('alertNoContentToDownload'));
                downloadFileArea.classList.remove('is-processing');
        return;
    }

            // 设置下载文件名（加密模式使用带时间戳的模板，避免覆盖上一次保存）
            let fileName = resolveDownloadFilename(DOWNLOAD_FILENAME_TEMPLATE);
            let fileType = 'text/plain'; // 默认为文本类型
            let isBase64Binary = false; // 标记是否为转换自Base64的二进制数据
            
            // 检查是否为解密模式以及是否为二进制文件
            if (!isEncryptMode && decryptState.cachedOutputData) {
                fileName = decryptState.cachedOutputData.filename || 'decrypted.txt';
                
                // 从缓存或状态中获取内容类型标志
                isBase64Binary = outputCache.getIsBase64Binary() || 
                                (decryptState.cachedOutputData && decryptState.cachedOutputData.isBase64Binary);
            
                // 检查文件扩展名，确定文件类型和处理方式
                const fileExt = fileName.split('.').pop().toLowerCase();
                // 与解密侧保持一致：只有明确的文本扩展名才按文本处理；
                // 其余（heic/m4v/avif/jfif/dng/cr2/mts/apk/epub 等）一律按二进制精确还原。
                const TEXT_LIKE_EXT = new Set([
                    'txt', 'text', 'md', 'markdown', 'rst', 'log', 'csv', 'tsv',
                    'json', 'jsonl', 'xml', 'yml', 'yaml', 'toml', 'ini', 'conf', 'cfg', 'properties', 'env',
                    'html', 'htm', 'xhtml', 'css', 'scss', 'less', 'js', 'mjs', 'cjs', 'ts', 'tsx', 'jsx',
                    'py', 'rb', 'php', 'go', 'rs', 'java', 'kt', 'swift', 'c', 'h', 'cpp', 'hpp', 'cs',
                    'sh', 'bash', 'bat', 'cmd', 'ps1', 'sql', 'tex', 'bib', 'diff', 'patch',
                    'srt', 'vtt', 'ass', 'ssa', 'nfo', 'cue', 'rtf', 'adoc', 'org'
                ]);
                if (!TEXT_LIKE_EXT.has(fileExt) || isBase64Binary) {
                    // 设置isBase64Binary标志，确保处理为二进制
                    isBase64Binary = true;
                    
                    // 根据扩展名设置适当的MIME类型
                    const mimeTypes = {
                        // 图像格式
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
                        // 音频格式
                        'mp3': 'audio/mpeg',
                        'wav': 'audio/wav',
                        'ogg': 'audio/ogg',
                        'flac': 'audio/flac',
                        'aac': 'audio/aac',
                        'm4a': 'audio/mp4',
                        'wma': 'audio/x-ms-wma',
                        // 视频格式
                        'mp4': 'video/mp4',
                        'avi': 'video/x-msvideo',
                        'mkv': 'video/x-matroska',
                        'mov': 'video/quicktime',
                        'wmv': 'video/x-ms-wmv',
                        'flv': 'video/x-flv',
                        'webm': 'video/webm',
                        '3gp': 'video/3gpp',
                        // 压缩和存档格式
                        'zip': 'application/zip',
                        'rar': 'application/vnd.rar',
                        '7z': 'application/x-7z-compressed',
                        'tar': 'application/x-tar',
                        'gz': 'application/gzip',
                        'bz2': 'application/x-bzip2',
                        'xz': 'application/x-xz',
                        // 文档格式
                        'doc': 'application/msword',
                        'docx': 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
                        'xls': 'application/vnd.ms-excel',
                        'xlsx': 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
                        'ppt': 'application/vnd.ms-powerpoint',
                        'pptx': 'application/vnd.openxmlformats-officedocument.presentationml.presentation',
                        'odt': 'application/vnd.oasis.opendocument.text',
                        'ods': 'application/vnd.oasis.opendocument.spreadsheet',
                        'odp': 'application/vnd.oasis.opendocument.presentation',
                        // 可执行文件和脚本
                        'exe': 'application/vnd.microsoft.portable-executable',
                        'dll': 'application/x-msdownload',
                        'so': 'application/octet-stream',
                        'dmg': 'application/x-apple-diskimage',
                        'app': 'application/octet-stream',
                        'msi': 'application/x-msi',
                        'bin': 'application/octet-stream',
                        'jar': 'application/java-archive',
                        // 其他二进制格式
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
            
                    // 获取扩展名对应的MIME类型，如果没有明确定义则使用通用二进制类型
                    fileType = mimeTypes[fileExt] || 'application/octet-stream';
                }
            }
            else if (isEncryptMode) {
                fileName = resolveDownloadFilename(DOWNLOAD_FILENAME_TEMPLATE);
            }
            
            // 创建适当的Blob对象
            let downloadBlob;
            
            if (isBase64Binary && binaryBytes) {
                // 解密产物就是原始字节：直接 Blob，不经过 base64（省一次 1.33x 的巨型字符串）
                downloadBlob = new Blob([binaryBytes], { type: fileType });
            } else if (isBase64Binary) {
                // 兼容旧路径：内容以 base64 字符串形式存在
                try {
                    
                    // 确保我们有一个有效的Base64字符串
                    // 先检查字符串是否是有效的Base64格式
                    let base64Content = contentToDownload;
                    
                    // 修复: 自定义安全的Base64解码函数 (支持异步)
                    const safeBase64ToArrayBuffer = async (base64) => {
                        try {
                            // 尝试直接处理，可能适用于简单的Base64字符串
                            const binaryString = await base64ToBinary(base64);
                            const bytes = new Uint8Array(binaryString.length);
                            for (let i = 0; i < binaryString.length; i++) {
                                bytes[i] = binaryString.charCodeAt(i);
                }
                            return bytes;
                        } catch (e) {
                            console.warn("标准Base64解码失败，尝试使用更健壮的方法:", e);
                            
                            // 如果标准方法失败，尝试使用TextDecoder/TextEncoder方法
                            try {
                                // 先将可能包含Unicode的字符串转为标准的Base64字符集
                                // 移除所有非Base64字符
                                base64 = base64.replace(/[^A-Za-z0-9+/=]/g, '');
                                
                                // 分块处理，防止大文件导致内存问题
                                const chunks = [];
                                const chunkSize = 1024 * 1024; // 1MB分块
                                
                                for (let i = 0; i < base64.length; i += chunkSize) {
                                    const chunk = base64.slice(i, i + chunkSize);
                                    // 使用标准的atob解码 (异步)
                                    const binaryChunk = await base64ToBinary(chunk);
                                    const bytesChunk = new Uint8Array(binaryChunk.length);
                                    for (let j = 0; j < binaryChunk.length; j++) {
                                        bytesChunk[j] = binaryChunk.charCodeAt(j);
                }
                                    chunks.push(bytesChunk);
                                }
                                
                                // 合并所有块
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
                                console.error("健壮的Base64解码也失败:", innerError);
                                throw new Error(`无法解码Base64内容: ${innerError.message}`);
                            }
                        }
                    };
                    
                    // 使用增强的Base64解码方法 (异步)
                    const bytes = await safeBase64ToArrayBuffer(base64Content);
                    downloadBlob = new Blob([bytes], { type: fileType });
                } catch (error) {
                    console.error("Base64转换为二进制失败:", error);
                    alert(window.getTranslation('alertBase64ToBinaryFailed'));
                    downloadFileArea.classList.remove('is-processing');
                    return;
                }
            } else {
                // 对于文本文件，直接使用内容创建Blob
                downloadBlob = new Blob([contentToDownload], { type: fileType });
            }
            
            // 使用URL.createObjectURL创建临时URL
            const url = URL.createObjectURL(downloadBlob);
            
            // 创建下载链接并模拟点击
    const a = document.createElement('a');
    a.href = url;
            a.download = fileName;
            a.style.display = 'none';
    document.body.appendChild(a);
    a.click();
            
            // 延迟移除，确保下载已开始
            setTimeout(() => {
    document.body.removeChild(a);
    URL.revokeObjectURL(url);
                // iOS 上“Blob 下载 → 系统存储面板”关掉后，原生 file input 会进入不可唤起的状态。
                // 下载结束时换一个新 input，下一次点上传就是全新的元素（实测刷新页面才恢复，正是这个原因）。
                rebuildFileInput();
                downloadFileArea.classList.remove('is-processing');
                
                // 显示成功状态
                downloadFileArea.classList.add('is-success');
                setTimeout(() => {
                    downloadFileArea.classList.remove('is-success');
                }, 500);
            }, 100);
            
        } catch (error) {
            console.error('下载失败:', error);
            alert(window.getTranslation('alertDownloadFailed'));
            downloadFileArea.classList.remove('is-processing');
        }
    }, 10);
});

// Action button click handler
actionBtn.addEventListener('click', async () => { // Make the handler async
    // 正式加解密开始：作废进行中的实时预览，正式结果将接管 Output 框
    __livePreviewToken++;
    __livePreviewActive = false;
    // 复位 worker 的控制标志（清掉上一次操作遗留的停止/暂停状态）
    if (typeof window.__sendWorkerControl === 'function') window.__sendWorkerControl('reset');
    collapseAllTextareas();
    if (!inputText.value.trim()) {
        alert(window.getTranslation('alertNoInput')); // Use global translation
        return;
    }
    
    // 记录操作开始时的模式，用于确保结果归属正确
    const startingMode = isEncryptMode ? 'encrypt' : 'decrypt';
    // 若上一次任务的进度条尚未淡出移除，复用时把按钮高亮复位回“继续/播放”
    const __staleProgressEl = startingMode === 'encrypt' ? encryptProgressElement : decryptProgressElement;
    if (__staleProgressEl) {
        __staleProgressEl.querySelectorAll('.progress-ctrl-btn').forEach(b => {
            b.classList.toggle('active', b.dataset.action === 'resume');
        });
    }
    const currentModeState = isEncryptMode ? encryptState : decryptState;
    
    // 首先声明进度相关变量，确保在使用前就已定义
    let currentProgressValue = 0;
    // 进度条平滑：目标值(currentProgressValue)可能一次跳很远，
    // 显示值按固定速率追上去，避免“瞬间跳一大步”，也不会长时间停在某个值不动。
    const PROGRESS_TICK_MS = 60;
    const PROGRESS_MAX_STEP = 4;   // 每个 tick 最多前进 4%
    let __progressFrozen = false;
    // 任务已判定失败/中止：此后到达的进度回调一律丢弃，
    // 否则 worker 迟到的进度会把已经回退的进度条重新顶上去（甚至顶成绿色 100%）。
    let __progressFailed = false;
    let displayedProgressValue = 0;
    let progressAnimTimer = null;
    const renderProgress = (el, v) => {
        const fill = el.querySelector('.progress-bar-fill');
        const text = el.querySelector('.progress-text');
        if (fill) fill.style.width = `${v}%`;
        if (text) text.textContent = `${Math.floor(v)}%`;
    };
    // 绿色“完成”样式只在结果确实产出后才允许出现（见 markProgressCompleted）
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

    // 停止 / 失败时把进度条“动画过渡”回退到 0%（而不是误导性地停在 100%，也不要瞬间归零）
    const resetProgressToZero = (el) => {
        // 任务已终结：后续迟到的进度回调一律忽略，绿色完成态也要立刻摘掉
        __progressFailed = true;
        clearProgressCompleted(el);
        if (progressAnimTimer) { clearInterval(progressAnimTimer); progressAnimTimer = null; }
        __progressFrozen = false;
        currentProgressValue = 0;
        const start = displayedProgressValue;
        if (start <= 0) { if (el) renderProgress(el, 0); return; }
        const startTime = Date.now();
        const DURATION = 500; // 归零动画统一 500ms
        progressAnimTimer = setInterval(() => {
            const tms = Date.now() - startTime;
            const k = Math.min(1, tms / DURATION);
            const eased = 1 - Math.pow(1 - k, 2); // ease-out：先快后慢
            // 用 ceil：避免 ease-out 尾段因为四舍五入提前显示 0%，保证 0% 正好落在 500ms 终点
            displayedProgressValue = Math.ceil(start * (1 - eased));
            if (el) renderProgress(el, displayedProgressValue);
            if (k >= 1) { clearInterval(progressAnimTimer); progressAnimTimer = null; }
        }, 30);
    };
    // 任何“任务没成功”的出口（报错弹窗、密码错误/缺密码、输入无效、用户停止）统一走这里：
    // 进度条动画回退到 0%，绝不显示绿色完成态。
    const failProgress = () => resetProgressToZero(getProgressElement());
    // 提前 return（还没进入 try/finally）时用：回退到 0% 后淡出并移除，避免进度条残留在界面上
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
        // 任务已失败/中止：迟到的进度一律丢弃，不能把回退中的进度条再顶上去
        if (__progressFailed) return;
        // Ensure progress only ever increases, unless it's the final 100% which should always be shown.
        if (progress < currentProgressValue && progress < 100) {
            // console.warn(`Progress jump back attempt ignored: current ${currentProgressValue}%, new ${progress}%`);
            return; // Ignore progress updates that would cause a jump back, unless it's 100%
        }
        currentProgressValue = Math.max(currentProgressValue, progress); // Update to the new highest progress reported
        
        // 根据起始模式选择正确的进度条元素
        let progressElement = startingMode === 'encrypt' ? encryptProgressElement : decryptProgressElement;
        
        if (!progressElement) {
            // 创建并插入进度条元素 - 移除subtask-text元素
            progressElement = document.createElement('div');
            progressElement.className = 'progress-bar-container';
            // 控制按钮的可访问名称 / 悬停提示随当前语言（按钮每次任务重建，创建时取一次即可）
            const __lblResume = (window.getTranslation ? window.getTranslation('progressResume') : 'Resume');
            const __lblPause = (window.getTranslation ? window.getTranslation('progressPause') : 'Pause');
            const __lblStop = (window.getTranslation ? window.getTranslation('progressStop') : 'Stop');
            progressElement.innerHTML = `
                <div class="progress-bar">
                    <div class="progress-bar-fill" style="width: 0%"></div>
                </div>
                <div class="progress-text">0%</div>
            `;
            progressElement.appendChild(createProgressControls({ resume: __lblResume, pause: __lblPause, stop: __lblStop }));
            // 当前状态只靠按钮高亮表达：默认“继续/播放”，点哪个就高亮哪个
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
                        // 立即冻结进度动画，视觉上立刻“停住”，不等 worker 真正停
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
            
            // 更新全局进度条引用
            if (startingMode === 'encrypt') {
                encryptProgressElement = progressElement;
            } else {
                decryptProgressElement = progressElement;
            }
            
            // 进度条一经出现就常驻在界面上，直到任务结束由 finally / dismissProgressBar() 淡出移除。
            // 不再根据当前 UI 模式决定显示与否——否则中途切换模式会消失、切回来要等下一次进度回调才恢复。
            progressElement.style.display = 'flex';
            // 添加淡入效果，使用setTimeout确保DOM更新后再添加visible类
            setTimeout(() => {
                progressElement.classList.add('visible');
            }, 10);
        }
        
        // 目标值更新后，启动平滑动画让显示值追上去（不直接跳）
        animateProgress(progressElement);

        // 注意：这里不再根据 progress>=100 就加绿色 completed 样式。
        // 进度跑到 100% 只代表“阶段跑完”，不代表任务成功（密码错误、JSON 解析失败等都可能发生在 100% 之后）。
        // 绿色完成态只在结果确实产出后由 markProgressCompleted() 标记，失败路径一律 failProgress() 回退到 0%。

        // 移除子任务文本相关代码
        // 不再处理subtask和extraInfo的显示
    };

    // 立即显示初始进度，不等待解密过程开始
    updateProgress(1, '开始处理');

    let preDecodedInputForDecrypt = null; // Variable to store pre-decoded input for decryption
    // 是否成功从输入中识别出加密参数（盐值/算法等）。
    // 用于区分“密文结构正确但密钥不对（密码错误）”与“输入根本不是密文”。
    let decryptCipherRecognized = false;
    // 参数提取阶段解析出的公开头（解密时直接复用，省一次解析）
    let parsedEnvelopeForAction = null;

    // 在解密模式下尝试提取和设置参数 (只执行一次)
    if (!isEncryptMode) {
        // 更新进度到3%，表示开始准备解码输入
        updateProgress(2, '准备解码输入');
        let inputContentForParamExtraction = '';
        if (currentModeState.cachedInputData && (currentModeState.cachedInputData.data || currentModeState.cachedInputData.isStreamedFile)) {
            if (currentModeState.cachedInputData.isStreamedFile) {
                // 大密文流式解密：只用文件头部文本识别参数（公开头在最前面）
                inputContentForParamExtraction = currentModeState.cachedInputData.headText || '';
                preDecodedInputForDecrypt = null;
                updateProgress(5, '使用文件尾部提取参数');
            } else if (currentModeState.cachedInputData.isPlainText) {
                // 文本文件已按文本读取（密文 .txt），直接用，无需再 base64 解码
                inputContentForParamExtraction = currentModeState.cachedInputData.data;
                preDecodedInputForDecrypt = inputContentForParamExtraction;
                updateProgress(5, '使用文本输入');
            } else try {
                // 使用Worker异步解码，防止UI卡顿
                actionBtn.disabled = true; // 解码期间禁用按钮
                actionBtn.classList.add('is-loading');
                updateSubtitle('正在解码文件内容...');
                
                // 更新进度到5%，表示正在解码
                updateProgress(3, '解码输入文件');

                inputContentForParamExtraction = await base64ToUnicodeInWorker(currentModeState.cachedInputData.data, (progress, subtask, extraInfo) => {
                    // 解码过程映射为5%-10%的总体进度
                    if (progress > 0) {
                        const mappedProgress = 3 + Math.floor(progress * 0.03);
                        updateProgress(mappedProgress, 'decodingBase64', extraInfo);
                    }
                });
                
                preDecodedInputForDecrypt = inputContentForParamExtraction; // Store for later use
                updateSubtitle('文件内容解码完成');
                
                // 更新进度到10%，表示解码完成
                updateProgress(6, '解码完成');

            } catch (error) {
                console.error("通过Worker解码上传文件内容失败 (参数提取阶段):", error);
                showToast(window.getTranslation('toastDecodeFileFailed'), 'error');
                // 如果解码失败，可能需要回退或提示用户
                inputContentForParamExtraction = inputText.value; // 回退到文本框内容，但这可能不是期望的
                actionBtn.disabled = false;
                actionBtn.classList.remove('is-loading');
                updateSubtitle('');
                // 任务中止：进度条回退到 0% 并淡出（此处还没进入 try/finally，需要手动收尾）
                failProgress();
                dismissProgressBar();
                return; // 阻止后续操作
            }
        } else {
            inputContentForParamExtraction = inputText.value;
            // 更新进度到10%，表示直接使用输入文本，跳过解码
            updateProgress(5, '使用文本输入');
        }

        // 只有在成功获取到用于参数提取的内容后才继续
        if (inputContentForParamExtraction) {
            try {
                actionBtn.disabled = true; // 提取参数期间禁用按钮
                actionBtn.classList.add('is-loading');
                updateSubtitle('正在提取加密参数...');
                
                // 更新进度到12%，表示开始提取参数
                updateProgress(5, '开始提取参数');
        
                const encryptionParams = await extractEncryptionParametersInWorker(inputContentForParamExtraction, (progress, subtask, extraInfo) => {
                    // 参数提取映射为12%-20%的总体进度
                    if (progress > 0) {
                        const mappedProgress = 12 + Math.floor(progress * 0.08);
                        updateProgress(mappedProgress, subtask, extraInfo);
                    }
                    
                    // 使用简单日志记录进度，不引用外部updateProgress函数
                    if (subtask && progress % 25 === 0) {
                    }
                    
                    // 只在有emoji计数时记录
                    if (extraInfo && extraInfo.info && extraInfo.info.emojiCount) {
                    }
                });

        if (encryptionParams) {
                    decryptCipherRecognized = true; // 输入结构上确实是一段合法密文
                    setDecryptionOptions(encryptionParams); // 设置UI选项
                    currentModeState.extractedSalt = null;
                    parsedEnvelopeForAction = encryptionParams.header || null;
                    updateSubtitle('加密参数提取完成');
                    // 更新进度到20%，表示参数提取完成
                    updateProgress(6, '参数提取完成');
                     // 可以在这里保存一份解码后的文本，避免重复解码
                    preDecodedInputForDecrypt = inputContentForParamExtraction;
        } else {
                    console.warn("未能从内容中提取到有效的加密参数。可能不是加密文件，或格式不支持。");
                    // 不再弹橙色提示（过于打扰）：仅在控制台提示，解密仍会按 UI 参数继续尝试
                    updateSubtitle('参数提取失败');
                    // 即使提取失败，也更新进度到20%
                    updateProgress(6, '使用默认参数');
                }
            } catch (error) {
                console.error("提取加密参数时出错:", error);
                showToast(window.getTranslation('toastParamsExtractError'), 'error');
                updateSubtitle('参数提取出错');
                // 提取出错，更新进度到20%并继续
                updateProgress(6, '参数提取出错，使用默认设置');
        }
        } else {
            // 无可提取内容，也更新进度到20%
            updateProgress(6, '无可提取内容');
        }
        // 参数提取或解码完成后，恢复按钮状态 (如果之前没有因为错误提前返回)
        actionBtn.disabled = false;
        actionBtn.classList.remove('is-loading');
        // updateSubtitle(''); // 根据情况决定是否清除副标题

    } else {
        // 加密模式下清除已提取的盐值（如果存在）
        currentModeState.extractedSalt = null;
        preDecodedInputForDecrypt = null; // 清除预解码的输入
        // 加密模式也立即显示初始进度
        updateProgress(1, '准备加密'); // 显示5%的初始进度
    }

    // 在实际执行加/解密操作之前，禁用按钮并显示加载状态
    actionBtn.disabled = true;
    actionBtn.classList.add('is-loading'); // Add loading visual state
    
    // 不再提前清空输出：加密进行中保留“体积预测/实时预览”，
    // 等加密完成产出 emoji 时才由结果覆盖。
    
    // updateProgress已在函数顶部定义，此处不需要重复声明
    
    try {
        // 根据当前模式执行操作
    if (isEncryptMode) {
         // --- New Cache Handling Logic for Encryption ---
        let dataToOutput;
        if (encryptState.cachedInputData) {
            // Use cached data if available (from file upload)
            dataToOutput = encryptState.cachedInputData;
        } else {
            // Generate cache data for direct input
            try {
                 dataToOutput = { filename: "content.txt" };
                 // Optionally update the cache for potential reuse
                 // encryptState.cachedInputData = dataToOutput; 
            } catch (error) {
                 console.error('Error encoding direct input Base64:', error);
                 alert(window.getTranslation('alertEncodeError'));
                 if (startingMode === 'encrypt' && isEncryptMode) {
                     outputText.value = ''; // 只有在仍在加密模式时才清空输出
                 }
                 actionBtn.disabled = false;
                 actionBtn.classList.remove('is-loading');
                 failProgress();
                 return;
            }
        }
        
        // 检查是否是超大文件引用
        if (dataToOutput.isLargeFile) {
            // 显示超大文件警告
            alert(window.getTranslation('alertVeryLargeFile', dataToOutput.sizeInMB));
            
            // 为超大文件创建特殊标识符
            try {
                // 只加密文件的基本信息和标识符，而不是实际内容
                const fileInfo = {
                    filename: dataToOutput.filename,
                    size: dataToOutput.sizeInMB,
                    timestamp: Date.now(),
                    isLargeFile: true,
                    message: "此文件过大，请使用专用工具加密"
                };
                
                // 将文件信息转换为JSON字符串
                jsonStringToEncrypt = JSON.stringify(fileInfo);
                
                // 更新UI显示
                const message = `已生成超大文件引用 [${dataToOutput.filename}] (${dataToOutput.sizeInMB}MB)`;
                if (startingMode === 'encrypt' && isEncryptMode) {
                    outputText.value = message;
                }
                
                encryptState.output = message;
                outputCache.setOriginalText(message);
                
                // 重新启用按钮
                actionBtn.disabled = false;
                actionBtn.classList.remove('is-loading');
                
                // 没有真正加密任何内容（只是生成了一个“过大”引用）——按失败处理，回退到 0%
                failProgress();
                return;
            } catch (error) {
                console.error('Error processing large file reference:', error);
                alert(window.getTranslation('alertLargeFileProcessError'));
                if (startingMode === 'encrypt' && isEncryptMode) {
                    outputText.value = '';
                 }
                 actionBtn.disabled = false;
                 actionBtn.classList.remove('is-loading');
                 failProgress();
                 return;
            }
        }
        
        // 1. 组装待加密内容：文本走 UTF-8 原始字节，二进制走原始字节（都不再套 base64）
        const encInput = (() => {
            if (encryptState.cachedInputData && encryptState.cachedInputData.isPlainText) {
                return {
                    filename: encryptState.cachedInputData.filename || 'content.txt',
                    isBinary: false,
                    text: encryptState.cachedInputData.data || ''
                };
            }
            if (encryptState.cachedInputData) {
                const c = encryptState.cachedInputData;
                return {
                    filename: c.filename || 'file.bin',
                    // .txt/.md/.json 等文本扩展名仍按“文本”语义加密（解密时按 UTF-8 还原成可读文字），
                    // 但内容以原始字节参与加密，不拼成巨型字符串。
                    isBinary: !c.isText,
                    bytes: c.bytes || null,
                    text: (c.bytes ? undefined : (c.data || ''))
                };
            }
            return { filename: 'content.txt', isBinary: false, text: inputText.value };
        })();

            // 2. 收集用户输入的设置（选项）
            try {
                // 获取加密设置
                const encryptionOptions = {
                    selectedAlgorithm: getSelectedOptionValue('algorithm'),
                    selectedIterations: getSelectedOptionValue('iterations'),
                    selectedBase: getSelectedOptionValue('base'),
                    selectedDummyEmoji: getSelectedOptionValue('dummyEmoji'),
                    selectedEmojiVersion: getSelectedOptionValue('emojiVersion')
                };
                // console.log("Using encryption options:", encryptionOptions);
                
                // 3. 执行加密
                const encryptedResult = await encrypt(encInput, password.value, encryptionOptions, updateProgress);
                // 结果确实产出：此刻才允许进度条显示绿色完成态
                markProgressCompleted(getProgressElement());

                // 大文件加密会返回 { chunks, length, isChunked }（分片），小结果仍是字符串。
                // 分片的目的是绕开 V8 单字符串长度上限（约 5.37 亿字符），下载时用 Blob 分片拼装。
                const isChunkedCipher = !!(encryptedResult && encryptedResult.isChunked);
                const cipherChunks = isChunkedCipher ? encryptedResult.chunks : null;
                const cipherTotalLength = isChunkedCipher ? encryptedResult.length : encryptedResult.length;
                const cipherHead = isChunkedCipher ? (encryptedResult.chunks[0] || '') : encryptedResult;
            
                // 4. 处理和显示加密结果
                if (startingMode === 'encrypt' && isEncryptMode) { // 确保用户没有切换模式
                    
                    // 存储完整结果，用于下载（分片时保存数组，避免合成巨型字符串）
                    encryptState.outputChunks = isChunkedCipher ? cipherChunks : null;
                    encryptState.cipherTotalLength = cipherTotalLength;
                    encryptState.fullEncryptedOutput = isChunkedCipher ? null : encryptedResult;
                    
                    // 对于特别长的结果，只显示前100个表情符号作为预览
                    if (cipherTotalLength > INLINE_CIPHER_LIMIT) {
                        // 使用迭代器方式处理Emoji，避免一次性处理整个字符串
                        let preview = '';
                        let count = 0;
                        const previewLimit = 100;
                        
                        try {
                            const segmenter = new Intl.Segmenter(undefined, { granularity: 'grapheme' });
                            const segments = segmenter.segment(cipherHead);
                            
                            // 使用迭代器，只处理所需的部分
                            for (const segment of segments) {
                                if (count >= previewLimit) break;
                                preview += segment.segment;
                                count++;
                            }
                            
                        } catch (e) {
                            // 降级处理：如果Intl.Segmenter不可用，回退到简单截取
                            console.warn("Intl.Segmenter不可用，回退到简单截取:", e);
                            preview = cipherHead.substring(0, 100);
                        }
                        
                        // 在开头添加预览信息，末尾添加省略号
                        const previewText = `${window.getTranslation('previewLabel', 100, cipherTotalLength)}\n${preview}...`;
                        outputText.value = previewText;
                        
                        // 保存预览文本到状态，以便用户切换回加密模式后能看到
                        encryptState.output = previewText;
                    } else {
                        // 结果较短，直接显示
                        outputText.value = isChunkedCipher ? (cipherChunks[0] || '') : encryptedResult;
                        
                        // 保存到状态
                        encryptState.output = outputText.value;
                    }
                    
                    // 缓存原始结果（分片时不做整体字符串缓存）
                    if (!isChunkedCipher) outputCache.setOriginalText(encryptedResult);
                    
                    // 显示成功提示
                } else {
                    
                    // 即使用户已切换模式，仍然保存结果到状态中
                    encryptState.outputChunks = isChunkedCipher ? cipherChunks : null;
                    encryptState.cipherTotalLength = cipherTotalLength;
                    encryptState.fullEncryptedOutput = isChunkedCipher ? null : encryptedResult;
                    
                    // 对于特别长的结果，生成预览文本保存到状态
                    if (cipherTotalLength > INLINE_CIPHER_LIMIT) {
                        // 使用迭代器方式处理Emoji，避免一次性处理整个字符串
                        let preview = '';
                        let count = 0;
                        const previewLimit = 100;
                        
                        try {
                            const segmenter = new Intl.Segmenter(undefined, { granularity: 'grapheme' });
                            const segments = segmenter.segment(cipherHead);
                            
                            // 使用迭代器，只处理所需的部分
                            for (const segment of segments) {
                                if (count >= previewLimit) break;
                                preview += segment.segment;
                                count++;
                            }
                        } catch (e) {
                            // 降级处理：如果Intl.Segmenter不可用，回退到简单截取
                            preview = cipherHead.substring(0, 100);
                        }
                        
                        // 保存预览文本到状态
                        encryptState.output = `${window.getTranslation('previewLabel', 100, cipherTotalLength)}\n${preview}...`;
                    } else {
                        // 保存完整结果到状态
                        encryptState.output = isChunkedCipher ? (cipherChunks[0] || '') : encryptedResult;
                    }
                    
                    // 缓存原始结果（分片时不做整体字符串缓存）
                    if (!isChunkedCipher) outputCache.setOriginalText(encryptedResult);
                }
            } catch (error) {
                console.error('Encryption error:', error);
                // 用户点了“停止”：静默中止，不弹错误
                if (String(error && error.message || '').includes('__STOPPED__')) {
                    actionBtn.disabled = false;
                    actionBtn.classList.remove('is-loading');
                    failProgress();
                    return;
                }
                const encErrMsg = String(error && error.message || '');
                if (encErrMsg.startsWith('SELF_CHECK_FAILED')) {
                    // 加密自检未通过：密文无法还原为原始数据，宁可不出结果也不让用户拿到废密文
                    console.error('Encryption self-check failed:', encErrMsg);
                    alert(window.getTranslation('alertEncryptSelfCheckFailed'));
                } else {
                    alert(`${window.getTranslation('alertEncryptError')}: ${error.message}`);
                }
                if (startingMode === 'encrypt' && isEncryptMode) {
                    outputText.value = ''; // 只有在仍在加密模式时才清空输出
                }
                // 加密失败（自检不通过 / worker 报错）：弹窗确认后进度条回退到 0%
                failProgress();
            }
        } else {
            // 解密模式
            // 1. 获取输入内容
            let inputToDecrypt = '';
            let streamSourceForDecrypt = null;
            if (decryptState.cachedInputData && decryptState.cachedInputData.isStreamedFile) {
                // 流式解密：内容直接从 File 分块读入 worker，主线程不持有整段密文
                streamSourceForDecrypt = {
                    file: decryptState.cachedInputData.file,
                    totalBytes: decryptState.cachedInputData.file.size,
                    headText: decryptState.cachedInputData.headText || ''
                };
                inputToDecrypt = ''; // 仅用于占位，不参与实际解密
            } else if (preDecodedInputForDecrypt !== null) {
                // Use the input that was already decoded for parameter extraction
                inputToDecrypt = preDecodedInputForDecrypt;
            } else if (decryptState.cachedInputData && decryptState.cachedInputData.data) { // Fallback, should ideally not be needed if preDecoded is set
                try {
                    inputToDecrypt = decryptState.cachedInputData.isPlainText
                        ? decryptState.cachedInputData.data
                        : await base64ToUnicode(decryptState.cachedInputData.data);
                    console.warn("解密操作进行了后备解码，这可能表示逻辑流程问题。");
                } catch (error) {
                    console.error("解码上传文件内容失败 (解密阶段后备):", error);
                    inputToDecrypt = inputText.value; // Further fallback
                }
            } else {
                inputToDecrypt = inputText.value; // For direct text input not from file
                    }
            
            // 检查输入的有效性
            if (!streamSourceForDecrypt && !inputToDecrypt.trim()) {
                alert(window.getTranslation('alertNoInput'));
            actionBtn.disabled = false;
            actionBtn.classList.remove('is-loading');
                failProgress();
                return;
            }
            
            // 检查是否为超大文件引用格式
            if (!streamSourceForDecrypt && (inputToDecrypt.includes("LARGE_FILE_REFERENCE:") || 
                (decryptState.cachedInputData && decryptState.cachedInputData.isLargeFile))) {
                // 无法处理特殊的超大文件引用
                alert(window.getTranslation('alertLargeFileDecrypt'));
                
                actionBtn.disabled = false;
                actionBtn.classList.remove('is-loading');
                failProgress(); // 无法解密：回退到 0%
                return;
            }
            
            // 2. 收集解密设置
            try {
                const decryptionOptions = {
                    selectedAlgorithm: getSelectedOptionValue('algorithm'),
                    selectedIterations: getSelectedOptionValue('iterations'),
                    selectedBase: getSelectedOptionValue('base'),
                    selectedDummyEmoji: getSelectedOptionValue('dummyEmoji'),
                    selectedEmojiVersion: getSelectedOptionValue('emojiVersion')
                };
            
                // 3. 执行解密 - 使用用户输入的密码或自动从末尾识别的两个表情符号构建密码
                
                // 获取已提取的盐值
                // 确保encryptionParams是已定义的，在某些情况下可能不存在
                // 由于前面在提取参数时可能将encryptionParams赋值为null，所以这里要判断一下
                // 我们将这个变量声明为局部变量，确保它在这个作用域内是可访问的
                const decryptResult = streamSourceForDecrypt
                    ? await decrypt(null, password.value, decryptionOptions, updateProgress, parsedEnvelopeForAction, streamSourceForDecrypt)
                    : await decrypt(inputToDecrypt, password.value, decryptionOptions, updateProgress, parsedEnvelopeForAction);
                // 结果确实产出：此刻才允许进度条显示绿色完成态
                markProgressCompleted(getProgressElement());

                // 密文本身没设密码、但用户填了密码：明确告知密码被忽略（否则会以为“随便填都能解”）
                if (decryptResult && decryptResult.passwordIgnored) {
                    showToast(window.getTranslation('toastPasswordIgnored'), 'info');
                }

                // 4. 显示解密结果
                if (startingMode === 'decrypt' && !isEncryptMode) { // 确保用户没有切换模式
                    // 存储解密后的原始内容和文件名（二进制额外保存原始字节，下载时直接拼 Blob）
                    decryptState.outputBytes = decryptResult.bytes || null;
                    decryptState.cachedOutputData = {
                        content: decryptResult.content,
                        filename: decryptResult.filename,
                        isBase64Binary: decryptResult.isBase64Binary
                    };
                    
                    // 将解密内容保存在状态和缓存中
                    decryptState.fullEncryptedOutput = decryptResult.content;
                    outputCache.setOriginalText(decryptResult.content);
                    outputCache.setIsBase64Binary(decryptResult.isBase64Binary); // 新增: 设置缓存内容类型
                    
                    // 保存原始文件名到缓存
                    outputCache.setCustomFilename(decryptResult.filename);
                    
                    // 根据文件名和类型决定显示内容
                    if (decryptResult.filename === 'content.txt' && !decryptResult.isBase64Binary) {
                        outputText.value = decryptResult.content;
                        decryptState.output = decryptResult.content; // 保存完整内容到状态以供显示
                } else {
                        const restoredMessage = window.getTranslation('restoredLabel', decryptResult.filename);
                        outputText.value = restoredMessage;
                        decryptState.output = restoredMessage; // 保存恢复信息到状态
                    }
                } else {
                    
                    // 即使用户已切换模式，仍然保存结果到状态中
                    decryptState.outputBytes = decryptResult.bytes || null;
                    decryptState.cachedOutputData = {
                        content: decryptResult.content,
                        filename: decryptResult.filename,
                        isBase64Binary: decryptResult.isBase64Binary
                    };
                    
                    decryptState.fullEncryptedOutput = decryptResult.content;
                    outputCache.setOriginalText(decryptResult.content);
                    outputCache.setIsBase64Binary(decryptResult.isBase64Binary); // 新增: 设置缓存内容类型
                    outputCache.setCustomFilename(decryptResult.filename);

                    // 更新decryptState.output，以便在切换回解密模式时能正确显示
                    if (decryptResult.filename === 'content.txt' && !decryptResult.isBase64Binary) {
                        decryptState.output = decryptResult.content;
                    } else {
                        decryptState.output = window.getTranslation('restoredLabel', decryptResult.filename);
                    }
                }
        } catch (error) {
                console.error('Decryption error:', error);

                // 用户点了“停止”：静默中止，不弹错误
                if (String(error && error.message || '').includes('__STOPPED__')) {
                    actionBtn.disabled = false;
                    actionBtn.classList.remove('is-loading');
                    failProgress();
                    return;
                }

                // 密文用了密码、但没填密码：在解码之前就已判定，直接给出明确提示
                if (String(error && error.message || '').includes('PASSWORD_REQUIRED')) {
                    alert(window.getTranslation('alertPasswordRequired'));
                    if (startingMode === 'decrypt' && !isEncryptMode) {
                        outputText.value = '';
                    }
                    actionBtn.disabled = false;
                    actionBtn.classList.remove('is-loading');
                    // 任务失败：弹窗确认后进度条回退到 0%，不能显示绿色完成态
                    failProgress();
                    return;
                }

                // worker 抛出的原始报错（例如“解码后数据太短(5字节)”“OperationError:”）
                // 是密码不匹配的下游症状，直接弹给用户只会造成困惑，这里换成可操作的提示。
                const enteredPassword = (password.value || '').trim().length > 0;
                let friendlyMessage;
                if (decryptCipherRecognized) {
                    friendlyMessage = window.getTranslation(
                        enteredPassword ? 'alertDecryptWrongPassword' : 'alertDecryptMissingPassword'
                    );
                } else {
                    friendlyMessage = window.getTranslation('alertDecryptInvalidCipher');
                }
                alert(`${window.getTranslation('alertDecryptError')}: ${friendlyMessage}`);
            if (startingMode === 'decrypt' && !isEncryptMode) {
                    outputText.value = ''; // 只有在仍在解密模式时才清空输出
            }
                // 密码错误 / 密文无效：同样是失败，弹窗确认后回退到 0%
                failProgress();
            }
        }
    } catch (error) {
        console.error('Unexpected error:', error);
        alert(`${window.getTranslation('alertUnexpectedError')}: ${error.message}`);
        failProgress();
        } finally {
        // 移除对应模式的进度条
        const progressToRemove = startingMode === 'encrypt' ? encryptProgressElement : decryptProgressElement;
        if (progressToRemove) {
            setTimeout(() => {
                // 添加淡出效果
                progressToRemove.classList.remove('visible');
                // 等待过渡动画完成后再从DOM移除元素
            setTimeout(() => {
                progressToRemove.remove();
                if (startingMode === 'encrypt') {
                    encryptProgressElement = null;
                } else {
                    decryptProgressElement = null;
                }
                }, 300); // 等待过渡动画完成
            }, 500); // 延迟改为500ms，确保100%进度有足够时间显示
        }
        
        // 重新启用按钮
            actionBtn.disabled = false;
            actionBtn.classList.remove('is-loading');
    }
});

// Initialize on page load - MODIFIED
document.addEventListener('DOMContentLoaded', () => {
    initializeMenuState();
    updateSubtitle();
    syncOptionExclusionState();
    updateInputButtonState(); 
    updatePasswordButtonState(); 
    updatePasswordVisibilityState(); 

    // Equalize button widths after initial render
    equalizeRowButtonWidths('#optionAlgorithm');
    equalizeRowButtonWidths('#optionIterations');
    equalizeRowButtonWidths('#optionBase');
    equalizeRowButtonWidths('#optionEmojiVersion');

    // 字体加载完成、窗口缩放、设备旋转后，按钮文本宽度可能变化，重算等宽（防抖）。
    // 语言切换已在 language.js 的 setLanguage 里单独重算，这里只补这三类时机。
    let __equalizeTimer = null;
    const __reequalizeRows = () => {
        clearTimeout(__equalizeTimer);
        __equalizeTimer = setTimeout(() => {
            equalizeRowButtonWidths('#optionAlgorithm');
            equalizeRowButtonWidths('#optionIterations');
            equalizeRowButtonWidths('#optionBase');
            equalizeRowButtonWidths('#optionEmojiVersion');
        }, 150);
    };
    window.addEventListener('resize', __reequalizeRows);
    window.addEventListener('orientationchange', __reequalizeRows);
    if (document.fonts && document.fonts.ready) {
        document.fonts.ready.then(__reequalizeRows).catch(() => {});
    }

    // Apply initial language setting - REMOVED (Handled in language.js)
    // setLanguage(currentLanguage);

    // Language Selector Logic - REMOVED (Handled in language.js)
    // if (languageLink && languageDropdown && languageOptions.length > 0) { ... }
});

// Initialize mode - Needs to run after language is set
// switchMode('encrypt'); // Now called indirectly by setLanguage in language.js

// Theme switching
title.addEventListener('click', () => {
    isDarkTheme = !isDarkTheme;
    localStorage.setItem('theme', isDarkTheme ? 'dark' : 'light');
    document.documentElement.setAttribute('data-theme', isDarkTheme ? 'dark' : 'light');
});

// Initialize theme
document.documentElement.setAttribute('data-theme', isDarkTheme ? 'dark' : 'light');

// 让 tabindex="0" + role="button" 的非原生可点元素（标题/副标题/下载区）也能用 Enter / 空格 触发
document.addEventListener('keydown', (e) => {
    if (e.key !== 'Enter' && e.key !== ' ') return;
    const el = e.target;
    if (el && el.getAttribute && el.getAttribute('role') === 'button' && el.hasAttribute('tabindex')) {
        e.preventDefault();
        el.click();
    }
});

// === 键盘导航增强：ESC 关闭下拉、焦点移出下拉自动关闭、方向键移动焦点 ===

// 文本类控件（输入框/密码框/文本域等）保留原生方向键光标移动，不接管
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

// 收集当前可见、可聚焦的元素（DOM 顺序 ≈ Tab 顺序）
function __getFocusablePool() {
    const els = document.querySelectorAll('a[href], button, input, textarea, select, [tabindex]');
    return Array.from(els).filter(el => {
        if (el.disabled || el.tabIndex < 0) return false;
        const cs = window.getComputedStyle(el);
        if (cs.display === 'none' || cs.visibility === 'hidden') return false;
        // 明确排除「未展开」的下拉菜单里的选项：关闭动画 0.3s 内 visibility 仍为 visible，
        // 不能因此被方向键导航误当可聚焦项。
        const dd = el.closest ? el.closest('.dropdown-menu, .language-dropdown') : null;
        if (dd && !dd.classList.contains('show')) return false;
        return true;
    });
}

// 元素中心点
function __center(el) {
    const r = el.getBoundingClientRect();
    return { x: r.left + r.width / 2, y: r.top + r.height / 2 };
}

// 同一「行」的垂直容差（同一行的按钮中心 y 基本一致；相邻两行之间通常 > 36px）
const __ROW_GAP = 20;

// 水平移动：只在当前行内找最近的左/右邻居
function __findHorizontal(dir, pool) {
    const cur = document.activeElement;
    const c = __center(cur);
    let best = null, bestScore = Infinity;
    for (const el of pool) {
        if (el === cur) continue;
        const p = __center(el);
        if (Math.abs(p.y - c.y) > __ROW_GAP) continue; // 必须同一行
        const dx = p.x - c.x;
        let score = Infinity;
        if (dir === 'left' && dx < 0) score = -dx;
        else if (dir === 'right' && dx > 0) score = dx;
        if (score < bestScore) { bestScore = score; best = el; }
    }
    return best;
}

// 垂直移动：先锁定「最近的上一行 / 下一行」，再在该行内取水平最近的元素。
// Up 时若最近一行是文本框（整行被文本框占满，方向键会被它"吞掉"），则跳过它到再上一行，
// 保证从「文本框正下方的按钮」向上能顺畅回到「文本框正上方的按钮」，而不会卡进文本框。
function __findVertical(dir, pool) {
    const cur = document.activeElement;
    const c = __center(cur);

    // 目标方向的所有候选（按垂直距离从小到大）
    const items = [];
    for (const el of pool) {
        if (el === cur) continue;
        const p = __center(el);
        const dy = p.y - c.y;
        if (dir === 'down' && dy <= 1) continue;   // 必须在正下方
        if (dir === 'up' && dy >= -1) continue;    // 必须在正上方
        items.push({ el, dist: Math.abs(dy), dx: Math.abs(p.x - c.x) });
    }
    if (!items.length) return null;

    // 最近的「行」
    let minDist = Math.min(...items.map(i => i.dist));
    let row = items.filter(i => i.dist <= minDist + __ROW_GAP);

    // Up：跳过纯文本框行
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

// ESC：关闭下拉菜单，并把焦点交还给触发它的按钮，避免焦点丢失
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

// 焦点移动到下拉菜单之外时（例如 Tab 出去），自动关闭菜单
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

// 方向键：移动焦点（文本控件除外）。下拉菜单打开且焦点在菜单内时，限制只在菜单选项里移动。
document.addEventListener('keydown', (e) => {
    const dirMap = { ArrowLeft: 'left', ArrowRight: 'right', ArrowUp: 'up', ArrowDown: 'down' };
    const dir = dirMap[e.key];
    if (!dir) return;

    const el = document.activeElement;
    if (!el || __isTextControl(el)) return; // 保留原生光标移动

    const cipherOpen = cipherMenu && cipherMenu.classList.contains('show');
    const langOpen = window.languageDropdown && window.languageDropdown.classList.contains('show');

    let scope = null;
    if (cipherOpen && cipherMenu.contains(el)) scope = cipherMenu;
    else if (langOpen && window.languageDropdown.contains(el)) scope = window.languageDropdown;

    const all = __getFocusablePool();
    const pool = scope ? all.filter(x => scope.contains(x)) : all;
    if (pool.indexOf(el) === -1) return;

    // 上/下 = 行间移动；左/右 = 行内移动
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
        // 添加loading状态
        passwordButtons.copy.classList.add('is-processing');
        
        // 轻微延迟让UI更新
        await new Promise(resolve => setTimeout(resolve, 10));
        
        await navigator.clipboard.writeText(password.value);
        
        // 移除loading状态
        passwordButtons.copy.classList.remove('is-processing');
        
        return true; // Indicate success
    } catch (err) {
        console.error('Failed to copy password: ', err);
        alert(window.getTranslation('alertCopyPasswordFailed'));
        
        // 出错时也移除loading状态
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
        // 不需要再这里添加is-processing类，pasteFromClipboard函数中已处理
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

// Clear 清除密码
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
    
    // 使用新的滚动函数
    scrollToTop();
});

// 程序化修改密码（Generate / Clear）：直接赋 value 不会触发 input 事件，
// 会导致“旧密文不作废、实时预览不刷新”。统一在这里补发一次 input。
function applyPasswordValue(value) {
    password.value = value;
    password.dispatchEvent(new Event('input', { bubbles: true }));
}

// Generate 生成随机密码
// 彩蛋：每次打开/刷新网页后，首次点击 Generate 生成的是这句固定密码；之后再点恢复随机。
const __passwordGeneratedOnce = { encrypt: false, decrypt: false };
passwordButtons.generate.addEventListener('click', () => {
    const modeKey = isEncryptMode ? 'encrypt' : 'decrypt';
    let generatedPassword;
    if (!__passwordGeneratedOnce[modeKey]) {
        generatedPassword = "It's a secret of my heart.";
        __passwordGeneratedOnce[modeKey] = true;
    } else {
        // 生成16位强随机密码，包含大小写字母、数字和特殊字符
        const length = 16;
        const charset = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789!@#$%^&*()_+[]{}|;:,.<>?';
        generatedPassword = '';
        const randomValues = new Uint32Array(length);
        window.crypto.getRandomValues(randomValues);
        for (let i = 0; i < length; i++) {
            generatedPassword += charset[randomValues[i] % charset.length];
        }
    }
    applyPasswordValue(generatedPassword);
    // 强制设置为密码类型（隐藏）
    password.type = 'password'; 
    
    if (isEncryptMode) {
        encryptState.password = password.value;
    } else {
        decryptState.password = password.value;
    }
    passwordButtons.generate.classList.add('is-success');
    
    // Update combined button state AFTER generating
    updatePasswordButtonState(); 
    // 更新可见性按钮状态
    updatePasswordVisibilityState(); 
    
    // 0.5秒后恢复到Generate状态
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

// --- 新增：移动设备输入框自动滚动，使光标居中 ---

function isMobileDevice() {
    // 主要基于触摸支持判断
    return ('ontouchstart' in window || navigator.maxTouchPoints > 0);
}

// 是否尊重系统“减弱动态效果”偏好（用于关闭平滑滚动）
function prefersReducedMotion() {
    return !!(window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches);
}



let scrollTimeoutId = null;

// Store the resize handler reference for removal
let currentViewportResizeHandler = null;
let elementWithActiveResizeListener = null;
let currentViewportCleanup = null;

// 超过这个字符数就不再“镜像测量光标高度”：
// 那是一次 O(n) 的文本复制 + 布局，长文本/横屏时会把主线程拖到卡顿。
const MOBILE_CARET_MEASURE_LIMIT = 60000;

// 把光标大致滚到文本框中间；instant=true 时不走平滑滚动（旋转/键盘弹出瞬间用）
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

    // 长文本：只处理“光标在末尾附近”的常见情况，其余场景不打扰用户
    if (value.length > MOBILE_CARET_MEASURE_LIMIT) {
        if (caret >= value.length - 200) {
            const maxTop = textarea.scrollHeight - boxHeight;
            if (Math.abs(maxTop - textarea.scrollTop) < 8) return;
            textarea.scrollTo({ top: maxTop, behavior });
        }
        return;
    }

    // 短文本：用离屏镜像测量光标前文本的高度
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
    // 差值太小就别滚：无意义的平滑滚动在 iOS 上看起来很“飘”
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

    // 焦点快速切换时，先拆掉上一套监听，避免多个 handler 同时改样式/抢滚动
    if (currentViewportCleanup) {
        currentViewportCleanup();
        currentViewportCleanup = null;
    }

    // 密码框同样要处理：它是单行 input，没有 expanded 概念，但会被键盘完全盖住
    const sectionElement = focusedElement.closest('.input-section')
        || focusedElement.closest('.output-section')
        || focusedElement.closest('.password-section');
    if (!sectionElement) return;

    const isMultiline = focusedElement.tagName === 'TEXTAREA';

    let lastWidth = vv.width;
    let lastHeight = vv.height;
    let hasApplied = false;
    let rafId = 0;
    let debounceId = 0;
    let caretId = 0;

    const resetSection = () => {
        sectionElement.style.maxHeight = '';
        sectionElement.style.overflowY = '';
    };

    const applyLayout = (instantScroll) => {
        if (document.activeElement !== focusedElement) return;
        // 多行文本框要展开态才调整；单行（密码）始终处理
        if (isMultiline && !focusedElement.classList.contains('expanded')) {
            resetSection();
            return;
        }

        const keyboardVisible = window.innerHeight > vv.height + 50;
        if (!keyboardVisible) {
            resetSection();
            return;
        }

        // 多行文本框：先把所在的 section 限制在键盘上方
        if (isMultiline) {
            const target = Math.max(160, Math.round(vv.height - 10));
            const current = parseFloat(sectionElement.style.maxHeight) || 0;
            if (Math.abs(current - target) > 4) {
                sectionElement.style.maxHeight = `${target}px`;
                sectionElement.style.overflowY = 'auto';
            }
        }

        // 视觉上放到“键盘上方剩余区域的垂直中间”。
        // 单行输入框直接居中；过高的文本框改为贴上沿，避免居中被夹住。
        const rect = focusedElement.getBoundingClientRect();
        const boxHeight = Math.min(rect.height, vv.height - 24);
        const idealTop = Math.max(8, (vv.height - boxHeight) / 2);
        const delta = rect.top - idealTop;
        if (Math.abs(delta) > 6) {
            // 瞬时对齐：平滑滚动会和键盘/旋转动画互相打架
            window.scrollBy({ top: delta, behavior: 'auto' });
        }

        hasApplied = true;

        if (!isMultiline) return;
        if (caretId) clearTimeout(caretId);
        caretId = setTimeout(() => {
            caretId = 0;
            ensureCursorVisibleInTextarea(focusedElement, { instant: instantScroll });
        }, instantScroll ? 0 : 80);
    };

    const onViewportResize = () => {
        // 宽度变化（阈值 24px）视为横竖屏切换：iOS 会连发很多次 resize，
        // 需要等布局稳定后再动，否则每次都会重排 + 重新滚动。
        const widthChanged = Math.abs(vv.width - lastWidth) > 24;
        // 高度只在小键盘真正弹出/收起（>40px）时响应。
        // 系统粘贴菜单、地址栏伸缩引起的几十像素抖动全部忽略——否则会来回跳。
        const heightChanged = Math.abs(vv.height - lastHeight) > 40;
        lastWidth = vv.width;
        lastHeight = vv.height;
        if (!widthChanged && !heightChanged && hasApplied) return;

        if (rafId) cancelAnimationFrame(rafId);
        if (debounceId) clearTimeout(debounceId);
        rafId = requestAnimationFrame(() => {
            rafId = 0;
            debounceId = setTimeout(() => {
                debounceId = 0;
                applyLayout(widthChanged);
            }, widthChanged ? 220 : 90);
        });
    };

    // iOS 旋转后 visualViewport 更新会滞后，orientationchange 后再补一次
    const onOrientationChange = () => {
        lastWidth = -1; // 强制按“宽度变化”处理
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

    // 首次进入：等键盘动画起势后再量一次
    setTimeout(() => applyLayout(false), 120);
}

// 为需要处理的文本输入框添加 focus 事件监听器
inputText.addEventListener('focus', handleMobileInputFocus);
outputText.addEventListener('focus', handleMobileInputFocus); // Output 也可能需要
// 密码框是单行，但同样会被键盘盖住，需要居中
password.addEventListener('focus', handleMobileInputFocus);

// --- 结束：移动设备输入框自动滚动 --- 

// Password visibility toggle button click handler
passwordCopyBtn.addEventListener('click', (e) => {
    // 阻止事件传播，避免意外交互
    e.preventDefault();
    e.stopPropagation();
    closeDropdowns(); // Close dropdowns when toggling visibility
    
    const isEmpty = password.value.trim() === '';
    if (isEmpty) return; // Do nothing if empty

    const isVisible = password.type === 'text';
    const cursorPosition = password.selectionStart;
    const scrollPosition = password.scrollLeft;
    
    // 记录当前焦点状态
    const hadFocus = document.activeElement === password;
    
    // 使用 requestAnimationFrame 来确保在下一帧执行
    requestAnimationFrame(() => {
        password.type = isVisible ? 'password' : 'text';
        // 在下一帧恢复光标位置和滚动位置
        requestAnimationFrame(() => {
            // 只有在之前就有焦点的情况下才恢复光标位置
            if (hadFocus) {
                password.setSelectionRange(cursorPosition, cursorPosition);
                password.scrollLeft = scrollPosition;
            } else if (document.activeElement === password) {
                // 如果之前没有焦点但现在获得了焦点，则移除焦点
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

// 防止密码表单提交
document.getElementById('passwordForm').addEventListener('submit', function(e) {
    e.preventDefault();
});

// Make cipherMenu globally accessible for language.js toggle/close functions
window.cipherMenu = cipherMenu;

// --- Helper Functions for Unicode Safe Base64 ---
// 旧的同步版本，保留为后备方案
function _unicodeToBase64_sync(str) {
    try {
        // 1. Encode string to UTF-8 bytes
        const encoder = new TextEncoder();
        const uint8Array = encoder.encode(str);
        // 2. Convert Uint8Array to a binary string (char codes match byte values)
        let binaryString = '';
        uint8Array.forEach(byte => {
            binaryString += String.fromCharCode(byte);
        });
        // 3. Encode binary string to Base64
        return btoa(binaryString);
    } catch (error) {
        console.error("Error encoding Unicode to Base64:", error);
        // Re-throw to allow caller-specific error handling (e.g., showing an alert)
        throw new Error('Failed to encode content to Base64.'); 
    }
}

// 旧的同步版本，保留为后备方案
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

// 使用Worker的异步版本 - 这是主要使用的函数
async function unicodeToBase64(str) {
    try {
        // 检查window.unicodeToBase64InWorker是否存在
        if (typeof window.unicodeToBase64InWorker === 'function') {
            return await window.unicodeToBase64InWorker(str);
        } else {
            console.warn("Worker版本的unicodeToBase64InWorker不可用，回退到同步版本");
            return _unicodeToBase64_sync(str);
        }
    } catch (error) {
        console.error("使用Worker进行Unicode转Base64失败:", error);
        console.warn("回退到同步版本");
        return _unicodeToBase64_sync(str);
    }
}

// 使用Worker的异步版本 - 这是主要使用的函数
async function base64ToUnicode(base64) {
    try {
        // 检查window.base64ToUnicodeInWorker是否存在
        if (typeof window.base64ToUnicodeInWorker === 'function') {
            return await window.base64ToUnicodeInWorker(base64);
        } else {
            console.warn("Worker版本的base64ToUnicodeInWorker不可用，回退到同步版本");
            return _base64ToUnicode_sync(base64);
        }
    } catch (error) {
        console.error("使用Worker进行Base64转Unicode失败:", error);
        console.warn("回退到同步版本");
        return _base64ToUnicode_sync(base64);
    }
}

// --- Function to Equalize Button Widths --- 
function equalizeRowButtonWidths(containerSelector) {
    const container = document.querySelector(containerSelector);
    if (!container) return;

    const buttons = container.querySelectorAll('.mode-btn-menu');
    if (!buttons || buttons.length === 0) return;

    let maxWidth = 0;
    // First pass: find the maximum width
    buttons.forEach(button => {
        // Temporarily remove min-width to measure natural width
        const originalMinWidth = button.style.minWidth;
        button.style.minWidth = '0';
        maxWidth = Math.max(maxWidth, button.scrollWidth);
        // Restore original min-width (or remove if it wasn't set)
        button.style.minWidth = originalMinWidth;
    });

    // Add a small buffer (e.g., 2px) for potential rounding/border issues
    // maxWidth += 2; 

    // Second pass: apply the maximum width as min-width
    buttons.forEach(button => {
        button.style.minWidth = `${maxWidth}px`;
    });
}

// Make the equalize function globally accessible for language.js
window.equalizeRowButtonWidths = equalizeRowButtonWidths;

// 添加更多事件监听，以确保文本输入时光标始终可见
inputText.addEventListener('input', () => {
    // 原有代码保持不变
    // Update the Paste/Copy button state whenever input changes
    updateInputButtonState(); 
    // Original logic for resetting other buttons (if any) can remain
    
    // --- REMOVED: 不再在输入时自动滚动 ---
    /* 
    if (inputText.classList.contains('expanded') && document.activeElement === inputText) {
        requestAnimationFrame(() => {
            ensureCursorVisibleInTextarea(inputText);
        });
    }
    */
});

outputText.addEventListener('input', () => {
    // --- REMOVED: 不再在输入时自动滚动 ---
    /*
    if (outputText.classList.contains('expanded') && document.activeElement === outputText) {
        requestAnimationFrame(() => {
            ensureCursorVisibleInTextarea(outputText);
        });
    }
    */
});

// 添加键盘选择事件监听，确保使用方向键改变光标位置时也能保持可见
inputText.addEventListener('keyup', (e) => {
    // 只监听可能改变光标位置的键：方向键、Home、End、PageUp、PageDown
    const cursorMovementKeys = ['ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight', 'Home', 'End', 'PageUp', 'PageDown'];
    // --- REMOVED: 不再在键盘移动光标时自动滚动 ---
    /*
    if (cursorMovementKeys.includes(e.key) && inputText.classList.contains('expanded')) {
        ensureCursorVisibleInTextarea(inputText);
    }
    */
});

outputText.addEventListener('keyup', (e) => {
    // 只监听可能改变光标位置的键：方向键、Home、End、PageUp、PageDown
    const cursorMovementKeys = ['ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight', 'Home', 'End', 'PageUp', 'PageDown'];
    // --- REMOVED: 不再在键盘移动光标时自动滚动 ---
    /*
    if (cursorMovementKeys.includes(e.key) && outputText.classList.contains('expanded')) {
        ensureCursorVisibleInTextarea(outputText);
    }
    */
});

// 点击文本框时也需要保持光标可见
inputText.addEventListener('click', () => {
    // --- REMOVED: 不再在点击时自动滚动 ---
    /*
    if (inputText.classList.contains('expanded')) {
        requestAnimationFrame(() => {
            ensureCursorVisibleInTextarea(inputText);
        });
    }
    */
});

outputText.addEventListener('click', () => {
    // --- REMOVED: 不再在点击时自动滚动 ---
    /*
    if (outputText.classList.contains('expanded')) {
        requestAnimationFrame(() => {
            ensureCursorVisibleInTextarea(outputText);
        });
    }
    */
});

// 添加到CSS部分或添加到<style>标签中
// 添加到文件开头附近合适的位置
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

/* 添加进度条动画效果 */
.progress-bar-container {
    opacity: 0;
    transition: opacity 0.3s ease;
}
.progress-bar-container.visible {
    opacity: 1;
}
</style>
`);

// 添加到现有的状态管理变量区域附近
// 新增共用输出缓存对象
const outputCache = {
    encrypt: {
        originalText: null,
        processedBlob: null,
        lastLength: 0,
        isBase64Binary: false  // 新增：标记是否为base64编码的二进制数据
    },
    decrypt: {
        originalText: null,
        processedBlob: null,
        lastLength: 0,
        isBase64Binary: false, // 新增：标记是否为base64编码的二进制数据
        customFilename: null   // 保存自定义文件名
    },
    // 获取当前模式的缓存
    getCurrentCache() {
        return isEncryptMode ? this.encrypt : this.decrypt;
    },
    // 获取原始文本
    getOriginalText() {
        const currentCache = this.getCurrentCache();
        return currentCache.originalText;
    },
    // 设置原始文本
    setOriginalText(text) {
        const currentCache = this.getCurrentCache();
            currentCache.originalText = text;
        currentCache.processedBlob = null; // 清除旧的处理结果
        currentCache.lastLength = text.length;
    },
    // 获取处理后的Blob
    getProcessedBlob() {
        const currentCache = this.getCurrentCache();
        return currentCache.processedBlob;
    },
    // 设置处理后的Blob
    setProcessedBlob(blob) {
        const currentCache = this.getCurrentCache();
        currentCache.processedBlob = blob;
    },
    // 清除当前模式的缓存
    clearCache() {
        const currentCache = this.getCurrentCache();
        currentCache.originalText = null;
        currentCache.processedBlob = null;
        currentCache.lastLength = 0;
    },
    // 获取自定义文件名
    getCustomFilename() {
        if (!isEncryptMode && this.decrypt.customFilename) {
            return this.decrypt.customFilename;
        }
        return null;
    },
    // 设置自定义文件名
    setCustomFilename(filename) {
        if (!isEncryptMode) {
            this.decrypt.customFilename = filename;
        }
    },
    // 设置缓存内容类型
    setIsBase64Binary(isBase64Binary) {
        this.encrypt.isBase64Binary = isBase64Binary;
        this.decrypt.isBase64Binary = isBase64Binary;
    },
    // 获取缓存内容类型
    getIsBase64Binary() {
        // 读取当前模式的标记（原先恒返回 encrypt 的标记，解密模式下会读错）
        return this.getCurrentCache().isBase64Binary;
    }
};


// 添加一个函数来获取特定选项组的当前选中值
function getSelectedOptionValue(optionType) {
    switch (optionType) {
        case 'algorithm':
            return currentEncrypt || 'AES-256-GCM';
        case 'iterations':
            return currentIterations || 'Iterations-100k';
        case 'base':
            return currentEncode || 'Base64';
        case 'dummyEmoji':
            return currentDummyEmoji || 'DummyEmoji-0%';
        case 'emojiVersion':
            return currentEmoji || 'Emoji-v13.1';
        default:
            console.warn(`Unsupported option type: ${optionType}`);
            return null;
    }
}

// 判断扩展名是否属于纯文本：加密时据此决定容器里的内容类型（文本 UTF-8 / 二进制原始字节）。
// 与解密端历史行为保持一致的判定口径：除这些扩展名外一律按二进制处理。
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

// 进度条上的三个控制按钮：统一用内联 SVG。
// iPhone 上 U+23F8/U+23F9（⏸/⏹）会被系统当 Emoji 渲染成彩色图标，只有 ▶ 是纯黑，
// 所以这里不再依赖字体，全部用 currentColor 的矢量图形。
const PROGRESS_CTRL_ICONS = {
    resume: '<svg viewBox="0 0 24 24" focusable="false" aria-hidden="true"><path d="M8 4.6v14.8L19.6 12z"/></svg>',
    pause: '<svg viewBox="0 0 24 24" focusable="false" aria-hidden="true"><rect x="6.4" y="4.8" width="4" height="14.4" rx="1.2"/><rect x="13.6" y="4.8" width="4" height="14.4" rx="1.2"/></svg>',
    stop: '<svg viewBox="0 0 24 24" focusable="false" aria-hidden="true"><rect x="5.6" y="5.6" width="12.8" height="12.8" rx="2.2"/></svg>'
};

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

// 用户主动停止（worker 或上传读取）统一用这个标记，调用方静默处理
function isStopError(error) {
    return String((error && error.message) || error || '').includes('__STOPPED__');
}

// 在适当位置添加大文件处理的函数
// 定义分段读取文件的函数
function readFileInChunks(file, chunkSize = 10 * 1024 * 1024) {
    return new Promise((resolve, reject) => {
        // 大文件处理开始

        const sizeMB = file.size / (1024 * 1024);
        // 注意：不再弹任何“文件过大”提示。加密模式下的输出体积改为在 Output 框里预测显示。
        
        // 获取文件扩展名
        const fileExtension = file.name.split('.').pop().toLowerCase();
        const isTextFile = isTextFileName(file.name);
        const reader = new FileReader();
        const result = {
            filename: file.name,
            file: file,
            data: '',
            sizeInMB: (file.size / (1024 * 1024)).toFixed(2),
            isPlainText: false // true 表示 data 已经是文本本身（不再需要 base64 解码）
        };
        
        // 解密模式下的大文本密文：不读成字符串，只取尾部用于识别盐值/参数，
        // 解密时再由 worker 边读边解码（否则 1.8GB 的密文根本装不进一个 JS 字符串）。
        const STREAM_TEXT_THRESHOLD = 8 * 1024 * 1024;
        if (!isEncryptMode && isTextFile && file.size > STREAM_TEXT_THRESHOLD) {
            // 公开头在文件最前面：只读开头一小段用于识别参数/密码标记
            const headBytes = Math.min(64 * 1024, file.size);
            const reader2 = new FileReader();
            reader2.onload = () => {
                result.data = null;
                result.isStreamedFile = true;
                result.file = file;
                result.headText = String(reader2.result || '');
                resolve(result);
            };
            reader2.onerror = () => reject(reader2.error || new Error('读取文件头部失败'));
            reader2.readAsText(file.slice(0, headBytes), 'utf-8');
            return;
        }

        // 对于较小的文件，不管是什么格式都使用DataURL直接处理以提高速度
        if (file.size <= chunkSize) {
            if (!isEncryptMode && isTextFile) {
                // 文本文件（如待解密的密文 .txt）直接按文本读取：
                // 走 base64 会多 33% 体积，还要再解码回字符串，大密文下等于白白多占一倍内存。
                reader.onload = (e) => {
                    result.data = e.target.result;
                    result.isPlainText = true;
                    resolve(result);
                };
                reader.onerror = () => reject(reader.error || new Error('读取文本文件失败'));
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
        } else if (file.size > chunkSize) {
            // 大型文件需要分段处理
            
            // 创建临时显示用的进度元素，移除底部文字描述
            let progressElement = document.createElement('div');
            progressElement.className = 'progress-bar-container file-upload-progress';
            progressElement.innerHTML = `
                <div class="progress-bar">
                    <div class="progress-bar-fill" style="width: 0%"></div>
                </div>
                <div class="progress-text">0%</div>
            `;
            progressElement.appendChild(createProgressControls({
                resume: window.getTranslation('progressResume'),
                pause: window.getTranslation('progressPause'),
                stop: window.getTranslation('progressStop')
            }));

            // 读取/编码失败时：进度条动画回退到 0% 再淡出移除（不要停在半路或绿色完成态）
            const rollbackUploadProgress = () => {
                const fill = progressElement.querySelector('.progress-bar-fill');
                const text = progressElement.querySelector('.progress-text');
                if (fill) fill.classList.remove('completed');
                if (text) text.classList.remove('completed');
                const start = parseFloat((fill && fill.style.width) || '0') || 0;
                if (start <= 0) {
                    progressElement.classList.remove('visible');
                    setTimeout(() => progressElement.remove(), 300);
                    return;
                }
                const t0 = Date.now();
                const DURATION = 500; // 归零动画统一 500ms
                const timer = setInterval(() => {
                    const k = Math.min(1, (Date.now() - t0) / DURATION);
                    const eased = 1 - Math.pow(1 - k, 2);
                    // 用 ceil：保证 0% 正好落在 500ms 终点，而不是被四舍五入提前
                    const v = Math.ceil(start * (1 - eased));
                    if (fill) fill.style.width = `${v}%`;
                    if (text) text.textContent = `${v}%`;
                    if (k >= 1) {
                        clearInterval(timer);
                        progressElement.classList.remove('visible');
                        setTimeout(() => progressElement.remove(), 300);
                    }
                }, 30);
            };
            
            // 插入进度条
            document.querySelector('.container').appendChild(progressElement);
            
            // 添加淡入效果，使用setTimeout确保DOM更新后再添加visible类
            setTimeout(() => {
                progressElement.classList.add('visible');
            }, 10);
            
            // Define progressFill and progressText here, so they are available for both paths
            let progressFill = progressElement.querySelector('.progress-bar-fill');
            let progressText = progressElement.querySelector('.progress-text');

            // 设置超大文件处理阈值 - 200MB (This will now only affect effectiveChunkSize, not the overall logic)
            const superLargeFileThreshold = 200 * 1024 * 1024;
            const isExtremelyLarge = file.size > superLargeFileThreshold;
            
            // 超大文件使用更小的块大小 (This remains useful for very large files)
            const effectiveChunkSize = isExtremelyLarge ? 5 * 1024 * 1024 : chunkSize;
            
            // REMOVE the special handling block for isExtremelyLarge files that created a reference.
            // All large files will now go through the chunked reading and worker-based Base64 encoding.
            
            // 常规大文件处理 (非超大文件) - Now applies to ALL files larger than initial chunkSize
            let offset = 0;
            let chunks = [];
            let totalChunks = Math.ceil(file.size / effectiveChunkSize);
            
            // 获取进度条元素引用 - No longer needed here as they are defined above
            // let progressFill = progressElement.querySelector('.progress-bar-fill');
            // let progressText = progressElement.querySelector('.progress-text');
            
            // 暂停 / 继续 / 停止：读取阶段由这三个标志控制（拼接阶段很短，不再单独中断）
            let uploadPaused = false;
            let uploadAborted = false;
            let uploadSettled = false;
            let resumeTimer = null;

            const settleOnce = (fn, value) => {
                if (uploadSettled) return;
                uploadSettled = true;
                fn(value);
            };

            function readNextChunk() {
                if (uploadAborted) return;
                if (uploadPaused) {
                    if (resumeTimer) clearTimeout(resumeTimer);
                    resumeTimer = setTimeout(readNextChunk, 120);
                    return;
                }
                const slice = file.slice(offset, offset + effectiveChunkSize);
                reader.readAsArrayBuffer(slice);
            }

            const uploadControlButtons = progressElement.querySelectorAll('.progress-ctrl-btn');
            const setUploadControlActive = (action) => {
                uploadControlButtons.forEach(b => b.classList.toggle('active', b.dataset.action === action));
            };
            uploadControlButtons.forEach(btn => {
                btn.addEventListener('click', () => {
                    const action = btn.dataset.action;
                    setUploadControlActive(action);
                    if (action === 'pause') {
                        uploadPaused = true;
                    } else if (action === 'resume') {
                        uploadPaused = false;
                        readNextChunk();
                    } else if (action === 'stop') {
                        uploadAborted = true;
                        uploadPaused = false;
                        if (resumeTimer) { clearTimeout(resumeTimer); resumeTimer = null; }
                        try { reader.abort(); } catch (err) { /* 忽略 */ }
                        rollbackUploadProgress();
                        settleOnce(reject, new Error('__STOPPED__'));
                    }
                });
            });

            reader.onload = function(e) {
                if (uploadAborted) return;
                // 转换为Uint8Array并存储在chunks数组中
                let chunk = new Uint8Array(e.target.result);
                chunks.push(chunk);
                
                // 更新进度条 - 为读取过程分配50%的进度
                // 暂停时即使有一块正在读取，也不要把进度条往前推（视觉上应当立刻停住）
                if (!uploadPaused) {
                    let percentComplete = Math.min(50, Math.floor((chunks.length / totalChunks) * 50));
                    progressFill.style.width = `${percentComplete}%`;
                    progressText.textContent = `${percentComplete}%`;
                }
                
                // 检查是否完成
                offset += effectiveChunkSize;
                if (offset < file.size) {
                    // 继续读取下一块
                    readNextChunk();
                } else {
                    // 解密模式的文本密文：用流式 TextDecoder 拼成字符串（加密模式一律走字节，见下）
                    if (!isEncryptMode && isTextFile) {
                        try {
                            const decoder = new TextDecoder('utf-8');
                            const parts = [];
                            for (let i = 0; i < chunks.length; i++) {
                                parts.push(decoder.decode(chunks[i], { stream: true }));
                                progressFill.style.width = `${Math.min(100, Math.round(((i + 1) / chunks.length) * 100))}%`;
                                progressText.textContent = `${Math.min(100, Math.round(((i + 1) / chunks.length) * 100))}%`;
                            }
                            parts.push(decoder.decode());
                            result.data = parts.join('');
                            result.isPlainText = true;
                            chunks = null;
                            setTimeout(() => { progressElement.classList.remove('visible'); setTimeout(() => progressElement.remove(), 300); }, 200);
                            settleOnce(resolve, result);
                        } catch (err) {
                            console.error('文本文件解码失败:', err);
                            rollbackUploadProgress();
                            reject(err);
                        }
                        return;
                    }

                    // 所有块已读取：直接拼成一个 Uint8Array（二进制原始字节，不再走 base64）
                    setTimeout(() => {
                        try {
                            const total = chunks.reduce((sum, c) => sum + c.length, 0);
                            const bytes = new Uint8Array(total);
                            let off = 0;
                            for (const c of chunks) { bytes.set(c, off); off += c.length; }
                            result.data = null;
                            result.bytes = bytes;
                            result.isText = isTextFile;
                            chunks = null;

                            progressFill.style.width = '100%';
                            progressText.textContent = '100%';
                            progressFill.classList.add('completed');
                            progressText.classList.add('completed');

                            setTimeout(() => {
                                progressElement.classList.remove('visible');
                                setTimeout(() => progressElement.remove(), 300);
                            }, 500);

                            settleOnce(resolve, result);
                        } catch (error) {
                            console.error('Error assembling file bytes:', error);
                            rollbackUploadProgress();
                            settleOnce(reject, error);
                        }
                    }, 10); 
                }
            };
            
            reader.onerror = function(error) {
                if (uploadAborted) return; // 用户主动停止：reader.abort() 也会走到这里
                console.error('Error reading file chunk:', error);
                rollbackUploadProgress();
                settleOnce(reject, error);
            };
            
            // 开始读取第一块
            readNextChunk();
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
        // 检查window.base64ToBinaryInWorker是否存在
        if (typeof window.base64ToBinaryInWorker === 'function') {
            return await window.base64ToBinaryInWorker(base64);
        } else {
            console.warn("Worker版本的base64ToBinaryInWorker不可用，回退到同步版本");
            return _base64ToBinary_sync(base64);
        }
    } catch (error) {
        console.error("使用Worker进行Base64转二进制失败:", error);
        console.warn("回退到同步版本");
        return _base64ToBinary_sync(base64);
    }
}

// 添加函数：设置UI选项
function setDecryptionOptions(options) {
  if (!options) return false;
  
  const {
    selectedAlgorithm,
    selectedIterations,
    selectedBase,
    selectedDummyEmoji,
    selectedEmojiVersion
  } = options;
  
  // 更新当前选项值
  currentEncrypt = selectedAlgorithm;
  currentIterations = selectedIterations;
  currentEncode = selectedBase;
  currentDummyEmoji = selectedDummyEmoji;
  currentEmoji = selectedEmojiVersion;
  
  // 更新UI选项
  setActiveOption(optionAlgorithmContainer, selectedAlgorithm);
  setActiveOption(optionIterationsContainer, selectedIterations);
  setActiveOption(optionBaseContainer, selectedBase);
  setActiveOption(optionDummyEmojiContainer, selectedDummyEmoji);
  setActiveOption(optionEmojiContainer, selectedEmojiVersion);
  
  // 检查是否切换到Custom模式
  if (selectedAlgorithm === 'AES-256-GCM' && 
      selectedIterations === 'Iterations-100k' && 
      selectedBase === 'Base64' && 
      selectedEmojiVersion === 'Emoji-v13.1' &&
      selectedDummyEmoji === 'DummyEmoji-0%') {
    switchCipherMode('default');
  } else {
    switchCipherMode('custom');
  }
  
  // 更新小标题显示
  updateSubtitle();
  return true;
}

// ---- showToast：轻量浮动提示 ----
// 注意：本函数原先在多处被调用（参数提取失败提示等）但从未定义，
// 导致错误处理路径自身抛出 ReferenceError 并中断整个操作（按钮卡在禁用态）。
// 此实现为自包含的临时提示，3 秒后自动消失。
function showToast(message, type = 'info') {
    try {
        let container = document.getElementById('darkEmojiToastContainer');
        if (!container) {
            container = document.createElement('div');
            container.id = 'darkEmojiToastContainer';
            container.style.cssText = 'position:fixed;top:20px;left:50%;transform:translateX(-50%);z-index:99999;display:flex;flex-direction:column;gap:8px;pointer-events:none;';
            document.body.appendChild(container);
        }
        const toast = document.createElement('div');
        const colors = { error: '#e74c3c', warning: '#e67e22', info: '#4a7dbd' };
        toast.textContent = message;
        toast.style.cssText = 'padding:10px 18px;border-radius:8px;color:#fff;font-size:14px;line-height:1.4;max-width:80vw;box-shadow:0 4px 12px rgba(0,0,0,0.3);background:' + (colors[type] || colors.info) + ';opacity:0;transition:opacity 0.2s;';
        container.appendChild(toast);
        requestAnimationFrame(() => { toast.style.opacity = '1'; });
        setTimeout(() => {
            toast.style.opacity = '0';
            setTimeout(() => toast.remove(), 250);
        }, 3000);
    } catch (e) {
        console.error('showToast failed:', e);
    }
}
window.showToast = showToast;

// 预热：worker 启动、当前词表、公开头字母表都提前加载。
// 不做的话，“刚打开页面第一次输入”的实时预览要等 1~2 秒（清过缓存时最明显）。
function warmUpCryptoForPreview() {
    try {
        if (typeof initializePersistentWorker === 'function') initializePersistentWorker().catch(() => {});
        const version = (typeof getSelectedOptionValue === 'function' ? getSelectedOptionValue('emojiVersion') : '') || 'Emoji-v13.1';
        if (typeof loadEmojiLibrary === 'function') loadEmojiLibrary(version).catch(() => {});
        if (typeof getEnvelopeHeaderAlphabet === 'function') getEnvelopeHeaderAlphabet().catch(() => {});
    } catch (e) {
        // 预热失败不影响主流程
    }
}

if (document.readyState === 'complete') {
    setTimeout(warmUpCryptoForPreview, 700);
} else {
    window.addEventListener('load', () => setTimeout(warmUpCryptoForPreview, 700), { once: true });
}