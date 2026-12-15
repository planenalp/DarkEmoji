// Worker script for handling intensive cryptographic operations
// This includes BaseN encoding, PBKDF2 key derivation, and other CPU-intensive tasks

// Argon2id implementation (argon2-browser bundle; the WASM is inlined as base64, so blob workers work too).
// - http/https: importScripts loads src/js/argon2-bundled.min.js
// - file://: createWorkerCompat injects the same source as a prefix, so the global already exists
if (typeof self.argon2 === 'undefined') {
  try {
    if (typeof importScripts === 'function') {
      importScripts('./argon2-bundled.min.js');
    }
  } catch (error) {
    // Silently degrade: a clear error is only raised if Argon2id is actually chosen
  }
}

// Library cache: the main thread sends each library once (registerEmojiLibrary); later tasks only send libraryKey;
// calls that carry emojiLibrary directly are also supported (e.g. the one-shot worker fallback).
const __emojiLibraryCache = Object.create(null);
function resolveEmojiLibrary(data) {
  if (data && Array.isArray(data.emojiLibrary)) return data.emojiLibrary;
  const key = data && data.libraryKey;
  const lib = key ? __emojiLibraryCache[key] : null;
  if (!lib) {
    throw new Error('Library not registered in worker' + (key ? ' (libraryKey=' + key + ')' : ', and no emojiLibrary provided'));
  }
  return lib;
}

// Alphabet order: glyphs sorted by UTF-8 byte length ascending (ties keep library order, i.e. codepoint order).
// Encrypt and decrypt compute the exact same order over the same library and take the first baseN as the body alphabet.
// Cheapest glyphs = fewest bytes per glyph, hence smallest ciphertext; the order is a public rule, independent of the key.
const __alphabetOrderCache = Object.create(null);
function getCostOrderedIndices(libraryKey, emojiLibrary) {
  const key = libraryKey || '';
  const cached = key ? __alphabetOrderCache[key] : null;
  if (cached && cached.library === emojiLibrary && cached.order.length === emojiLibrary.length) {
    return cached.order;
  }
  const encoder = new TextEncoder();
  const byteLengths = new Uint8Array(emojiLibrary.length);
  for (let i = 0; i < emojiLibrary.length; i++) {
    byteLengths[i] = encoder.encode(emojiLibrary[i]).length;
  }
  const order = new Array(emojiLibrary.length);
  for (let i = 0; i < emojiLibrary.length; i++) order[i] = i;
  order.sort((a, b) => byteLengths[a] - byteLengths[b] || a - b);
  if (key) __alphabetOrderCache[key] = { library: emojiLibrary, order };
  return order;
}

// Pure-JS ChaCha20-Poly1305 (@noble/ciphers bundle).
// - http/https: the worker uses importScripts to load src/js/chacha20-poly1305.js
// - file://: a Blob worker cannot importScripts relative paths, so createWorkerCompat
//   injects the same source as a prefix; the global already exists, no loading needed.
if (typeof self.__darkEmojiChacha === 'undefined') {
  try {
    if (typeof importScripts === 'function') {
      importScripts('./chacha20-poly1305.js');
    }
  } catch (error) {
    // Silently degrade: a clear error is only raised when ChaCha is actually used and no native impl is available
  }
}


// base64 -> raw bytes (chunked atob, avoids one giant intermediate string)
function base64ToBytesWorker(base64) {
  const clean = base64.replace(/\s+/g, '');
  const out = new Uint8Array(Math.floor((clean.length * 3) / 4) + 3);
  const CHUNK = 4 * 1024 * 1024; // 4M base64 chars per chunk (multiple of 4)
  let written = 0;
  for (let i = 0; i < clean.length; i += CHUNK) {
    const part = clean.slice(i, Math.min(i + CHUNK, clean.length));
    const bin = atob(part);
    for (let j = 0; j < bin.length; j++) out[written++] = bin.charCodeAt(j);
  }
  return out.subarray(0, written);
}

// Convert a Uint8Array to a string using TextDecoder
function uint8ArrayToString(uint8Array) {
  return new TextDecoder().decode(uint8Array);
}

// Convert a string to a Uint8Array using TextEncoder
function stringToUint8Array(str) {
  return new TextEncoder().encode(str);
}

/**
 * Compress data with GZIP
 * @param {Uint8Array} data Data to compress
 * @returns {Promise<Uint8Array>} The compressed data
 */
async function compressWithGzip(data) {
  try {
    const cs = new CompressionStream('gzip');
    const writer = cs.writable.getWriter();
    writer.write(data);
    writer.close();
    
    const output = [];
    const reader = cs.readable.getReader();
    
    let totalLength = 0;
    while (true) {
      const { value, done } = await reader.read();
      if (done) break;
      output.push(value);
      totalLength += value.length;
    }
    
    // Merge all chunks
    const result = new Uint8Array(totalLength);
    let offset = 0;
    for (const chunk of output) {
      result.set(chunk, offset);
      offset += chunk.length;
    }
    
    return result;
  } catch (error) {
    console.error('GZIP compression failed:', error);
    throw error;
  }
}

/**
 * Compress data with Deflate
 * @param {Uint8Array} data Data to compress
 * @returns {Promise<Uint8Array>} The compressed data
 */
async function compressWithDeflate(data) {
  try {
    const cs = new CompressionStream('deflate');
    const writer = cs.writable.getWriter();
    writer.write(data);
    writer.close();
    
    const output = [];
    const reader = cs.readable.getReader();
    
    let totalLength = 0;
    while (true) {
      const { value, done } = await reader.read();
      if (done) break;
      output.push(value);
      totalLength += value.length;
    }
    
    // Merge all chunks
    const result = new Uint8Array(totalLength);
    let offset = 0;
    for (const chunk of output) {
      result.set(chunk, offset);
      offset += chunk.length;
    }
    
    return result;
  } catch (error) {
    console.error('Deflate compression failed:', error);
    throw error;
  }
}

/**
 * Pick the best compression algorithm automatically and compress
 * @param {Uint8Array} data Data to compress
 * @returns {Promise<{compressedData: Uint8Array, algorithm: string, compressionRatio: number}>} Compression result
 */

// ---------- Streaming decryption: decode while reading, avoid keeping an (possibly GB-sized) ciphertext string ----------
// Design notes:
//  * Each pass only processes grapheme clusters up to (but not including) the block tail, keeping KEEP UTF-16 units back,
//    so even if the cut lands mid-emoji (ZWJ sequences are up to ~35 units), the next block reassembles it correctly.
//  * The bit/byte buffers carry across blocks; block boundaries need not align with byte boundaries.
//  * The public header is at the file start: skip the fixed 24 glyphs and truncate by the recorded byte length.
let streamDecodeSession = null;

