// ======== Base64/二进制/Unicode转换系统接口 ========
// 这些函数是浏览器端的接口，实际工作在Worker中执行

/**
 * 基础接口：在Worker中将Base64转换为二进制字符串
 * @param {string} base64String 要解码的Base64字符串
 * @param {function} [onProgress] 可选的进度回调
 * @returns {Promise<string>} 解码后的二进制字符串
 */
async function base64ToBinaryInWorker(base64String, onProgress = () => {}) {
  try {
    return await callWorker('base64ToBinaryTask', {
      base64String: base64String
    }, onProgress);
  } catch (error) {
    console.error("Worker Base64转二进制失败:", error);
    throw error;
  }
}

/**
 * 高级接口：在Worker中将二进制字符串转换为Base64
 * 适用于二进制数据，直接处理而不进行UTF-8编码
 * @param {string} binaryString 要编码的二进制字符串
 * @param {function} [onProgress] 可选的进度回调
 * @returns {Promise<string>} 编码后的Base64字符串
 */
async function binaryToBase64InWorker(binaryString, onProgress = () => {}) {
  try {
    // 确保Worker已初始化
    if (!persistentWorker) {
      await initializePersistentWorker();
    }
    
    // 使用持久化Worker处理任务
    return await callPersistentWorker({
      task: 'binaryToBase64Task',
      binaryString: binaryString
    }, [/* 无transferables */]);
    } catch (error) {
    console.error("Worker二进制转Base64失败:", error);
    throw error;
  }
}

const optionAlgorithmSelectionMap = {
  'AES-256-GCM': 'AES-256-GCM',
  'ChaCha20-Poly1305': 'ChaCha20-Poly1305'
};

const optionIterationsCountMap = {
  'Iterations-100k': 100000,
  'Iterations-500k': 500000,
  'Iterations-1M': 1000000,
  'Iterations-5M': 5000000,
  'Iterations-10M': 10000000,
  'Iterations-50M': 50000000
};

const optionBaseValueMap = {
  'Base64': 64,
  'Base128': 128,
  'Base256': 256,
  'Base512': 512,
  'Base1024': 1024,
  'Base2048': 2048,
  'Base4096': 4096,
  'Base8192': 8192
};

  

// ======== 加密信封 v3 ========
// 密文 = [公开头 24 个字形][正文 BaseN 字形（公开成本字母表：该版本字节数最少的 baseN 个字形）]
// 公开头固定 30 字节（240 bit，正好 24 个 Base1024 字形），用「Emoji v4.0 词表前 1024 个」编码：
//   [0..1] 0xDE 0x04 魔数/版本   [2] flags（bit0 = 使用了密码，其余位必须为 0）
//   [3..18] 16 字节随机盐        [19] 算法档 [20] 迭代档 [21] 基数档 [22] 词表版本档
//   [23] KDF 档（0=PBKDF2，1=Argon2id 64MiB/t3/p1）
//   [24..29] 正文字节数（IV+密文，uint48 LE）
// 头部本身不保密，但会被并入 KDF 盐：篡改任一字段 → 派生密钥不同 → AEAD 校验失败。
// 不做旧格式兼容（用户明确要求）：版本不是 0x04、flags 高位非 0、KDF 档未知，一律拒绝。
const ENVELOPE_MAGIC_HI = 0xDE;
const ENVELOPE_VERSION = 0x04;
const ENVELOPE_HEADER_BYTES = 30;
const ENVELOPE_HEADER_BASE = 1024;
const ENVELOPE_HEADER_BITS_PER_CHAR = 10;
const ENVELOPE_HEADER_CHARS = Math.ceil((ENVELOPE_HEADER_BYTES * 8) / ENVELOPE_HEADER_BITS_PER_CHAR); // 24
// 公开头字母表已冻结为独立文件（build_emoji.py 首次从 v4.0 前 1024 个生成，之后不再变化）
const ENVELOPE_HEADER_ALPHABET_KEY = 'header-alphabet';
const NO_PASSWORD_SECRET = 'DarkEmoji|envelope-v4|no-password';

const ENVELOPE_ALGORITHM_KEYS = Object.keys(optionAlgorithmSelectionMap);
const ENVELOPE_ITERATION_KEYS = Object.keys(optionIterationsCountMap);
const ENVELOPE_BASE_KEYS = Object.keys(optionBaseValueMap);
// KDF 档位：索引写进公开头。0 = PBKDF2；1..6 = Argon2id 各内存档（统一 t=3、p=1）
const ENVELOPE_KDF_KEYS = [
  'PBKDF2',
  'Argon2id-32', 'Argon2id-64', 'Argon2id-128',
  'Argon2id-256', 'Argon2id-512', 'Argon2id-1024'
];
const KDF_PARAMS = {
  'Argon2id-32':   { memKiB: 32768,   timeCost: 3, parallelism: 1 },
  'Argon2id-64':   { memKiB: 65536,   timeCost: 3, parallelism: 1 },
  'Argon2id-128':  { memKiB: 131072,  timeCost: 3, parallelism: 1 },
  'Argon2id-256':  { memKiB: 262144,  timeCost: 3, parallelism: 1 },
  'Argon2id-512':  { memKiB: 524288,  timeCost: 3, parallelism: 1 },
  'Argon2id-1024': { memKiB: 1048576, timeCost: 3, parallelism: 1 }
};

const ENVELOPE_VERSION_KEYS = [
  'Emoji-v4.0', 'Emoji-v5.0', 'Emoji-v11.0', 'Emoji-v12.0', 'Emoji-v12.1',
  'Emoji-v13.0', 'Emoji-v13.1', 'Emoji-v14.0', 'Emoji-v15.0', 'Emoji-v15.1',
  'Emoji-v16.0', 'Emoji-v17.0', 'Emoji-v18.0'
];

// ======== file:// 协议兼容层 ========
// 当站点通过 file:// 直接打开（例如双击 index.html）时，浏览器因 origin 为 'null'
// 会拦截 fetch()/XMLHttpRequest/new Worker('./xx.js')，但 <script src> 标签不受影响。
// 因此提供等价加载通道（http/https 下仍走原有 fetch 路径，行为不变）：
//   - Emoji 词表：assets/emoji/*.js 镜像文件，由 emoji-generate-tool/build_emoji.py 生成
//   - Worker 源码：src/js/worker-sources.js（同一生成器产出），经 Blob URL 创建 Worker

// 主线程已加载的 emoji 词表缓存（避免重复 fetch/解析）
const emojiLibraryCache = {};
// 进行中的 <script> 标签加载，避免同一文件重复加载
const __darkEmojiScriptPromises = {};

function isFileProtocol() {
  return typeof location !== 'undefined' && location.protocol === 'file:';
}

/**
 * 通过 <script> 标签加载 JS 文件（file:// 协议下唯一可靠的文件加载通道），带去重
 * @param {string} url JS 文件相对路径
 * @returns {Promise<void>}
 */
function loadScriptFileOnce(url) {
  if (__darkEmojiScriptPromises[url]) return __darkEmojiScriptPromises[url];
  const promise = new Promise((resolve, reject) => {
    const script = document.createElement('script');
    script.src = url;
    script.onload = () => {
      script.remove();
      resolve();
    };
    script.onerror = () => {
      script.remove();
      delete __darkEmojiScriptPromises[url]; // 失败后允许重试
      reject(new Error('Failed to load script file: ' + url));
    };
    document.head.appendChild(script);
  });
  __darkEmojiScriptPromises[url] = promise;
  return promise;
}

/**
 * file:// 协议下加载 emoji 词表：通过 <script> 标签加载 .js 镜像文件并读取注册到 window 的数据
 * @param {string} versionKey 例如 'Emoji-v13.1'
 * @param {string} jsonFilePath 例如 './assets/emoji/Emoji-v13.1.json'
 * @returns {Promise<Array>} emoji 词表数组
 */
