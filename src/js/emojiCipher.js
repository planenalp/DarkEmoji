// ======== Base64 / binary / Unicode conversion interfaces ========
// These are browser-side interfaces; the actual work runs inside the Worker

/**
 * Base interface: decode a Base64 string into a binary string in the Worker
 * @param {string} base64String The Base64 string to decode
 * @param {function} [onProgress] Optional progress callback
 * @returns {Promise<string>} The decoded binary string
 */
async function base64ToBinaryInWorker(base64String, onProgress = () => {}) {
  try {
    return await callWorker('base64ToBinaryTask', {
      base64String: base64String
    }, onProgress);
  } catch (error) {
    console.error("Worker Base64-to-binary conversion failed:", error);
    throw error;
  }
}

/**
 * Advanced interface: encode a binary string into Base64 in the Worker
 * For binary data: process raw bytes directly without UTF-8 encoding
 * @param {string} binaryString The binary string to encode
 * @param {function} [onProgress] Optional progress callback
 * @returns {Promise<string>} The encoded Base64 string
 */
async function binaryToBase64InWorker(binaryString, onProgress = () => {}) {
  try {
    // Ensure the Worker is initialized
    if (!persistentWorker) {
      await initializePersistentWorker();
    }
    
    // Use the persistent Worker for the task
    return await callPersistentWorker({
      task: 'binaryToBase64Task',
      binaryString: binaryString
    }, [/* no transferables */]);
    } catch (error) {
    console.error("Worker binary-to-Base64 conversion failed:", error);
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

  

// ======== Envelope v5 header ========
// Ciphertext = [public header: 24 glyphs][body: BaseN glyphs from the public cost alphabet]
// The header is a fixed 30 bytes (240 bits = exactly 24 Base1024 glyphs), encoded with the frozen
// header alphabet (assets/emoji/header-alphabet.json). Byte layout:
//   [0..15] 16-byte random salt (kept plaintext)   [16..29] 14 field bytes XOR-masked by a salt-derived stream
// Fields (after unmasking): magic 0xDE, version 0x05, flags (bit0 = has password), algorithm,
//   iteration, base, emoji-version, KDF tiers, bodyLength (uint48 little-endian).
// The header is not secret, but its tier bytes are folded into the KDF salt: tampering any field
// derives a different key and fails AEAD. No backward compatibility (by design): any version != 0x05,
const ENVELOPE_MAGIC_HI = 0xDE;
const ENVELOPE_VERSION = 0x05;
const ENVELOPE_HEADER_BYTES = 30;
const ENVELOPE_HEADER_BASE = 1024;
const ENVELOPE_HEADER_BITS_PER_CHAR = 10;
const ENVELOPE_HEADER_CHARS = Math.ceil((ENVELOPE_HEADER_BYTES * 8) / ENVELOPE_HEADER_BITS_PER_CHAR); // 24
// non-zero flags high bits, or unknown KDF tier is rejected. Full spec: notes/格式冻结与测试向量.md
const ENVELOPE_HEADER_ALPHABET_KEY = 'header-alphabet';
const NO_PASSWORD_SECRET = 'DarkEmoji|envelope-v5|no-password';

const ENVELOPE_ALGORITHM_KEYS = Object.keys(optionAlgorithmSelectionMap);
const ENVELOPE_ITERATION_KEYS = Object.keys(optionIterationsCountMap);
const ENVELOPE_BASE_KEYS = Object.keys(optionBaseValueMap);
// KDF tiers (index is written into the header): 0 = PBKDF2; 1..6 = Argon2id memory tiers (t=3, p=1).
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

// ======== file:// protocol compatibility layer ========
// When the site is opened directly via file:// (e.g. double-clicking index.html), the browser's
// origin is 'null', so fetch()/XMLHttpRequest/new Worker('./xx.js') are blocked; <script src> still works.
// So we provide an equivalent loading path (http/https still use fetch, unchanged):
//   - Emoji library: assets/emoji/*.js mirrors generated by emoji-generate-tool/build_emoji.py
//   - Worker source: src/js/worker-sources.js (same generator), loaded into a Worker via a Blob URL

// Cache of emoji libraries already loaded on the main thread (avoids re-fetch/re-parse)
const emojiLibraryCache = {};
// In-flight <script> tag loads, to avoid loading the same file twice
const __darkEmojiScriptPromises = {};

function isFileProtocol() {
  return typeof location !== 'undefined' && location.protocol === 'file:';
}

/**
 * Load a JS file via a <script> tag (the only reliable channel under file://), with de-duplication
 * @param {string} url Relative path of the JS file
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
      delete __darkEmojiScriptPromises[url]; // allow retry after failure
      reject(new Error('Failed to load script file: ' + url));
    };
    document.head.appendChild(script);
  });
  __darkEmojiScriptPromises[url] = promise;
  return promise;
}

/**
 * Load an emoji library under file://: load the .js mirror via a <script> tag and read the data registered on window
 * @param {string} versionKey e.g. 'Emoji-v13.1'
 * @param {string} jsonFilePath e.g. './assets/emoji/Emoji-v13.1.json'
 * @returns {Promise<Array>} The emoji library array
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
 * Create a Worker that works under both protocols:
 * - http/https: plain new Worker(workerPath) (original behavior)
 * - file://: load the worker source string via a <script> tag first, then create the Worker from a Blob URL
 * @param {string} workerPath Worker path, e.g. './src/js/emojiWorker.js'
 * @param {string} sourceKey Key in window.__darkEmojiWorkerSources, e.g. 'emojiWorker'
 * @param {string[]} [prefixSourceKeys] Library keys to inline before the worker source (under file://,
 *   a blob worker cannot importScripts relative paths, so library sources are concatenated into the same Blob)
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
  // Note: do not revokeObjectURL immediately; keep the Blob for the page lifetime to avoid
  // the URL going stale before some browsers finish fetching the worker script.
  const blobUrl = URL.createObjectURL(new Blob([blobParts], { type: 'text/javascript' }));
  return new Worker(blobUrl);
}

// Persistent worker instance
let persistentWorker = null;
let workerReady = false;
let pendingRequests = [];
let persistentWorkerInitPromise = null; // guards against concurrent duplicate initialization
// Version keys already registered on the current worker (cleared after worker rebuild/error)
const __registeredWorkerLibraries = new Set();

// No longer auto-initialize the Worker; initialize only when needed
// to avoid unnecessary resource usage

/**
 * Initialize persistent Web Worker for emoji operations
 * Under file:// the worker source must be loaded asynchronously via a <script> tag, so this returns
 * a Promise that every caller awaits. Concurrency-safe: reuses the same Promise while initializing.
 * @returns {Promise<Worker|null>} The initialized worker instance
 */
function initializePersistentWorker() {
  if (persistentWorker) {
    return Promise.resolve(persistentWorker);
  }
  if (!persistentWorkerInitPromise) {
    persistentWorkerInitPromise = doInitializePersistentWorker().finally(() => {
      // allow retry after failure; on success persistentWorker is set and later calls take the early-return branch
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
      
      // Streaming ciphertext chunks: collect incrementally instead of receiving one huge object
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
              // Streaming chunks arrive as separate messages; non-streaming returns with the result — merge both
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

// Cryptographically secure random integer in [0, maxExclusive)
function secureRandomInt(maxExclusive) {
  const n = maxExclusive >>> 0;
  if (!n) return 0;
  const c = getCryptoProvider();
  if (!c) {
    // Degrade in extreme environments (no WebCrypto) instead of throwing; modern browsers never reach here
    return Math.floor(Math.random() * n);
  }
  // Rejection sampling to remove modulo bias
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

// Cryptographically secure random bytes (envelope salt = 16 bytes from CSPRNG)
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

// ---- Public header encode/decode ----
// The header must be readable before the key/library version is known, so it uses a fixed public alphabet:
// assets/emoji/header-alphabet.json (1024 frozen glyphs, generated deterministically by build_emoji.py:
// cheapest UTF-8 band of v4.0 (~=4.3 bytes/glyph), sha256-shuffled; later library changes never affect it),
// Base1024 (10 bits/glyph) -> 30 bytes into 24 glyphs.
let __envelopeHeaderAlphabetPromise = null;
function getEnvelopeHeaderAlphabet() {
  if (!__envelopeHeaderAlphabetPromise) {
    __envelopeHeaderAlphabetPromise = loadEmojiLibrary(ENVELOPE_HEADER_ALPHABET_KEY).then((lib) => {
      if (!lib || lib.length !== ENVELOPE_HEADER_BASE) {
        throw new Error(`Public header alphabet requires exactly ${ENVELOPE_HEADER_BASE} emoji, but header-alphabet.json has ${lib ? lib.length : 0}`);
      }
      return lib.slice();
    }).catch((err) => {
      __envelopeHeaderAlphabetPromise = null; // allow retry
      throw err;
    });
  }
  return __envelopeHeaderAlphabetPromise;
}

// ---- Public header byte layout ----
// 30 bytes = [0..15] 16-byte random salt (kept plaintext so the leading glyphs stay random)
//            + [16..29] 14 field bytes, XORed with a public mask stream derived from the salt before encoding.
// The mask is not secret (the salt is also in the header); it turns fixed zero bytes like
// the 0xDE02 magic, all-zero tier bytes and length high bits into random-looking values,
// avoiding a run of identical glyphs at the start of the Base1024 output.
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
    throw new Error('Envelope salt must be 16 bytes');
  }
  const bytes = new Uint8Array(ENVELOPE_HEADER_BYTES);
  bytes.set(header.salt, 0);

  const fields = new Uint8Array(ENVELOPE_FIELD_BYTES);
  fields[0] = ENVELOPE_MAGIC_HI;
  fields[1] = ENVELOPE_VERSION;
  fields[2] = header.hasPassword ? 1 : 0;   // only bit0; other bits must be 0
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

// Parse the public header at the start of the ciphertext; return null if it is not a valid envelope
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

  // [0..15] plaintext salt; [16..29] fields recovered via the salt-derived mask stream
  const salt = raw.slice(0, 16);
  const fields = new Uint8Array(ENVELOPE_FIELD_BYTES);
  for (let i = 0; i < ENVELOPE_FIELD_BYTES; i++) {
    fields[i] = raw[16 + i] ^ envelopeFieldStreamByte(salt, i);
  }
  if (fields[0] !== ENVELOPE_MAGIC_HI || fields[1] !== ENVELOPE_VERSION) return null;

  if ((fields[2] & 0xFE) !== 0) return null;   // flags: only bit0 allowed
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
    // Internal only: the public header alphabet (not a UI option / selectable version)
    'header-alphabet': 'header-alphabet.json'
  };
  const fileName = versionMap[versionKey];
  if (!fileName) {
    throw new Error(`Invalid or unmapped emoji version key: ${versionKey}`);
  }
  // Assuming the assets directory is relative to the HTML file in browser or project root in Node
  const filePath = `./assets/emoji/${fileName}`; 

  // Return a copy on cache hit (avoids re-fetch/re-parse across multiple operations)
  if (emojiLibraryCache[versionKey]) {
    return emojiLibraryCache[versionKey].slice();
  }

  try {
    let emojiArray;
    // Browser environment
    if (typeof window !== 'undefined') {
      if (isFileProtocol() || typeof fetch === 'undefined') {
        // file://: fetch/XHR is blocked by CORS, so load the .js mirror via a <script> tag instead
        emojiArray = await loadEmojiLibraryViaScriptTag(versionKey, filePath);
      } else {
        try {
          const response = await fetch(filePath);
          if (!response.ok) {
            throw new Error(`HTTP error! status: ${response.status} fetching ${filePath}`);
          }
          emojiArray = await response.json();
        } catch (fetchError) {
          // fetch failed (e.g. special hosting): fall back to the <script> tag channel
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
 * Average glyph byte size of the body alphabet for the current version/base (the cheapest baseN glyphs).
 * Same rule as the worker's getCostOrderedIndices; used only for UI size prediction.
 * @param {string} versionKey Emoji version key, e.g. 'Emoji-v4.0'
 * @param {number} baseN The base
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
 * Warm up on page load: fetch the public header alphabet + current library, create the persistent Worker,
 * and register the library — moving the one-time first-input initialization to page load so the first
 * encryption no longer waits. A failed warm-up does not block the page — lazy loading still backs it up.
 * @param {string} versionKey Current Emoji version key, e.g. 'Emoji-v12.0'
 */
async function preloadEmojiLibraryForCurrentVersion(versionKey) {
  try {
    // Public header alphabet (for header encoding) + current library, each fetched/parsed only once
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
    // A failed warm-up does not block the page; the first real use still lazily initializes
  }
}

/**
 * Derive the master key material for a KDF tier.
 * - PBKDF2: iterations come from the UI/header
 * - Argon2id: take KDF_PARAMS by tier (32..1024 MiB memory, t=3 / p=1)
 * @param {string} password
 * @param {Uint8Array} kdfSalt 21 bytes: 16 salt + 4 tiers + KDF tier
 * @param {object} params Contains kdfIndex; PBKDF2 also needs iterations
 * @param {function} onProgress
 * @returns {Promise<ArrayBuffer>} 32-byte key material
 */
async function deriveKeyMaterial(password, kdfSalt, params, onProgress) {
  const kdfKey = ENVELOPE_KDF_KEYS[params.kdfIndex];
  if (!kdfKey) {
    throw new Error(`Unknown KDF tier: ${params.kdfIndex}`);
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
 * @param {string} options.selectedKdf - 'PBKDF2' | 'Argon2id' (default PBKDF2)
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

  // 1. Options -> parameters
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
    throw new Error(`Unknown Emoji library version: ${emojiVersionKey}`);
  }
  const kdfIndex = ENVELOPE_KDF_KEYS.indexOf(selectedKdf);
  if (kdfIndex < 0) {
    throw new Error(`Unknown KDF option: ${selectedKdf}`);
  }

  // 2. Load the library
  let emojiLibrary;
  try {
      emojiLibrary = await loadEmojiLibrary(emojiVersionKey);
  } catch (error) {
      throw new Error(`Failed to load emoji library for version ${emojiVersionKey}: ${error.message}`);
  }
   
  if (!emojiLibrary || emojiLibrary.length === 0) {
       throw new Error(`Loaded emoji library for ${emojiVersionKey} is empty or invalid.`);
  }
  
  // Capacity fallback: if the chosen base exceeds the library size, silently drop to the largest fitting base.
  // The UI already makes Base2048 and v4.0 mutually exclusive, so this is rarely hit;
  // the downgraded tier is written into the header so decryption still works.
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

  // 3. Return the tiers and library the envelope header needs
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
 * Try the persistent Worker first; fall back to a one-shot Worker on failure
 * @param {string} taskName The task to execute ('pbkdf2', 'encrypt', etc.)
 * @param {object} taskData The data needed for the task
 * @param {function(string, number)} onProgress Progress callback (task, progress)
 * @returns {Promise<any>} Promise resolving with the task result
 */
async function callWorker(taskName, taskData, onProgress = () => {}, extraProgressTasks = null) {
  // With the persistent worker, each library version is registered once; later tasks only send libraryKey,
  // avoiding a structured clone of thousands of strings on every operation/live preview.
  // (The one-shot worker fallback keeps the old behavior: emojiLibrary is sent with each task.)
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

  // Try the persistent Worker first
  if (persistentWorker && workerReady) {
    return callWorkerPersistent(taskName, taskData, onProgress, extraProgressTasks);
  }
  
  
  // Fall back to a new Worker (via Blob URL under file://, see createWorkerCompat)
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
    // Note: payloadBytesBuffer must never be listed in transferables.
    // It comes from the UI encryption cache (encryptState.cachedInputData.bytes); transferring would
    // detach it and later option changes/re-encryption would throw "ArrayBuffer at index 0 is already detached".
    // One structured-clone copy is far cheaper than invalidating the cache after one encryption.
    if (taskData.ciphertext) {
      transferables.push(taskData.ciphertext);
    }
    
    // Special optimization for large-string tasks
    if (taskName === 'extractSaltFromEmojiString' && taskData.emojiString) {
      // For salt-extraction, check the string length first
      // If very long, only send the tail to the Worker to avoid unnecessary data transfer
      const maxLength = taskData.maxLength || 100000;
      if (taskData.emojiString.length > maxLength * 1.5) {
        // If the string exceeds 1.5x the max processing length, only send the tail
        messageData.emojiString = taskData.emojiString.slice(-maxLength);
        messageData.originalLength = taskData.emojiString.length; // keep the original length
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
 * Encryption entry point (envelope v4).
 * @param {object} input Content to encrypt { filename, isBinary, text?, bytes?, base64? }
 * @param {string} password User password (may be empty)
 * @param {object} options UI options
 * @param {function(number):void} [onProgress] Progress callback
 * @returns {Promise<string|object>} Ciphertext string (chunked object for very large inputs)
 */
async function encrypt(input, password, options, onProgress = () => {}) {
    onProgress(0);

    // Unified progress mapping: each stage is weighted by real cost (total 100), monotonically increasing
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

        // A unique random salt per ciphertext (128 bit, CSPRNG)
        const salt = secureRandomBytes(16);
        // Header tiers are folded into the KDF salt: tampering any field derives a different key -> AEAD fails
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

        // Empty password = not confidential: use a public constant (About explains this)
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

        // The payload (filename/type/raw bytes) is packed, compressed and encrypted inside the worker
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

        // Public header: 30 bytes -> 24 glyphs (Base1024, frozen 1024-glyph alphabet)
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
        // Small delay so the UI can render the 100% state
        await new Promise(resolve => setTimeout(resolve, 100));

        return finalResult;
    } catch (error) {
        console.error("--- Encryption Process Failed ---", error);
        // Never report 100% on failure: the UI resets to 0% (see index.js failProgress)
        throw error;
    }
}
/**
 * Decryption entry point (envelope v4).
 * @param {string|null} finalEmojiString Full ciphertext (null for streaming decryption)
 * @param {string} password User password (may be empty)
 * @param {object} options UI options (fallback display only; the header is authoritative)
 * @param {function} [onProgress] Progress callback
 * @param {object|null} envelope Pre-parsed header (optional; otherwise parsed from the ciphertext)
 * @param {object|null} streamSource Streaming file source { file, totalBytes, headText }
 * @returns {Promise<{content:string, filename:string, isBase64Binary:boolean}>}
 */
async function decrypt(finalEmojiString, password, options, onProgress = () => {}, envelope = null, streamSource = null) {
    // Ensure the persistent Worker is initialized to reduce jank during decryption
    if (!persistentWorker || !workerReady) {
        await initializePersistentWorker();
    }

    if (window.updateSubtitle) {
        window.updateSubtitle("Decrypting...");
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
        // 1. Parse the public header (first 24 glyphs; streaming uses the file's head text)
        let header = envelope;
        if (!header) {
            const alphabet = await getEnvelopeHeaderAlphabet();
            const source = finalEmojiString || (streamSource && streamSource.headText) || '';
            if (!source) throw new Error('No ciphertext content to parse');
            header = decodeEnvelopeHeader(source, alphabet);
        }
        if (!header) throw new Error('INVALID_CIPHER');
        report('header', 100);

        // 2. The password flag is in the header: report a missing password before decoding everything
        if (header.hasPassword && (!password || password.length === 0)) {
            throw new Error('PASSWORD_REQUIRED');
        }

        // 3. Library (version comes from the public header)
        const emojiLibrary = await loadEmojiLibrary(header.versionKey);
        if (!emojiLibrary || emojiLibrary.length === 0) {
            throw new Error(`Failed to load emoji library for ${header.versionKey}`);
        }

        // 4. Derive the key (salt = 16-byte random salt + 5 header tiers incl. KDF)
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

        // 5. Decode + decrypt
        let result;
        if (streamSource) {
            // Streaming: skip the leading 24 glyphs (header) and truncate by the recorded byte length
            await callWorker('decryptStreamInit', {
                baseN: header.baseN,
                libraryKey: header.versionKey,
                emojiLibrary,
                realIndices: derivedKeysAndSeeds.emojiSeedRealIndices,
                skipChars: ENVELOPE_HEADER_CHARS,
                byteLimit: header.bodyLength
            }, () => {});

            const chunkBytes = 8 * 1024 * 1024; // 8MB of raw text per chunk
            const decoder = new TextDecoder('utf-8');
            let offset = 0;
            const totalBytes = streamSource.totalBytes || 0;
            while (offset < totalBytes) {
                const end = Math.min(offset + chunkBytes, totalBytes);
                const arrayBuf = await new Promise((res, rej) => {
                    const fr = new FileReader();
                    fr.onload = () => res(fr.result);
                    fr.onerror = () => rej(fr.error || new Error('Failed to read chunk'));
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

        // 6. Report 100% only after the result is actually produced
        report('finalize', 50);
        onProgress(100);

        return {
            content: result.content,
            bytes: result.contentBytes || null,
            filename: result.filename,
            isBase64Binary: !!result.isBinary,
            // Ciphertext has no password but the user entered one: a public constant is used, so it changes nothing.
            // Return a flag so the UI can clearly state the password was ignored.
            passwordIgnored: !header.hasPassword && !!password && password.length > 0
        };
    } catch (error) {
        console.error("--- Decryption Process Failed ---", error);
        // Never report 100% on failure (wrong/missing password, bad format, etc.)
        throw error;
    }
}

/**
 * Extract encryption parameters from the input text in the Worker
 * @param {string} inputContent Text to extract parameters from
 * @param {function} onProgress Progress callback
 * @returns {Promise<Object|null>} Extracted parameters or null
 */
/**
 * Parse the public header at the ciphertext start (pure main-thread, 24 glyphs, no worker needed)
 * @param {string} inputContent Ciphertext (or its leading part)
 * @param {function} onProgress Progress callback
 * @returns {Promise<Object|null>} { selectedAlgorithm, ..., hasPassword, header } or null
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
      // Pass the KDF tier from the header so setDecryptionOptions can restore
      // Argon2id (e.g. Maximum) instead of falling back to PBKDF2.
      selectedKdf: header.kdfKey,
      hasPassword: header.hasPassword,
      header
    };
  } catch (error) {
    console.error("Failed to parse ciphertext header:", error);
    return null;
  }
}

/**
 * Asynchronously decode Base64 to Unicode in the Worker
 * @param {string} base64String The Base64 string to decode
 * @param {function} [onProgress] Optional progress callback (currently unused, kept for API stability)
 * @returns {Promise<string>} The decoded Unicode string
 */
async function base64ToUnicodeInWorker(base64String, onProgress = () => {}) {
  try {
    // Ensure the Worker is initialized
    if (!persistentWorker) {
      await initializePersistentWorker();
    }
    
    // The persistent Worker generally handles very large strings better
    // Use the persistent Worker for the task
    return await callPersistentWorker({
      task: 'base64ToUnicodeTask',
      base64String: base64String
    }, [/* no transferables */]);
  } catch (error) {
    console.error("Worker Base64 decode failed:", error);
    throw error; // rethrow so upper layers can handle it
  }
}

/**
 * Asynchronously encode Unicode to Base64 in the Worker
 * @param {string} unicodeString The Unicode string to encode
 * @param {function} [onProgress] Optional progress callback (currently unused, kept for API stability)
 * @returns {Promise<string>} The encoded Base64 string
 */
async function unicodeToBase64InWorker(unicodeString, onProgress = () => {}) {
  try {
    // Ensure the Worker is initialized
    if (!persistentWorker) {
      await initializePersistentWorker();
    }
    
    // The persistent Worker generally handles very large strings better
    // Use the persistent Worker for the task
    return await callPersistentWorker({
      task: 'unicodeToBase64Task',
      unicodeString: unicodeString
    }, [/* no transferables */]);
  } catch (error) {
    console.error("Worker Unicode-to-Base64 encode failed:", error);
    throw error; // rethrow so upper layers can handle it
  }
}

/**
 * Asynchronously extract the salt from an emoji string in the Worker
 * @param {string} emojiString The emoji string
 * @param {number} maxLength Max length; longer strings only process the tail
 * @param {function} onProgress Progress callback
 * @returns {Promise<Object>} Extracted salt info
 */

// Export the needed functions for use in index.js
// Note: this pattern works for classic scripts; if you switch to ES modules,
// these functions may need to be attached to the window object instead
if (typeof window !== 'undefined') {
  window.base64ToUnicodeInWorker = base64ToUnicodeInWorker;
  window.unicodeToBase64InWorker = unicodeToBase64InWorker;
  window.binaryToBase64InWorker = binaryToBase64InWorker;
  window.base64ToBinaryInWorker = base64ToBinaryInWorker;
  window.extractEncryptionParametersInWorker = extractEncryptionParametersInWorker;
  window.createWorkerCompat = createWorkerCompat; // used by index.js to create uploadWorker

  // Send pause/resume/stop control to the persistent worker
  window.__sendWorkerControl = function (action) {
    if (persistentWorker && workerReady) {
      try { persistentWorker.postMessage({ type: 'control', action: action }); return true; }
      catch (e) { console.error('Failed to send control message:', e); }
    }
    return false;
  };

  // Under file:// the worker source can only be loaded asynchronously via a <script> tag,
  // so preload it on page open and the first operation won't have to wait.
  // (Under http/https, new Worker() loads the file directly, no preload needed.)
  if (isFileProtocol()) {
    loadScriptFileOnce('./src/js/worker-sources.js').catch((err) => {
      console.warn('Preload of worker-sources.js failed (will retry on first use):', err);
    });
  }
}

/**
 * Use the persistent Worker instead of the old callWorker function
 * Keep the same interface for compatibility with existing callers
 * @param {string} taskName Task name
 * @param {object} taskData Task data
 * @param {function} onProgress Progress callback
 * @returns {Promise<any>} Worker operation result
 */
async function callWorkerPersistent(taskName, taskData, onProgress = () => {}, extraProgressTasks = null) {
  // Ensure the Worker is initialized
  if (!persistentWorker) {
    await initializePersistentWorker();
  }
  
  if (!persistentWorker || !workerReady) {
    throw new Error('Worker unavailable');
  }
  
  // Set the progress callback (in addition to this task, optionally forward subtask progress
  // such as baseN from combineBaseN or hkdf from deriveCipherKeyAndAlphabet)
  const forwardTasks = new Set([taskName, ...(extraProgressTasks || [])]);
  const originalUpdateProgress = window.updateProgress;
  window.updateProgress = function(task, progress, subtask, compressionInfo) {
    if (forwardTasks.has(task)) {
      onProgress(task, progress, subtask, compressionInfo);
    }
    // Keep the original handler
    if (originalUpdateProgress) {
      originalUpdateProgress(task, progress, subtask, compressionInfo);
    }
  };
  
  try {
    // Prepare the message to send to the Worker
    const messageData = {
      task: taskName,
      ...taskData
    };
    
    // Identify transferable objects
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
    // Note: payloadBytesBuffer must never be listed in transferables.
    // It comes from the UI encryption cache (encryptState.cachedInputData.bytes); transferring would
    // detach it and later option changes/re-encryption would throw "ArrayBuffer at index 0 is already detached".
    // One structured-clone copy is far cheaper than invalidating the cache after one encryption.
    if (taskData.ciphertext) {
      transferables.push(taskData.ciphertext);
    }
    
    // Special optimization for the salt-extraction task
    if (taskName === 'extractSaltFromEmojiString' && taskData.emojiString) {
      const maxLength = taskData.maxLength || 100000;
      if (taskData.emojiString.length > maxLength * 1.5) {
        messageData.emojiString = taskData.emojiString.slice(-maxLength);
        messageData.originalLength = taskData.emojiString.length;
      }
    }
    
    // Call the persistent Worker
    const result = await callPersistentWorker(messageData, transferables);
    
    // Restore the original updateProgress
    window.updateProgress = originalUpdateProgress;
    
    return result;
  } catch (error) {
    // Restore the original updateProgress
    window.updateProgress = originalUpdateProgress;
        throw error;
    }
}
