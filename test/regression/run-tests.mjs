#!/usr/bin/env node
/**
 * DarkEmoji 回归测试运行器（信封 v4 冻结格式 + 测试向量 + 自动化回归）
 *
 * 设计目标：每次改动后跑一遍，确保加解密格式没有被悄悄破坏。
 * 它直接加载真实的 emojiWorker.js / emojiCipher.js（信封函数）/ chacha20-poly1305.js，
 * 在 Node 里用最小 shim 驱动这些原始代码，而不是复制一份实现来"自己测自己"。
 *
 * 用法：
 *   node test/regression/run-tests.mjs            # 正常跑：读取 vectors.json 逐项校验
 *   node test/regression/run-tests.mjs --gen      # 生成/重算 vectors.json（冻结当前输出）
 *
 * 三块校验：
 *   1) 独立交叉校验（node:crypto 的 OpenSSL 实现 vs 本项目 WebCrypto/纯JS 实现）
 *   2) 冻结向量（vectors.json：信封头、13 版成本字母表摘要、端到端确定性密文）
 *   3) 行为校验（往返、篡改检测、错密码、无密码、头字段拒绝）
 */
import { webcrypto } from 'node:crypto';
import { createHash, pbkdf2Sync, createCipheriv, createDecipheriv, createHmac } from 'node:crypto';
import { CompressionStream, DecompressionStream } from 'node:stream/web';
import { readFileSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { createRequire } from 'node:module';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(__dirname, '..', '..');
const VECTORS_PATH = path.join(__dirname, 'vectors.json');
const GEN = process.argv.includes('--gen');

// ---------- 环境 shim（把浏览器全局补齐到 Node） ----------
try { globalThis.crypto = webcrypto; } catch (e) { /* Node 已内置只读 webcrypto */ }
if (typeof globalThis.CompressionStream === 'undefined') globalThis.CompressionStream = CompressionStream;
if (typeof globalThis.DecompressionStream === 'undefined') globalThis.DecompressionStream = DecompressionStream;

const hex = (buf) => Buffer.from(buf).toString('hex');
const fromHex = (s) => Uint8Array.from(Buffer.from(s, 'hex'));
const sha256hex = (s) => createHash('sha256').update(s, 'utf8').digest('hex');
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

// ---------- 加载 chacha（纯 JS 后备实现，@noble/ciphers） ----------
(0, eval)(readFileSync(path.join(ROOT, 'src/js/chacha20-poly1305.js'), 'utf8'));
const chachaImpl = globalThis.__darkEmojiChacha && globalThis.__darkEmojiChacha.chacha20poly1305;

// ---------- 加载 argon2（尽力而为，Node 里 WASM 未必能起；失败则跳过 argon2 向量） ----------
let argon2 = null;
try {
  const { createRequire } = await import('node:module');
  const require = createRequire(import.meta.url);
  argon2 = require(path.join(ROOT, 'src/js/argon2-bundled.min.js'));
} catch (e) {
  argon2 = null;
}

// ---------- 加载 emojiCipher.js 里的信封头纯函数（追加导出尾巴，零改动原文件） ----------
function loadEnvelope() {
  const src = readFileSync(path.join(ROOT, 'src/js/emojiCipher.js'), 'utf8');
  const tail = `
;globalThis.__env = {
  buildEnvelopeHeaderBytes, encodeEnvelopeHeader, decodeEnvelopeHeader, envelopeFieldStreamByte,
  ENVELOPE_MAGIC_HI, ENVELOPE_VERSION, ENVELOPE_HEADER_BYTES, ENVELOPE_HEADER_BASE,
  ENVELOPE_HEADER_BITS_PER_CHAR, ENVELOPE_HEADER_CHARS, NO_PASSWORD_SECRET,
  optionAlgorithmSelectionMap, optionIterationsCountMap, optionBaseValueMap,
  ENVELOPE_ALGORITHM_KEYS, ENVELOPE_ITERATION_KEYS, ENVELOPE_BASE_KEYS,
  ENVELOPE_KDF_KEYS, ENVELOPE_VERSION_KEYS, extractEncryptionParametersInWorker,
  makeGzTextInflater, parseHeaderFromText, gateStripText, countGateOutsiders,
  cleanPastedCiphertext, getVersionGateCps, buildStreamGateCps, countFormatControls
};`;
  // loadEmojiLibrary's Node branch calls require('fs'); expose it to the Function scope.
  globalThis.require = globalThis.require || createRequire(import.meta.url);
  new Function(src + tail)();
  return globalThis.__env;
}
const env = loadEnvelope();

// ---------- 加载 emojiWorker.js，通过 self shim 驱动真实 worker 代码 ----------
function loadWorker() {
  const out = [];
  const selfShim = {
    postMessage: (m) => { out.push(m); },
    onmessage: null,
  };
  // 预置 chacha / argon2，worker 里的 importScripts 分支即可跳过
  if (chachaImpl) selfShim.__darkEmojiChacha = globalThis.__darkEmojiChacha;
  if (argon2) selfShim.argon2 = argon2;

  // self / importScripts 全程保持指向 shim（worker 的闭包稍后才经 onmessage 调用，
  // 不能在中途恢复为 undefined，否则 self.postMessage 取不到）。
  globalThis.self = selfShim;
  globalThis.importScripts = (url) => {
    const p = path.resolve(path.join(ROOT, 'src/js'), url);
    (0, eval)(readFileSync(p, 'utf8'));
  };
  new Function(readFileSync(path.join(ROOT, 'src/js/emojiWorker.js'), 'utf8'))();
  return { selfShim, out };
}
const worker = loadWorker();

// 驱动 worker 任务：清空消息 → 调 onmessage → 取 result
async function callTask(taskData) {
  worker.out.length = 0;
  await worker.selfShim.onmessage({ data: taskData });
  const resultMsg = worker.out.find((m) => m && m.type === 'result');
  if (resultMsg && resultMsg.success) return resultMsg.result;
  if (resultMsg && !resultMsg.success) throw new Error(resultMsg.error || 'task failed');
  throw new Error(`no result for task "${taskData.task}"`);
}

// ---------- 词表与公开头字母表 ----------
const headerAlphabet = JSON.parse(readFileSync(path.join(ROOT, 'assets/emoji/header-alphabet.json'), 'utf8'));
function loadLib(versionKey) {
  return JSON.parse(readFileSync(path.join(ROOT, 'assets/emoji', versionKey + '.json'), 'utf8'));
}

// ---------- 复刻主线程 encrypt 流水线（v6：驱动 encryptStreamInit/Feed/Final） ----------
async function pipelineEncrypt({ password, algorithm, iterations, baseN, versionKey, salt, iv, filename, text, base64, isBinary, method, sc }) {
  // v6.4: the encrypt side never sanitizes user data - nothing to mirror here.
  salt = typeof salt === 'string' ? fromHex(salt) : salt;
  iv = typeof iv === 'string' ? fromHex(iv) : iv;
  const algoIndex = env.ENVELOPE_ALGORITHM_KEYS.indexOf(algorithm);
  const iterIndex = env.ENVELOPE_ITERATION_KEYS.indexOf(
    Object.keys(env.optionIterationsCountMap).find((k) => env.optionIterationsCountMap[k] === iterations)
  );
  const baseIndex = env.ENVELOPE_BASE_KEYS.indexOf(
    Object.keys(env.optionBaseValueMap).find((k) => env.optionBaseValueMap[k] === baseN)
  );
  const verIndex = env.ENVELOPE_VERSION_KEYS.indexOf(versionKey);
  const kdfIndex = 0; // PBKDF2（argon2 单独测）
  const hasPassword = !!(password && password.length > 0);
  const effectivePassword = hasPassword ? password : env.NO_PASSWORD_SECRET;
  const emojiLibrary = loadLib(versionKey);

  const kdfSalt = new Uint8Array(21);
  kdfSalt.set(salt, 0);
  kdfSalt[16] = algoIndex; kdfSalt[17] = iterIndex; kdfSalt[18] = baseIndex; kdfSalt[19] = verIndex; kdfSalt[20] = kdfIndex;

  const keyMaterial = await callTask({ task: 'pbkdf2', password: effectivePassword, saltBytes: kdfSalt.buffer, iterations });
  const { cipherKey, emojiSeedRealIndices } = await callTask({
    task: 'deriveCipherKeyAndAlphabet', keyMaterial, baseN, emojiLibrary,
  });

  // payload raw bytes（与 emojiCipher.encrypt 一致：text→UTF-8，二进制→base64 解码）
  let payloadBytes;
  if (isBinary && base64 != null) payloadBytes = new Uint8Array(Buffer.from(base64, 'base64'));
  else payloadBytes = new TextEncoder().encode(text != null ? text : '');
  // 默认 method=0（无压缩）：确定性向量要求字节冻结；行为测试显式传 2
  const m = method === undefined ? 0 : method;

  await callTask({
    task: 'encryptStreamInit', key: cipherKey, algorithmName: algorithm, method: m, hasPassword,
    baseN, realIndices: emojiSeedRealIndices, emojiLibrary,
    filename: filename || 'content.txt', isBinary: !!isBinary, streamToMain: false,
    ...(iv ? { iv: iv.buffer } : {}),
    ...(sc ? { sc } : {}),
  });
  const FEED = 1024 * 1024;
  for (let off = 0; off < payloadBytes.length; off += FEED) {
    await callTask({ task: 'encryptStreamFeed', chunk: payloadBytes.subarray(off, Math.min(off + FEED, payloadBytes.length)) });
  }
  const info = await callTask({ task: 'encryptStreamFinal' });

  const headerBytes = env.buildEnvelopeHeaderBytes({
    hasPassword, salt, algorithmIndex: algoIndex, iterationIndex: iterIndex,
    baseIndex, versionIndex: verIndex, kdfIndex, bodyLength: info.bodyLength,
  });
  const headerChars = env.encodeEnvelopeHeader(headerBytes, headerAlphabet);
  const cipherText = headerChars + info.chunks.join('');

  return { cipherText, compression: info.compressionInfo, bodyLength: info.bodyLength, segments: info.segments };
}

// ---------- 复刻主线程 decrypt 流水线（v6：驱动 decryptStreamInit/Chunk/Final） ----------
// v6.4: mirrors the production gates - header parsed through parseHeaderFromText (header
// alphabet code-point gate) and the decode stream gated with buildStreamGateCps.
async function pipelineDecrypt(cipherText, password) {
  const header = await env.parseHeaderFromText(cipherText);
  if (!header) throw new Error('INVALID_CIPHER');
  if (header.hasPassword && (!password || password.length === 0)) throw new Error('PASSWORD_REQUIRED');
  const effectivePassword = header.hasPassword ? password : env.NO_PASSWORD_SECRET;
  const emojiLibrary = loadLib(header.versionKey);

  const kdfSalt = new Uint8Array(21);
  kdfSalt.set(header.salt, 0);
  kdfSalt[16] = header.algorithmIndex; kdfSalt[17] = header.iterationIndex;
  kdfSalt[18] = header.baseIndex; kdfSalt[19] = header.versionIndex; kdfSalt[20] = header.kdfIndex;

  const keyMaterial = await callTask({
    task: header.kdfKey === 'PBKDF2' ? 'pbkdf2' : 'argon2id',
    password: effectivePassword, saltBytes: kdfSalt.buffer,
    iterations: header.iterations,
    ...(header.kdfKey === 'PBKDF2' ? {} : header.kdfParams || {}),
  });
  const { cipherKey, emojiSeedRealIndices } = await callTask({
    task: 'deriveCipherKeyAndAlphabet', keyMaterial, baseN: header.baseN, emojiLibrary,
  });

  await callTask({
    task: 'decryptStreamInit', key: cipherKey, algorithmName: header.algorithm,
    baseN: header.baseN, hasPassword: header.hasPassword, emojiLibrary, realIndices: emojiSeedRealIndices,
    skipChars: env.ENVELOPE_HEADER_CHARS, bodyLength: header.bodyLength,
  });
  const gateCps = await env.buildStreamGateCps(emojiSeedRealIndices, emojiLibrary);
  const body = env.gateStripText(cipherText, gateCps).text; // 含头部，worker 自己跳过 24 头字形
  const CH = 8 * 1024 * 1024;
  for (let off = 0; off < body.length; off += CH) {
    await callTask({ task: 'decryptStreamChunk', chunk: body.slice(off, Math.min(off + CH, body.length)) });
  }
  return callTask({ task: 'decryptStreamFinal' });
}

// v6 手工构造密文（分段篡改类测试用）：绕开加密流水线，直接按契约拼字节流，
// 但 KDF 链与 pipelineDecrypt 完全一致（password+salt → cipherKey），保证可解。
// Base256（1 字节 = 1 字形）时密文字节与字形一一对应，分段边界可精确操纵。
// 返回 { cipherText, segRanges }（segRanges[i] = {start, end} 为该密文段在 cipherText 中的字形区间）
async function forgeCipher({ password, algorithm = 'AES-256-GCM', iterations = 100000, baseN = 256, versionKey = 'Emoji-v12.0', salt, filename = 'c.bin', content, method = 0, finalIsFinalOverride }) {
  const emojiLibrary = loadLib(versionKey);
  if (emojiLibrary.length < baseN) throw new Error('forge: library smaller than baseN');
  const algoIndex = env.ENVELOPE_ALGORITHM_KEYS.indexOf(algorithm);
  const iterIndex = env.ENVELOPE_ITERATION_KEYS.indexOf(
    Object.keys(env.optionIterationsCountMap).find((k) => env.optionIterationsCountMap[k] === iterations));
  const baseIndex = env.ENVELOPE_BASE_KEYS.indexOf(
    Object.keys(env.optionBaseValueMap).find((k) => env.optionBaseValueMap[k] === baseN));
  const verIndex = env.ENVELOPE_VERSION_KEYS.indexOf(versionKey);
  const hasPassword = !!(password && password.length > 0);
  const effectivePassword = hasPassword ? password : env.NO_PASSWORD_SECRET;
  const kdfSalt = new Uint8Array(21);
  kdfSalt.set(salt, 0);
  kdfSalt[16] = algoIndex; kdfSalt[17] = iterIndex; kdfSalt[18] = baseIndex; kdfSalt[19] = verIndex; kdfSalt[20] = 0;
  const keyMaterial = await callTask({ task: 'pbkdf2', password: effectivePassword, saltBytes: kdfSalt.buffer, iterations });
  const { cipherKey, emojiSeedRealIndices } = await callTask({
    task: 'deriveCipherKeyAndAlphabet', keyMaterial, baseN, emojiLibrary,
  });

  // 明文流 = [0xDE,0x02,method] || container（method=0 时无压缩，容器明文可预测）
  const nameB = new TextEncoder().encode(filename);
  const container = new Uint8Array(3 + nameB.length + content.length);
  container[0] = 1; container[1] = nameB.length & 0xFF; container[2] = (nameB.length >>> 8) & 0xFF;
  container.set(nameB, 3); container.set(content, 3 + nameB.length);
  const plain = new Uint8Array(3 + container.length);
  plain.set([0xDE, 0x02, method], 0); plain.set(container, 3);

  const SEG = 1024 * 1024;
  const N = Math.max(1, Math.ceil(plain.length / SEG));
  const ivB = webcrypto.getRandomValues(new Uint8Array(12));
  const ck = await webcrypto.subtle.importKey('raw', new Uint8Array(cipherKey), 'AES-GCM', false, ['encrypt']);

  const out = [ivB];
  const ranges = [];
  for (let i = 0; i < N; i++) {
    const pt = plain.subarray(i * SEG, Math.min((i + 1) * SEG, plain.length));
    const nonce = new Uint8Array(12);
    nonce.set(ivB.subarray(0, 8), 0);
    new DataView(nonce.buffer).setUint32(8, i, true);
    const isFinal = (finalIsFinalOverride !== undefined && i === N - 1) ? finalIsFinalOverride : (i === N - 1);
    const aad = new Uint8Array(22);
    aad[0] = 0xDE; aad[1] = 0x08; aad.set(ivB.subarray(0, 8), 2);
    new DataView(aad.buffer).setUint32(10, i, true);
    aad[14] = isFinal ? 1 : 0;
    aad[15] = hasPassword ? 1 : 0;
    if (isFinal) {
      let v = plain.length;                    // uint48-LE total bodyLength (final segment only)
      for (let j = 16; j < 22; j++) { aad[j] = v % 256; v = Math.floor(v / 256); }
    }
    const ct = new Uint8Array(await webcrypto.subtle.encrypt({ name: 'AES-GCM', iv: nonce, additionalData: aad }, ck, pt));
    let pre = 0; for (const b of out) pre += b.length;
    ranges.push({ bodyStart: pre, len: ct.length });
    out.push(ct);
  }
  const stream = new Uint8Array(out.reduce((a, x) => a + x.length, 0));
  let w = 0; for (const b of out) { stream.set(b, w); w += b.length; }

  // Base256：1 字节 = 1 字形（成本序字母表），字节流与字形串一一对应
  const alphabet = emojiSeedRealIndices.slice(0, baseN).map((idx) => emojiLibrary[idx]);
  let bodyStr = '';
  for (let i = 0; i < stream.length; i++) bodyStr += alphabet[stream[i]];
  const segGlyphRanges = ranges.map((r) => ({
    start: env.ENVELOPE_HEADER_CHARS + r.bodyStart,
    end: env.ENVELOPE_HEADER_CHARS + r.bodyStart + r.len,
  }));

  const headerBytes = env.buildEnvelopeHeaderBytes({
    hasPassword, salt, algorithmIndex: algoIndex, iterationIndex: iterIndex,
    baseIndex, versionIndex: verIndex, kdfIndex: 0, bodyLength: plain.length,
  });
  const headerChars = env.encodeEnvelopeHeader(headerBytes, headerAlphabet);
  return { cipherText: headerChars + bodyStr, segRanges: segGlyphRanges, segments: N };
}

// Node webcrypto 的 getRandomValues 单次上限 65536 字节：大体积随机内容分块生成
function randomBytes(n) {
  const out = new Uint8Array(n);
  for (let off = 0; off < n; off += 65536) {
    webcrypto.getRandomValues(out.subarray(off, Math.min(off + 65536, n)));
  }
  return out;
}

// ---------- 最小测试框架 ----------
const tests = [];
function test(name, fn) { tests.push({ name, fn }); }
let failures = 0;

async function main() {
  const frozen = GEN ? {} : JSON.parse(readFileSync(VECTORS_PATH, 'utf8'));

  // ============ 1) 独立交叉校验（node:crypto OpenSSL vs 本项目实现） ============
  test('ChaCha20-Poly1305 匹配 RFC 8439 官方向量', async () => {
    const key = fromHex('808182838485868788898a8b8c8d8e8f909192939495969798999a9b9c9d9e9f');
    const nonce = fromHex('070000004041424344454647');
    const aad = fromHex('50515253c0c1c2c3c4c5c6c7');
    const pt = fromHex('4c616469657320616e642047656e746c656d656e206f662074686520636c617373206f66202739393a204966204920636f756c64206f6666657220796f75206f6e6c79206f6e652074697020666f7220746865206675747572652c2073756e73637265656e20776f756c642062652069742e');
    const expected = 'd31a8d34648e60db7b86afbc53ef7ec2a4aded51296e08fea9e2b5a736ee62d63dbea45e8ca9671282fafb69da92728b1a71de0a9e060b2905d6a5b67ecd3b3692ddbd7f2d778b8c9803aee328091b58fab324e4fad675945585808b4831d7bc3ff4def08e4b7a9de576d26586cec64b6116' + '1ae10b594f09e26a7e902ecbd0600691';
    const ct = chachaImpl(key.slice(), nonce.slice(), aad).encrypt(pt);
    assertEq(hex(ct), expected, 'ciphertext||tag');
  });

  test('PBKDF2-SHA256（WebCrypto）匹配 node:crypto', async () => {
    const password = 'DarkEmoji-pbkdf2-check';
    const salt = fromHex('00112233445566778899aabbccddeeff00'); // 16 字节
    const iterations = 1000;
    const viaWorker = await callTask({ task: 'pbkdf2', password, saltBytes: salt.buffer, iterations });
    const viaNode = pbkdf2Sync(password, Buffer.from(salt), iterations, 32, 'sha256');
    assertEq(hex(viaWorker), viaNode.toString('hex'), 'key material');
  });

  test('AES-256-GCM（WebCrypto）匹配 node:crypto', async () => {
    const key = fromHex('000102030405060708090a0b0c0d0e0f101112131415161718191a1b1c1d1e1f');
    const iv = fromHex('000102030405060708090a0b');
    const pt = new TextEncoder().encode('The quick brown fox jumps over the lazy dog');
    const viaWeb = await webcrypto.subtle.encrypt({ name: 'AES-GCM', iv }, await webcrypto.subtle.importKey('raw', key, 'AES-GCM', false, ['encrypt']), pt);
    const cipher = createCipheriv('aes-256-gcm', Buffer.from(key), Buffer.from(iv));
    const viaNode = Buffer.concat([cipher.update(Buffer.from(pt)), cipher.final(), cipher.getAuthTag()]);
    assertEq(hex(viaWeb), viaNode.toString('hex'), 'ciphertext||tag');
  });

  test('HKDF-Expand(cipherKey) 匹配 node:crypto 手工重算', async () => {
    const keyMaterial = fromHex('0f0e0d0c0b0a09080706050403020100ffeeddccbbaa99887766554433221100');
    const viaWorker = await callTask({
      task: 'deriveCipherKeyAndAlphabet', keyMaterial: keyMaterial.buffer, baseN: 64, emojiLibrary: loadLib('Emoji-v4.0'),
    });
    const info = new TextEncoder().encode('cipherKey');
    let t = Buffer.alloc(0);
    const okm = [];
    for (let i = 1; i <= 1; i++) {
      const input = Buffer.concat([t, Buffer.from(info), Buffer.from([i])]);
      t = createHmac('sha256', Buffer.from(keyMaterial)).update(input).digest();
      okm.push(t);
    }
    assertEq(hex(viaWorker.cipherKey), Buffer.concat(okm).subarray(0, 32).toString('hex'), 'cipherKey');
  });

  // ============ 2) 冻结向量（vectors.json） ============
  const headerParams = {
    salt: '0f0e0d0c0b0a09080706050403020100',
    hasPassword: true, algorithmIndex: 0, iterationIndex: 2, baseIndex: 5, versionIndex: 8, kdfIndex: 0, bodyLength: 1234,
  };

  test('信封头：固定盐 → 固定 24 字形（冻结）', async () => {
    const salt = fromHex(headerParams.salt);
    const bytes = env.buildEnvelopeHeaderBytes({ ...headerParams, salt });
    const glyphs = env.encodeEnvelopeHeader(bytes, headerAlphabet);
    const nGlyphs = Array.from(new Intl.Segmenter(undefined, { granularity: 'grapheme' }).segment(glyphs)).length;
    if (nGlyphs !== env.ENVELOPE_HEADER_CHARS) throw new Error('header glyph count != ' + env.ENVELOPE_HEADER_CHARS + ' (got ' + nGlyphs + ')');
    if (GEN) frozen.envelopeHeader = { params: headerParams, glyphs };
    else assertEq(glyphs, frozen.envelopeHeader.glyphs, 'header glyphs');
    // 解码往返
    const decoded = env.decodeEnvelopeHeader(glyphs, headerAlphabet);
    assertEq(decoded.hasPassword, true, 'hasPassword');
    assertEq(decoded.bodyLength, 1234, 'bodyLength');
    assertEq(decoded.algorithm, 'AES-256-GCM', 'algorithm');
    assertEq(hex(decoded.salt), headerParams.salt, 'salt roundtrip');
  });

  test('信封头：字段掩码流（envelopeFieldStreamByte）冻结', async () => {
    const salt = fromHex(headerParams.salt);
    const stream = Array.from({ length: 14 }, (_, i) => env.envelopeFieldStreamByte(salt, i).toString(16).padStart(2, '0')).join('');
    if (GEN) frozen.envelopeMaskStream = stream;
    else assertEq(stream, frozen.envelopeMaskStream, 'mask stream');
  });

  test('13 个版本成本字母表顺序摘要（冻结）', async () => {
    const alphabets = [];
    for (const vk of env.ENVELOPE_VERSION_KEYS) {
      const lib = loadLib(vk);
      const { emojiSeedRealIndices } = await callTask({
        task: 'deriveCipherKeyAndAlphabet',
        keyMaterial: fromHex('00'.repeat(32)).buffer, baseN: lib.length, emojiLibrary: lib,
      });
      const order = emojiSeedRealIndices;
      alphabets.push({
        version: vk, count: lib.length,
        orderSha256: sha256hex(order.join(',')),
        first16: order.slice(0, 16).map((i) => lib[i]),
      });
    }
    if (GEN) frozen.alphabets = alphabets;
    else {
      for (const a of alphabets) {
        const ref = frozen.alphabets.find((x) => x.version === a.version);
        if (!ref) throw new Error('missing frozen alphabet for ' + a.version);
        assertEq(a.orderSha256, ref.orderSha256, a.version + ' order sha256');
      }
    }
  });

  // 端到端确定性向量（固定 salt + iv → 固定密文；method=0 无压缩保证字节冻结）
  const e2eCases = [
    {
      id: 'aes-1024-v12', password: 'correct-horse-battery-staple',
      algorithm: 'AES-256-GCM', iterations: 100000, baseN: 1024, versionKey: 'Emoji-v12.0',
      salt: '0f0e0d0c0b0a09080706050403020100', iv: '0b0a09080706050403020100',
      filename: 'hello.txt', text: 'DarkEmoji deterministic vector #1 (incompressible-ish)',
    },
    {
      id: 'chacha-64-v4', password: 'Tr0ub4dor&3',
      algorithm: 'ChaCha20-Poly1305', iterations: 100000, baseN: 64, versionKey: 'Emoji-v4.0',
      salt: '1112131415161718191a1b1c1d1e1f20', iv: '1514131211100f0e0d0c0b0a',
      filename: 'note.txt', text: 'DarkEmoji deterministic vector #2',
    },
    {
      id: 'nopassword-aes-1024-v12', password: '',
      algorithm: 'AES-256-GCM', iterations: 100000, baseN: 1024, versionKey: 'Emoji-v12.0',
      salt: '2122232425262728292a2b2c2d2e2f30', iv: '2b2a29282726252423222120',
      filename: 'public.txt', text: 'DarkEmoji deterministic vector #3 (no password)',
    },
  ];

  for (const c of e2eCases) {
    test(`端到端确定性向量：${c.id}`, async () => {
      const { cipherText, compression } = await pipelineEncrypt(c);
      const rec = { id: c.id, password: c.password, algorithm: c.algorithm, iterations: c.iterations,
        baseN: c.baseN, versionKey: c.versionKey, salt: c.salt, iv: c.iv, filename: c.filename,
        text: c.text, compression: compression.algorithm, ciphertext: cipherText };
      if (GEN) {
        frozen.e2e = frozen.e2e || [];
        frozen.e2e.push(rec);
      } else {
        const ref = frozen.e2e.find((x) => x.id === c.id);
        if (!ref) throw new Error('missing frozen e2e vector ' + c.id);
        assertEq(cipherText, ref.ciphertext, 'deterministic ciphertext');
        assertEq(compression.algorithm, ref.compression, 'compression method (应为 none)');
      }
    });
  }

  // ============ 3) 行为校验 ============
  test('往返：随机盐/iv 加密后能解密还原（文本 + deflate 压缩）', async () => {
    const { cipherText } = await pipelineEncrypt({
      password: 'pw-1', algorithm: 'AES-256-GCM', iterations: 100000, baseN: 1024, versionKey: 'Emoji-v12.0',
      salt: webcrypto.getRandomValues(new Uint8Array(16)), iv: webcrypto.getRandomValues(new Uint8Array(12)),
      filename: 'big.txt', text: 'a'.repeat(20000), method: 2,
    });
    const res = await pipelineDecrypt(cipherText, 'pw-1');
    assertEq(res.content, 'a'.repeat(20000), 'roundtrip content');
    assertEq(res.filename, 'big.txt', 'roundtrip filename');
  });

  test('往返：ChaCha + 二进制内容（deflate）', async () => {
    const binBytes = webcrypto.getRandomValues(new Uint8Array(5000));
    const b64 = Buffer.from(binBytes).toString('base64');
    const { cipherText } = await pipelineEncrypt({
      password: 'pw-2', algorithm: 'ChaCha20-Poly1305', iterations: 100000, baseN: 256, versionKey: 'Emoji-v5.0',
      salt: webcrypto.getRandomValues(new Uint8Array(16)), iv: webcrypto.getRandomValues(new Uint8Array(12)),
      filename: 'blob.bin', base64: b64, isBinary: true, method: 2,
    });
    const res = await pipelineDecrypt(cipherText, 'pw-2');
    assertEq(res.isBinary, true, 'isBinary');
    assertEq(hex(res.contentBytes), hex(binBytes), 'binary roundtrip bytes');
  });

  test('往返：白名单语义 method=0 无压缩 + 解压字段 none', async () => {
    const payload = Buffer.from('89504e470d0a1a0a', 'hex').toString('base64'); // fake png bytes
    const { cipherText, compression } = await pipelineEncrypt({
      password: 'pw-wl', algorithm: 'AES-256-GCM', iterations: 100000, baseN: 1024, versionKey: 'Emoji-v12.0',
      salt: webcrypto.getRandomValues(new Uint8Array(16)), iv: webcrypto.getRandomValues(new Uint8Array(12)),
      filename: 'photo.png', base64: payload, isBinary: true, method: 0,
    });
    assertEq(compression.algorithm, 'none', 'method=0 → none');
    const res = await pipelineDecrypt(cipherText, 'pw-wl');
    assertEq(hex(res.contentBytes), hex(new Uint8Array(Buffer.from(payload, 'base64'))), 'method=0 roundtrip');
  });

  // ---- v6.1 行为：method=2 探测回退（压不小就退回 0，恢复 v5 的"取小"保证） ----
  test('探测回退：随机字节 method=2 → 实际记 method=0（none）且往返一致', async () => {
    const rnd = webcrypto.getRandomValues(new Uint8Array(4096));
    const b64 = Buffer.from(rnd).toString('base64');
    const { cipherText, compression } = await pipelineEncrypt({
      password: 'pw-probe', algorithm: 'AES-256-GCM', iterations: 100000, baseN: 1024, versionKey: 'Emoji-v12.0',
      salt: webcrypto.getRandomValues(new Uint8Array(16)), iv: webcrypto.getRandomValues(new Uint8Array(12)),
      filename: 'noise.bin', base64: b64, isBinary: true, method: 2,
    });
    assertEq(compression.algorithm, 'none', '随机数据 deflate 无收益 → 回退 none');
    const res = await pipelineDecrypt(cipherText, 'pw-probe');
    assertEq(hex(res.contentBytes), hex(rnd), '探测回退后字节一致');
  });

  test('探测保留：可压缩文本 method=2 → 实际 deflate 且往返一致', async () => {
    const { cipherText, compression } = await pipelineEncrypt({
      password: 'pw-probe2', algorithm: 'AES-256-GCM', iterations: 100000, baseN: 1024, versionKey: 'Emoji-v12.0',
      salt: webcrypto.getRandomValues(new Uint8Array(16)), iv: webcrypto.getRandomValues(new Uint8Array(12)),
      filename: 'rep.txt', text: 'hello'.repeat(20000), method: 2,
    });
    assertEq(compression.algorithm, 'deflate', '有收益 → 保持 deflate');
    const res = await pipelineDecrypt(cipherText, 'pw-probe2');
    assertEq(res.content, 'hello'.repeat(20000), 'deflate 往返一致');
  });

  // ---- v6.1 探测边界：跨 V6_PROBE_LIMIT(16MiB) 时"提交/回退"发生在流中途而非 finalize ----
  // 大密文的多 MiB 往返同时给解密侧分段累积补上规模覆盖（此前回归全是小输入）。
  test('探测边界：16MiB+1 半可压数据 → 流中途提交 deflate，多段大密文往返一致', async () => {
    // 一半随机 + 一半零：deflate 有收益（探测提交）但压后仍 >1MiB（流式 deflate 走多段）。
    const half = 8 * 1024 * 1024;
    const payload = Buffer.alloc(16 * 1024 * 1024 + 1); // 后段保持零填充 → 16MiB+1
    Buffer.from(randomBytes(half)).copy(payload, 0);
    const b64 = payload.toString('base64');
    const { cipherText, compression, segments } = await pipelineEncrypt({
      password: 'pw-probe3', algorithm: 'AES-256-GCM', iterations: 100000, baseN: 1024, versionKey: 'Emoji-v12.0',
      salt: webcrypto.getRandomValues(new Uint8Array(16)), iv: webcrypto.getRandomValues(new Uint8Array(12)),
      filename: 'big.bin', base64: b64, isBinary: true, method: 2,
    });
    assertEq(compression.algorithm, 'deflate', '有收益 → 探测在 16MiB 边界流中途提交 deflate');
    const res = await pipelineDecrypt(cipherText, 'pw-probe3');
    assertEq(hex(res.contentBytes), hex(new Uint8Array(payload.buffer)), '16MiB+1 大载荷流中途提交后字节一致');
    if (segments < 5) throw new Error(`expected multi-segment compressed body, got ${segments}`);
  });

  test('探测边界：16MiB+1 随机字节 → 流中途回退 none，17 段大密文完整解密', async () => {
    const payload = new Uint8Array(randomBytes(16 * 1024 * 1024 + 1));
    const b64 = Buffer.from(payload).toString('base64');
    const { cipherText, compression, segments } = await pipelineEncrypt({
      password: 'pw-probe4', algorithm: 'AES-256-GCM', iterations: 100000, baseN: 1024, versionKey: 'Emoji-v12.0',
      salt: webcrypto.getRandomValues(new Uint8Array(16)), iv: webcrypto.getRandomValues(new Uint8Array(12)),
      filename: 'big.bin', base64: b64, isBinary: true, method: 2,
    });
    assertEq(compression.algorithm, 'none', '随机数据在 16MiB 探测边界回退 none');
    assertEq(segments, 17, '回退载荷 (16MiB+1+3B) → 17 段');
    const res = await pipelineDecrypt(cipherText, 'pw-probe4');
    assertEq(hex(res.contentBytes), hex(payload), '回退后 17 段大密文逐段完整解密');
  });

  // ---- v6.1 gz 下载/解密：流式 gzip 解压器必须逐切片产出与原文一致的文本 ----
  test('gz 流式解压器：多切片喂入产出文本与原文一致（含多字节边界）', async () => {
    // Multi-byte heavy emoji text: slice boundaries WILL split codepoints
    const text = '🧪测试emoji文本🎉DarkEmoji gz inflator⚡'.repeat(50000);
    const rawBytes = new TextEncoder().encode(text);
    const cs = new CompressionStream('gzip');
    const w = cs.writable.getWriter();
    w.write(rawBytes); w.close();
    const gzBytes = new Uint8Array(await new Response(cs.readable).arrayBuffer());
    const inf = env.makeGzTextInflater();
    let out = '';
    const SLICE = 100 * 1024; // many small feeds: exercises lag + partial codepoints constantly
    for (let off = 0; off < gzBytes.length; off += SLICE) {
      out += await inf.feed(gzBytes.slice(off, Math.min(off + SLICE, gzBytes.length)));
    }
    out += await inf.finish();
    assertEq(out.length, text.length, 'gz 流式解压文本长度一致');
    assertEq(out.slice(0, 200), text.slice(0, 200), 'gz 流式解压开头一致');
    assertEq(out.slice(-200), text.slice(-200), 'gz 流式解压结尾一致（截断必须暴露而非吞尾）');
    if (out !== text) throw new Error('gz streamed inflate mismatch');
  });

  test('gz 端到端：密文 gzip 后经流式解压完整解密（method=0 文本）', async () => {
    const text = 'DarkEmoji gz end-to-end 🚀 payload line\n'.repeat(8000);
    const { cipherText } = await pipelineEncrypt({
      password: 'pw-gz-e2e', algorithm: 'AES-256-GCM', iterations: 100000, baseN: 1024, versionKey: 'Emoji-v12.0',
      salt: webcrypto.getRandomValues(new Uint8Array(16)), iv: webcrypto.getRandomValues(new Uint8Array(12)),
      filename: 'e2e.txt', text, method: 0,
    });
    const cs = new CompressionStream('gzip');
    const w = cs.writable.getWriter();
    w.write(new TextEncoder().encode(cipherText)); w.close();
    const gzBytes = new Uint8Array(await new Response(cs.readable).arrayBuffer());
    if (!(gzBytes[0] === 0x1F && gzBytes[1] === 0x8B)) throw new Error('expected gzip magic');
    // Mirror the browser loop: raw gz slices -> inflator -> decryptStreamChunk
    const inf = env.makeGzTextInflater();
    let inflated = '';
    for (let off = 0; off < gzBytes.length; off += 64 * 1024) {
      inflated += await inf.feed(gzBytes.slice(off, Math.min(off + 64 * 1024, gzBytes.length)));
    }
    inflated += await inf.finish();
    if (inflated !== cipherText) throw new Error('gz round of ciphertext mismatch');
    const res = await pipelineDecrypt(inflated, 'pw-gz-e2e');
    assertEq(res.content, text, 'gz 密文经解压后解密内容一致');
  });

  // ---- v6.1 抽样自检：小输入 + 阈值改写，跑通"全检→抽样"完整切换与窗口验证 ----
  const scTiny = { fullBytes: 4096, sampleWindow: 1024, stride: 4, chunkChars: 512 };
  test('抽样自检：大输入走完整切换路径往返一致（method=0）', async () => {
    const rnd = webcrypto.getRandomValues(new Uint8Array(40000));
    const b64 = Buffer.from(rnd).toString('base64');
    const { cipherText } = await pipelineEncrypt({
      password: 'pw-sc', algorithm: 'AES-256-GCM', iterations: 100000, baseN: 1024, versionKey: 'Emoji-v12.0',
      salt: webcrypto.getRandomValues(new Uint8Array(16)), iv: webcrypto.getRandomValues(new Uint8Array(12)),
      filename: 'big.bin', base64: b64, isBinary: true, method: 0, sc: scTiny,
    });
    const res = await pipelineDecrypt(cipherText, 'pw-sc');
    assertEq(hex(res.contentBytes), hex(rnd), '全检→抽样切换后密文可完整解密');
  });

  test('抽样自检：注入落在全检区 → 加密必须报 SELF_CHECK_FAILED', async () => {
    const rnd = webcrypto.getRandomValues(new Uint8Array(40000));
    const b64 = Buffer.from(rnd).toString('base64');
    let threw = '';
    try {
      await pipelineEncrypt({
        password: 'pw-inj1', algorithm: 'AES-256-GCM', iterations: 100000, baseN: 1024, versionKey: 'Emoji-v12.0',
        salt: webcrypto.getRandomValues(new Uint8Array(16)), iv: webcrypto.getRandomValues(new Uint8Array(12)),
        filename: 'big.bin', base64: b64, isBinary: true, method: 0,
        sc: { ...scTiny, injectGlyphCorruptionAt: 80 }, // 全检区（前 4096 密文字节内）
      });
    } catch (e) { threw = String(e.message); }
    if (!threw.includes('SELF_CHECK_FAILED')) throw new Error('全检区注入未被自检拦截: ' + threw);
  });

  test('抽样自检：注入落在抽样区 → 加密放行但解密必须失败（fail-closed）', async () => {
    const rnd = webcrypto.getRandomValues(new Uint8Array(40000));
    const b64 = Buffer.from(rnd).toString('base64');
    // 注入点在全检区之后（抽样区）：可能命中被抽中的窗口（自检拦下），也可能落在未抽中的
    // 窗口（自检放行，密文带瑕疵）——无论哪种，解密端都必须整体失败，绝不吐错明文。
    let encErr = null, cipherText = null;
    try {
      const r = await pipelineEncrypt({
        password: 'pw-inj2', algorithm: 'AES-256-GCM', iterations: 100000, baseN: 1024, versionKey: 'Emoji-v12.0',
        salt: webcrypto.getRandomValues(new Uint8Array(16)), iv: webcrypto.getRandomValues(new Uint8Array(12)),
        filename: 'big.bin', base64: b64, isBinary: true, method: 0,
        sc: { ...scTiny, injectGlyphCorruptionAt: 9000 }, // 抽样区中部
      });
      cipherText = r.cipherText;
    } catch (e) { encErr = String(e.message); }
    if (encErr) {
      if (!encErr.includes('SELF_CHECK_FAILED')) throw new Error('意外的加密错误: ' + encErr);
      return; // 抽中该窗口，自检拦截 —— 也算通过（拦截行为正确）
    }
    let decThrew = false;
    try { await pipelineDecrypt(cipherText, 'pw-inj2'); } catch (e) { decThrew = true; }
    if (!decThrew) throw new Error('注入密文竟被成功解密（安全红线）');
  });

  // ---- v6 分段认证安全矩阵：nonce 段号 + AAD(段号/isFinal) 双保险，全部必须失败 ----
  const forgePw = 'seg-forge-pw';
  const forgeSalt = () => webcrypto.getRandomValues(new Uint8Array(16));

  test('分段边界：bodyLength 恰为 1B / 1MiB±1 的往返', async () => {
    for (const size of [1, 1024 * 1024 - 1, 1024 * 1024, 1024 * 1024 + 1, 2 * 1024 * 1024]) {
      const content = randomBytes(size);
      const { cipherText, segments } = await forgeCipher({
        password: forgePw, salt: forgeSalt(), content,
      });
      const res = await pipelineDecrypt(cipherText, forgePw);
      assertEq(hex(res.contentBytes), hex(content), `size ${size} roundtrip`);
      const expectSeg = Math.max(1, Math.ceil((size + 3 + 3 + 5) / (1024 * 1024))); // +3 marker +3 container hdr + 5B filename 'c.bin'
      assertEq(segments, expectSeg, `size ${size} segment count`);
    }
  });

  test('分段安全：段重排 → 解密必须失败', async () => {
    const content = randomBytes(1024 * 1024 + 500); // 2 segments
    const { cipherText, segRanges, segments } = await forgeCipher({ password: forgePw, salt: forgeSalt(), content });
    if (segments < 2) throw new Error('forge produced <2 segments');
    const g = Array.from(new Intl.Segmenter(undefined, { granularity: 'grapheme' }).segment(cipherText), (s) => s.segment);
    const [a, b] = segRanges;
    const segA = g.slice(a.start, a.end), segB = g.slice(b.start, b.end);
    const tampered = g.slice(0, a.start).concat(segB, segA, g.slice(b.end)).join('');
    let threw = false;
    try { await pipelineDecrypt(tampered, forgePw); } catch (e) { threw = true; }
    if (!threw) throw new Error('reordered segments decrypted without error');
  });

  test('分段安全：删最后一段 → 解密必须失败', async () => {
    const content = randomBytes(1024 * 1024 + 500);
    const { cipherText, segRanges } = await forgeCipher({ password: forgePw, salt: forgeSalt(), content });
    const last = segRanges[segRanges.length - 1];
    const tampered = cipherText.slice(0, last.start);
    let threw = false;
    try { await pipelineDecrypt(tampered, forgePw); } catch (e) { threw = true; }
    if (!threw) throw new Error('dropped final segment decrypted without error');
  });

  test('分段安全：复制最后一段到尾部 → 解密必须失败', async () => {
    const content = randomBytes(1024 * 1024 + 500);
    const { cipherText, segRanges } = await forgeCipher({ password: forgePw, salt: forgeSalt(), content });
    const last = segRanges[segRanges.length - 1];
    const g = Array.from(new Intl.Segmenter(undefined, { granularity: 'grapheme' }).segment(cipherText), (s) => s.segment);
    const tampered = g.concat(g.slice(last.start, last.end)).join('');
    let threw = false;
    try { await pipelineDecrypt(tampered, forgePw); } catch (e) { threw = true; }
    if (!threw) throw new Error('duplicated final segment decrypted without error');
  });

  test('分段安全：isFinal 翻转（最后一段按非末段签）→ 解密必须失败', async () => {
    const content = webcrypto.getRandomValues(new Uint8Array(1200));
    const { cipherText } = await forgeCipher({ password: forgePw, salt: forgeSalt(), content, finalIsFinalOverride: false });
    let threw = false;
    try { await pipelineDecrypt(cipherText, forgePw); } catch (e) { threw = true; }
    if (!threw) throw new Error('isFinal flip decrypted without error');
  });

  test('分段安全：中间段尾部注入 1 字节 → 解密必须失败', async () => {
    const content = randomBytes(1024 * 1024 + 500);
    const { cipherText, segRanges } = await forgeCipher({ password: forgePw, salt: forgeSalt(), content });
    const g = Array.from(new Intl.Segmenter(undefined, { granularity: 'grapheme' }).segment(cipherText), (s) => s.segment);
    // Inject a glyph that IS in the body alphabet (out-of-alphabet junk is skipped by design,
    // so it must be a real matched glyph to test boundary shifting at all).
    const inj = g[segRanges[0].end - 1];
    // 在第 0 段末尾插入一个字形：段 0 长度错位，整条流边界全乱
    const tampered = g.slice(0, segRanges[0].end).concat([inj], g.slice(segRanges[0].end)).join('');
    let threw = false;
    try { await pipelineDecrypt(tampered, forgePw); } catch (e) { threw = true; }
    if (!threw) throw new Error('injected byte decrypted without error');
  });

  test('空正文：0 字节内容往返（至少一段契约）', async () => {
    const { cipherText } = await pipelineEncrypt({
      password: 'pw-empty', algorithm: 'AES-256-GCM', iterations: 100000, baseN: 64, versionKey: 'Emoji-v4.0',
      salt: webcrypto.getRandomValues(new Uint8Array(16)), iv: webcrypto.getRandomValues(new Uint8Array(12)),
      filename: 'empty.txt', text: '', method: 2,
    });
    const res = await pipelineDecrypt(cipherText, 'pw-empty');
    assertEq(res.content, '', 'empty content roundtrip');
  });

  test('参数提取：所有档位（含 Argon2 自定义）从头部完整还原，防 UI 塌缩为 Standard', async () => {
    // The UI preset is recomputed from these restored values; any missing tier makes a
    // custom combo collapse onto Standard. Drive the REAL extractor across representative tiers.
    const cases = [
      { id: 'Standard',       algorithmKey: 'AES-256-GCM',      iterationKey: 'Iterations-1M',   baseKey: 'Base1024', versionKey: 'Emoji-v12.0', kdfKey: 'PBKDF2' },
      { id: 'Custom-default', algorithmKey: 'AES-256-GCM',      iterationKey: 'Iterations-1M',   baseKey: 'Base64',   versionKey: 'Emoji-v4.0',  kdfKey: 'PBKDF2' },
      { id: 'Legacy-100k',    algorithmKey: 'AES-256-GCM',      iterationKey: 'Iterations-100k', baseKey: 'Base64',   versionKey: 'Emoji-v4.0',  kdfKey: 'PBKDF2' },
      { id: 'PBKDF2-100M',    algorithmKey: 'AES-256-GCM',      iterationKey: 'Iterations-100M', baseKey: 'Base1024', versionKey: 'Emoji-v12.0', kdfKey: 'PBKDF2' },
      { id: 'Maximum',        algorithmKey: 'AES-256-GCM',      iterationKey: 'Iterations-1M',   baseKey: 'Base1024', versionKey: 'Emoji-v12.0', kdfKey: 'Argon2id-2048' },
      { id: 'Argon-std-like', algorithmKey: 'AES-256-GCM',      iterationKey: 'Iterations-1M',   baseKey: 'Base1024', versionKey: 'Emoji-v12.0', kdfKey: 'Argon2id-256' },
      { id: 'Argon-custom',   algorithmKey: 'AES-256-GCM',      iterationKey: 'Iterations-1M',   baseKey: 'Base512',  versionKey: 'Emoji-v11.0', kdfKey: 'Argon2id-256' },
      { id: 'ChaCha-custom',  algorithmKey: 'ChaCha20-Poly1305',iterationKey: 'Iterations-1M',   baseKey: 'Base1024', versionKey: 'Emoji-v12.0', kdfKey: 'PBKDF2' },
    ];
    for (const c of cases) {
      const salt = fromHex('0f0e0d0c0b0a09080706050403020100');
      const fields = new Uint8Array(14);
      fields[0] = env.ENVELOPE_MAGIC_HI; fields[1] = env.ENVELOPE_VERSION; fields[2] = 1;
      fields[3] = env.ENVELOPE_ALGORITHM_KEYS.indexOf(c.algorithmKey);
      fields[4] = env.ENVELOPE_ITERATION_KEYS.indexOf(c.iterationKey);
      fields[5] = env.ENVELOPE_BASE_KEYS.indexOf(c.baseKey);
      fields[6] = env.ENVELOPE_VERSION_KEYS.indexOf(c.versionKey);
      fields[7] = env.ENVELOPE_KDF_KEYS.indexOf(c.kdfKey);
      let len = 128;
      for (let i = 0; i < 6; i++) { fields[8 + i] = len % 256; len = Math.floor(len / 256); }
      const headerBytes = new Uint8Array(30);
      headerBytes.set(salt, 0);
      for (let i = 0; i < 14; i++) headerBytes[16 + i] = fields[i] ^ env.envelopeFieldStreamByte(salt, i);
      const glyphs = env.encodeEnvelopeHeader(headerBytes, headerAlphabet);
      const p = await env.extractEncryptionParametersInWorker(glyphs);
      if (!p) throw new Error(c.id + ': extractor returned null');
      assertEq(p.selectedAlgorithm, c.algorithmKey, c.id + ' algorithm');
      assertEq(p.selectedIterations, c.iterationKey, c.id + ' iterations');
      assertEq(p.selectedBase, c.baseKey, c.id + ' base');
      assertEq(p.selectedEmojiVersion, c.versionKey, c.id + ' version');
      assertEq(p.selectedKdf, c.kdfKey, c.id + ' kdf');
    }
  });

  test('篡改检测：改一个正文字形 → 解密必须失败（AEAD）', async () => {
    const { cipherText } = await pipelineEncrypt({
      password: 'pw-3', algorithm: 'AES-256-GCM', iterations: 100000, baseN: 1024, versionKey: 'Emoji-v12.0',
      salt: fromHex('0f0e0d0c0b0a09080706050403020100'), iv: fromHex('0b0a09080706050403020100'),
      filename: 't.txt', text: 'tamper me',
    });
    const segmenter = new Intl.Segmenter(undefined, { granularity: 'grapheme' });
    const glyphs = Array.from(segmenter.segment(cipherText), (s) => s.segment);
    // 改第 25 个字形（跳过 24 个头字形后，第一个正文字形）
    const replacement = headerAlphabet[0] === glyphs[24] ? headerAlphabet[1] : headerAlphabet[0];
    glyphs[24] = replacement;
    const tampered = glyphs.join('');
    let threw = false;
    try { await pipelineDecrypt(tampered, 'pw-3'); } catch (e) { threw = true; }
    if (!threw) throw new Error('tampered ciphertext decrypted without error');
  });

  test('错误密码 → 解密失败', async () => {
    const { cipherText } = await pipelineEncrypt({
      password: 'correct', algorithm: 'AES-256-GCM', iterations: 100000, baseN: 1024, versionKey: 'Emoji-v12.0',
      salt: webcrypto.getRandomValues(new Uint8Array(16)), iv: webcrypto.getRandomValues(new Uint8Array(12)),
      filename: 't.txt', text: 'secret',
    });
    let threw = false;
    try { await pipelineDecrypt(cipherText, 'wrong'); } catch (e) { threw = true; }
    if (!threw) throw new Error('wrong password decrypted without error');
  });

  test('无密码密文：空密码可解，正文内容正确', async () => {
    const { cipherText } = await pipelineEncrypt({
      password: '', algorithm: 'AES-256-GCM', iterations: 100000, baseN: 1024, versionKey: 'Emoji-v12.0',
      salt: webcrypto.getRandomValues(new Uint8Array(16)), iv: webcrypto.getRandomValues(new Uint8Array(12)),
      filename: 'pub.txt', text: 'not secret',
    });
    const header = env.decodeEnvelopeHeader(cipherText, headerAlphabet);
    assertEq(header.hasPassword, false, 'hasPassword=false');
    const res = await pipelineDecrypt(cipherText, '');
    assertEq(res.content, 'not secret', 'no-password content');
  });

  test('头字段拒绝：版本不是 0x08（v7 密文）→ null，0x08 正常解码', async () => {
    const salt = fromHex(headerParams.salt);
    const good = env.buildEnvelopeHeaderBytes({ ...headerParams, salt });
    const goodGlyphs = env.encodeEnvelopeHeader(good, headerAlphabet);
    const decoded = env.decodeEnvelopeHeader(goodGlyphs, headerAlphabet);
    if (decoded === null) throw new Error('legal v8 header rejected');
    // 手工构造 v7 头（version=0x07）：解码必须返回 null（明确不兼容，不静默）
    const fields = new Uint8Array(14);
    fields[0] = env.ENVELOPE_MAGIC_HI; fields[1] = 0x07; fields[2] = 1;
    const bytes = new Uint8Array(30);
    bytes.set(salt, 0);
    for (let i = 0; i < 14; i++) bytes[16 + i] = fields[i] ^ env.envelopeFieldStreamByte(salt, i);
    const oldGlyphs = env.encodeEnvelopeHeader(bytes, headerAlphabet);
    if (env.decodeEnvelopeHeader(oldGlyphs, headerAlphabet) !== null) {
      throw new Error('v7 (0x07) header not rejected');
    }
  });

  test('头字段拒绝：flags 高位非 0 → null（手工构造）', async () => {
    const salt = fromHex(headerParams.salt);
    const fields = new Uint8Array(14);
    fields[0] = env.ENVELOPE_MAGIC_HI;
    fields[1] = env.ENVELOPE_VERSION;
    fields[2] = 0x80; // 高位非 0
    const bytes = new Uint8Array(30);
    bytes.set(salt, 0);
    for (let i = 0; i < 14; i++) bytes[16 + i] = fields[i] ^ env.envelopeFieldStreamByte(salt, i);
    const glyphs = env.encodeEnvelopeHeader(bytes, headerAlphabet);
    const decoded = env.decodeEnvelopeHeader(glyphs, headerAlphabet);
    if (decoded !== null) throw new Error('flags high bit not rejected');
  });

  // ---------- Paste resilience: code-point gates (v6.4) ----------
  // A gate keeps only code points that can appear inside glyphs of the relevant alphabets
  // (header alphabet gate + per-message body gate), so anything an editor injected around
  // the ciphertext (zero-width controls, bidi marks, whitespace, foreign letters) is dropped
  // while every glyph of the ciphertext passes untouched. The suite proves both directions:
  // contaminants are cleaned, and in-alphabet characters are NEVER touched (fail-closed stays).
  const FMT = { ZWSP: '\u200B', ZWNJ: '\u200C', SHY: '\u00AD', WJ: '\u2060', BOM: '\uFEFF', LRE: '\u202A', LRI: '\u202D', PDF: '\u200E' };
  const { cipherText: sanCipher } = await pipelineEncrypt({
    password: 'pw-sanitize', algorithm: 'AES-256-GCM', iterations: 100000, baseN: 1024, versionKey: 'Emoji-v12.0',
    salt: fromHex('0a0b0c0d0e0f00010203040506070809'), iv: fromHex('00112233445566778899AABB'),
    filename: 'san.txt', text: 'sanitize me',
  });

  test('门禁：B站形态（头前 ZWSP + 尾部空格/换行）直接可解，外来字符计数=3', async () => {
    const dirty = FMT.ZWSP + sanCipher + ' \n';
    // Raw dirty string: header gate + body gate clean it inside the decrypt pipeline.
    const res = await pipelineDecrypt(dirty, 'pw-sanitize');
    assertEq(res.content, 'sanitize me', 'Bilibili-shaped ciphertext decrypts through gates');
    // The notice count (what extractEncryptionParametersInWorker reports as cleanedCount).
    const gate = await env.getVersionGateCps('Emoji-v12.0');
    assertEq(env.countGateOutsiders(dirty, gate), 3, 'cleanedCount = ZWSP + space + LF');
    assertEq(env.countGateOutsiders(sanCipher, gate), 0, 'clean ciphertext counts 0');
  });

  test('门禁：合法密文过版本门逐字符恒等（零改动）', async () => {
    const gate = await env.getVersionGateCps('Emoji-v12.0');
    const r = env.gateStripText(sanCipher, gate);
    if (r.text !== sanCipher || r.removed !== 0) {
      throw new Error(`gate altered a clean ciphertext (removed=${r.removed})`);
    }
  });

  test('门禁：隐形控制符（含 206A 算符 / 180E 蒙古分隔符等旧白名单缺口）全部剥离', async () => {
    const controls = FMT.BOM + FMT.LRE + FMT.ZWSP + '\u206A\u206D\u180E\u0600' + sanCipher.slice(0, 24)
      + FMT.WJ + sanCipher.slice(24, 40) + FMT.SHY + sanCipher.slice(40)
      + FMT.ZWNJ + FMT.LRI + FMT.PDF + '\r\n \t';
    const gate = await env.getVersionGateCps('Emoji-v12.0');
    const r = env.gateStripText(controls, gate);
    if (r.text !== sanCipher) throw new Error('not all foreign controls were stripped');
    if (r.removed < 12) throw new Error('removed count too small: ' + r.removed);
    const res = await pipelineDecrypt(controls, 'pw-sanitize');
    assertEq(res.content, 'sanitize me', 'controls-laden ciphertext decrypts through gates');
  });

  test('门禁：承载载荷字符零接触（VS16/ZWJ/肤色修饰符/键帽符 保留）', async () => {
    const loadBearing = '\uFE0F\u200D\u{1F3FB}\u{1F3FF}\u20E3';
    const gate = await env.getVersionGateCps('Emoji-v12.0');
    const r = env.gateStripText(loadBearing, gate);
    if (r.text !== loadBearing || r.removed !== 0) {
      throw new Error('gate touched a load-bearing character');
    }
  });

  test('门禁：v11 专属字形（肤色修饰符等，v18 已无）经 v11 门零接触', async () => {
    const v11 = loadLib('Emoji-v11.0');
    const gate11 = await env.getVersionGateCps('Emoji-v11.0');
    const skin = v11.filter((g) => /[\u{1F3FB}-\u{1F3FF}]/u.test(g)).slice(0, 8);
    if (!skin.length) throw new Error('no skin-tone glyph found in v11 lib');
    for (const g of skin) {
      const r = env.gateStripText(g, gate11);
      if (r.text !== g || r.removed !== 0) throw new Error('v11 gate altered a v11 glyph');
    }
  });

  test('门禁：代理对被劈裂（字形裂成两半）时门删控制符后字形复原', async () => {
    // Insert ZWSP between the high and low surrogate of the first astral glyph.
    const pairIdx = sanCipher.search(/[\uD800-\uDBFF][\uDC00-\uDFFF]/);
    if (pairIdx < 0) throw new Error('no surrogate pair in sample');
    const split = sanCipher.slice(0, pairIdx + 1) + FMT.ZWSP + sanCipher.slice(pairIdx + 1);
    const gate = await env.getVersionGateCps('Emoji-v12.0');
    const r = env.gateStripText(split, gate);
    if (r.text !== sanCipher) throw new Error('surrogate-split ciphertext not restored');
    const res = await pipelineDecrypt(split, 'pw-sanitize');
    assertEq(res.content, 'sanitize me', 'surrogate-split ciphertext decrypts');
  });

  test('门禁：真字形篡改仍 fail-closed（门只删表外码点，不动字表内字形）', async () => {
    const glyphs = [...new Intl.Segmenter(undefined, { granularity: 'grapheme' }).segment(sanCipher)].map(s => s.segment);
    const tampered = glyphs.slice(0, 12).concat([headerAlphabet[0]], glyphs.slice(12)).join('');
    const gate = await env.getVersionGateCps('Emoji-v12.0');
    if (env.gateStripText(tampered, gate).text !== tampered) {
      throw new Error('gate removed an in-alphabet glyph (must only strip foreign code points)');
    }
    let threw = false;
    try { await pipelineDecrypt(tampered, 'pw-sanitize'); } catch (e) { threw = true; }
    if (!threw) throw new Error('tampered header must fail closed');
  });

  test('加密侧零消毒：原文中的控制字符原样进入密文并原样还原', async () => {
    // NB: a LEADING BOM is stripped by TextDecoder itself on decrypt (pre-existing platform
    // behavior, unrelated to gates), so the BOM sits mid-text here.
    const text = 'x' + FMT.BOM + FMT.ZWSP + '  spaced  \n' + FMT.WJ;
    const { cipherText } = await pipelineEncrypt({
      password: 'pw-sym', algorithm: 'AES-256-GCM', iterations: 100000, baseN: 1024, versionKey: 'Emoji-v12.0',
      salt: fromHex('11223344556677889900AABBCCDDEEFF'), iv: fromHex('0102030405060708090A0B0C'),
      filename: 'sym.txt', text,
    });
    const res = await pipelineDecrypt(cipherText, 'pw-sym');
    assertEq(res.content, text, 'user text with controls round-trips byte-identically (no sanitize)');
  });

  test('消毒词表仅用于报数：countFormatControls 只数不改', async () => {
    assertEq(env.countFormatControls('a' + FMT.ZWSP + 'b' + FMT.WJ + FMT.BOM), 3, 'count whitelist controls');
    assertEq(env.countFormatControls('plain text'), 0, 'plain text counts 0');
    assertEq(env.countFormatControls(sanCipher), 0, 'clean ciphertext counts 0');
  });

  test('门禁：预测/预解析中央解析器同样免疫（B站脏串参数提取=干净串，且报数=3）', async () => {
    const clean = await env.extractEncryptionParametersInWorker(sanCipher);
    if (!clean) throw new Error('baseline extraction lost');
    const dirty = FMT.ZWSP + sanCipher + ' \n';
    const got = await env.extractEncryptionParametersInWorker(dirty);
    if (!got) throw new Error('central parser not gated (prediction path gap)');
    for (const k of ['selectedAlgorithm', 'selectedIterations', 'selectedBase', 'selectedEmojiVersion', 'selectedKdf', 'hasPassword']) {
      assertEq(got[k], clean[k], `dirty-extraction ${k}`);
    }
    assertEq(got.header.bodyLength, clean.header.bodyLength, 'dirty-extraction bodyLength');
    assertEq(got.cleanedCount, 3, 'dirty-extraction cleanedCount');
    assertEq(clean.cleanedCount, 0, 'clean-extraction cleanedCount');
    // And a tampered header must STILL be refused through this entry (no over-cleaning).
    const glyphs = [...new Intl.Segmenter(undefined, { granularity: 'grapheme' }).segment(sanCipher)].map(s => s.segment);
    glyphs[5] = glyphs[5] === headerAlphabet[3] ? headerAlphabet[4] : headerAlphabet[3];
    const tamperedParams = await env.extractEncryptionParametersInWorker(glyphs.join(''));
    if (tamperedParams && tamperedParams.header.bodyLength === clean.header.bodyLength) {
      throw new Error('tampered header must not extract identical parameters');
    }
  });

  test('粘贴口清洗：cleanPastedCiphertext 认得密文并清理，非密文原样返回', async () => {
    const dirty = FMT.ZWSP + sanCipher + ' \n';
    const r = await env.cleanPastedCiphertext(dirty);
    assertEq(r.text, sanCipher, 'paste-edge cleaning restores the exact ciphertext');
    assertEq(r.removed, 3, 'paste-edge cleaning reports removed count');
    const notCipher = 'just some words \u200B';
    const r2 = await env.cleanPastedCiphertext(notCipher);
    assertEq(r2.text, notCipher, 'non-ciphertext is left untouched');
    assertEq(r2.removed, 0, 'non-ciphertext removed count is 0');
  });

  // 顺序执行（worker 是单实例，避免并发串扰）
  let pass = 0;
  for (const t of tests) {
    try { await t.fn(); pass++; console.log('  PASS  ' + t.name); }
    catch (e) { failures++; console.log('  FAIL  ' + t.name + '  → ' + e.message); }
  }

  // ============ 结果输出 ============
  if (GEN) {
    frozen.meta = {
      generatedAt: new Date().toISOString(),
      envelopeVersion: env.ENVELOPE_VERSION,
      note: '冻结向量：由 --gen 从当前实现生成。修改格式前必须同步更新本文件并在 CHANGELOG 说明。',
    };
    writeFileSync(VECTORS_PATH, JSON.stringify(frozen, null, 2) + '\n');
    console.log('vectors.json 已重新生成。');
  }

  console.log(`\n${pass}/${tests.length} passed, ${failures} failed.`);
  if (argon2 == null) console.log('[提示] argon2 在 Node 中未能加载，Argon2id 向量未覆盖（需浏览器侧验证）。');
  process.exit(failures === 0 ? 0 : 1);
}

function assertEq(actual, expected, label) {
  if (actual !== expected) {
    throw new Error(`${label} 不一致\n  expected: ${String(expected).slice(0, 200)}\n  actual:   ${String(actual).slice(0, 200)}`);
  }
}

main().catch((e) => { console.error('FATAL:', e); process.exit(2); });