async function loadEmojiLibraryViaScriptTag(versionKey, jsonFilePath) {
  const jsFilePath = jsonFilePath.replace(/\.json$/, '.js');
  if (!window.__darkEmojiLibraries || !window.__darkEmojiLibraries[versionKey]) {
    await loadScriptFileOnce(jsFilePath);
  }
  const lib = window.__darkEmojiLibraries && window.__darkEmojiLibraries[versionKey];
  if (!Array.isArray(lib)) {
    throw new Error(
      `Emoji library for ${versionKey} not available via <script> loading (${jsFilePath}). ` +
      `Missing generated mirror file? Run emoji-generate-tool/build_emoji.py`
    );
  }
  return lib;
}

/**
 * 兼容两种协议的 Worker 创建：
 * - http/https：直接 new Worker(workerPath)（原有行为）
 * - file://：先通过 <script> 标签加载 worker 源码字符串，再用 Blob URL 创建 Worker
 * @param {string} workerPath Worker 路径，例如 './src/js/emojiWorker.js'
 * @param {string} sourceKey window.__darkEmojiWorkerSources 中的键，例如 'emojiWorker'
 * @param {string[]} [prefixSourceKeys] 需要内联到 worker 源码之前的库键（file:// 下
 *   blob worker 无法 importScripts 相对路径，只能把库源码拼进同一个 Blob）
 * @returns {Promise<Worker>}
 */
async function createWorkerCompat(workerPath, sourceKey, prefixSourceKeys) {
  if (!isFileProtocol() || typeof Worker === 'undefined') {
    return new Worker(workerPath);
  }
  if (!window.__darkEmojiWorkerSources || !window.__darkEmojiWorkerSources[sourceKey]) {
    await loadScriptFileOnce('./src/js/worker-sources.js');
  }
  const source = window.__darkEmojiWorkerSources && window.__darkEmojiWorkerSources[sourceKey];
  if (!source) {
    throw new Error(
      `Worker source "${sourceKey}" not found. Missing src/js/worker-sources.js? ` +
      `Run emoji-generate-tool/build_emoji.py`
    );
  }
  let blobParts = '';
  if (Array.isArray(prefixSourceKeys)) {
    for (const key of prefixSourceKeys) {
      const libSource = window.__darkEmojiWorkerSources && window.__darkEmojiWorkerSources[key];
      if (!libSource) {
        throw new Error(
          `Worker prefix source "${key}" not found. ` +
          `Run emoji-generate-tool/build_emoji.py`
        );
      }
      blobParts += libSource + '\n;\n';
    }
  }
  blobParts += source;
  // 注意：不立即 revokeObjectURL，Blob 在页面生命周期内保留，避免个别浏览器
  // 在 Worker 完成脚本拉取前 URL 失效。
  const blobUrl = URL.createObjectURL(new Blob([blobParts], { type: 'text/javascript' }));
  return new Worker(blobUrl);
}

// Persistent worker instance
let persistentWorker = null;
let workerReady = false;
let pendingRequests = [];
let persistentWorkerInitPromise = null; // 防止并发重复初始化
// 当前 worker 实例已注册的词表版本键（worker 重建/报错后清空）
const __registeredWorkerLibraries = new Set();

// 不再自动初始化Worker，只在需要时才初始化
// 这样可以避免不必要的资源占用

/**
 * Initialize persistent Web Worker for emoji operations
 * file:// 协议下 Worker 源码需经 <script> 标签异步加载，因此本函数返回 Promise，
 * 所有调用点需 await。带并发保护：初始化进行中时复用同一 Promise。
 * @returns {Promise<Worker|null>} The initialized worker instance
 */
function initializePersistentWorker() {
  if (persistentWorker) {
    return Promise.resolve(persistentWorker);
  }
  if (!persistentWorkerInitPromise) {
    persistentWorkerInitPromise = doInitializePersistentWorker().finally(() => {
      // 失败后允许重试；成功后 persistentWorker 已置位，后续调用走早退分支
      if (!persistentWorker) persistentWorkerInitPromise = null;
    });
  }
  return persistentWorkerInitPromise;
}

async function doInitializePersistentWorker() {
  try {
    persistentWorker = await createWorkerCompat('./src/js/emojiWorker.js', 'emojiWorker', ['chacha20poly1305Lib', 'argon2Lib']);
    
    // Set up message handling
    persistentWorker.onmessage = function(e) {
      const data = e.data;
      
      // 流式密文分片：边收边存，避免一次性接收巨型对象
      if (data.type === 'cipherChunk') {
        __pendingCipherChunks.push(data.data);
        return;
      }

      // Handle progress updates
      if (data.type === 'progress') {
        // Forward progress events to main thread
        if (window.updateProgress) {
          window.updateProgress(data.task, data.progress, data.subtask, data.compressionInfo);
        }
        return;
      }
      
      // Handle completed task results
      if (data.type === 'result') {
        // Find and resolve the pending request for this task
        const index = pendingRequests.findIndex(req => req.task === data.task);
        if (index !== -1) {
          const request = pendingRequests[index];
          pendingRequests.splice(index, 1);
          
          if (data.success) {
            if (data.result && data.result.isChunked) {
              // 流式模式的分片是逐条消息过来的；非流式模式则随结果一起返回，两者需要合并
              const fromMessages = __pendingCipherChunks.splice(0);
              const fromResult = data.result.chunks || [];
              request.resolve({ ...data.result, chunks: fromResult.concat(fromMessages) });
            } else {
              __pendingCipherChunks.length = 0;
              request.resolve(data.result);
            }
          } else {
            request.reject(new Error(data.error || 'Unknown worker error'));
          }
        }
        return;
      }
      
      // Handle worker errors
      if (!data.success) {
        console.error('Worker error:', data.error);
        // Reject all pending requests when a critical error occurs
        pendingRequests.forEach(req => {
          req.reject(new Error(data.error || 'Worker failed'));
        });
        pendingRequests = [];
      }
    };
    
    // Handle worker errors
    persistentWorker.onerror = function(error) {
      console.error('Worker error:', error);
      workerReady = false;
      
      // Reject all pending requests
      pendingRequests.forEach(req => {
        req.reject(new Error('Worker error: ' + error.message));
      });
      pendingRequests = [];
      
      // Clean up and try to restart
      persistentWorker = null;
      __registeredWorkerLibraries.clear();
    };
    
    workerReady = true;
    return persistentWorker;
  } catch (error) {
    console.error('Failed to initialize persistent worker:', error);
    workerReady = false;
    return null;
  }
}

/**
 * Preload emoji library in the worker to avoid repeated transfers
 * @param {string[]} emojiLibrary The emoji library to preload
 * @param {string} libraryKey A unique key to identify this library
 * @returns {Promise<Object>} Result of the preload operation
 */


/**
 * Send task to the persistent worker and get response
 * @param {Object} taskData Data to send to the worker
 * @param {Array} transferables Transferable objects to pass to the worker
 * @returns {Promise<any>} Response from the worker
 */
let __pendingCipherChunks = [];

async function callPersistentWorker(taskData, transferables = []) {
  __pendingCipherChunks = [];
  // Initialize worker if needed
  if (!persistentWorker) {
    await initializePersistentWorker();
  }
  
  if (!persistentWorker || !workerReady) {
    throw new Error('Worker not available');
  }
  
  // Create a promise for this task
  return new Promise((resolve, reject) => {
    // Store this request
    pendingRequests.push({
      task: taskData.task,
      resolve,
      reject
    });
    
    // Send the task to the worker
    persistentWorker.postMessage(taskData, transferables);
  });
}

