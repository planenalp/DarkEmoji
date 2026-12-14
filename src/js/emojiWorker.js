// Worker script for handling intensive cryptographic operations
// This includes BaseN encoding, PBKDF2 key derivation, and other CPU-intensive tasks

// Argon2id 实现（argon2-browser 打包版，WASM 已内联为 base64，因此 blob worker 也能用）。
// - http/https：importScripts 加载 src/js/argon2-bundled.min.js
// - file://：createWorkerCompat 把同一份源码作为前缀注入，此时全局已存在
if (typeof self.argon2 === 'undefined') {
  try {
    if (typeof importScripts === 'function') {
      importScripts('./argon2-bundled.min.js');
    }
  } catch (error) {
    // 静默降级：只有真正选择 Argon2id 时才会报出明确错误
  }
}

// 词表缓存：主线程每个词表只发送一次（registerEmojiLibrary），后续任务只带 libraryKey；
// 兼容直接携带 emojiLibrary 的调用（例如回退到一次性 worker 的路径）。
const __emojiLibraryCache = Object.create(null);
function resolveEmojiLibrary(data) {
  if (data && Array.isArray(data.emojiLibrary)) return data.emojiLibrary;
  const key = data && data.libraryKey;
  const lib = key ? __emojiLibraryCache[key] : null;
  if (!lib) {
    throw new Error('词表尚未注册到 worker' + (key ? '（libraryKey=' + key + '）' : '，且未携带 emojiLibrary'));
  }
  return lib;
}

// ChaCha20-Poly1305 的纯 JS 实现（@noble/ciphers 打包版）。
// - http/https：worker 内用 importScripts 加载 src/js/chacha20-poly1305.js
// - file://：Blob worker 无法 importScripts 相对路径，由 createWorkerCompat 把同一份
//   源码作为前缀注入到 worker 源码中，此时全局已存在，无需加载。
if (typeof self.__darkEmojiChacha === 'undefined') {
  try {
    if (typeof importScripts === 'function') {
      importScripts('./chacha20-poly1305.js');
    }
  } catch (error) {
    // 静默降级：只有真正用到 ChaCha20-Poly1305 且原生不可用时才会报出明确错误
  }
}


// base64 → 原始字节（分块 atob，避免一次性产生巨型中间字符串）
function base64ToBytesWorker(base64) {
  const clean = base64.replace(/\s+/g, '');
  const out = new Uint8Array(Math.floor((clean.length * 3) / 4) + 3);
  const CHUNK = 4 * 1024 * 1024; // 4M 个 base64 字符/块（4 的倍数）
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
 * 使用GZIP压缩数据
 * @param {Uint8Array} data 要压缩的数据
 * @returns {Promise<Uint8Array>} 压缩后的数据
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
    
    // 合并所有块
    const result = new Uint8Array(totalLength);
    let offset = 0;
    for (const chunk of output) {
      result.set(chunk, offset);
      offset += chunk.length;
    }
    
    return result;
  } catch (error) {
    console.error('GZIP压缩失败:', error);
    throw error;
  }
}

/**
 * 使用Deflate压缩数据
 * @param {Uint8Array} data 要压缩的数据
 * @returns {Promise<Uint8Array>} 压缩后的数据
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
    
    // 合并所有块
    const result = new Uint8Array(totalLength);
    let offset = 0;
    for (const chunk of output) {
      result.set(chunk, offset);
      offset += chunk.length;
    }
    
    return result;
  } catch (error) {
    console.error('Deflate压缩失败:', error);
    throw error;
  }
}

/**
 * 自动选择最佳压缩算法并压缩数据
 * @param {Uint8Array} data 要压缩的数据
 * @returns {Promise<{compressedData: Uint8Array, algorithm: string, compressionRatio: number}>} 压缩结果
 */

// ---------- 流式解密：边读文件边解码，避免把整段（可能上 GB 的）密文当字符串驻留 ----------
// 设计要点：
//  * 每次只处理“到当前块末尾之前”的字形簇，尾部保留 KEEP 个 UTF-16 单元不处理，
//    这样即使切点落在某个 emoji 中间（ZWJ 序列最长约 35 单元），下一块拼回来仍能正确分段。
//  * 位缓冲/字节缓冲跨块延续，块边界与字节边界无关也没问题。
//  * 公开头在文件开头：跳过固定 24 个字形后，按头部记录的字节数精确截断。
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
  const KEEP = 256; // 保留尾部单元数（远大于任何单个字形簇）
  const skipChars = Math.max(0, options.skipChars || 0); // 跳过开头的公开头字形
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

  // 同步处理 pending（用于加密自检，不能 await，否则会拖慢编码循环）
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

  // 协作式（流式解密用）：处理期间定期让出，支持暂停/继续/停止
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