function createEmojiStreamDecoder(realIndices, emojiLibrary, base, cooperative = false, options = {}) {
  const bitsPerChar = Math.log2(base);
  if (!Number.isInteger(bitsPerChar)) {
    throw new Error(`Base ${base} is not a power of 2.`);
  }
  const alphabet = realIndices.map(i => emojiLibrary[i]);
  const indexMap = new Map();
  for (let i = 0; i < alphabet.length; i++) indexMap.set(alphabet[i], i);

  const segmenter = new Intl.Segmenter(undefined, { granularity: 'grapheme' });
  const mask = (1 << bitsPerChar) - 1;
  const KEEP = 256; // keep this many trailing units (far more than any single grapheme cluster)
  const skipChars = Math.max(0, options.skipChars || 0); // skip the leading public-header glyphs
  let graphemesSeen = 0;

  let pending = '';
  let buf = new Uint8Array(1 << 20);
  let byteIndex = 0, bitBuffer = 0, bitCount = 0, consumed = 0, matched = 0, skipped = 0;

  const ensure = (need) => {
    if (need <= buf.length) return;
    let n = buf.length;
    while (n < need) n = Math.ceil(n * 1.5) + 1024;
    const bigger = new Uint8Array(n);
    bigger.set(buf.subarray(0, byteIndex));
    buf = bigger;
  };

  const feed = (seg) => {
    if (graphemesSeen < skipChars) { graphemesSeen++; return; }
    graphemesSeen++;
    const v = indexMap.get(seg);
    if (v === undefined) { skipped++; return; }
    matched++;
    bitBuffer = (bitBuffer << bitsPerChar) | v;
    bitCount += bitsPerChar;
    while (bitCount >= 8) {
      const shift = bitCount - 8;
      ensure(byteIndex + 1);
      buf[byteIndex++] = (bitBuffer >> shift) & 0xFF;
      bitBuffer &= ((1 << shift) - 1);
      bitCount = shift;
    }
  };

  const stats = () => ({ bytes: byteIndex, matched, skipped });

  // Process pending synchronously (used by the encrypt self-check; must not await or it slows the loop)
  const pushSync = (text) => {
    pending += text;
    if (pending.length <= KEEP * 2) return;
    const keepFrom = pending.length - KEEP;
    const segs = [];
    let pos = 0;
    for (const x of segmenter.segment(pending)) {
      const seg = x.segment;
      if (pos + seg.length > keepFrom) break;
      segs.push(seg);
      pos += seg.length;
    }
    for (const seg of segs) { feed(seg); consumed += seg.length; }
    pending = pending.slice(pos);
  };

  const finishSync = (byteLimit) => {
    for (const x of segmenter.segment(pending)) {
      const seg = x.segment;
      feed(seg); consumed += seg.length;
    }
    pending = '';
    const end = (typeof byteLimit === 'number' && byteLimit >= 0) ? Math.min(byteIndex, byteLimit) : byteIndex;
    return buf.subarray(0, end);
  };

  if (!cooperative) {
    return { push: pushSync, finish: finishSync, stats };
  }

  // Cooperative (streaming decrypt): yield periodically so pause/resume/stop works
  const drainCooperative = async () => {
    const keepFrom = pending.length - KEEP;
    let pos = 0;
    for (const x of segmenter.segment(pending)) {
      const seg = x.segment;
      if (pos + seg.length > keepFrom) break;
      feed(seg); consumed += seg.length; pos += seg.length;
      if ((matched & 0x3FFFF) === 0) await __coopYield();
    }
    pending = pending.slice(pos);
  };

  const finishCooperative = async (byteLimit) => {
    for (const x of segmenter.segment(pending)) {
      const seg = x.segment;
      feed(seg); consumed += seg.length;
      if ((matched & 0x3FFFF) === 0) await __coopYield();
    }
    pending = '';
    const end = (typeof byteLimit === 'number' && byteLimit >= 0) ? Math.min(byteIndex, byteLimit) : byteIndex;
    return buf.subarray(0, end);
  };

  return {
    async push(text) {
      pending += text;
      if (pending.length <= KEEP * 2) return;
      await drainCooperative();
    },
    async finish(byteLimit) { return finishCooperative(byteLimit); },
    stats
  };
}

// ---- Pause / resume / stop control ----
// Idea: call __coopYield() periodically in hot loops, yielding the event loop via setTimeout,
// so the worker can receive control messages from the main thread (no SharedArrayBuffer needed).
let __pauseRequested = false;
let __stopRequested = false;

function __resetControlFlags() {
  __pauseRequested = false;
  __stopRequested = false;
}

async function __coopYield() {
  if (__stopRequested) throw new Error('__STOPPED__');
  while (__pauseRequested && !__stopRequested) {
    await new Promise(resolve => setTimeout(resolve, 40));
  }
  if (__stopRequested) throw new Error('__STOPPED__');
  // Key: even without pause/stop, yield to the macrotask queue.
  // Otherwise awaiting an already-resolved promise only yields microtasks, and
  // the worker's message events (macrotasks) never run, so control messages are never processed.
  await new Promise(resolve => setTimeout(resolve, 0));
}


// Finish the remaining decryption for decoded body bytes: split IV -> AEAD decrypt -> decompress -> parse container.
// Shared by single-string and streaming decryption so both paths behave identically.
function uint8ArrayToBinaryString(bytes) {
  const CHUNK = 0x8000;
  let out = '';
  for (let i = 0; i < bytes.length; i += CHUNK) {
    out += String.fromCharCode.apply(null, bytes.subarray(i, i + CHUNK));
  }
  return out;
}

async function decryptDecodedBytes(combinedData, key, algorithm) {
  self.postMessage({ type: 'progress', task: 'decrypt', progress: 55, subtask: 'separating' });

  const ivLength = 12;
  if (combinedData.length < ivLength + 16) {
    throw new Error(`Decoded data too short (${combinedData.length} bytes) to extract IV and auth tag`);
  }
  const iv = combinedData.slice(0, ivLength);
  const ciphertext = combinedData.slice(ivLength);

  self.postMessage({ type: 'progress', task: 'decrypt', progress: 70, subtask: 'decrypting_start' });
  // The header records the body byte count; decode truncates exactly, no more trailing-0x00 retry
  const decrypted = await decryptData(ciphertext, key, iv, algorithm);
  await __coopYield();
  self.postMessage({ type: 'progress', task: 'decrypt', progress: 85, subtask: 'decrypting_complete' });

  // Plaintext = [0xDE,0x02][method] + compressed data. method is inside AEAD -> authenticated.
  const bytes = new Uint8Array(decrypted);
  if (!(bytes.length >= 3 && bytes[0] === 0xDE && bytes[1] === 0x02)) {
    throw new Error('Unsupported ciphertext format: missing envelope marker');
  }
  const method = bytes[2];
  let payload = bytes.subarray(3);

  self.postMessage({ type: 'progress', task: 'decrypt', progress: 90, subtask: 'decompressing_start' });
  if (method === 1) payload = await decompressData(payload, 'gzip');
  else if (method === 2) payload = await decompressData(payload, 'deflate');
  else if (method !== 0) throw new Error(`Unknown compression method marker: ${method}`);
  self.postMessage({ type: 'progress', task: 'decrypt', progress: 95, subtask: 'decompressing_complete' });

  // Container: [flags][nameLen u16 LE][name UTF-8][content]
  if (payload.length < 3) throw new Error('Payload too short: missing container header');
  const flags = payload[0];
  const nameLen = payload[1] | (payload[2] << 8);
  if (payload.length < 3 + nameLen) throw new Error('Corrupt payload: filename length out of bounds');
  const filename = new TextDecoder().decode(payload.subarray(3, 3 + nameLen)) || 'decrypted.txt';
  const contentBytes = payload.subarray(3 + nameLen);
  const isBinary = (flags & 1) === 1;

  // Binary: hand raw bytes back to the main thread (no base64, saves a 1.33x giant string)
  if (isBinary) {
    return { filename, isBinary: true, content: '', contentBytes: contentBytes.slice() };
  }
  return { filename, isBinary: false, content: new TextDecoder().decode(contentBytes) };
}