// 密码学安全的随机整数，取值 [0, maxExclusive)
function secureRandomInt(maxExclusive) {
  const n = maxExclusive >>> 0;
  if (!n) return 0;
  const c = getCryptoProvider();
  if (!c) {
    // 极端环境（无 WebCrypto）下退化，避免抛错；现代浏览器不会走到这里
    return Math.floor(Math.random() * n);
  }
  // 拒绝采样，消除 % 取模偏差
  const limit = Math.floor(0x100000000 / n) * n;
  const buf = new Uint32Array(1);
  let v;
  do { c.getRandomValues(buf); v = buf[0]; } while (v >= limit);
  return v % n;
}

function getCryptoProvider() {
  if (typeof crypto !== 'undefined' && crypto && crypto.getRandomValues) return crypto;
  if (typeof globalThis !== 'undefined' && globalThis.crypto && globalThis.crypto.getRandomValues) return globalThis.crypto;
  return null;
}

// 密码学安全的随机字节（信封盐值 = 16 字节 CSPRNG 随机数）
function secureRandomBytes(length) {
  const out = new Uint8Array(length);
  const c = getCryptoProvider();
  if (c) {
    c.getRandomValues(out);
  } else {
    for (let i = 0; i < length; i++) out[i] = (Math.random() * 256) | 0;
  }
  return out;
}

// ---- 公开头编解码 ----
// 头部必须在“还不知道密钥/词表版本”的时候就能读出来，所以用一套固定的公开字母表：
// assets/emoji/header-alphabet.json（1024 个冻结字形，由 build_emoji.py 首次从 v4.0 前 1024 个生成，
// 此后词表再怎么增删改版，都不会影响信封头），Base1024（10 bit/字形）→ 30 字节固定编码成 24 个字形。
let __envelopeHeaderAlphabetPromise = null;
function getEnvelopeHeaderAlphabet() {
  if (!__envelopeHeaderAlphabetPromise) {
    __envelopeHeaderAlphabetPromise = loadEmojiLibrary(ENVELOPE_HEADER_ALPHABET_KEY).then((lib) => {
      if (!lib || lib.length !== ENVELOPE_HEADER_BASE) {
        throw new Error(`公开头字母表需要恰好 ${ENVELOPE_HEADER_BASE} 个 Emoji，header-alphabet.json 只有 ${lib ? lib.length : 0} 个`);
      }
      return lib.slice();
    }).catch((err) => {
      __envelopeHeaderAlphabetPromise = null; // 允许重试
      throw err;
    });
  }
  return __envelopeHeaderAlphabetPromise;
}

// ---- 公开头字节布局 ----
// 29 字节 = [0..15] 16 字节随机盐（原样，保证开头字形完全随机）
//          + [16..28] 13 字节字段，用「由盐派生的公开掩码流」异或后再编码。
// 掩码不保密（盐也在头部），但能把「魔数 0xDE02、全 0 的档位、长度字段高位」这些
// 固定 0 字节变成随机值，避免 Base1024 编码后在最前面挤出一串相同字形
// （v4 前 1024 个里 index 0 = #️⃣，之前每次开头都拖一截 #️⃣ 就是这个原因）。
function envelopeFieldStreamByte(salt, i) {
  let h = (0x811C9DC5 ^ Math.imul(i + 1, 0x9E3779B1)) >>> 0;
  for (let k = 0; k < 16; k++) {
    h ^= salt[k];
    h = Math.imul(h, 0x01000193) >>> 0;
    h ^= h >>> 13;
  }
  return h & 0xFF;
}

const ENVELOPE_FIELD_BYTES = 14; // magic2 + flags + algo/iter/base/ver + kdf + len6

function buildEnvelopeHeaderBytes(header) {
  if (!(header.salt instanceof Uint8Array) || header.salt.length !== 16) {
    throw new Error('信封盐值必须是 16 字节');
  }
  const bytes = new Uint8Array(ENVELOPE_HEADER_BYTES);
  bytes.set(header.salt, 0);

  const fields = new Uint8Array(ENVELOPE_FIELD_BYTES);
  fields[0] = ENVELOPE_MAGIC_HI;
  fields[1] = ENVELOPE_VERSION;
  fields[2] = header.hasPassword ? 1 : 0;   // 只有 bit0，其余位必须为 0
  fields[3] = header.algorithmIndex;
  fields[4] = header.iterationIndex;
  fields[5] = header.baseIndex;
  fields[6] = header.versionIndex;
  fields[7] = header.kdfIndex;
  let len = header.bodyLength;
  for (let i = 0; i < 6; i++) {
    fields[8 + i] = len % 256;
    len = Math.floor(len / 256);
  }

  for (let i = 0; i < ENVELOPE_FIELD_BYTES; i++) {
    bytes[16 + i] = fields[i] ^ envelopeFieldStreamByte(header.salt, i);
  }
  return bytes;
}

function encodeEnvelopeHeader(headerBytes, alphabet) {
  const mask = ENVELOPE_HEADER_BASE - 1;
  let out = '';
  let acc = 0;
  let accBits = 0;
  for (let i = 0; i < headerBytes.length; i++) {
    acc = (acc << 8) | headerBytes[i];
    accBits += 8;
    while (accBits >= ENVELOPE_HEADER_BITS_PER_CHAR) {
      accBits -= ENVELOPE_HEADER_BITS_PER_CHAR;
      out += alphabet[(acc >> accBits) & mask];
    }
    acc &= (1 << accBits) - 1;
  }
  if (accBits > 0) {
    out += alphabet[(acc << (ENVELOPE_HEADER_BITS_PER_CHAR - accBits)) & mask];
  }
  return out;
}

// 解析密文开头的公开头；不是合法信封时返回 null
function decodeEnvelopeHeader(cipherText, alphabet) {
  if (!cipherText) return null;
  const reverse = new Map();
  for (let i = 0; i < alphabet.length; i++) reverse.set(alphabet[i], i);

  const segmenter = new Intl.Segmenter(undefined, { granularity: 'grapheme' });
  const glyphs = [];
  for (const seg of segmenter.segment(cipherText)) {
    if (glyphs.length >= ENVELOPE_HEADER_CHARS) break;
    glyphs.push(seg.segment);
  }
  if (glyphs.length < ENVELOPE_HEADER_CHARS) return null;

  const raw = new Uint8Array(Math.ceil((ENVELOPE_HEADER_CHARS * ENVELOPE_HEADER_BITS_PER_CHAR) / 8));
  let acc = 0;
  let accBits = 0;
  let byteIndex = 0;
  for (const g of glyphs) {
    const v = reverse.get(g);
    if (v === undefined) return null;
    acc = (acc << ENVELOPE_HEADER_BITS_PER_CHAR) | v;
    accBits += ENVELOPE_HEADER_BITS_PER_CHAR;
    while (accBits >= 8) {
      accBits -= 8;
      raw[byteIndex++] = (acc >> accBits) & 0xFF;
    }
    acc &= (1 << accBits) - 1;
  }

  // [0..15] 明文盐，[16..28] 用盐派生的掩码流还原字段
  const salt = raw.slice(0, 16);
  const fields = new Uint8Array(ENVELOPE_FIELD_BYTES);
  for (let i = 0; i < ENVELOPE_FIELD_BYTES; i++) {
    fields[i] = raw[16 + i] ^ envelopeFieldStreamByte(salt, i);
  }
  if (fields[0] !== ENVELOPE_MAGIC_HI || fields[1] !== ENVELOPE_VERSION) return null;

  if ((fields[2] & 0xFE) !== 0) return null;   // flags 只允许 bit0
  const hasPassword = (fields[2] & 1) === 1;
  const algorithmIndex = fields[3];
  const iterationIndex = fields[4];
  const baseIndex = fields[5];
  const versionIndex = fields[6];
  const kdfIndex = fields[7];
  if (algorithmIndex >= ENVELOPE_ALGORITHM_KEYS.length) return null;
  if (iterationIndex >= ENVELOPE_ITERATION_KEYS.length) return null;
  if (baseIndex >= ENVELOPE_BASE_KEYS.length) return null;
  if (versionIndex >= ENVELOPE_VERSION_KEYS.length) return null;
  if (kdfIndex >= ENVELOPE_KDF_KEYS.length) return null;

  let bodyLength = 0;
  for (let i = 5; i >= 0; i--) bodyLength = bodyLength * 256 + fields[8 + i];

  const algorithmKey = ENVELOPE_ALGORITHM_KEYS[algorithmIndex];
  const iterationKey = ENVELOPE_ITERATION_KEYS[iterationIndex];
  const baseKey = ENVELOPE_BASE_KEYS[baseIndex];
  const versionKey = ENVELOPE_VERSION_KEYS[versionIndex];

  return {
    hasPassword,
    salt,
    algorithmIndex, iterationIndex, baseIndex, versionIndex, kdfIndex,
    kdfKey: ENVELOPE_KDF_KEYS[kdfIndex],
    algorithmKey, iterationKey, baseKey, versionKey,
    algorithm: optionAlgorithmSelectionMap[algorithmKey],
    iterations: optionIterationsCountMap[iterationKey],
    baseN: optionBaseValueMap[baseKey],
    bodyLength
  };
}