// ---- 暂停 / 继续 / 停止控制 ----
// 思路：重循环里定期 __coopYield()，通过 setTimeout 让出事件循环，
// 这样 worker 才能收到主线程发来的 control 消息（无需 SharedArrayBuffer）。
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
  // 关键：即使没有暂停/停止，也要让出到“宏任务队列”。
  // 否则 await 一个已 resolve 的 promise 只会让出微任务，
  // worker 的 message 事件（宏任务）永远轮不到，控制消息就无法被处理。
  await new Promise(resolve => setTimeout(resolve, 0));
}


// 把“已解码的正文”走完剩余解密流程：拆 IV → AEAD 解密 → 解压 → 解析容器（文件名/类型/内容）。
// 单串解密与流式解密共用，保证两条路径行为完全一致。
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
    throw new Error(`解码后数据太短(${combinedData.length}字节)，无法提取 IV 与认证标签`);
  }
  const iv = combinedData.slice(0, ivLength);
  const ciphertext = combinedData.slice(ivLength);

  self.postMessage({ type: 'progress', task: 'decrypt', progress: 70, subtask: 'decrypting_start' });
  // 公开头里记录了正文字节数，解码端按此精确截断，不再需要“去尾 0x00 重试”
  const decrypted = await decryptData(ciphertext, key, iv, algorithm);
  await __coopYield();
  self.postMessage({ type: 'progress', task: 'decrypt', progress: 85, subtask: 'decrypting_complete' });

  // 明文 = [0xDE,0x02][method] + 压缩数据。method 在 AEAD 内部 → 受认证保护。
  const bytes = new Uint8Array(decrypted);
  if (!(bytes.length >= 3 && bytes[0] === 0xDE && bytes[1] === 0x02)) {
    throw new Error('密文格式不受支持：缺少信封标记');
  }
  const method = bytes[2];
  let payload = bytes.subarray(3);

  self.postMessage({ type: 'progress', task: 'decrypt', progress: 90, subtask: 'decompressing_start' });
  if (method === 1) payload = await decompressData(payload, 'gzip');
  else if (method === 2) payload = await decompressData(payload, 'deflate');
  else if (method !== 0) throw new Error(`未知的压缩方式标记: ${method}`);
  self.postMessage({ type: 'progress', task: 'decrypt', progress: 95, subtask: 'decompressing_complete' });

  // 容器：[flags][nameLen u16 LE][name UTF-8][content]
  if (payload.length < 3) throw new Error('载荷过短，缺少容器头');
  const flags = payload[0];
  const nameLen = payload[1] | (payload[2] << 8);
  if (payload.length < 3 + nameLen) throw new Error('载荷损坏：文件名长度越界');
  const filename = new TextDecoder().decode(payload.subarray(3, 3 + nameLen)) || 'decrypted.txt';
  const contentBytes = payload.subarray(3 + nameLen);
  const isBinary = (flags & 1) === 1;

  // 二进制直接把原始字节交回主线程（不再转 base64，省一次 1.33x 的巨型字符串）
  if (isBinary) {
    return { filename, isBinary: true, content: '', contentBytes: contentBytes.slice() };
  }
  return { filename, isBinary: false, content: new TextDecoder().decode(contentBytes) };
}