async function compressData(data) {
  try {
    self.postMessage({ type: 'progress', task: 'compress', progress: 0, subtask: 'starting' });
    
    // Report the original size
    const originalSize = data.length;
    self.postMessage({ 
      type: 'progress', 
      task: 'compress', 
      progress: 5, 
      subtask: 'preparing',
      compressionInfo: {
        originalSize: originalSize,
        message: `Preparing to compress ${originalSize} bytes of data`
      }
    });
    
    // Run both compression methods
    self.postMessage({ type: 'progress', task: 'compress', progress: 10, subtask: 'comparing' });
    // Serial, not Promise.all: holding both results at once doubles the buffer for large files,
    // which easily triggers OOM. Serial costs a bit more time but sharply lowers peak memory.
    await __coopYield(); // pause/stop support: check once before compressing
    const gzipData = await compressWithGzip(data);
    await __coopYield(); // yield between gzip and deflate (native compression cannot be interrupted)
    const deflateData = await compressWithDeflate(data);
    await __coopYield();
    
    self.postMessage({ type: 'progress', task: 'compress', progress: 70, subtask: 'selecting' });
    
    // Compute the compression ratio
    const gzipSize = gzipData.length;
    const deflateSize = deflateData.length;
    
    const gzipRatio = (1 - gzipSize / originalSize) * 100;
    const deflateRatio = (1 - deflateSize / originalSize) * 100;
    
    // Report the comparison of the two algorithms
    self.postMessage({ 
      type: 'progress', 
      task: 'compress', 
      progress: 80, 
      subtask: 'comparing_results',
      compressionInfo: {
        gzip: {
          size: gzipSize,
          ratio: gzipRatio.toFixed(2)
        },
        deflate: {
          size: deflateSize,
          ratio: deflateRatio.toFixed(2)
        }
      }
    });
    
    let result;
    let algorithm;
    let compressionRatio;

    // Pick the smallest of none / gzip / deflate.
    // Incompressible data (already-compressed files, random bytes, base64'd binary) can grow when compressed;
    // the old logic only chose between gzip/deflate and could pick a larger result; now none is allowed.
    const candidates = [
      { data, algorithm: 'none', size: originalSize, ratio: 0 },
      { data: gzipData, algorithm: 'gzip', size: gzipSize, ratio: gzipRatio },
      { data: deflateData, algorithm: 'deflate', size: deflateSize, ratio: deflateRatio }
    ];
    let best = candidates[0];
    for (const c of candidates) {
      if (c.size < best.size) best = c;
    }
    result = best.data;
    algorithm = best.algorithm;
    compressionRatio = best.ratio;
    
    // Finally report the chosen algorithm and ratio
    self.postMessage({ 
      type: 'progress', 
      task: 'compress', 
      progress: 100, 
      subtask: 'complete',
      compressionInfo: {
        algorithm: algorithm,
        originalSize: originalSize,
        compressedSize: result.length,
        compressionRatio: compressionRatio.toFixed(2),
        message: `Compression complete: ${algorithm} reduced data by ${compressionRatio.toFixed(2)}% (${originalSize} → ${result.length} bytes)`
      }
    });
    
    return {
      compressedData: result,
      algorithm,
      compressionRatio
    };
  } catch (error) {
    console.error('Compression failed:', error);
    // On compression failure, return the original data
    return {
      compressedData: data,
      algorithm: 'none',
      compressionRatio: 0
    };
  }
}

/**
 * BaseN encode function - Converts bytes to emoji string using selected base
 * @param {Uint8Array} bytes Input bytes to encode
 * @param {number} base Base to use (64, 128, 256, 512, etc.)
 * @param {string[]} alphabet Array of emoji characters to use as the encoding alphabet
 * @returns {string} The encoded emoji string
 */


/**
 * BaseN decode function - Converts emoji string back to bytes
 * @param {string} emojiString Input emoji string to decode
 * @param {number} base Base to use (64, 128, 256, 512, etc.)
 * @param {string[]} alphabet Array of emoji characters used as the encoding alphabet
 * @returns {Uint8Array} The decoded bytes
 */


/**
 * Derives a key using PBKDF2 with progress reporting
 * @param {string} password The password string
 * @param {string} saltString String salt kept for old callers (optional)
 * @param {number} iterations The number of iterations
 * @param {ArrayBuffer} saltBytes Binary salt (preferred; = 16-byte random salt + 4 header tier bytes)
 * @returns {Promise<ArrayBuffer>} The derived key material
 */
async function deriveKeyPBKDF2(password, saltString, iterations, saltBytes) {
  const passwordBuffer = stringToUint8Array(password);
  const saltBuffer = saltBytes ? new Uint8Array(saltBytes) : stringToUint8Array(saltString || '');
  if (saltBuffer.length === 0) {
    throw new Error('PBKDF2 salt must not be empty');
  }
  
  // Defensive iteration cap: normally iterations come from fixed options (up to 50M);
  // this guards against an abnormal/tampered absurd value freezing the browser.
  const PBKDF2_MAX_ITERATIONS = 100000000;
  if (!Number.isFinite(iterations) || iterations <= 0 || iterations > PBKDF2_MAX_ITERATIONS) {
    throw new Error(`Invalid iteration count: ${iterations} (allowed 1 - ${PBKDF2_MAX_ITERATIONS})`);
  }
  
  try {
    // Import the password as a key
    const keyMaterial = await crypto.subtle.importKey(
      'raw',
      passwordBuffer,
      { name: 'PBKDF2' },
      false,
      ['deriveBits']
    );
    
    // PBKDF2 cannot be chunked, so progress only reports start/done — no fake 25/50/75% via setTimeout.
    self.postMessage({ type: 'progress', task: 'pbkdf2', progress: 0 });
    
    // Run a single PBKDF2 operation covering all iterations at once
    const derivedBits = await crypto.subtle.deriveBits(
      {
        name: 'PBKDF2',
        salt: saltBuffer,
        iterations: iterations,
        hash: 'SHA-256'
      },
      keyMaterial,
      256 // 256 bits
    );
    
    // Final progress update
    self.postMessage({ type: 'progress', task: 'pbkdf2', progress: 100 });
    return derivedBits;
  } catch (error) {
    throw new Error(`PBKDF2 key derivation failed: ${error.message}`);
  }
}

/**
 * HKDF-Expand function for key derivation
 * @param {ArrayBuffer} ikm Input key material
 * @param {string} info Context info
 * @param {number} length Desired output length in bytes
 * @returns {Promise<ArrayBuffer>} The derived key
 */
async function hkdfExpand(ikm, info, length) {
  const infoBuffer = stringToUint8Array(info);
  const hashLen = 32; // SHA-256 output length
  const iterations = Math.ceil(length / hashLen);
  
  if (iterations > 255) {
    throw new Error("HKDF length too long, requires too many iterations.");
  }

  const okm = new Uint8Array(iterations * hashLen);
  let t = new Uint8Array(0);
  
  const hmacKey = await crypto.subtle.importKey(
    'raw',
    ikm,
    { name: 'HMAC', hash: 'SHA-256' },
    false,
    ['sign']
  );

  for (let i = 1; i <= iterations; i++) {
    const T_prev = t;
    const cBuffer = new Uint8Array([i]);

    const inputBuffer = new Uint8Array(T_prev.length + infoBuffer.length + cBuffer.length);
    inputBuffer.set(T_prev, 0);
    inputBuffer.set(infoBuffer, T_prev.length);
    inputBuffer.set(cBuffer, T_prev.length + infoBuffer.length);

    t = new Uint8Array(await crypto.subtle.sign('HMAC', hmacKey, inputBuffer));
    okm.set(t, (i - 1) * hashLen);
    
    // Report progress
    const progress = Math.floor((i / iterations) * 100);
    self.postMessage({ type: 'progress', task: 'hkdf', progress });
  }

  return okm.buffer.slice(0, length);
}

/* ==================== ChaCha20-Poly1305 dual-path implementation ====================
 * Goal: prefer the browser's native WebCrypto; fall back to the @noble/ciphers pure-JS implementation.
 *
 * Background (measured on Chrome/Chromium):
 *   - The name "ChaCha20-Poly1305" is recognized, but importKey('raw', ...) throws
 *     NotSupportedError: Unsupported import key format for algorithm
 *   - The working path is JWK import: { kty: 'oct', k: base64url(key) }, without an alg member
 *     (an alg member raises "alg member inconsistent")
 *   - Output matches RFC 8439: ciphertext || 16-byte tag
 * ==================================================================== */

const CHACHA_ALGORITHM_NAME = 'ChaCha20-Poly1305';
const CHACHA_NONCE_LENGTH = 12;
const CHACHA_KEY_LENGTH = 32;

// undefined = not probed yet; 'raw'/'jwk' = usable native import format; null = native unavailable
let nativeChaChaKeyFormat;