// Helper function to fetch and parse the emoji JSON library
// Handles both browser (fetch) and Node.js (fs) environments
async function loadEmojiLibrary(versionKey) {
  const versionMap = {
    'Emoji-v4.0': 'Emoji-v4.0.json',
    'Emoji-v5.0': 'Emoji-v5.0.json',
    'Emoji-v11.0': 'Emoji-v11.0.json',
    'Emoji-v12.0': 'Emoji-v12.0.json',
    'Emoji-v12.1': 'Emoji-v12.1.json',
    'Emoji-v13.0': 'Emoji-v13.0.json',
    'Emoji-v13.1': 'Emoji-v13.1.json',
    'Emoji-v14.0': 'Emoji-v14.0.json',
    'Emoji-v15.0': 'Emoji-v15.0.json',
    'Emoji-v15.1': 'Emoji-v15.1.json',
    'Emoji-v16.0': 'Emoji-v16.0.json',
    'Emoji-v17.0': 'Emoji-v17.0.json',
    'Emoji-v18.0': 'Emoji-v18.0.json',
    // 内部专用：公开头字母表（不进入 UI，不是可选版本）
    'header-alphabet': 'header-alphabet.json'
  };
  const fileName = versionMap[versionKey];
  if (!fileName) {
    throw new Error(`Invalid or unmapped emoji version key: ${versionKey}`);
  }
  // Assuming the assets directory is relative to the HTML file in browser or project root in Node
  const filePath = `./assets/emoji/${fileName}`; 

  // 缓存命中直接返回副本（避免多次加解密时重复 fetch/解析）
  if (emojiLibraryCache[versionKey]) {
    return emojiLibraryCache[versionKey].slice();
  }

  try {
    let emojiArray;
    // Browser environment
    if (typeof window !== 'undefined') {
      if (isFileProtocol() || typeof fetch === 'undefined') {
        // file:// 协议：fetch/XHR 被 CORS 拦截，改用 <script> 标签加载 .js 镜像文件
        emojiArray = await loadEmojiLibraryViaScriptTag(versionKey, filePath);
      } else {
        try {
          const response = await fetch(filePath);
          if (!response.ok) {
            throw new Error(`HTTP error! status: ${response.status} fetching ${filePath}`);
          }
          emojiArray = await response.json();
        } catch (fetchError) {
          // fetch 失败（例如特殊部署环境）：回退到 <script> 标签通道
          console.warn(`fetch() failed for ${filePath} (${fetchError.message}); falling back to <script> tag loading.`);
          emojiArray = await loadEmojiLibraryViaScriptTag(versionKey, filePath);
        }
      }
    } 
    // Node.js environment
    else if (typeof require !== 'undefined') {
        // Dynamically require 'fs' and 'path' only in Node.js environment
        const fs = require('fs').promises;
        const path = require('path');
        // Construct path relative to the project root or expected execution context
        // This might need adjustment depending on how the Node script is run.
        // Assuming it's run from the project root or similar.
        const absolutePath = path.resolve(process.cwd(), 'assets', 'emoji', fileName); 
        // console.log(`Node.js: Attempting to read emoji file from: ${absolutePath}`); // Debug log
        try {
            const data = await fs.readFile(absolutePath, 'utf8');
            emojiArray = JSON.parse(data);
        } catch (readError) {
             // console.error(`Node.js: Error reading file ${absolutePath}:`, readError); // Debug log
             throw new Error(`Failed to read emoji file in Node.js: ${absolutePath}. Error: ${readError.message}`);
        }
    } else {
        throw new Error("Unsupported environment: Neither browser fetch nor Node.js require found.");
    }

    // Validate the loaded data
    if (!Array.isArray(emojiArray)) {
        throw new Error(`Invalid format in emoji file: ${fileName}. Expected an array.`);
    }
    
    // Filter out any potentially problematic entries (though JSON parsing should handle valid strings)
    const cleanedEmojiArray = emojiArray.filter(e => typeof e === 'string' && e.length > 0);
    
    if (cleanedEmojiArray.length !== emojiArray.length) {
         console.warn(`Emoji library ${fileName} contained non-string or empty values which were removed.`);
    }
    
    // Final check for undefined still being present (shouldn't happen with strings)
    if (cleanedEmojiArray.some(e => e === undefined)) {
         console.error(`Emoji library ${fileName} unexpectedly contains undefined values after cleaning.`);
         throw new Error(`Unexpected undefined values in cleaned emoji library ${fileName}.`);
    }
    
    // console.log(`Loaded ${cleanedEmojiArray.length} emojis from ${fileName}`); // Debug log
    emojiLibraryCache[versionKey] = cleanedEmojiArray;
    return cleanedEmojiArray.slice();

  } catch (error) {
    console.error(`Failed to load or parse emoji library ${fileName} from ${filePath}:`, error);
    // Propagate the error for upstream handling
    throw error; 
  }
}


/**
 * 当前版本、当前基数下正文字母表的平均字形字节数（只取字节数最少的 baseN 个）。
 * 与 worker 的 getCostOrderedIndices 同一规则，仅用于 UI 输出体积预测。
 * @param {string} versionKey Emoji 版本键，例如 'Emoji-v4.0'
 * @param {number} baseN 基数
 * @returns {Promise<{count:number, avgBytes:number}|null>}
 */
const __alphabetStatsCache = Object.create(null);
async function getAlphabetStats(versionKey, baseN) {
  const cacheKey = versionKey + '|' + baseN;
  if (__alphabetStatsCache[cacheKey]) return __alphabetStatsCache[cacheKey];
  let library;
  try {
    library = await loadEmojiLibrary(versionKey);
  } catch (e) {
    return null;
  }
  if (!Array.isArray(library) || !library.length) return null;
  const encoder = new TextEncoder();
  const lengths = new Array(library.length);
  for (let i = 0; i < library.length; i++) {
    lengths[i] = encoder.encode(library[i]).length;
  }
  lengths.sort((a, b) => a - b);
  const count = Math.min(baseN, lengths.length);
  let sum = 0;
  for (let i = 0; i < count; i++) sum += lengths[i];
  const stats = { count, avgBytes: count ? sum / count : 0 };
  __alphabetStatsCache[cacheKey] = stats;
  return stats;
}

/**
 * 页面加载即预热：拉取公开头字母表 + 当前版本词表，创建常驻 Worker，并把词表注册进去。
 * 目的是把「首次输入时的一次性初始化」提前到页面加载阶段，让第一次加密不再额外等待。
 * 预热失败不阻塞页面——真正加解密时仍有兜底（懒加载）路径。
 * @param {string} versionKey 当前 Emoji 版本键，例如 'Emoji-v12.0'
 */