async function compressData(data) {
  try {
    self.postMessage({ type: 'progress', task: 'compress', progress: 0, subtask: 'starting' });
    
    // 报告原始大小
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
    
    // 并行执行两种压缩方法
    self.postMessage({ type: 'progress', task: 'compress', progress: 10, subtask: 'comparing' });
    // 串行而不是 Promise.all：对大文件来说两个压缩结果同时驻留会多占一整个文件的缓冲，
    // 这在大文件加密时很容易触发 OOM。串行只多一点耗时，内存峰值显著下降。
    await __coopYield(); // 支持暂停/停止：压缩前先检查一次
    const gzipData = await compressWithGzip(data);
    await __coopYield(); // gzip 与 deflate 之间让出（压缩是原生调用，中途无法打断）
    const deflateData = await compressWithDeflate(data);
    await __coopYield();
    
    self.postMessage({ type: 'progress', task: 'compress', progress: 70, subtask: 'selecting' });
    
    // 计算压缩率
    const gzipSize = gzipData.length;
    const deflateSize = deflateData.length;
    
    const gzipRatio = (1 - gzipSize / originalSize) * 100;
    const deflateRatio = (1 - deflateSize / originalSize) * 100;
    
    // 报告两种算法的比较结果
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

    // 在「原样 / gzip / deflate」三者中选最小的。
    // 不可压缩数据（已压缩文件、随机字节、已经 base64 的二进制）压缩后可能反而更大，
    // 旧逻辑只在 gzip 和 deflate 之间选，会选中“更大”的结果；现在允许直接不压缩。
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
    
    // 最终报告选择的算法和压缩率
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
    console.error('压缩失败:', error);
    // 如果压缩失败，返回原始数据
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
 * @param {string} saltString 兼容旧调用的字符串盐（可省略）
 * @param {number} iterations The number of iterations
 * @param {ArrayBuffer} saltBytes 二进制盐（优先使用；= 16 字节随机盐 + 4 字节头部档位）
 * @returns {Promise<ArrayBuffer>} The derived key material
 */
async function deriveKeyPBKDF2(password, saltString, iterations, saltBytes) {
  const passwordBuffer = stringToUint8Array(password);
  const saltBuffer = saltBytes ? new Uint8Array(saltBytes) : stringToUint8Array(saltString || '');
  if (saltBuffer.length === 0) {
    throw new Error('PBKDF2 盐值不能为空');
  }
  
  // 迭代次数上限（防御性）：正常情况下迭代数来自固定选项（最高 5000 万），
  // 这里再兜一层，避免任何异常/被篡改的离谱数值让浏览器卡死。
  const PBKDF2_MAX_ITERATIONS = 100000000;
  if (!Number.isFinite(iterations) || iterations <= 0 || iterations > PBKDF2_MAX_ITERATIONS) {
    throw new Error(`非法的迭代次数: ${iterations}（允许范围 1 - ${PBKDF2_MAX_ITERATIONS}）`);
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
    
    // PBKDF2 无法分块执行，进度只能真实上报“开始 / 完成”，不再用 setTimeout 伪造 25/50/75%。
    self.postMessage({ type: 'progress', task: 'pbkdf2', progress: 0 });
    
    // 正确执行单一的PBKDF2操作，一次性完成所有迭代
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

/**
 * Generates pseudo-random bytes
 * @param {ArrayBuffer} seed The seed material
 * @param {number} numBytes Bytes to generate
 * @returns {Promise<Uint8Array>} Generated random bytes
 */
async function generatePseudoRandomBytes(seed, numBytes) {
  const hmacKey = await crypto.subtle.importKey(
    'raw', 
    seed, 
    { name: 'HMAC', hash: 'SHA-256' }, 
    false, 
    ['sign']
  );
  
  const hashLen = 32;
  const numBlocks = Math.ceil(numBytes / hashLen);
  const output = new Uint8Array(numBlocks * hashLen);
  let currentData = new Uint8Array(0);

  for (let i = 0; i < numBlocks; i++) {
    const counter = new Uint8Array(4);
    new DataView(counter.buffer).setUint32(0, i, false);
    
    const input = new Uint8Array(currentData.length + counter.length);
    input.set(currentData, 0);
    input.set(counter, currentData.length);

    currentData = new Uint8Array(await crypto.subtle.sign('HMAC', hmacKey, input));
    output.set(currentData, i * hashLen);
    
    // Report progress
    const progress = Math.floor((i / numBlocks) * 100);
    self.postMessage({ type: 'progress', task: 'prng', progress });
  }

  return output.slice(0, numBytes);
}

/**
 * Deterministic array shuffle
 * @param {ArrayBuffer} seed The seed for randomness
 * @param {number[]} indices Array to shuffle
 * @returns {Promise<number[]>} Shuffled array
 */
async function seededShuffleIndices(seed, indices) {
  const n = indices.length;
  if (n <= 1) return indices.slice();

  const shuffledIndices = indices.slice();
  const bytesNeeded = (n - 1) * 4;
  const randomBytes = await generatePseudoRandomBytes(seed, bytesNeeded);
  const randomDataView = new DataView(randomBytes.buffer);

  for (let i = n - 1; i > 0; i--) {
    const randomUint32 = randomDataView.getUint32((n - 1 - i) * 4, false);
    const j = Math.floor((randomUint32 / (0xFFFFFFFF + 1)) * (i + 1));
    [shuffledIndices[i], shuffledIndices[j]] = [shuffledIndices[j], shuffledIndices[i]];
    
    // Report progress every 5% of operations
    if (i % Math.max(1, Math.floor(n * 0.05)) === 0) {
      const progress = Math.floor(((n - i) / n) * 100);
      self.postMessage({ type: 'progress', task: 'shuffle', progress });
    }
  }
  
  self.postMessage({ type: 'progress', task: 'shuffle', progress: 100 });
  return shuffledIndices;
}

/* ==================== ChaCha20-Poly1305 双路径实现 ====================
 * 目标：优先调用浏览器原生 WebCrypto，失败/不可用时回退到 @noble/ciphers 纯 JS 实现。
 *
 * 背景（Chrome/Chromium 实测）：
 *   - 算法名 "ChaCha20-Poly1305" 是被识别的，但 importKey('raw', ...) 会抛
 *     NotSupportedError: Unsupported import key format for algorithm
 *   - 可用路径是 JWK 导入：{ kty: 'oct', k: base64url(key) }，且不能携带 alg 成员
 *     （带 alg 会报 alg member inconsistent）
 *   - 输出格式与 RFC 8439 一致：ciphertext || 16 字节 tag
 * ==================================================================== */

const CHACHA_ALGORITHM_NAME = 'ChaCha20-Poly1305';
const CHACHA_NONCE_LENGTH = 12;
const CHACHA_KEY_LENGTH = 32;

// undefined = 尚未探测；'raw' / 'jwk' = 可用的原生导入格式；null = 原生不可用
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
 * 探测当前浏览器原生 ChaCha20-Poly1305 支持哪种密钥导入格式（结果缓存）
 * @returns {Promise<'raw'|'jwk'|null>}
 */
async function detectNativeChaChaKeyFormat() {
  if (nativeChaChaKeyFormat !== undefined) return nativeChaChaKeyFormat;

  const probeKey = new Uint8Array(CHACHA_KEY_LENGTH); // 全零密钥仅用于探测能力

  try {
    await crypto.subtle.importKey('raw', probeKey, CHACHA_ALGORITHM_NAME, false, ['encrypt']);
    nativeChaChaKeyFormat = 'raw';
    return nativeChaChaKeyFormat;
  } catch (error) {
    // 继续尝试 JWK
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
    throw new Error('当前浏览器不支持原生 ChaCha20-Poly1305 密钥导入');
  }
  const rawKey = toUint8Array(key);
  if (rawKey.byteLength !== CHACHA_KEY_LENGTH) {
    throw new Error(
      `ChaCha20-Poly1305 需要 ${CHACHA_KEY_LENGTH} 字节密钥，实际 ${rawKey.byteLength} 字节`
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
    throw new Error('ChaCha20-Poly1305 的 JS 后备实现未加载（缺少 chacha20-poly1305.js）');
  }
  // 传入副本：@noble/ciphers 内部按引用持有 key/nonce
  const cipher = impl(toUint8Array(key).slice(), toUint8Array(nonce).slice());
  return toArrayBuffer(cipher.encrypt(toUint8Array(plaintext)));
}

function jsChaChaDecrypt(ciphertext, key, nonce) {
  const impl = getChaChaJsImpl();
  if (!impl) {
    throw new Error('ChaCha20-Poly1305 的 JS 后备实现未加载（缺少 chacha20-poly1305.js）');
  }
  const cipher = impl(toUint8Array(key).slice(), toUint8Array(nonce).slice());
  return toArrayBuffer(cipher.decrypt(toUint8Array(ciphertext)));
}

/**
 * 加密：原生优先，失败回退 JS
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
        '[ChaCha20-Poly1305] 原生加密失败，回退 JS 实现:',
        error && error.message
      );
    }
  } else {
  }
  const ciphertext = jsChaChaEncrypt(plaintext, key, nonce);
  return ciphertext;
}

/**
 * 解密：原生优先，任何原生错误都回退 JS（原生失败常意味着密码错误，JS 路径给出更准确的结论）
 * @returns {Promise<ArrayBuffer>} 明文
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
        '[ChaCha20-Poly1305] 原生解密失败，尝试 JS 实现:',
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
    throw new Error(`ChaCha20-Poly1305 解密失败: ${reason}`);
  }
}

/**
 * Encrypts data using Web Crypto
 * @param {Uint8Array} plaintext Data to encrypt
 * @param {ArrayBuffer} key Encryption key
 * @param {string} algorithmName Algorithm to use
 * @returns {Promise<{iv: Uint8Array, ciphertext: ArrayBuffer}>} Encrypted data
 */
async function encryptData(plaintext, key, algorithmName) {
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

  const iv = crypto.getRandomValues(new Uint8Array(ivLength));

  // ChaCha20-Poly1305：原生优先 + JS 回退（Chromium 不支持 raw 方式导入该算法密钥）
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
 * 根据输入字符串大小计算最佳块大小
 * @param {number} inputLength 输入字符串的长度
 * @returns {{chunkSize: number, joinChunkSize: number}} 最佳处理块大小和拼接块大小
 */
// 加密后自检开关：关闭仅用于性能对比，生产环境保持 true
const SELF_CHECK_AFTER_ENCRYPT = true;
// 自检只作用于不超过该字节数的输入（大文件跳过，避免多跑一遍解码）
const SELF_CHECK_MAX_BYTES = 4 * 1024 * 1024;


/**
 * BaseN 编码（流式）：把字节流直接编成表情符号字符串，并分片返回。
 * @param {Uint8Array} bytes 需要编码的字节数据
 * @param {number} baseN 基数
 * @param {string[]} emojiLibrary 完整表情符号库
 * @param {number[]} realIndices BaseN编码使用的表情符号索引
 * @param {string} headerString 公开头字形（固定 24 个，位于密文最前面）
 * @returns {string} 最终的加密表情符号字符串
 */
async function combineBaseN(bytes, baseN, emojiLibrary, realIndices, headerString) {
  // 编码全部流式完成，并按片返回。
  // 这样单个密文字符串不会超过 V8 上限（约 5.37 亿字符）：100MB 输入的密文约 8 亿字符，
  // 只有分片才能绕开；而分片仍然是一条连续的 BaseN 位流（公开头在最前面），解密端逐块连续解码即可。
  const bitsPerChar = Math.log2(baseN);
  if (!Number.isInteger(bitsPerChar)) {
    throw new Error(`Base ${baseN} is not a power of 2.`);
  }
  const alphabet = realIndices.map(i => emojiLibrary[i]).filter(e => e !== undefined);
  if (alphabet.length < baseN) {
    throw new Error(`Worker: Real emoji alphabet (size ${alphabet.length}) too small for Base${baseN}.`);
  }

  const CHUNK_CHARS = 4 * 1024 * 1024;      // 每片约 400 万字符
  const JOIN_THRESHOLD = 8 * 1024 * 1024;   // 小于该长度仍返回单个字符串（保持旧行为）
  // 输入字节超过 4MB 时，密文字符串必然超过数千万字符，改为一产出一片就直接发给主线程，
  // 避免最后一次性 postMessage 一个近 GB 的对象（那会直接卡死/爆内存）。
  const STREAM_TO_MAIN = bytes.length > 4 * 1024 * 1024;
  const mask = (1 << bitsPerChar) - 1;

  const chunks = [];
  // 公开头（24 个字形）永远在最前面，正文 BaseN 位流紧随其后
  let buffer = headerString || '';
  let totalChars = 0;

  // 自检：用解密侧同一个流式解码器把密文再解一遍，与原始字节逐字节比对。
  // 代价约等于多跑一遍解码：大文件上很明显，而大文件的加密/解密本身走的就是同一条流式路径，
  // 自检的边际收益低，因此只对中小输入启用（阈值 4MB）。可用 SELF_CHECK_MAX_BYTES 调整。
  // 自检解码必须跳过公开头（固定 24 个字形），否则头部字形可能被误当成正文符号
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
    if ((i & 0x3FFFF) === 0) await __coopYield(); // 每约 256KB 让出，支持暂停/停止及时响应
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

  // 自检：用解密侧同样的流式解码还原，与原始字节逐字节比对
  if (selfCheckDecoder) {
    const restorePost = self.postMessage;
    try {
      self.postMessage = () => {}; // 屏蔽自检期间解码产生的进度消息
      const tailChunk = buffer; // 尚未 flush 的最后一片
      if (tailChunk) selfCheckDecoder.push(tailChunk);
      const expected = bytes;
      // 公开头记录了精确字节数：按 expected.length 截断后必须逐字节完全一致
      const back = selfCheckDecoder.finish(expected.length);
      let same = back.length === expected.length;
      if (same) {
        for (let i = 0; i < expected.length; i++) {
          if (back[i] !== expected[i]) { same = false; break; }
        }
      }
      if (!same) {
        throw new Error(`SELF_CHECK_FAILED: 还原 ${back.length} 字节，原始 ${expected.length} 字节（base=${baseN}）`);
      }
    } finally {
      self.postMessage = restorePost;
    }
  }

  flushChunk(); // 把最后一片（含盐值）收进去

  const finalLength = totalChars;
  self.postMessage({ type: 'progress', task: 'baseN', progress: 100, subtask: 'encoding_complete' });

  if (!STREAM_TO_MAIN && finalLength <= JOIN_THRESHOLD) {
    return chunks.join('');
  }
  // 非流式模式下分片还在 worker 手里，必须一并返回；流式模式已经逐片发过，这里不再重复
  return { chunks: STREAM_TO_MAIN ? [] : chunks, length: finalLength, isChunked: true, streamed: STREAM_TO_MAIN };
}

/**
 * 合并分段加密结果
 * @param {string[]} segments 多个加密段的结果数组
 * @param {string} separator 分段分隔符
 * @returns {string} 合并后的结果
 */


/**
 * 直接合并分段加密结果，不使用分隔符
 * @param {string[]} segments 多个加密段的结果数组
 * @returns {string} 合并后的结果
 */


/**
 * 解压缩数据
 * @param {Uint8Array} compressedData 要解压缩的数据
 * @param {string} algorithm 压缩算法，'gzip'或'deflate'
 * @returns {Promise<Uint8Array>} 解压缩后的数据
 */
async function decompressData(compressedData, algorithm) {
  try {
    self.postMessage({ type: 'progress', task: 'decompress', progress: 0, subtask: 'starting' });
    
    // 报告压缩数据大小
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
    
    // 创建解压缩流
    const ds = new DecompressionStream(algorithm);
    const writer = ds.writable.getWriter();
    writer.write(compressedData);
    writer.close();
    
    self.postMessage({ type: 'progress', task: 'decompress', progress: 30, subtask: 'processing' });
    
    // 读取解压缩输出
    const output = [];
    const reader = ds.readable.getReader();
    
    let totalLength = 0;
    while (true) {
      const { value, done } = await reader.read();
      if (done) break;
      output.push(value);
      totalLength += value.length;
      
      // 更新进度（仅作估计，因为我们不知道最终大小）
      self.postMessage({ 
        type: 'progress', 
        task: 'decompress', 
        progress: 30 + Math.min(60, totalLength / (compressedSize * 2) * 60), 
        subtask: 'reading'
      });
    }
    
    // 合并所有块
    const result = new Uint8Array(totalLength);
    let offset = 0;
    for (const chunk of output) {
      result.set(chunk, offset);
      offset += chunk.length;
    }
    
    // 最终报告解压缩结果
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
    console.error('解压缩失败:', error);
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

  // ChaCha20-Poly1305：原生优先 + JS 回退
  if (algorithmName === CHACHA_ALGORITHM_NAME) {
    self.postMessage({ type: 'progress', task: 'decrypt', progress: 50 });
    return decryptChaCha20Poly1305(ciphertext, key, iv);
  }

  try {
    
    // 记录IV和密文的前几个字节（对调试有帮助）
    
    // 导入密钥
    const cryptoKey = await crypto.subtle.importKey(
      'raw',
      key,
      cryptoAlgorithm.name,
      false,
      ['decrypt']
    );
    
    
    // 开始解密
    self.postMessage({ type: 'progress', task: 'decrypt', progress: 50 });
    
    let plaintext;
    try {
      // 添加额外的try-catch，以便捕获具体的解密错误
      plaintext = await crypto.subtle.decrypt(
        { name: cryptoAlgorithm.name, iv: iv },
        cryptoKey,
        ciphertext
      );
    } catch (specificError) {
      console.error("Web Crypto解密操作失败:", specificError);
      // OperationError 表示 AEAD 校验失败：密钥不对（密码错误）或数据被改动/截断
      const reason =
        specificError && specificError.name === 'OperationError'
          ? 'AEAD 校验失败（密码错误或数据已损坏）'
          : `${specificError.name}: ${specificError.message || '未知错误'}`;
      throw new Error(`Web Crypto 解密失败: ${reason}`);
    }
    
    // 记录解密结果
    if (plaintext.byteLength > 0) {
      const firstBytes = new Uint8Array(plaintext.slice(0, 8));
    }
    
    // 移除过早的100%进度报告，每个子任务不应该直接报告100%
    // self.postMessage({ type: 'progress', task: 'decrypt', progress: 100 });
    
    return plaintext;
  } catch (error) {
    console.error("解密函数失败:", error.message, error.stack);
    // 不再层层加 "Decryption failed:" 前缀，避免出现
    // "Decryption failed: Web Crypto 解密失败: ..." 这种套娃信息
    if (error instanceof Error) throw error;
    throw new Error(String(error));
  }
}

/**
 * 单次流式完成「BaseN 解码」（不在字母表内的字形自动跳过）。
 * 大密文下如果先拼出整串再解码会多占一整份内存（数亿字符时就是几百 MB），
 * 这里合并成一遍遍历。
 * @returns {Uint8Array} 解码后的字节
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
  // skipChars：跳过开头 N 个字形（公开头），无需切出副本来省内存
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

    // 每约 1% 上报一次，避免大密文解码时进度条长时间不动
    if ((matched & 0x7FFFF) === 0) await __coopYield(); // 暂停/停止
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
    // 控制消息（暂停/继续/停止/复位），在任务进行中也会被处理
    if (data.action === 'pause') __pauseRequested = true;
    else if (data.action === 'resume') __pauseRequested = false;
    else if (data.action === 'stop') { __stopRequested = true; __pauseRequested = false; }
    else if (data.action === 'reset') __resetControlFlags();
    return;
  }

  // 注意：绝不能在每个任务开始时 reset 控制标志——
  // 否则“流式解密里 chunk 与 chunk 之间点下的停止/暂停”会在下一个子任务开始时被吞掉。
  // 改为：主线程在每次加/解密操作开始前显式发 {type:'control', action:'reset'}。

  try {

    // 注册词表（主线程每个版本只发一次完整词表）
    if (data.task === 'registerEmojiLibrary') {
      if (!data.libraryKey || !Array.isArray(data.emojiLibrary)) {
        throw new Error('registerEmojiLibrary 缺少 libraryKey / emojiLibrary');
      }
      __emojiLibraryCache[data.libraryKey] = data.emojiLibrary;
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
      const { payload, payloadBytesBuffer, key, algorithmName } = data;

      self.postMessage({ type: 'progress', task: 'encrypt', progress: 0 });
      self.postMessage({ type: 'progress', task: 'encrypt', progress: 10, subtask: 'converting' });

      // 1. 组装容器：[flags][nameLen u16 LE][name UTF-8][content]
      //    文本以 UTF-8 原始字节存放、二进制以原始字节存放，都不再走 base64。
      const isBinary = !!(payload && payload.isBinary);
      let contentBytes;
      if (payloadBytesBuffer) {
        // 文件上传：原始字节（文本文件也走这里，只是容器标记为“文本”，解密时按 UTF-8 还原）
        contentBytes = new Uint8Array(payloadBytesBuffer);
      } else if (isBinary) {
        if (payload && typeof payload.base64 === 'string') {
          contentBytes = base64ToBytesWorker(payload.base64);
        } else {
          throw new Error('二进制内容缺失');
        }
      } else {
        contentBytes = stringToUint8Array((payload && typeof payload.text === 'string') ? payload.text : '');
      }
      const nameBytes = stringToUint8Array((payload && payload.filename) || 'content.txt');
      if (nameBytes.length > 0xFFFF) throw new Error('文件名过长');
      const container = new Uint8Array(3 + nameBytes.length + contentBytes.length);
      container[0] = isBinary ? 1 : 0;
      container[1] = nameBytes.length & 0xFF;
      container[2] = (nameBytes.length >>> 8) & 0xFF;
      container.set(nameBytes, 3);
      container.set(contentBytes, 3 + nameBytes.length);

      // 2. 压缩
      self.postMessage({ type: 'progress', task: 'encrypt', progress: 20, subtask: 'compressing' });
      const compressionResult = await compressData(container);

      const compressionInfo = {
        algorithm: compressionResult.algorithm,
        originalSize: container.length,
        compressedSize: compressionResult.compressedData.length,
        compressionRatio: compressionResult.compressionRatio.toFixed(2)
      };

      // 3. 明文 = [0xDE,0x02][method] + 压缩数据（method 在 AEAD 内部，受认证保护）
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
      const { iv, ciphertext } = await encryptData(framed, key, algorithmName);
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
          throw new Error("加密字符串太短或为空");
        }
        if (key.byteLength !== 32) {
          throw new Error(`密钥长度不正确: ${key.byteLength}字节, 期望32字节`);
        }

        self.postMessage({ type: 'progress', task: 'baseNDecode', progress: 0, subtask: 'decoding_start' });
        // 跳过开头的公开头，并按头部记录的正文长度精确截断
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
        console.error("解密过程失败:", error.message, "\n堆栈:", error.stack);
        self.postMessage({
          success: false,
          type: 'result',
          task: 'decrypt',
          error: error.message || '解密失败'
        });
      }
    }

    // ---- 流式解密任务（大密文文件） ----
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
        if (!streamDecodeSession) throw new Error('流式解码会话未初始化');
        await streamDecodeSession.push(data.chunk);
        self.postMessage({ success: true, type: 'result', task: 'decryptStreamChunk', stats: streamDecodeSession.stats() });
      } catch (e) {
        self.postMessage({ success: false, type: 'result', task: 'decryptStreamChunk', error: e.message });
      }
      return;
    }
    else if (data.task === 'decryptStreamFinal') {
      try {
        if (!streamDecodeSession) throw new Error('流式解码会话未初始化');
        const byteLimit = streamDecodeSession.byteLimit;
        const combined = await streamDecodeSession.finish(byteLimit);
        streamDecodeSession = null;
        self.postMessage({ type: 'progress', task: 'decrypt', progress: 55, subtask: 'streamDecoding_complete' });
        const result = await decryptDecodedBytes(combined, data.key, data.algorithm);
        self.postMessage({ success: true, type: 'result', task: 'decryptStreamFinal', result },
          result && result.contentBytes ? [result.contentBytes.buffer] : []);
      } catch (e) {
        streamDecodeSession = null;
        console.error('流式解密失败:', e.message);
        self.postMessage({ success: false, type: 'result', task: 'decryptStreamFinal', error: e.message });
      }
      return;
    }

    // Argon2id 密钥派生（参数来自公开头：64 MiB / t=3 / p=1）
    else if (data.task === 'argon2id') {
      const { password, saltBytes, memKiB, timeCost, parallelism } = data;
      self.postMessage({ type: 'progress', task: 'pbkdf2', progress: 0, subtask: 'argon2id' });
      if (typeof self.argon2 === 'undefined' || !self.argon2 || typeof self.argon2.hash !== 'function') {
        throw new Error('Argon2id 未加载（argon2-bundled.min.js 缺失）');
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

    // Handle key derivation and seeds task
    else if (data.task === 'deriveKeysAndSeeds') {
      const {
        keyMaterial,
        allIndices
      } = data;

      // HKDF for cipher key
      self.postMessage({ type: 'progress', task: 'hkdf', progress: 0, subtask: 'cipher' });
      const cipherKey = await hkdfExpand(keyMaterial, "cipherKey", 32);

      // HKDF for real emoji key
      self.postMessage({ type: 'progress', task: 'hkdf', progress: 0, subtask: 'real' });
      const emojiKeyReal = await hkdfExpand(keyMaterial, "emojiKeyReal", 32);

      // Shuffle indices for real emojis（排列由密钥派生，每条消息不同）
      self.postMessage({ type: 'progress', task: 'shuffle', progress: 0, subtask: 'real' });
      const shuffledRealIndices = await seededShuffleIndices(emojiKeyReal, allIndices);

      self.postMessage({
        success: true,
        type: 'result',
        task: 'deriveKeysAndSeeds',
        result: {
          cipherKey: cipherKey,
          emojiSeedRealIndices: shuffledRealIndices.slice(0, data.baseN)
        }
      }, [cipherKey]);
    }

    // BaseN 编码任务
    else if (data.task === 'combineBaseN') {
      const {
        dataUint8ArrayBuffer,  // 原始二进制数据
        baseN,                 // 基数
        emojiSeedRealIndices,  // BaseN使用的表情符号索引
        headerString           // 公开头字形（24 个）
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

    // ======== 处理Base64转换相关任务 ========

    // 基础任务: Base64转换为二进制字符串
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

    // 基础任务: 二进制字符串转换为Base64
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

    // 高级任务: Base64转换为Unicode文本 (使用UTF-8解码)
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

    // 高级任务: Unicode文本转换为Base64 (使用UTF-8编码)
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


// ======== 优化的Base64/二进制/Unicode转换系统 =========

/**
 * 基础函数: Base64转换为二进制字符串 (核心操作)
 * @param {string} base64 Base64编码的字符串
 * @returns {string} 二进制字符串
 */
function base64ToBinaryWorker(base64) {
  try {
    return atob(base64);
  } catch (error) {
    throw new Error('Worker: Failed to decode Base64 to binary data.');
  }
}

/**
 * 基础函数: 二进制字符串转换为Base64 (核心操作)
 * @param {string} binaryString 二进制字符串
 * @returns {string} Base64编码的字符串
 */
function binaryToBase64Worker(binaryString) {
  try {
    return btoa(binaryString);
  } catch (error) {
    throw new Error('Worker: Failed to encode binary data to Base64.');
  }
}

/**
 * 高级函数: Base64转换为Unicode文本 (基于基础函数)
 * @param {string} base64 Base64编码的字符串
 * @returns {string} Unicode文本
 */
function base64ToUnicodeWorker(base64) {
  try {
    // 1. 先将Base64转换为二进制
    const binaryString = base64ToBinaryWorker(base64);
    
    // 2. 将二进制字符串转换为Uint8Array
    const len = binaryString.length;
    const bytes = new Uint8Array(len);
    for (let i = 0; i < len; i++) {
      bytes[i] = binaryString.charCodeAt(i);
    }
    
    // 3. 将Uint8Array解码为Unicode文本
    const decoder = new TextDecoder(); // 默认使用'utf-8'
    return decoder.decode(bytes);
  } catch (error) {
    throw new Error('Worker: Failed to decode Base64 content.');
  }
}

/**
 * 高级函数: Unicode文本转换为Base64 (基于基础函数)
 * @param {string} unicodeString Unicode文本
 * @returns {string} Base64编码的字符串
 */
function unicodeToBase64Worker(unicodeString) {
  try {
    // 1. 将Unicode文本编码为UTF-8字节
    const encoder = new TextEncoder();
    const bytes = encoder.encode(unicodeString);
    
    // 2. 将UTF-8字节转换为二进制字符串
    let binaryString = '';
    for (let i = 0; i < bytes.length; i++) {
      binaryString += String.fromCharCode(bytes[i]);
    }
    
    // 3. 将二进制字符串转换为Base64
    return binaryToBase64Worker(binaryString);
  } catch (error) {
    throw new Error('Worker: Failed to encode Unicode content to Base64.');
  }
} 