function toUint8Array(value) {
  if (value instanceof Uint8Array) return value;
  if (ArrayBuffer.isView(value)) {
    return new Uint8Array(value.buffer, value.byteOffset, value.byteLength);
  }
  if (value instanceof ArrayBuffer) return new Uint8Array(value);
  return new Uint8Array(value);
}

function toArrayBuffer(value) {
  const bytes = toUint8Array(value);
  if (bytes.byteOffset === 0 && bytes.byteLength === bytes.buffer.byteLength) {
    return bytes.buffer;
  }
  return bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength);
}

function bytesToBase64Url(bytes) {
  let binary = '';
  for (let i = 0; i < bytes.length; i++) {
    binary += String.fromCharCode(bytes[i]);
  }
  return btoa(binary).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

function getChaChaJsImpl() {
  const lib = self.__darkEmojiChacha;
  if (lib && typeof lib.chacha20poly1305 === 'function') {
    return lib.chacha20poly1305;
  }
  return null;
}

/**
 * Probe which key import format the browser's native ChaCha20-Poly1305 supports (cached)
 * @returns {Promise<'raw'|'jwk'|null>}
 */
async function detectNativeChaChaKeyFormat() {
  if (nativeChaChaKeyFormat !== undefined) return nativeChaChaKeyFormat;

  const probeKey = new Uint8Array(CHACHA_KEY_LENGTH); // all-zero key, used only to probe capability

  try {
    await crypto.subtle.importKey('raw', probeKey, CHACHA_ALGORITHM_NAME, false, ['encrypt']);
    nativeChaChaKeyFormat = 'raw';
    return nativeChaChaKeyFormat;
  } catch (error) {
    // Try JWK next
  }

  try {
    await crypto.subtle.importKey(
      'jwk',
      { kty: 'oct', k: bytesToBase64Url(probeKey) },
      CHACHA_ALGORITHM_NAME,
      false,
      ['encrypt']
    );
    nativeChaChaKeyFormat = 'jwk';
    return nativeChaChaKeyFormat;
  } catch (error) {
    nativeChaChaKeyFormat = null;
    return nativeChaChaKeyFormat;
  }
}

async function importNativeChaChaKey(key, usages) {
  const format = await detectNativeChaChaKeyFormat();
  if (!format) {
    throw new Error('Native ChaCha20-Poly1305 key import is unsupported in this browser');
  }
  const rawKey = toUint8Array(key);
  if (rawKey.byteLength !== CHACHA_KEY_LENGTH) {
    throw new Error(
      `ChaCha20-Poly1305 needs a ${CHACHA_KEY_LENGTH}-byte key, got ${rawKey.byteLength}`
    );
  }
  const keyData =
    format === 'raw' ? toArrayBuffer(rawKey) : { kty: 'oct', k: bytesToBase64Url(rawKey) };
  return crypto.subtle.importKey(format, keyData, CHACHA_ALGORITHM_NAME, false, usages);
}

async function nativeChaChaEncrypt(plaintext, key, nonce) {
  const cryptoKey = await importNativeChaChaKey(key, ['encrypt']);
  const ciphertext = await crypto.subtle.encrypt(
    { name: CHACHA_ALGORITHM_NAME, iv: toUint8Array(nonce) },
    cryptoKey,
    toUint8Array(plaintext)
  );
  return toArrayBuffer(ciphertext);
}

async function nativeChaChaDecrypt(ciphertext, key, nonce) {
  const cryptoKey = await importNativeChaChaKey(key, ['decrypt']);
  const plaintext = await crypto.subtle.decrypt(
    { name: CHACHA_ALGORITHM_NAME, iv: toUint8Array(nonce) },
    cryptoKey,
    toUint8Array(ciphertext)
  );
  return toArrayBuffer(plaintext);
}

function jsChaChaEncrypt(plaintext, key, nonce) {
  const impl = getChaChaJsImpl();
  if (!impl) {
    throw new Error('ChaCha20-Poly1305 JS fallback not loaded (missing chacha20-poly1305.js)');
  }
  // Pass copies: @noble/ciphers holds key/nonce by reference internally
  const cipher = impl(toUint8Array(key).slice(), toUint8Array(nonce).slice());
  return toArrayBuffer(cipher.encrypt(toUint8Array(plaintext)));
}

function jsChaChaDecrypt(ciphertext, key, nonce) {
  const impl = getChaChaJsImpl();
  if (!impl) {
    throw new Error('ChaCha20-Poly1305 JS fallback not loaded (missing chacha20-poly1305.js)');
  }
  const cipher = impl(toUint8Array(key).slice(), toUint8Array(nonce).slice());
  return toArrayBuffer(cipher.decrypt(toUint8Array(ciphertext)));
}

/**
 * Encrypt: native first, fall back to JS on failure
 * @returns {Promise<ArrayBuffer>} ciphertext || tag
 */
async function encryptChaCha20Poly1305(plaintext, key, nonce) {
  const format = await detectNativeChaChaKeyFormat();
  if (format) {
    try {
      const ciphertext = await nativeChaChaEncrypt(plaintext, key, nonce);
      return ciphertext;
    } catch (error) {
      console.warn(
        '[ChaCha20-Poly1305] native encrypt failed, falling back to JS:',
        error && error.message
      );
    }
  } else {
  }
  const ciphertext = jsChaChaEncrypt(plaintext, key, nonce);
  return ciphertext;
}

/**
 * Decrypt: native first, any native error falls back to JS (native failure usually means wrong password; JS is more precise)
 * @returns {Promise<ArrayBuffer>} Plaintext
 */
async function decryptChaCha20Poly1305(ciphertext, key, nonce) {
  const format = await detectNativeChaChaKeyFormat();
  let nativeError = null;
  if (format) {
    try {
      const plaintext = await nativeChaChaDecrypt(ciphertext, key, nonce);
      return plaintext;
    } catch (error) {
      nativeError = error;
      console.warn(
        '[ChaCha20-Poly1305] native decrypt failed, trying JS:',
        error && error.message
      );
    }
  }
  try {
    const plaintext = jsChaChaDecrypt(ciphertext, key, nonce);
    return plaintext;
  } catch (error) {
    const reason = nativeError
      ? `${nativeError.message} / ${error.message}`
      : error.message;
    throw new Error(`ChaCha20-Poly1305 decryption failed: ${reason}`);
  }
}

/**
 * Encrypts data using Web Crypto
 * @param {Uint8Array} plaintext Data to encrypt
 * @param {ArrayBuffer} key Encryption key
 * @param {string} algorithmName Algorithm to use
 * @returns {Promise<{iv: Uint8Array, ciphertext: ArrayBuffer}>} Encrypted data
 */
async function encryptData(plaintext, key, algorithmName, ivOverride) {
  let ivLength;
  let cryptoAlgorithm;

  if (algorithmName === 'AES-256-GCM') {
    ivLength = 12;
    cryptoAlgorithm = { name: 'AES-GCM' };
  } else if (algorithmName === CHACHA_ALGORITHM_NAME) {
    ivLength = CHACHA_NONCE_LENGTH;
    cryptoAlgorithm = { name: CHACHA_ALGORITHM_NAME };
  } else {
    throw new Error(`Unsupported encryption algorithm: ${algorithmName}`);
  }

  // A fixed IV can be injected for tests (production uses random); fall back to random on length mismatch
  const iv = (ivOverride instanceof Uint8Array && ivOverride.length === ivLength)
    ? ivOverride.slice()
    : crypto.getRandomValues(new Uint8Array(ivLength));

  // ChaCha20-Poly1305: native first + JS fallback (Chromium rejects raw key import for this algorithm)
  if (algorithmName === CHACHA_ALGORITHM_NAME) {
    self.postMessage({ type: 'progress', task: 'encrypt', progress: 50 });
    const ciphertext = await encryptChaCha20Poly1305(plaintext, key, iv);
    self.postMessage({ type: 'progress', task: 'encrypt', progress: 100 });
    return { iv, ciphertext };
  }
  
  try {
    const cryptoKey = await crypto.subtle.importKey(
      'raw',
      key,
      cryptoAlgorithm.name,
      false,
      ['encrypt']
    );
    
    // For large plaintexts, report progress as we process
    self.postMessage({ type: 'progress', task: 'encrypt', progress: 50 });
    
    const ciphertext = await crypto.subtle.encrypt(
      { name: cryptoAlgorithm.name, iv: iv },
      cryptoKey,
      plaintext
    );
    
    self.postMessage({ type: 'progress', task: 'encrypt', progress: 100 });
    return { iv, ciphertext };
  } catch (error) {
    throw new Error(`Encryption failed: ${error.message}`);
  }
}

/**
 * Compute the best chunk size from the input string length
 * @param {number} inputLength Input string length
 * @returns {{chunkSize: number, joinChunkSize: number}} Best processing and join chunk sizes
 */
// Post-encryption self-check switch: disable only for perf comparison; keep true in production
const SELF_CHECK_AFTER_ENCRYPT = true;
// Self-check only applies to inputs up to this many bytes (skipped for large files to avoid a second decode)
const SELF_CHECK_MAX_BYTES = 4 * 1024 * 1024;


/**
 * BaseN encoding (streaming): encode bytes directly into an emoji string, returning it in chunks.
 * @param {Uint8Array} bytes Byte data to encode
 * @param {number} baseN The base
 * @param {string[]} emojiLibrary The full emoji library
 * @param {number[]} realIndices Emoji indices used for BaseN encoding
 * @param {string} headerString Public-header glyphs (fixed 24, at the ciphertext front)
 * @returns {string} The final encrypted emoji string
 */
async function combineBaseN(bytes, baseN, emojiLibrary, realIndices, headerString) {
  // Encoding is fully streaming and returned chunk-by-chunk.
  // This keeps a single ciphertext string under V8's ~537M-char limit: a 100MB input yields ~800M chars,
  // only chunking avoids it; the chunks are still one continuous BaseN bit stream (header first), decoded sequentially.
  const bitsPerChar = Math.log2(baseN);
  if (!Number.isInteger(bitsPerChar)) {
    throw new Error(`Base ${baseN} is not a power of 2.`);
  }
  const alphabet = realIndices.map(i => emojiLibrary[i]).filter(e => e !== undefined);
  if (alphabet.length < baseN) {
    throw new Error(`Worker: Real emoji alphabet (size ${alphabet.length}) too small for Base${baseN}.`);
  }

  const CHUNK_CHARS = 4 * 1024 * 1024;      // ~4M chars per chunk
  const JOIN_THRESHOLD = 8 * 1024 * 1024;   // below this, still return a single string (old behavior)
  // Inputs over 4MB produce tens of millions of chars, so each chunk is posted to the main thread directly,
  // avoiding one final postMessage of a ~GB object (which would freeze/oom).
  const STREAM_TO_MAIN = bytes.length > 4 * 1024 * 1024;
  const mask = (1 << bitsPerChar) - 1;

  const chunks = [];
  // The public header (24 glyphs) always comes first; the body BaseN bit stream follows
  let buffer = headerString || '';
  let totalChars = 0;

  // Self-check: decode the ciphertext again with the same streaming decoder and compare byte-for-byte.
  // It costs roughly a second decode, which is heavy on large files (which already use the same streaming path),
  // so it is only enabled for small/medium inputs (4MB threshold; adjustable via SELF_CHECK_MAX_BYTES).
  // The self-check decode must skip the public header (24 glyphs) or those glyphs would be misread as body symbols
  const ENVELOPE_HEADER_GLYPHS = 24;
  const selfCheckDecoder = (SELF_CHECK_AFTER_ENCRYPT && bytes.length <= SELF_CHECK_MAX_BYTES)
    ? createEmojiStreamDecoder(realIndices, emojiLibrary, baseN, false, { skipChars: headerString ? ENVELOPE_HEADER_GLYPHS : 0 })
    : null;

  const flushChunk = () => {
    if (!buffer) return;
    if (selfCheckDecoder) selfCheckDecoder.push(buffer);
    totalChars += buffer.length;
    if (STREAM_TO_MAIN) {
      self.postMessage({ type: 'cipherChunk', data: buffer });
    } else {
      chunks.push(buffer);
    }
    buffer = '';
  };

  const appendGlyph = (g) => {
    buffer += g;
    if (buffer.length >= CHUNK_CHARS) flushChunk();
  };

  self.postMessage({ type: 'progress', task: 'baseN', progress: 0, subtask: 'starting_encoding' });

  let bitBuffer = 0, bitCount = 0;
  const totalBytes = bytes.length;
  const PROGRESS_STEP = Math.max(1, Math.floor(totalBytes / 20));

  for (let i = 0; i < totalBytes; i++) {
    if ((i & 0x3FFFF) === 0) await __coopYield(); // yield every ~256KB for responsive pause/stop
    bitBuffer = (bitBuffer << 8) | bytes[i];
    bitCount += 8;
    while (bitCount >= bitsPerChar) {
      const shift = bitCount - bitsPerChar;
      appendGlyph(alphabet[(bitBuffer >> shift) & mask]);
      bitBuffer &= ((1 << shift) - 1);
      bitCount = shift;
    }
    if (i % PROGRESS_STEP === 0) {
      self.postMessage({ type: 'progress', task: 'baseN', progress: Math.floor((i / totalBytes) * 100), subtask: 'encoding' });
    }
  }
  if (bitCount > 0) {
    appendGlyph(alphabet[(bitBuffer << (bitsPerChar - bitCount)) & mask]);
  }

  self.postMessage({ type: 'progress', task: 'baseN', progress: 95, subtask: 'finalizing' });

  // Self-check: reconstruct with the same streaming decode and compare byte-for-byte
  if (selfCheckDecoder) {
    const restorePost = self.postMessage;
    try {
      self.postMessage = () => {}; // suppress progress messages emitted by the self-check decode
      const tailChunk = buffer; // the last unflushed piece
      if (tailChunk) selfCheckDecoder.push(tailChunk);
      const expected = bytes;
      // The header records the exact byte count: after truncating to expected.length it must match byte-for-byte
      const back = selfCheckDecoder.finish(expected.length);
      let same = back.length === expected.length;
      if (same) {
        for (let i = 0; i < expected.length; i++) {
          if (back[i] !== expected[i]) { same = false; break; }
        }
      }
      if (!same) {
        throw new Error(`SELF_CHECK_FAILED: restored ${back.length} bytes, original ${expected.length} bytes (base=${baseN})`);
      }
    } finally {
      self.postMessage = restorePost;
    }
  }

  flushChunk(); // flush the final piece (including the salt)

  const finalLength = totalChars;
  self.postMessage({ type: 'progress', task: 'baseN', progress: 100, subtask: 'encoding_complete' });

  if (!STREAM_TO_MAIN && finalLength <= JOIN_THRESHOLD) {
    return chunks.join('');
  }
  // Non-streaming must return the chunks (still held by the worker); streaming already posted them
  return { chunks: STREAM_TO_MAIN ? [] : chunks, length: finalLength, isChunked: true, streamed: STREAM_TO_MAIN };
}

/**
 * Merge segmented encryption results
 * @param {string[]} segments Array of encrypted segment results
 * @param {string} separator Segment separator
 * @returns {string} The merged result
 */


/**
 * Merge segmented encryption results directly, without a separator
 * @param {string[]} segments Array of encrypted segment results
 * @returns {string} The merged result
 */


/**
 * Decompress data
 * @param {Uint8Array} compressedData Data to decompress
 * @param {string} algorithm Compression algorithm: 'gzip' or 'deflate'
 * @returns {Promise<Uint8Array>} The decompressed data
 */
async function decompressData(compressedData, algorithm) {
  try {
    self.postMessage({ type: 'progress', task: 'decompress', progress: 0, subtask: 'starting' });
    
    // Report the compressed data size
    const compressedSize = compressedData.length;
    self.postMessage({ 
      type: 'progress', 
      task: 'decompress', 
      progress: 10, 
      subtask: 'starting',
      compressionInfo: {
        compressedSize: compressedSize,
        message: `Preparing to decompress ${compressedSize} bytes of data with ${algorithm}`
      }
    });
    
    if (algorithm !== 'gzip' && algorithm !== 'deflate') {
      throw new Error(`Unsupported compression algorithm: ${algorithm}`);
    }
    
    // Create the decompression stream
    const ds = new DecompressionStream(algorithm);
    const writer = ds.writable.getWriter();
    writer.write(compressedData);
    writer.close();
    
    self.postMessage({ type: 'progress', task: 'decompress', progress: 30, subtask: 'processing' });
    
    // Read the decompressed output
    const output = [];
    const reader = ds.readable.getReader();
    
    let totalLength = 0;
    while (true) {
      const { value, done } = await reader.read();
      if (done) break;
      output.push(value);
      totalLength += value.length;
      
      // Update progress (an estimate only, since the final size is unknown)
      self.postMessage({ 
        type: 'progress', 
        task: 'decompress', 
        progress: 30 + Math.min(60, totalLength / (compressedSize * 2) * 60), 
        subtask: 'reading'
      });
    }
    
    // Merge all chunks
    const result = new Uint8Array(totalLength);
    let offset = 0;
    for (const chunk of output) {
      result.set(chunk, offset);
      offset += chunk.length;
    }
    
    // Finally report the decompression result
    self.postMessage({ 
      type: 'progress', 
      task: 'decompress', 
      progress: 100, 
      subtask: 'complete',
      compressionInfo: {
        algorithm: algorithm,
        compressedSize: compressedSize,
        decompressedSize: result.length,
        ratio: ((result.length / compressedSize) * 100).toFixed(2),
        message: `Decompression complete: ${algorithm} expanded data by ${((result.length / compressedSize) * 100).toFixed(2)}% (${compressedSize} → ${result.length} bytes)`
      }
    });
    
    return result;
  } catch (error) {
    console.error('Decompression failed:', error);
    throw error;
  }
}

/**
 * Decrypts data using Web Crypto
 * @param {ArrayBuffer} ciphertext Data to decrypt
 * @param {ArrayBuffer} key Decryption key
 * @param {Uint8Array} iv Initialization vector
 * @param {string} algorithmName Algorithm to use
 * @returns {Promise<ArrayBuffer>} Decrypted data
 */
async function decryptData(ciphertext, key, iv, algorithmName) {
  let cryptoAlgorithm;

  if (algorithmName === 'AES-256-GCM') {
    cryptoAlgorithm = { name: 'AES-GCM' };
  } else if (algorithmName === CHACHA_ALGORITHM_NAME) {
    cryptoAlgorithm = { name: CHACHA_ALGORITHM_NAME };
  } else {
    throw new Error(`Unsupported decryption algorithm: ${algorithmName}`);
  }

  // ChaCha20-Poly1305: native first + JS fallback
  if (algorithmName === CHACHA_ALGORITHM_NAME) {
    self.postMessage({ type: 'progress', task: 'decrypt', progress: 50 });
    return decryptChaCha20Poly1305(ciphertext, key, iv);
  }

  try {
    
    // Log the IV and the first few ciphertext bytes (helpful for debugging)
    
    // Import the key
    const cryptoKey = await crypto.subtle.importKey(
      'raw',
      key,
      cryptoAlgorithm.name,
      false,
      ['decrypt']
    );
    
    
    // Start decryption
    self.postMessage({ type: 'progress', task: 'decrypt', progress: 50 });
    
    let plaintext;
    try {
      // Extra try-catch to capture the specific decryption error
      plaintext = await crypto.subtle.decrypt(
        { name: cryptoAlgorithm.name, iv: iv },
        cryptoKey,
        ciphertext
      );
    } catch (specificError) {
      console.error("Web Crypto decryption failed:", specificError);
      // OperationError means AEAD verification failed: wrong key (wrong password) or altered/truncated data
      const reason =
        specificError && specificError.name === 'OperationError'
          ? 'AEAD verification failed (wrong password or corrupted data)'
          : `${specificError.name}: ${specificError.message || 'unknown error'}`;
      throw new Error(`Web Crypto decryption failed: ${reason}`);
    }
    
    // Log the decryption result
    if (plaintext.byteLength > 0) {
      const firstBytes = new Uint8Array(plaintext.slice(0, 8));
    }
    
    // Remove premature 100% reports; subtasks should not report 100% on their own
    // self.postMessage({ type: 'progress', task: 'decrypt', progress: 100 });
    
    return plaintext;
  } catch (error) {
    console.error("Decrypt function failed:", error.message, error.stack);
    // No longer wrap with a repeated "Decryption failed:" prefix, to avoid
    // nested messages like "Decryption failed: Web Crypto decryption failed: ..."
    if (error instanceof Error) throw error;
    throw new Error(String(error));
  }
}

/**
 * One-pass streaming BaseN decode (glyphs not in the alphabet are skipped).
 * Concatenating the whole string first would cost an extra full copy (hundreds of MB for hundreds of millions of chars),
 * so this merges into a single pass.
 * @returns {Uint8Array} The decoded bytes
 */
async function decodeBaseNFromEmojiString(inputString, realIndices, emojiLibrary, base, options = {}) {
  const bitsPerChar = Math.log2(base);
  if (!Number.isInteger(bitsPerChar)) {
    throw new Error(`Base ${base} is not a power of 2.`);
  }

  const alphabet = realIndices.map(i => emojiLibrary[i]);
  const indexMap = new Map();
  for (let i = 0; i < alphabet.length; i++) indexMap.set(alphabet[i], i);

  const segmenter = new Intl.Segmenter(undefined, { granularity: 'grapheme' });
  const mask = (1 << bitsPerChar) - 1;

  let result = new Uint8Array(Math.max(1024, Math.ceil((inputString.length / 2) * bitsPerChar / 8) + 16));
  const ensure = (need) => {
    if (need <= result.length) return;
    let next = result.length;
    while (next < need) next = Math.ceil(next * 1.5) + 1024;
    const bigger = new Uint8Array(next);
    bigger.set(result.subarray(0, byteIndex));
    result = bigger;
  };

  let bitBuffer = 0, bitCount = 0, byteIndex = 0, matched = 0, skipped = 0;
  // skipChars: skip the leading N glyphs (public header) without slicing a copy to save memory
  const skipChars = Math.max(0, options.skipChars || 0);
  const byteLimit = (typeof options.byteLimit === 'number' && options.byteLimit >= 0) ? options.byteLimit : Infinity;
  let graphemesSeen = 0;
  const totalUnitsForProgress = Math.max(1, inputString.length);
  let consumedUnits = 0;
  let lastReportedPct = -1;

  for (const { segment } of segmenter.segment(inputString)) {
    consumedUnits += segment.length;
    if (graphemesSeen < skipChars) { graphemesSeen++; continue; }
    graphemesSeen++;
    const value = indexMap.get(segment);
    if (value === undefined) { skipped++; continue; }
    matched++;

    bitBuffer = (bitBuffer << bitsPerChar) | value;
    bitCount += bitsPerChar;
    while (bitCount >= 8) {
      const shift = bitCount - 8;
      ensure(byteIndex + 1);
      result[byteIndex++] = (bitBuffer >> shift) & 0xFF;
      bitBuffer = bitBuffer & ((1 << shift) - 1);
      bitCount = shift;
    }

    // Report roughly every 1% so the bar doesn't stall on large ciphertexts
    if ((matched & 0x7FFFF) === 0) await __coopYield(); // pause/stop
    if ((matched & 0xFFFF) === 0) {
      const pct = Math.min(100, Math.floor((consumedUnits / totalUnitsForProgress) * 100));
      if (pct !== lastReportedPct) {
        lastReportedPct = pct;
        self.postMessage({ type: 'progress', task: 'baseNDecode', progress: pct, subtask: 'decoding' });
      }
    }
  }

  self.postMessage({ type: 'progress', task: 'baseNDecode', progress: 100, subtask: 'decoding_complete' });
  return result.subarray(0, Math.min(byteIndex, byteLimit));
}


self.onmessage = async function(e) {
  const data = e.data;
  if (data && data.type === 'control') {
    // Control messages (pause/resume/stop/reset) are handled even mid-task
    if (data.action === 'pause') __pauseRequested = true;
    else if (data.action === 'resume') __pauseRequested = false;
    else if (data.action === 'stop') { __stopRequested = true; __pauseRequested = false; }
    else if (data.action === 'reset') __resetControlFlags();
    return;
  }

  // Note: never reset the control flags at the start of every task —
  // otherwise a stop/pause clicked between streaming chunks would be swallowed by the next subtask.
  // Instead, the main thread explicitly sends {type:'control', action:'reset'} before each operation.

  try {

    // Register a library (the main thread sends each version's full library only once)
    if (data.task === 'registerEmojiLibrary') {
      if (!data.libraryKey || !Array.isArray(data.emojiLibrary)) {
        throw new Error('registerEmojiLibrary missing libraryKey / emojiLibrary');
      }
      __emojiLibraryCache[data.libraryKey] = data.emojiLibrary;
      delete __alphabetOrderCache[data.libraryKey];
      self.postMessage({ success: true, type: 'result', task: 'registerEmojiLibrary' });
    }

    // Handle PBKDF2 key derivation task
    else if (data.task === 'pbkdf2') {
      const { password, saltString, saltBytes, iterations } = data;

      self.postMessage({ type: 'progress', task: 'pbkdf2', progress: 0 });
      const keyMaterial = await deriveKeyPBKDF2(password, saltString, iterations, saltBytes);

      self.postMessage({
        success: true,
        result: keyMaterial,
        type: 'result',
        task: 'pbkdf2'
      }, [keyMaterial]);
    }

    // Handle encrypt task
    else if (data.task === 'encrypt') {
      const { payload, payloadBytesBuffer, key, algorithmName, iv: ivOverride } = data;

      self.postMessage({ type: 'progress', task: 'encrypt', progress: 0 });
      self.postMessage({ type: 'progress', task: 'encrypt', progress: 10, subtask: 'converting' });

      // 1. Assemble the container: [flags][nameLen u16 LE][name UTF-8][content]
      //    Text and binary are both stored as raw bytes (UTF-8 for text); no base64 anymore.
      const isBinary = !!(payload && payload.isBinary);
      let contentBytes;
      if (payloadBytesBuffer) {
        // File upload: raw bytes (text files go here too, marked "text" and restored as UTF-8 on decrypt)
        contentBytes = new Uint8Array(payloadBytesBuffer);
      } else if (isBinary) {
        if (payload && typeof payload.base64 === 'string') {
          contentBytes = base64ToBytesWorker(payload.base64);
        } else {
          throw new Error('Binary content missing');
        }
      } else {
        contentBytes = stringToUint8Array((payload && typeof payload.text === 'string') ? payload.text : '');
      }
      const nameBytes = stringToUint8Array((payload && payload.filename) || 'content.txt');
      if (nameBytes.length > 0xFFFF) throw new Error('Filename too long');
      const container = new Uint8Array(3 + nameBytes.length + contentBytes.length);
      container[0] = isBinary ? 1 : 0;
      container[1] = nameBytes.length & 0xFF;
      container[2] = (nameBytes.length >>> 8) & 0xFF;
      container.set(nameBytes, 3);
      container.set(contentBytes, 3 + nameBytes.length);

      // 2. Compress
      self.postMessage({ type: 'progress', task: 'encrypt', progress: 20, subtask: 'compressing' });
      const compressionResult = await compressData(container);

      const compressionInfo = {
        algorithm: compressionResult.algorithm,
        originalSize: container.length,
        compressedSize: compressionResult.compressedData.length,
        compressionRatio: compressionResult.compressionRatio.toFixed(2)
      };

      // 3. Plaintext = [0xDE,0x02][method] + compressed data (method inside AEAD, authenticated)
      const methodByte = compressionResult.algorithm === 'gzip' ? 1
        : compressionResult.algorithm === 'deflate' ? 2 : 0;
      const framed = new Uint8Array(3 + compressionResult.compressedData.length);
      framed[0] = 0xDE; framed[1] = 0x02; framed[2] = methodByte;
      framed.set(compressionResult.compressedData, 3);

      self.postMessage({
        type: 'progress',
        task: 'encrypt',
        progress: 40,
        subtask: 'encrypting',
        compressionInfo: compressionInfo
      });
      const { iv, ciphertext } = await encryptData(framed, key, algorithmName, ivOverride);
      await __coopYield();

      self.postMessage({ type: 'progress', task: 'encrypt', progress: 100 });

      self.postMessage({
        success: true,
        type: 'result',
        task: 'encrypt',
        result: {
          iv: iv.buffer,
          ciphertext: ciphertext,
          compressionInfo: compressionInfo
        }
      }, [iv.buffer, ciphertext]);
    }

    // Handle decrypt task
    else if (data.task === 'decrypt') {
      const {
        encryptedEmojiString,
        key,
        algorithm,
        baseN,
        realIndices,
        skipChars,
        bodyLength
      } = data;
      const emojiLibrary = resolveEmojiLibrary(data);

      self.postMessage({ type: 'progress', task: 'decrypt', progress: 0 });

      try {
        if (!encryptedEmojiString || encryptedEmojiString.length < 10) {
          throw new Error("Ciphertext too short or empty");
        }
        if (key.byteLength !== 32) {
          throw new Error(`Incorrect key length: ${key.byteLength} bytes, expected 32`);
        }

        self.postMessage({ type: 'progress', task: 'baseNDecode', progress: 0, subtask: 'decoding_start' });
        // Skip the leading public header and truncate by the recorded body length
        const combinedData = await decodeBaseNFromEmojiString(encryptedEmojiString, realIndices, emojiLibrary, baseN, {
          skipChars: skipChars || 0,
          byteLimit: bodyLength
        });
        self.postMessage({ type: 'progress', task: 'baseNDecode', progress: 100, subtask: 'decoding_complete' });

        const result = await decryptDecodedBytes(combinedData, key, algorithm);

        self.postMessage({ type: 'progress', task: 'decrypt', progress: 100, subtask: 'complete' });

        self.postMessage({
          success: true,
          type: 'result',
          task: 'decrypt',
          result
        }, result && result.contentBytes ? [result.contentBytes.buffer] : []);
      } catch (error) {
        console.error("Decryption failed:", error.message, "\nstack:", error.stack);
        self.postMessage({
          success: false,
          type: 'result',
          task: 'decrypt',
          error: error.message || 'decryption failed'
        });
      }
    }

    // ---- Streaming decryption task (large ciphertext files) ----
    else if (data.task === 'decryptStreamInit') {
      try {
        streamDecodeSession = createEmojiStreamDecoder(data.realIndices, resolveEmojiLibrary(data), data.baseN, true, {
          skipChars: data.skipChars || 0
        });
        streamDecodeSession.byteLimit = data.byteLimit;
        self.postMessage({ success: true, type: 'result', task: 'decryptStreamInit' });
      } catch (e) {
        streamDecodeSession = null;
        self.postMessage({ success: false, type: 'result', task: 'decryptStreamInit', error: e.message });
      }
      return;
    }
    else if (data.task === 'decryptStreamChunk') {
      try {
        if (!streamDecodeSession) throw new Error('Streaming decode session not initialized');
        await streamDecodeSession.push(data.chunk);
        self.postMessage({ success: true, type: 'result', task: 'decryptStreamChunk', stats: streamDecodeSession.stats() });
      } catch (e) {
        self.postMessage({ success: false, type: 'result', task: 'decryptStreamChunk', error: e.message });
      }
      return;
    }
    else if (data.task === 'decryptStreamFinal') {
      try {
        if (!streamDecodeSession) throw new Error('Streaming decode session not initialized');
        const byteLimit = streamDecodeSession.byteLimit;
        const combined = await streamDecodeSession.finish(byteLimit);
        streamDecodeSession = null;
        self.postMessage({ type: 'progress', task: 'decrypt', progress: 55, subtask: 'streamDecoding_complete' });
        const result = await decryptDecodedBytes(combined, data.key, data.algorithm);
        self.postMessage({ success: true, type: 'result', task: 'decryptStreamFinal', result },
          result && result.contentBytes ? [result.contentBytes.buffer] : []);
      } catch (e) {
        streamDecodeSession = null;
        console.error('Streaming decryption failed:', e.message);
        self.postMessage({ success: false, type: 'result', task: 'decryptStreamFinal', error: e.message });
      }
      return;
    }

    // Argon2id key derivation (parameters from the public header)
    else if (data.task === 'argon2id') {
      const { password, saltBytes, memKiB, timeCost, parallelism } = data;
      self.postMessage({ type: 'progress', task: 'pbkdf2', progress: 0, subtask: 'argon2id' });
      if (typeof self.argon2 === 'undefined' || !self.argon2 || typeof self.argon2.hash !== 'function') {
        throw new Error('Argon2id not loaded (missing argon2-bundled.min.js)');
      }
      const enc = new TextEncoder().encode(password || '');
      const salt = new Uint8Array(saltBytes);
      const res = await self.argon2.hash({
        pass: enc,
        salt,
        time: timeCost,
        mem: memKiB,
        parallelism,
        hashLen: 32,
        type: self.argon2.Argon2id
      });
      const hash = new Uint8Array(res.hash);
      self.postMessage({ type: 'progress', task: 'pbkdf2', progress: 100, subtask: 'argon2id' });
      self.postMessage({
        success: true,
        type: 'result',
        task: 'argon2id',
        result: hash.buffer
      }, [hash.buffer]);
    }

    // Derive cipherKey and select the body BaseN alphabet by fewest-bytes-first
    else if (data.task === 'deriveCipherKeyAndAlphabet') {
      const { keyMaterial, baseN } = data;
      const emojiLibrary = resolveEmojiLibrary(data);
      const order = getCostOrderedIndices(data.libraryKey, emojiLibrary);
      if (!(baseN >= 1) || baseN > order.length) {
        throw new Error(`Base ${baseN} exceeds library capacity ${order.length}`);
      }

      self.postMessage({ type: 'progress', task: 'hkdf', progress: 0, subtask: 'cipher' });
      const cipherKey = await hkdfExpand(keyMaterial, "cipherKey", 32);

      self.postMessage({
        success: true,
        type: 'result',
        task: 'deriveCipherKeyAndAlphabet',
        result: {
          cipherKey: cipherKey,
          emojiSeedRealIndices: order.slice(0, baseN)
        }
      }, [cipherKey]);
    }

    // BaseN encoding task
    else if (data.task === 'combineBaseN') {
      const {
        dataUint8ArrayBuffer,  // raw binary data
        baseN,                 // base
        emojiSeedRealIndices,  // emoji indices used for BaseN
        headerString           // public-header glyphs (24)
      } = data;
      const emojiLibrary = resolveEmojiLibrary(data);

      const bytes = new Uint8Array(dataUint8ArrayBuffer);

      const finalString = await combineBaseN(
        bytes,
        baseN,
        emojiLibrary,
        emojiSeedRealIndices,
        headerString
      );

      self.postMessage({
        success: true,
        type: 'result',
        task: 'combineBaseN',
        result: finalString
      });
    }

    // ======== Handle Base64 conversion tasks ========

    // Basic task: Base64 to binary string
    else if (data.task === 'base64ToBinaryTask') {
      const { base64String } = data;
      const binaryString = base64ToBinaryWorker(base64String);
      self.postMessage({
        success: true,
        type: 'result',
        task: 'base64ToBinaryTask',
        result: binaryString
      });
    }

    // Basic task: binary string to Base64
    else if (data.task === 'binaryToBase64Task') {
      const { binaryString } = data;
      const base64String = binaryToBase64Worker(binaryString);
      self.postMessage({
        success: true,
        type: 'result',
        task: 'binaryToBase64Task',
        result: base64String
      });
    }

    // Advanced task: Base64 to Unicode text (UTF-8 decode)
    else if (data.task === 'base64ToUnicodeTask') {
      const { base64String } = data;
      const unicodeString = base64ToUnicodeWorker(base64String);
      self.postMessage({
        success: true,
        type: 'result',
        task: 'base64ToUnicodeTask',
        result: unicodeString
      });
    }

    // Advanced task: Unicode text to Base64 (UTF-8 encode)
    else if (data.task === 'unicodeToBase64Task') {
      const { unicodeString } = data;
      const base64String = unicodeToBase64Worker(unicodeString);
      self.postMessage({
        success: true,
        type: 'result',
        task: 'unicodeToBase64Task',
        result: base64String
      });
    }

    else {
      throw new Error(`Unknown task type: ${data.task}`);
    }
  } catch (error) {
    self.postMessage({
      success: false,
      error: error.message,
      stack: error.stack
    });
  }
};


// ======== Optimized Base64 / binary / Unicode conversion =========

/**
 * Basic function: Base64 to binary string (core)
 * @param {string} base64 The Base64-encoded string
 * @returns {string} The binary string
 */
function base64ToBinaryWorker(base64) {
  try {
    return atob(base64);
  } catch (error) {
    throw new Error('Worker: Failed to decode Base64 to binary data.');
  }
}

/**
 * Basic function: binary string to Base64 (core)
 * @param {string} binaryString The binary string
 * @returns {string} The Base64-encoded string
 */
function binaryToBase64Worker(binaryString) {
  try {
    return btoa(binaryString);
  } catch (error) {
    throw new Error('Worker: Failed to encode binary data to Base64.');
  }
}

/**
 * Advanced function: Base64 to Unicode text (built on the basic function)
 * @param {string} base64 The Base64-encoded string
 * @returns {string} The Unicode text
 */
function base64ToUnicodeWorker(base64) {
  try {
    // 1. Convert Base64 to binary first
    const binaryString = base64ToBinaryWorker(base64);
    
    // 2. Convert the binary string to Uint8Array
    const len = binaryString.length;
    const bytes = new Uint8Array(len);
    for (let i = 0; i < len; i++) {
      bytes[i] = binaryString.charCodeAt(i);
    }
    
    // 3. Decode the Uint8Array to Unicode text
    const decoder = new TextDecoder(); // default 'utf-8'
    return decoder.decode(bytes);
  } catch (error) {
    throw new Error('Worker: Failed to decode Base64 content.');
  }
}

/**
 * Advanced function: Unicode text to Base64 (built on the basic function)
 * @param {string} unicodeString The Unicode text
 * @returns {string} The Base64-encoded string
 */
function unicodeToBase64Worker(unicodeString) {
  try {
    // 1. Encode the Unicode text to UTF-8 bytes
    const encoder = new TextEncoder();
    const bytes = encoder.encode(unicodeString);
    
    // 2. Convert the UTF-8 bytes to a binary string
    let binaryString = '';
    for (let i = 0; i < bytes.length; i++) {
      binaryString += String.fromCharCode(bytes[i]);
    }
    
    // 3. Convert the binary string to Base64
    return binaryToBase64Worker(binaryString);
  } catch (error) {
    throw new Error('Worker: Failed to encode Unicode content to Base64.');
  }
} 