async function preloadEmojiLibraryForCurrentVersion(versionKey) {
  try {
    // 公开头字母表（首字母编码用）+ 当前版本词表，都只 fetch/解析一次
    await Promise.all([
      getEnvelopeHeaderAlphabet(),
      loadEmojiLibrary(versionKey)
    ]);
    if (!persistentWorker || !workerReady) {
      await initializePersistentWorker();
    }
    if (persistentWorker && workerReady && !__registeredWorkerLibraries.has(versionKey)) {
      const lib = await loadEmojiLibrary(versionKey);
      await callWorkerPersistent('registerEmojiLibrary', { libraryKey: versionKey, emojiLibrary: lib });
      __registeredWorkerLibraries.add(versionKey);
    }
  } catch (e) {
    // 预热失败不阻塞页面，首次真正使用时仍会兜底初始化
  }
}

/**
 * 按 KDF 档位派生主密钥材料。
 * - PBKDF2：iterations 来自 UI/头部
 * - Argon2id：按档位取 KDF_PARAMS（内存 32..1024 MiB，统一 t=3 / p=1）
 * @param {string} password
 * @param {Uint8Array} kdfSalt 21 字节：16 盐 + 4 档位 + KDF 档
 * @param {object} params 含 kdfIndex；PBKDF2 时还需 iterations
 * @param {function} onProgress
 * @returns {Promise<ArrayBuffer>} 32 字节密钥材料
 */
async function deriveKeyMaterial(password, kdfSalt, params, onProgress) {
  const kdfKey = ENVELOPE_KDF_KEYS[params.kdfIndex];
  if (!kdfKey) {
    throw new Error(`未知的 KDF 档位：${params.kdfIndex}`);
  }
  if (kdfKey !== 'PBKDF2') {
    const p = KDF_PARAMS[kdfKey];
    return callWorker('argon2id', {
      password,
      saltBytes: kdfSalt.buffer,
      memKiB: p.memKiB,
      timeCost: p.timeCost,
      parallelism: p.parallelism
    }, onProgress);
  }
  return callWorker('pbkdf2', {
    password,
    saltBytes: kdfSalt.buffer,
    iterations: params.iterations
  }, onProgress);
}

/**
 * Sets up the initial parameters required for encryption based on user selections.
 * @param {object} options - User selected options.
 * @param {string} options.selectedAlgorithm - e.g., 'AES-256-GCM'
 * @param {string} options.selectedIterations - e.g., 'Iterations-100k'
 * @param {string} options.selectedBase - e.g., 'Base64'
 * @param {string} options.selectedKdf - 'PBKDF2' | 'Argon2id'（默认 PBKDF2）
 * @param {string} options.selectedEmojiVersion - e.g., 'Emoji-v13.1'
 * @returns {Promise<object>} A promise that resolves with an object containing the parameters.
 */
async function setupEncryption(options) {
  const {
    selectedAlgorithm,
    selectedIterations,
    selectedBase,
    selectedEmojiVersion,
    selectedKdf = 'PBKDF2'
  } = options;

  // 1. 选项 → 参数
  const algorithm = optionAlgorithmSelectionMap[selectedAlgorithm];
  const iterations = optionIterationsCountMap[selectedIterations];
  let baseN = optionBaseValueMap[selectedBase];
  const emojiVersionKey = selectedEmojiVersion;
  let effectiveBaseKey = selectedBase;

  if (algorithm === undefined || iterations === undefined || baseN === undefined || !emojiVersionKey) {
      console.error("Failed to map selected options:", { algorithm, iterations, baseN, emojiVersionKey });
      throw new Error(`One or more selected options could not be mapped to configuration values. Algorithm: ${selectedAlgorithm}, Iterations: ${selectedIterations}, Base: ${selectedBase}, Version: ${selectedEmojiVersion}`);
  }

  const versionIndex = ENVELOPE_VERSION_KEYS.indexOf(emojiVersionKey);
  if (versionIndex < 0) {
    throw new Error(`未知的 Emoji 词表版本：${emojiVersionKey}`);
  }
  const kdfIndex = ENVELOPE_KDF_KEYS.indexOf(selectedKdf);
  if (kdfIndex < 0) {
    throw new Error(`未知的 KDF 选项：${selectedKdf}`);
  }

  // 2. 加载词表
  let emojiLibrary;
  try {
      emojiLibrary = await loadEmojiLibrary(emojiVersionKey);
  } catch (error) {
      throw new Error(`Failed to load emoji library for version ${emojiVersionKey}: ${error.message}`);
  }
   
  if (!emojiLibrary || emojiLibrary.length === 0) {
       throw new Error(`Loaded emoji library for ${emojiVersionKey} is empty or invalid.`);
  }
  
  // 容量兜底：所选基数超过词库容量时静默降级到能容纳的最大基数。
  // UI 层已把 Base2048 与 Emoji v4.0 做成互斥，正常走不到这里；降级后的档位会写进公开头，
  // 解密端据此还原，不会产出无法解密的废密文。
  if (emojiLibrary.length < baseN) {
    const supported = ENVELOPE_BASE_KEYS
      .filter(k => optionBaseValueMap[k] <= emojiLibrary.length)
      .sort((a, b) => optionBaseValueMap[b] - optionBaseValueMap[a]);
    if (supported.length === 0) {
      throw new Error(`Emoji library for ${emojiVersionKey} (${emojiLibrary.length} emojis) cannot support any available base.`);
    }
    effectiveBaseKey = supported[0];
    baseN = optionBaseValueMap[effectiveBaseKey];
    console.warn(`Emoji library for ${emojiVersionKey} (${emojiLibrary.length} emojis) is too small for ${selectedBase}; silently downgraded to ${effectiveBaseKey}.`);
  }

  // 3. 返回信封头部需要的档位与词表
  return {
    algorithm,
    iterations,
    baseN,
    emojiLibrary,
    emojiVersionKey,
    algorithmIndex: ENVELOPE_ALGORITHM_KEYS.indexOf(algorithm),
    iterationIndex: ENVELOPE_ITERATION_KEYS.indexOf(selectedIterations),
    baseIndex: ENVELOPE_BASE_KEYS.indexOf(effectiveBaseKey),
    versionIndex,
    kdfIndex
  };
}

// --- Cryptographic Key Derivation and Seed Generation ---


/**
 * Calls the Web Worker to perform intensive cryptographic operations.
 * 首先尝试使用持久化Worker，如果失败则回退到一次性Worker
 * @param {string} taskName The task to execute ('pbkdf2', 'encrypt', etc.)
 * @param {object} taskData The data needed for the task
 * @param {function(string, number)} onProgress Progress callback (task, progress)
 * @returns {Promise<any>} Promise resolving with the task result
 */
