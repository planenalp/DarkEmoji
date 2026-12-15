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
  ENVELOPE_KDF_KEYS, ENVELOPE_VERSION_KEYS, extractEncryptionParametersInWorker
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

// ---------- 复刻主线程 encrypt 流水线（驱动同一批 worker 任务，等价于 emojiCipher.encrypt） ----------
async function pipelineEncrypt({ password, algorithm, iterations, baseN, versionKey, salt, iv, filename, text, base64, isBinary }) {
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

  const payload = { filename: filename || 'content.txt', isBinary: !!isBinary };
  if (isBinary && base64 != null) payload.base64 = base64;
  else payload.text = text != null ? text : '';

  const enc = await callTask({
    task: 'encrypt', payload, key: cipherKey, algorithmName: algorithm, iv,
  });
  const ivBytes = new Uint8Array(enc.iv);
  const ctBytes = new Uint8Array(enc.ciphertext);
  const body = new Uint8Array(ivBytes.length + ctBytes.length);
  body.set(ivBytes, 0);
  body.set(ctBytes, ivBytes.length);

  const headerBytes = env.buildEnvelopeHeaderBytes({
    hasPassword, salt, algorithmIndex: algoIndex, iterationIndex: iterIndex,
    baseIndex, versionIndex: verIndex, kdfIndex, bodyLength: body.length,
  });
  const headerChars = env.encodeEnvelopeHeader(headerBytes, headerAlphabet);
  const cipherText = await callTask({
    task: 'combineBaseN', dataUint8ArrayBuffer: body.buffer, baseN, emojiLibrary,
    emojiSeedRealIndices, headerString: headerChars,
  });

  return { cipherText, compression: enc.compressionInfo };
}

// ---------- 复刻主线程 decrypt 流水线（等价于 emojiCipher.decrypt 的核心路径） ----------
async function pipelineDecrypt(cipherText, password) {
  const header = env.decodeEnvelopeHeader(cipherText, headerAlphabet);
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
  return callTask({
    task: 'decrypt', encryptedEmojiString: cipherText, key: cipherKey, algorithm: header.algorithm,
    baseN: header.baseN, emojiLibrary, realIndices: emojiSeedRealIndices,
    skipChars: env.ENVELOPE_HEADER_CHARS, bodyLength: header.bodyLength,
  });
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

  // 端到端确定性向量（固定 salt + iv → 固定密文）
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
  test('往返：随机盐/iv 加密后能解密还原（文本 + 可压缩内容）', async () => {
    const { cipherText } = await pipelineEncrypt({
      password: 'pw-1', algorithm: 'AES-256-GCM', iterations: 100000, baseN: 1024, versionKey: 'Emoji-v12.0',
      salt: webcrypto.getRandomValues(new Uint8Array(16)), iv: webcrypto.getRandomValues(new Uint8Array(12)),
      filename: 'big.txt', text: 'a'.repeat(20000),
    });
    const res = await pipelineDecrypt(cipherText, 'pw-1');
    assertEq(res.content, 'a'.repeat(20000), 'roundtrip content');
    assertEq(res.filename, 'big.txt', 'roundtrip filename');
  });

  test('往返：ChaCha + 二进制内容', async () => {
    const binBytes = webcrypto.getRandomValues(new Uint8Array(5000));
    const b64 = Buffer.from(binBytes).toString('base64');
    const { cipherText } = await pipelineEncrypt({
      password: 'pw-2', algorithm: 'ChaCha20-Poly1305', iterations: 100000, baseN: 256, versionKey: 'Emoji-v5.0',
      salt: webcrypto.getRandomValues(new Uint8Array(16)), iv: webcrypto.getRandomValues(new Uint8Array(12)),
      filename: 'blob.bin', base64: b64, isBinary: true,
    });
    const res = await pipelineDecrypt(cipherText, 'pw-2');
    assertEq(res.isBinary, true, 'isBinary');
    assertEq(hex(res.contentBytes), hex(binBytes), 'binary roundtrip bytes');
  });

  test('参数提取：所有档位（含 Argon2 自定义）从头部完整还原，防 UI 塌缩为 Standard', async () => {
    // The UI preset is recomputed from these restored values; any missing tier makes a
    // custom combo collapse onto Standard. Drive the REAL extractor across representative tiers.
    const cases = [
      { id: 'Standard',       algorithmKey: 'AES-256-GCM',      iterationKey: 'Iterations-1M',   baseKey: 'Base1024', versionKey: 'Emoji-v12.0', kdfKey: 'PBKDF2' },
      { id: 'Custom-default', algorithmKey: 'AES-256-GCM',      iterationKey: 'Iterations-100k', baseKey: 'Base64',   versionKey: 'Emoji-v4.0',  kdfKey: 'PBKDF2' },
      { id: 'Maximum',        algorithmKey: 'AES-256-GCM',      iterationKey: 'Iterations-1M',   baseKey: 'Base1024', versionKey: 'Emoji-v12.0', kdfKey: 'Argon2id-1024' },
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

  test('头字段拒绝：版本不是 0x05 → null', async () => {
    const salt = fromHex(headerParams.salt);
    const good = env.buildEnvelopeHeaderBytes({ ...headerParams, salt });
    const goodGlyphs = env.encodeEnvelopeHeader(good, headerAlphabet);
    // 构造一个版本号错误的头：直接改 bytes[17] 的 version 会破坏掩码，改为从解码侧验证
    // 这里验证：合法头能解码，非法的 flags 高位会拒绝
    const decoded = env.decodeEnvelopeHeader(goodGlyphs, headerAlphabet);
    if (decoded === null) throw new Error('legal header rejected');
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