async function callWorker(taskName, taskData, onProgress = () => {}, extraProgressTasks = null) {
  // 持久化 worker 下：词表每个版本只注册一次，后续任务只带 libraryKey，
  // 避免每次加解密/实时预览都把数千个字符串重新 structured clone 一遍。
  // （回退到一次性 worker 时保持原样，把 emojiLibrary 直接随任务下发。）
  if (taskData && Array.isArray(taskData.emojiLibrary) && persistentWorker && workerReady) {
    const libraryKey = taskData.libraryKey || null;
    if (libraryKey) {
      if (!__registeredWorkerLibraries.has(libraryKey)) {
        await callWorkerPersistent('registerEmojiLibrary', {
          libraryKey,
          emojiLibrary: taskData.emojiLibrary
        }, () => {});
        __registeredWorkerLibraries.add(libraryKey);
      }
      const { emojiLibrary, ...rest } = taskData;
      taskData = rest;
    }
  }

  // 首先尝试使用持久化Worker
  if (persistentWorker && workerReady) {
    return callWorkerPersistent(taskName, taskData, onProgress, extraProgressTasks);
  }
  
  
  // 回退到创建新Worker（file:// 协议下经 Blob URL 创建，见 createWorkerCompat）
  if (!window.Worker) {
    throw new Error('Web Workers are not supported in this browser.');
  }

  const worker = await createWorkerCompat('./src/js/emojiWorker.js', 'emojiWorker', ['chacha20poly1305Lib', 'argon2Lib']);

  return new Promise((resolve, reject) => {

    worker.onmessage = (event) => {
      const data = event.data;
      
      // Handle progress updates
      if (data.type === 'progress') {
        // Pass any extra info such as compressionInfo to the progress handler
        onProgress(data.task, data.progress, data.subtask, data);
        return;
      }
      
      // Handle task result
      if (data.type === 'result' && data.success) {
        resolve(data.result);
      } else if (!data.success) {
        console.error(`Worker ${taskName} task failed:`, data.error);
        reject(new Error(data.error || `Worker task ${taskName} failed`));
      }
      
      worker.terminate();
    };

    worker.onerror = (error) => {
      console.error(`Error from ${taskName} worker:`, error);
      reject(new Error(`Worker error: ${error.message}`));
      worker.terminate();
    };

    
    // Prepare the message with task name and data
    const messageData = {
      task: taskName,
      ...taskData
    };
    
    // Identify transferable objects to avoid copying large buffers
    const transferables = [];
    if (taskData.dataUint8ArrayBuffer) {
      transferables.push(taskData.dataUint8ArrayBuffer);
    }
    if (taskData.plaintext) {
      transferables.push(taskData.plaintext);
    }
    if (taskData.keyMaterial) {
      transferables.push(taskData.keyMaterial);
    }
    // 注意：payloadBytesBuffer 绝不能列入 transferables。
    // 它来自 UI 的加密缓存（encryptState.cachedInputData.bytes），转移会让主线程的这份数据被“detach”，
    // 之后改选项/再次加密就会报 "ArrayBuffer at index 0 is already detached"。
    // 结构化克隆的那一次拷贝，比“加密一次就把缓存废掉”划算得多。
    if (taskData.ciphertext) {
      transferables.push(taskData.ciphertext);
    }
    
    // 特殊优化处理大型字符串任务
    if (taskName === 'extractSaltFromEmojiString' && taskData.emojiString) {
      // 对于盐值提取任务，首先检查字符串长度
      // 如果字符串非常长，只传递末尾部分给Worker，避免不必要的数据传输
      const maxLength = taskData.maxLength || 100000;
      if (taskData.emojiString.length > maxLength * 1.5) {
        // 如果字符串超过了最大处理长度的1.5倍，只传递末尾部分
        messageData.emojiString = taskData.emojiString.slice(-maxLength);
        messageData.originalLength = taskData.emojiString.length; // 保存原始长度信息
      }
    }
    
    // Post the message with transferables
    worker.postMessage(messageData, transferables);
  });
}

/**
 * Main encryption function.
 * @param {string} jsonStringInput The input JSON string to encrypt.
 * @param {string} password User-provided password (can be empty).
 * @param {object} options User selections (selectedAlgorithm, etc.).
 * @param {function(number):void} [onProgress] Optional callback for progress (0-100).
 * @returns {Promise<string>} The final encrypted emoji string.
 */
/**
 * 加密入口（信封 v2）。
 * @param {object} input 待加密内容 { filename, isBinary, text?, bytes?, base64? }
 * @param {string} password 用户密码（可为空）
 * @param {object} options UI 选项
 * @param {function(number):void} [onProgress] 进度回调
 * @returns {Promise<string|object>} 密文字符串（超大输入返回分片对象）
 */
async function encrypt(input, password, options, onProgress = () => {}) {
    onProgress(0);

    // 统一进度映射：各阶段按实际耗时分配权重（总和 100），整体单调递增
    let overallProgress = 0;
    const STAGE_WEIGHTS = [
        ['setup', 2],
        ['pbkdf2', 16],
        ['hkdf', 6],
        ['compress', 12],
        ['encrypt', 12],
        ['baseN', 48],
        ['finalize', 4]
    ];
    const STAGE_OFFSETS = {};
    let weightAcc = 0;
    for (const [name, w] of STAGE_WEIGHTS) { STAGE_OFFSETS[name] = [weightAcc, weightAcc + w]; weightAcc += w; }
    const TOTAL_WEIGHT = weightAcc;

    const updateProgress = (task, progress, subtask, extraInfo) => {
        if (task === 'finalize' && progress === 100) {
            overallProgress = 100;
            onProgress(100);
            return;
        }
        const range = STAGE_OFFSETS[task];
        if (!range) return;
        const p = Math.min(100, Math.max(0, Number(progress) || 0));
        const overall = Math.min(99, Math.floor(((range[0] + (range[1] - range[0]) * (p / 100)) / TOTAL_WEIGHT) * 100));
        if (overall > overallProgress) {
            overallProgress = overall;
            onProgress(overall, subtask, extraInfo);
        }
    };

    try {
        updateProgress('setup', 20);
        const params = await setupEncryption(options);
        const hasPassword = !!(password && password.length > 0);

        // 每条密文唯一的随机盐（128 bit，CSPRNG）
        const salt = secureRandomBytes(16);
        // 头部里的档位并入 KDF 盐：任何头部字段被篡改 → 派生密钥不同 → AEAD 校验失败
        const kdfSalt = new Uint8Array(21);
        kdfSalt.set(salt, 0);
        kdfSalt[16] = params.algorithmIndex;
        kdfSalt[17] = params.iterationIndex;
        kdfSalt[18] = params.baseIndex;
        kdfSalt[19] = params.versionIndex;
        kdfSalt[20] = params.kdfIndex;
        updateProgress('setup', 100);

        if (!persistentWorker) {
            await initializePersistentWorker();
        }

        // 未填密码时不保密：用一个公开常量当口令（About 页已写明“不设密码≠保密”）
        const keyMaterial = await deriveKeyMaterial(
            hasPassword ? password : NO_PASSWORD_SECRET,
            kdfSalt,
            params,
            updateProgress
        );

        const derivedKeysAndSeeds = await callWorker('deriveCipherKeyAndAlphabet', {
            keyMaterial,
            baseN: params.baseN,
            libraryKey: params.emojiVersionKey,
            emojiLibrary: params.emojiLibrary
        }, updateProgress, ['hkdf']);

        // 载荷（文件名/类型/原始字节）在 worker 内被打包、压缩、加密
        const payloadBytes = (input && input.bytes instanceof Uint8Array) ? input.bytes : null;
        const encryptResult = await callWorker('encrypt', {
            payload: {
                filename: (input && input.filename) || 'content.txt',
                isBinary: !!(input && input.isBinary),
                text: input ? input.text : undefined,
                base64: input ? input.base64 : undefined
            },
            payloadBytesBuffer: payloadBytes ? payloadBytes.buffer : null,
            key: derivedKeysAndSeeds.cipherKey,
            algorithmName: params.algorithm
        }, updateProgress, ['compress']);

        const iv = new Uint8Array(encryptResult.iv);
        const ciphertext = new Uint8Array(encryptResult.ciphertext);
        const body = new Uint8Array(iv.length + ciphertext.length);
        body.set(iv, 0);
        body.set(ciphertext, iv.length);

        // 公开头：29 字节 → 24 个字形（Base1024，v4 前 1024 个固定字母表）
        const headerBytes = buildEnvelopeHeaderBytes({
            hasPassword,
            salt,
            algorithmIndex: params.algorithmIndex,
            iterationIndex: params.iterationIndex,
            baseIndex: params.baseIndex,
            versionIndex: params.versionIndex,
            kdfIndex: params.kdfIndex,
            bodyLength: body.length
        });
        const headerAlphabet = await getEnvelopeHeaderAlphabet();
        const headerChars = encodeEnvelopeHeader(headerBytes, headerAlphabet);

        const finalResult = await callWorker('combineBaseN', {
            headerString: headerChars,
            dataUint8ArrayBuffer: body.buffer,
            baseN: params.baseN,
            libraryKey: params.emojiVersionKey,
            emojiLibrary: params.emojiLibrary,
            emojiSeedRealIndices: derivedKeysAndSeeds.emojiSeedRealIndices
        }, updateProgress, ['baseN']);

        onProgress(100);
        // 添加短暂延迟，让 UI 有时间更新显示 100% 进度
        await new Promise(resolve => setTimeout(resolve, 100));

        return finalResult;
    } catch (error) {
        console.error("--- Encryption Process Failed ---", error);
        // 失败绝不上报 100%：进度条由 UI 层统一回退到 0%（见 index.js 的 failProgress）
        throw error;
    }
}
/**
 * 解密入口（信封 v2）。
 * @param {string|null} finalEmojiString 完整密文（流式解密时为 null）
 * @param {string} password 用户密码（可为空）
 * @param {object} options UI 选项（仅用于兜底显示，真正的参数以公开头为准）
 * @param {function} [onProgress] 进度回调
 * @param {object|null} envelope 已经解析好的公开头（可省略，会从密文开头解析）
 * @param {object|null} streamSource 流式文件源 { file, totalBytes, headText }
 * @returns {Promise<{content:string, filename:string, isBase64Binary:boolean}>}
 */
async function decrypt(finalEmojiString, password, options, onProgress = () => {}, envelope = null, streamSource = null) {
    // 确保持久化Worker已初始化 - 减少解密过程中的卡顿
    if (!persistentWorker || !workerReady) {
        await initializePersistentWorker();
    }

    if (window.updateSubtitle) {
        window.updateSubtitle("解密处理中...");
    }
    await new Promise(resolve => setTimeout(resolve, 50));

    onProgress(0);

    let decryptProgressHigh = 0;
    const DECRYPT_RANGES = {
        header: [0, 4],
        pbkdf2: [4, 18],
        hkdf: [18, 26],
        decode: [26, 62],
        baseNDecode: [26, 62],
        decrypt: [62, 96],
        finalize: [96, 100]
    };
    const report = (task, progress, subtask, extraInfo) => {
        const range = DECRYPT_RANGES[task];
        if (!range) return;
        const p = Math.min(100, Math.max(0, Number(progress) || 0));
        const overall = Math.min(100, Math.floor(range[0] + (range[1] - range[0]) * (p / 100)));
        if (overall > decryptProgressHigh) {
            decryptProgressHigh = overall;
            onProgress(overall, subtask, extraInfo);
        }
    };

    try {
        // 1. 解析公开头（密文最前面的 24 个字形；流式解密用文件头部的文本）
        let header = envelope;
        if (!header) {
            const alphabet = await getEnvelopeHeaderAlphabet();
            const source = finalEmojiString || (streamSource && streamSource.headText) || '';
            if (!source) throw new Error('没有可解析的密文内容');
            header = decodeEnvelopeHeader(source, alphabet);
        }
        if (!header) throw new Error('INVALID_CIPHER');
        report('header', 100);

        // 2. 密码标记在头部：没填密码就能立刻报错，不必先解码整条密文
        if (header.hasPassword && (!password || password.length === 0)) {
            throw new Error('PASSWORD_REQUIRED');
        }

        // 3. 词表（版本以公开头为准）
        const emojiLibrary = await loadEmojiLibrary(header.versionKey);
        if (!emojiLibrary || emojiLibrary.length === 0) {
            throw new Error(`Failed to load emoji library for ${header.versionKey}`);
        }

        // 4. 派生密钥（盐 = 16 字节随机盐 + 5 个头部档位，含 KDF 档）
        const kdfSalt = new Uint8Array(21);
        kdfSalt.set(header.salt, 0);
        kdfSalt[16] = header.algorithmIndex;
        kdfSalt[17] = header.iterationIndex;
        kdfSalt[18] = header.baseIndex;
        kdfSalt[19] = header.versionIndex;
        kdfSalt[20] = header.kdfIndex;

        const keyMaterial = await deriveKeyMaterial(
            header.hasPassword ? password : NO_PASSWORD_SECRET,
            kdfSalt,
            header,
            (task, progress) => report('pbkdf2', progress)
        );

        const derivedKeysAndSeeds = await callWorker('deriveCipherKeyAndAlphabet', {
            keyMaterial,
            baseN: header.baseN,
            libraryKey: header.versionKey,
            emojiLibrary
        }, (task, progress) => {
            report('hkdf', progress);
        }, ['hkdf']);
        onProgress(26);

        // 5. 解码 + 解密
        let result;
        if (streamSource) {
            // 流式：跳过开头 24 个字形（公开头），按头部记录的字节数精确截断
            await callWorker('decryptStreamInit', {
                baseN: header.baseN,
                libraryKey: header.versionKey,
                emojiLibrary,
                realIndices: derivedKeysAndSeeds.emojiSeedRealIndices,
                skipChars: ENVELOPE_HEADER_CHARS,
                byteLimit: header.bodyLength
            }, () => {});

            const chunkBytes = 8 * 1024 * 1024; // 每块 8MB 原始文本
            const decoder = new TextDecoder('utf-8');
            let offset = 0;
            const totalBytes = streamSource.totalBytes || 0;
            while (offset < totalBytes) {
                const end = Math.min(offset + chunkBytes, totalBytes);
                const arrayBuf = await new Promise((res, rej) => {
                    const fr = new FileReader();
                    fr.onload = () => res(fr.result);
                    fr.onerror = () => rej(fr.error || new Error('读取分块失败'));
                    fr.readAsArrayBuffer(streamSource.file.slice(offset, end));
                });
                const isLast = end >= totalBytes;
                const text = decoder.decode(new Uint8Array(arrayBuf), { stream: !isLast });
                if (text) await callWorker('decryptStreamChunk', { chunk: text });
                offset = end;
                report('decode', Math.floor((offset / totalBytes) * 100), 'streamDecoding');
            }

            result = await callWorker('decryptStreamFinal', {
                key: derivedKeysAndSeeds.cipherKey,
                algorithm: header.algorithm,
                baseN: header.baseN
            }, (task, progress, subtask, extraInfo) => {
                report(task === 'baseNDecode' ? 'baseNDecode' : 'decrypt', progress, subtask, extraInfo);
            }, ['baseNDecode']);
        } else {
            result = await callWorker('decrypt', {
                encryptedEmojiString: finalEmojiString,
                key: derivedKeysAndSeeds.cipherKey,
                algorithm: header.algorithm,
                baseN: header.baseN,
                libraryKey: header.versionKey,
                emojiLibrary,
                realIndices: derivedKeysAndSeeds.emojiSeedRealIndices,
                skipChars: ENVELOPE_HEADER_CHARS,
                bodyLength: header.bodyLength
            }, (task, progress, subtask, extraInfo) => {
                report(task === 'baseNDecode' ? 'baseNDecode' : 'decrypt', progress, subtask, extraInfo);
            }, ['baseNDecode']);
        }

        // 6. 100% 只在真正拿到结果后上报
        report('finalize', 50);
        onProgress(100);

        return {
            content: result.content,
            bytes: result.contentBytes || null,
            filename: result.filename,
            isBase64Binary: !!result.isBinary,
            // 密文本身没设密码，但用户填了密码：用的是公开常量派生，填什么都不影响结果。
            // 返回标记让 UI 明确提示，避免“我随便输入一个密码也能解”的误解。
            passwordIgnored: !header.hasPassword && !!password && password.length > 0
        };
    } catch (error) {
        console.error("--- Decryption Process Failed ---", error);
        // 失败绝不上报 100%（密码错误、缺密码、格式不对等都属于失败）
        throw error;
    }
}

/**
 * 在Worker中提取输入文本中的加密参数
 * @param {string} inputContent 要从中提取参数的文本
 * @param {function} onProgress 进度回调函数
 * @returns {Promise<Object|null>} 提取的加密参数或null
 */
/**
 * 解析密文开头的公开头（纯主线程操作，24 个字形，不必进 worker）
 * @param {string} inputContent 密文（或其开头部分）
 * @param {function} onProgress 进度回调
 * @returns {Promise<Object|null>} { selectedAlgorithm, ..., hasPassword, header } 或 null
 */
async function extractEncryptionParametersInWorker(inputContent, onProgress = () => {}) {
  try {
    onProgress(10, 'parsing_header');
    const alphabet = await getEnvelopeHeaderAlphabet();
    const header = decodeEnvelopeHeader(inputContent || '', alphabet);
    onProgress(100, 'complete');
    if (!header) return null;
    return {
      selectedAlgorithm: header.algorithmKey,
      selectedIterations: header.iterationKey,
      selectedBase: header.baseKey,
      selectedEmojiVersion: header.versionKey,
      hasPassword: header.hasPassword,
      header
    };
  } catch (error) {
    console.error("解析密文头部失败:", error);
    return null;
  }
}

/**
 * 在Worker中异步进行Base64到Unicode的解码
 * @param {string} base64String 要解码的Base64字符串
 * @param {function} [onProgress] 可选的进度回调 (当前未使用，但保留接口)
 * @returns {Promise<string>} 解码后的Unicode字符串
 */
async function base64ToUnicodeInWorker(base64String, onProgress = () => {}) {
  try {
    // 确保Worker已初始化
    if (!persistentWorker) {
      await initializePersistentWorker();
    }
    
    // 对于非常大的字符串，持久化Worker通常能更好地处理
    // 使用持久化Worker处理任务
    return await callPersistentWorker({
      task: 'base64ToUnicodeTask',
      base64String: base64String
    }, [/* 无transferables */]);
  } catch (error) {
    console.error("Worker Base64解码失败:", error);
    throw error; // 将错误重新抛出，以便上层处理
  }
}

/**
 * 在Worker中异步进行Unicode到Base64的编码
 * @param {string} unicodeString 要编码的Unicode字符串
 * @param {function} [onProgress] 可选的进度回调 (当前未使用，但保留接口)
 * @returns {Promise<string>} 编码后的Base64字符串
 */
async function unicodeToBase64InWorker(unicodeString, onProgress = () => {}) {
  try {
    // 确保Worker已初始化
    if (!persistentWorker) {
      await initializePersistentWorker();
    }
    
    // 对于非常大的字符串，持久化Worker通常能更好地处理
    // 使用持久化Worker处理任务
    return await callPersistentWorker({
      task: 'unicodeToBase64Task',
      unicodeString: unicodeString
    }, [/* 无transferables */]);
  } catch (error) {
    console.error("Worker Unicode转Base64编码失败:", error);
    throw error; // 将错误重新抛出，以便上层处理
  }
}

/**
 * 在Worker中异步提取表情符号字符串的盐值
 * @param {string} emojiString 表情符号字符串
 * @param {number} maxLength 当字符串过长时，只处理末尾部分的最大长度
 * @param {function} onProgress 进度回调函数
 * @returns {Promise<Object>} 提取的盐值信息
 */

// 将需要的函数导出，以便在 index.js 中使用
// 注意：这种方式只适用于ES模块，如果您使用的是传统脚本导入，
// 可能需要将这些函数附加到 window 对象上
if (typeof window !== 'undefined') {
  window.base64ToUnicodeInWorker = base64ToUnicodeInWorker;
  window.unicodeToBase64InWorker = unicodeToBase64InWorker;
  window.binaryToBase64InWorker = binaryToBase64InWorker;
  window.base64ToBinaryInWorker = base64ToBinaryInWorker;
  window.extractEncryptionParametersInWorker = extractEncryptionParametersInWorker;
  window.createWorkerCompat = createWorkerCompat; // 供 index.js 创建 uploadWorker 使用

  // 向持久化 worker 发送暂停/继续/停止控制
  window.__sendWorkerControl = function (action) {
    if (persistentWorker && workerReady) {
      try { persistentWorker.postMessage({ type: 'control', action: action }); return true; }
      catch (e) { console.error('发送控制消息失败:', e); }
    }
    return false;
  };

  // file:// 协议下 Worker 源码只能经 <script> 标签异步加载，
  // 这里在页面打开时预载，首次加解密即无需等待。
  // （http/https 下 new Worker() 直接加载文件，无需预载）
  if (isFileProtocol()) {
    loadScriptFileOnce('./src/js/worker-sources.js').catch((err) => {
      console.warn('Preload of worker-sources.js failed (will retry on first use):', err);
    });
  }
}

/**
 * 使用持久化Worker替代原来的callWorker函数
 * 保持相同接口以便兼容旧代码
 * @param {string} taskName 任务名称
 * @param {object} taskData 任务数据
 * @param {function} onProgress 进度回调函数
 * @returns {Promise<any>} Worker操作结果
 */
async function callWorkerPersistent(taskName, taskData, onProgress = () => {}, extraProgressTasks = null) {
  // 确保Worker已初始化
  if (!persistentWorker) {
    await initializePersistentWorker();
  }
  
  if (!persistentWorker || !workerReady) {
    throw new Error('Worker不可用');
  }
  
  // 设置进度回调（除本任务外，还可按需转发 worker 内部子任务的进度，
  // 例如 combineBaseN 内部会上报 baseN，deriveCipherKeyAndAlphabet 内部会上报 hkdf）
  const forwardTasks = new Set([taskName, ...(extraProgressTasks || [])]);
  const originalUpdateProgress = window.updateProgress;
  window.updateProgress = function(task, progress, subtask, compressionInfo) {
    if (forwardTasks.has(task)) {
      onProgress(task, progress, subtask, compressionInfo);
    }
    // 保留原来的处理
    if (originalUpdateProgress) {
      originalUpdateProgress(task, progress, subtask, compressionInfo);
    }
  };
  
  try {
    // 准备发送给Worker的消息
    const messageData = {
      task: taskName,
      ...taskData
    };
    
    // 识别可转移对象
    const transferables = [];
    if (taskData.dataUint8ArrayBuffer) {
      transferables.push(taskData.dataUint8ArrayBuffer);
    }
    if (taskData.plaintext) {
      transferables.push(taskData.plaintext);
    }
    if (taskData.keyMaterial) {
      transferables.push(taskData.keyMaterial);
    }
    // 注意：payloadBytesBuffer 绝不能列入 transferables。
    // 它来自 UI 的加密缓存（encryptState.cachedInputData.bytes），转移会让主线程的这份数据被“detach”，
    // 之后改选项/再次加密就会报 "ArrayBuffer at index 0 is already detached"。
    // 结构化克隆的那一次拷贝，比“加密一次就把缓存废掉”划算得多。
    if (taskData.ciphertext) {
      transferables.push(taskData.ciphertext);
    }
    
    // 盐值提取任务的特殊优化处理
    if (taskName === 'extractSaltFromEmojiString' && taskData.emojiString) {
      const maxLength = taskData.maxLength || 100000;
      if (taskData.emojiString.length > maxLength * 1.5) {
        messageData.emojiString = taskData.emojiString.slice(-maxLength);
        messageData.originalLength = taskData.emojiString.length;
      }
    }
    
    // 调用持久化Worker
    const result = await callPersistentWorker(messageData, transferables);
    
    // 恢复原始updateProgress
    window.updateProgress = originalUpdateProgress;
    
    return result;
  } catch (error) {
    // 恢复原始updateProgress
    window.updateProgress = originalUpdateProgress;
        throw error;
    }
}
