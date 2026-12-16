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


// Convert a string to a Uint8Array using TextEncoder
function stringToUint8Array(str) {
  return new TextEncoder().encode(str);
}

// ---------- Streaming BaseN decoder: decode while reading, avoid keeping an (possibly GB-sized) ciphertext string ----------
// Design notes:
//  * Each pass only processes grapheme clusters up to (but not including) the block tail, keeping KEEP UTF-16 units back,
//    so even if the cut lands mid-emoji (ZWJ sequences are up to ~35 units), the next block reassembles it correctly.
//  * The bit/byte buffers carry across blocks; block boundaries need not align with byte boundaries.
//  * The public header is at the file start: skip the fixed 24 glyphs; the v6 caller cuts segments by predicted length.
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

  // Release the bytes produced since the last drain: returns a view into the internal buffer and
  // resets the write head so memory stays bounded (sliding window). Callers MUST consume the view
  // synchronously (or copy what they keep across an await) because the next feed overwrites it.
  const drain = () => {
    const v = buf.subarray(0, byteIndex);
    byteIndex = 0;
    return v;
  };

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
    return { push: pushSync, finish: finishSync, stats, drain };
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
    stats,
    drain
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


// ======== Envelope v6: segmented AEAD, one streaming pipeline for every size ========
// Body byte stream = [12B random base IV][seg0 ct||tag][seg1 ct||tag] ... [segN-1 ct||tag]
// Each segment carries at most V6_SEGMENT_BYTES of *compressed plaintext* and its own 16B tag.
// Nonce = baseIV[0..3] || uint64-LE segment index: the index is physically inside the nonce, so a
// duplicated/copied segment is a nonce reuse and authentication rejects it.
// AAD = [0xDE, 0x06] || baseIV[0..3] || uint64-LE segment index || isFinal flag: binds every segment
// to its exact position and to the end of the stream. Reordering, dropping, duplicating or truncating
// any segment therefore fails authentication even if the nonce check alone were somehow bypassed.
// Segment size is a protocol constant implied by the version byte (like the cost alphabet rule):
// changing it means bumping the envelope version, not adding a header field.
const V6_SEGMENT_BYTES = 1024 * 1024;      // 1 MiB plaintext per segment
const V6_TAG_BYTES = 16;
const V6_IV_BYTES = 12;

function v6SegmentNonce(baseIv, segIdx) {
  const n = new Uint8Array(V6_IV_BYTES);
  n.set(baseIv.subarray(0, 4), 0);
  const dv = new DataView(n.buffer);
  dv.setUint32(4, segIdx % 0x100000000, true);
  dv.setUint32(8, Math.floor(segIdx / 0x100000000), true);
  return n;
}

function v6SegmentAad(baseIv, segIdx, isFinal) {
  const a = new Uint8Array(15);
  a[0] = 0xDE;
  a[1] = 0x06;
  a.set(baseIv.subarray(0, 4), 2);
  const dv = new DataView(a.buffer);
  dv.setUint32(6, segIdx % 0x100000000, true);
  dv.setUint32(10, Math.floor(segIdx / 0x100000000), true);
  a[14] = isFinal ? 1 : 0;
  return a;
}

// Per-message cipher context: import the key once, reuse it for every segment.
// Returns null as the crypto key when native ChaCha is unavailable -> pure-JS fallback per segment.
async function prepareCipher(key, algorithmName) {
  const rawKey = toUint8Array(key);
  if (algorithmName === 'AES-256-GCM') {
    const k = await crypto.subtle.importKey('raw', toArrayBuffer(rawKey), 'AES-GCM', false, ['encrypt', 'decrypt']);
    return {
      algorithmName,
      encryptSeg: (plain, nonce, aad) => crypto.subtle.encrypt({ name: 'AES-GCM', iv: nonce, additionalData: aad }, k, plain)
        .then((r) => toArrayBuffer(r)),
      decryptSeg: (ct, nonce, aad) => crypto.subtle.decrypt({ name: 'AES-GCM', iv: nonce, additionalData: aad }, k, ct)
        .then((r) => toArrayBuffer(r))
    };
  }
  if (algorithmName === CHACHA_ALGORITHM_NAME) {
    let nativeKey = null;
    const format = await detectNativeChaChaKeyFormat();
    if (format) {
      try { nativeKey = await importNativeChaChaKey(rawKey, ['encrypt', 'decrypt']); }
      catch (e) { nativeKey = null; }
    }
    return {
      algorithmName,
      async encryptSeg(plain, nonce, aad) {
        if (nativeKey) {
          try {
            return toArrayBuffer(await crypto.subtle.encrypt(
              { name: CHACHA_ALGORITHM_NAME, iv: nonce, additionalData: aad }, nativeKey, plain));
          } catch (e) {
            console.warn('[v6] native ChaCha encrypt failed, falling back to JS:', e && e.message);
          }
        }
        return jsChaChaEncrypt(plain, rawKey, nonce, aad);
      },
      async decryptSeg(ct, nonce, aad) {
        if (nativeKey) {
          try {
            return toArrayBuffer(await crypto.subtle.decrypt(
              { name: CHACHA_ALGORITHM_NAME, iv: nonce, additionalData: aad }, nativeKey, ct));
          } catch (e) {
            // Same dual-path policy as v5: native failure may be a browser quirk; let JS have the final word.
            console.warn('[v6] native ChaCha decrypt failed, trying JS:', e && e.message);
          }
        }
        return jsChaChaDecrypt(ct, rawKey, nonce, aad);
      }
    };
  }
  throw new Error(`Unsupported encryption algorithm: ${algorithmName}`);
}

// -------- Streaming compress session (blind deflate, method byte decided by the caller) --------
// CompressionStream is a pipe: writing blocks unless a reader drains it concurrently, so the
// readable side runs through an always-on pump into a queue the segmenter drains opportunistically.
function pumpReader(reader) {
  const q = [];
  const waiters = [];
  let ended = false;
  let err = null;
  (async () => {
    try {
      for (;;) {
        const { value, done } = await reader.read();
        if (done) break;
        q.push(value);
        while (waiters.length) waiters.shift()();
      }
    } catch (e) {
      err = e;
    } finally {
      ended = true;
      while (waiters.length) waiters.shift()();
    }
  })();
  return {
    has: () => q.length > 0,
    shift: () => q.shift(),
    queued: () => q.length,
    async readAll() {
      const out = [];
      for (;;) {
        if (err) throw err;
        if (q.length) { out.push(q.shift()); continue; }
        if (ended) return out;
        await new Promise((r) => waiters.push(r));
      }
    },
    get ended() { return ended && !q.length; }
  };
}

// Write slice size for the compress/decompress pipes (backpressure granularity).
const PIPE_WRITE_CHUNK = 256 * 1024;

// Push bytes through a compress/decompress pipe with bounded memory: write a slice, drain whatever
// the readable side has produced, and only slow down when the produced output queues up beyond a
// high-water mark (then yield so the pump keeps draining). Draining *inside* the loop means the
// caller's `out` array plus the pump queue are the only buffers in flight — multi-GB inputs no
// longer pile a whole compressed copy into the worker heap.
async function pumpThrough(writer, pump, bytes, highWaterChunks) {
  const out = [];
  const drain = () => { while (pump.has()) out.push(pump.shift()); };
  if (bytes && bytes.length) {
    for (let off = 0; off < bytes.length; off += PIPE_WRITE_CHUNK) {
      await writer.write(bytes.subarray(off, Math.min(off + PIPE_WRITE_CHUNK, bytes.length)));
      drain();
      while (pump.queued() > highWaterChunks) {
        await new Promise((r) => setTimeout(r, 0)); // let the reader pump produce/drain
      }
    }
  }
  return { out, drain };
}

function createCompressSession() {
  const cs = new CompressionStream('deflate');
  const writer = cs.writable.getWriter();
  const pump = pumpReader(cs.readable.getReader());
  return {
    async write(bytes) {
      const { out, drain } = await pumpThrough(writer, pump, bytes, 16);
      drain();
      return out;
    },
    async close() {
      await writer.close();
      return pump.readAll();
    }
  };
}

function createDecompressSession(method) {
  if (method === 0) {
    // No compression: pass bytes straight through.
    return {
      write: async (bytes) => [bytes],
      close: async () => []
    };
  }
  if (method !== 2) throw new Error(`Unknown compression method marker: ${method}`);
  const ds = new DecompressionStream('deflate');
  const writer = ds.writable.getWriter();
  const pump = pumpReader(ds.readable.getReader());
  return {
    // Same bounded-memory write as the compress side: inflate output must not pile up in the
    // pump queue between segments (GB plaintext decrypt would OOM the worker otherwise).
    async write(bytes) {
      const { out, drain } = await pumpThrough(writer, pump, bytes, 16);
      drain();
      return out;
    },
    async close() {
      await writer.close();
      return pump.readAll();
    }
  };
}

// Continuous BaseN byte -> glyph encoder (the bit stream runs across segments and chunks).
// Glyph output goes to a buffer; when it reaches CHUNK_CHARS it is flushed:
// first through the optional self-check decoder, then posted to the main thread (big jobs)
// or collected (small jobs). Self-check always runs in v6 (all sizes).
const CHUNK_CHARS = 4 * 1024 * 1024;
// Disable only for perf comparisons; keep true in production.
const SELF_CHECK_AFTER_ENCRYPT = true;

function createBaseNStreamer(alphabet, bitsPerChar) {
  const mask = (1 << bitsPerChar) - 1;
  let bitBuf = 0, bitCnt = 0;
  return {
    push(bytes) {
      const glyphs = [];
      let g = '';
      for (let i = 0; i < bytes.length; i++) {
        bitBuf = (bitBuf << 8) | bytes[i];
        bitCnt += 8;
        while (bitCnt >= bitsPerChar) {
          const shift = bitCnt - bitsPerChar;
          g += alphabet[(bitBuf >> shift) & mask];
          bitBuf &= ((1 << shift) - 1);
          bitCnt = shift;
        }
        if (g.length >= 4096) { glyphs.push(g); g = ''; }
      }
      if (g) glyphs.push(g);
      return glyphs.join('');
    },
    flushTail() {
      if (bitCnt === 0) return '';
      const tail = alphabet[(bitBuf << (bitsPerChar - bitCnt)) & mask];
      bitBuf = 0; bitCnt = 0;
      return tail;
    },
    get pendingBits() { return bitCnt; }
  };
}

// Self-check policy (v6.1): decode the emitted glyphs back and compare byte-for-byte against the
// exact cipher bytes that produced them. Two regimes:
//  - Cipher streams up to SC_FULL_BYTES: FULL continuous sliding-window check (every byte).
//  - Above that (GB-scale jobs): the live check closes at the limit — always exactly at a chunk
//    flush where the encoder has zero leftover bits, so glyphs and bytes stay aligned — and the
//    remainder is verified window by window: every SC_STRIDE-th window plus the trailing
//    (partial) window always — with tail-padding tolerance. The window IMMEDIATELY after the
//    switch is NOT verified: the live region just checked the adjacent 8 MiB byte-exactly and
//    the encoder has no position-dependent branching, so re-verifying that window would re-pay
//    ~2.5 s per 100 MiB for coverage the live region already provides (measured: skipping it
//    takes a 100 MiB photo-size job from ~13 s to ~10.5 s in the Node harness).
//    (A stream that ends exactly on a closed-window boundary has its last window scheduled by
//    stride only; systematic encoder faults are position-independent, so window 0 + tail covers
//    them regardless, and every undetected glyph-level change still fails closed at decrypt.)
//    Rationale: the BaseN bit stream is continuous and the encode path has no position-dependent
//    branching, so a corruption that starts mid-stream persists to the end — head + periodic +
//    tail verification catches every realistic systematic failure. Full continuous verification
//    roughly DOUBLED encryption time for GB inputs (measured 2.6x vs v5); sampled keeps the
//    overhead near zero for huge files (~1 verified window per 256MiB + the tail window) while
//    every small/medium file (<=8MiB ciphertext) stays byte-exact.
// Chunk flushes wait for the encoder to sit on a byte boundary (pendingBits === 0, reached again
// within a few bytes), so every chunk — and therefore every window — starts and ends on an exact
// glyph AND byte boundary: a window can be decoded standalone by a fresh decoder.
const SC_FULL_BYTES = 8 * 1024 * 1024;      // cipher bytes checked continuously (~v5's 4MiB, doubled)
const SC_SAMPLE_WINDOW = 8 * 1024 * 1024;   // cipher bytes per sampled window
const SC_STRIDE = 32;                       // verify 1 window per 32 in the middle

// sc (optional, regression harness only): { fullBytes, sampleWindow, stride } shrinks the
// thresholds so the sampled regime can be exercised on small inputs without GB-scale runtimes.
function createSelfCheck(realIndices, emojiLibrary, baseN, sc) {
  const FULL_BYTES = (sc && sc.fullBytes) || SC_FULL_BYTES;
  const SAMPLE_WINDOW = (sc && sc.sampleWindow) || SC_SAMPLE_WINDOW;
  const STRIDE = (sc && sc.stride) || SC_STRIDE;
  const makeDecoder = () => createEmojiStreamDecoder(realIndices, emojiLibrary, baseN, false, { skipChars: 0 });
  let dec = makeDecoder();
  const expected = [];      // live mode: Uint8Array chunks queued but not yet fully verified
  let headOff = 0;          // read offset inside expected[0]
  let pendingBytes = 0;     // bytes queued minus bytes verified
  let totalQueued = 0;      // cipher bytes ever queued (live mode)

  let finishing = false;    // only the final flush may see a tail-padding byte
  let extraTail = 0;        // at most one tolerated trailing byte, ever

  // sampled mode state
  let sampled = false;
  let windowIndex = 0;      // windows closed in sampled mode (window 0 and every SC_STRIDE-th is verified)
  let winBytes = [];        // cipher bytes of the window being built
  let winByteCount = 0;
  let winGlyphs = [];       // glyph strings of the window being built

  // Compare a freshly produced byte view against the front of the expected queue.
  // MUST run synchronously on the view returned by drain() (it shares the decoder buffer).
  const verifyLive = (produced) => {
    let i = 0;
    while (i < produced.length) {
      if (!expected.length) {
        // Mid-stream the decoder consumes only whole glyphs produced from queued bytes, so it can
        // never lead the queue. Only the final partial glyph (flushTail zero-padded) can decode
        // one byte beyond the stream — value depends on leftover bits, so any single byte counts.
        if (finishing && produced.length - i === 1 && extraTail === 0) { extraTail = 1; return; }
        throw new Error(`SELF_CHECK_FAILED: decoder produced ${produced.length - i} byte(s) beyond the encoded stream`);
      }
      const head = expected[0];
      const n = Math.min(produced.length - i, head.length - headOff);
      for (let j = 0; j < n; j++) {
        if (produced[i + j] !== head[headOff + j]) {
          throw new Error('SELF_CHECK_FAILED: re-decoded bytes diverge from the encoded stream');
        }
      }
      i += n; headOff += n; pendingBytes -= n;
      if (headOff === head.length) { expected.shift(); headOff = 0; }
    }
  };

  // Verify one closed window with a fresh decoder. Window glyph strings start at a byte-aligned
  // stream position (guaranteed by the flush policy), so the fresh decoder reproduces exactly the
  // window's bytes. isFinal additionally tolerates the one tail-padding byte.
  const verifyWindow = (glyphStrings, byteChunks, isFinal) => {
    let totalExp = 0;
    for (const b of byteChunks) totalExp += b.length;
    const wd = makeDecoder();
    let bi = 0, boff = 0;     // expected cursor over byteChunks
    let got = 0;
    let tailTolerated = 0;
    const cmp = (produced) => {
      let pi = 0;
      while (pi < produced.length) {
        while (bi < byteChunks.length && boff >= byteChunks[bi].length) { bi++; boff = 0; }
        if (bi >= byteChunks.length) {
          // Beyond the window's bytes: only the final window's zero-padded tail glyph may do this.
          if (isFinal && produced.length - pi === 1 && tailTolerated === 0) { tailTolerated = 1; pi += 1; continue; }
          throw new Error('SELF_CHECK_FAILED: sampled window decoded bytes beyond its span');
        }
        const b = byteChunks[bi];
        const n = Math.min(produced.length - pi, b.length - boff);
        for (let j = 0; j < n; j++) {
          if (produced[pi + j] !== b[boff + j]) {
            throw new Error('SELF_CHECK_FAILED: sampled window re-decode diverges');
          }
        }
        pi += n; boff += n; got += n;
      }
    };
    for (const g of glyphStrings) {
      wd.push(g);
      cmp(wd.drain());
    }
    cmp(wd.finish()); // closed windows carry whole glyphs; nothing new is produced here
    if (got !== totalExp) {
      throw new Error(`SELF_CHECK_FAILED: sampled window reproduced ${got}/${totalExp} bytes`);
    }
  };

  const discardWindow = () => { windowIndex++; winBytes = []; winByteCount = 0; winGlyphs = []; };

  return {
    // Queue the exact bytes that were pushed into the BaseN encoder, in the same order.
    queueExpected(bytes) {
      if (!bytes.length) return;
      totalQueued += bytes.length;
      if (sampled) { winBytes.push(bytes); winByteCount += bytes.length; }
      else { expected.push(bytes); pendingBytes += bytes.length; }
    },
    // Called at every chunk flush. Windows only ever close here, and every chunk sits on a
    // byte-aligned encoder boundary — that is what makes standalone window verification sound.
    feedGlyphsAndCheck(glyphs) {
      if (sampled) {
        winGlyphs.push(glyphs);
        // The final flush may carry the zero-padded tail glyph: verify this window as final.
        if (finishing || winByteCount >= SAMPLE_WINDOW) {
          if (finishing || (windowIndex > 0 && windowIndex % STRIDE === 0)) verifyWindow(winGlyphs, winBytes, finishing);
          discardWindow();
        }
        return;
      }
      dec.push(glyphs);
      verifyLive(dec.drain());
    },
    // After a chunk has been fully verified in live mode: switch to sampled mode above the
    // threshold, closing the live decoder exactly at this aligned boundary.
    maybeStartSampling() {
      if (sampled || totalQueued < FULL_BYTES) return;
      const rest = dec.finish();
      verifyLive(rest);
      if (pendingBytes !== 0) {
        throw new Error(`SELF_CHECK_FAILED: ${pendingBytes} byte(s) unreproduced at the sampling boundary`);
      }
      dec = null; expected.length = 0; headOff = 0;
      sampled = true; windowIndex = 0;
    },
    // Arm before the very last glyph flush (live mode only — the tail glyph's zero-padded bits
    // may decode one byte past the stream).
    armTail() { finishing = true; },
    // End of stream.
    finish() {
      if (sampled) {
        // If the final flush already closed the window (finishing was armed), nothing is open.
        if (winByteCount > 0 || winGlyphs.length > 0) {
          verifyWindow(winGlyphs, winBytes, true); // the FINAL window is always verified
          discardWindow();
        }
        return;
      }
      finishing = true;
      verifyLive(dec.finish());
      if (pendingBytes !== 0) {
        throw new Error(`SELF_CHECK_FAILED: ${pendingBytes} byte(s) of the encoded stream were not reproduced`);
      }
    }
  };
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

function jsChaChaEncrypt(plaintext, key, nonce, aad) {
  const impl = getChaChaJsImpl();
  if (!impl) {
    throw new Error('ChaCha20-Poly1305 JS fallback not loaded (missing chacha20-poly1305.js)');
  }
  // Pass copies: @noble/ciphers holds key/nonce/AAD by reference internally.
  // Third positional argument of @noble chacha20poly1305 is the AAD (v6 segment authentication).
  const cipher = impl(
    toUint8Array(key).slice(),
    toUint8Array(nonce).slice(),
    aad ? toUint8Array(aad).slice() : undefined
  );
  return toArrayBuffer(cipher.encrypt(toUint8Array(plaintext)));
}

function jsChaChaDecrypt(ciphertext, key, nonce, aad) {
  const impl = getChaChaJsImpl();
  if (!impl) {
    throw new Error('ChaCha20-Poly1305 JS fallback not loaded (missing chacha20-poly1305.js)');
  }
  const cipher = impl(
    toUint8Array(key).slice(),
    toUint8Array(nonce).slice(),
    aad ? toUint8Array(aad).slice() : undefined
  );
  return toArrayBuffer(cipher.decrypt(toUint8Array(ciphertext)));
}

// v5's one-shot ChaCha wrappers (encryptChaCha20Poly1305/decryptChaCha20Poly1305) and the
// monolithic encryptData/decryptData were retired with envelope v6: every size now runs through
// prepareCipher + the streaming sessions below.

// ======== Envelope v6 streaming sessions ========
// One pipeline for every size: the main thread calls Init, then Feed(s), then Final.
// A small input is simply "one Feed". There is no second path.

function concatBytes(parts, total) {
  const out = new Uint8Array(total);
  let o = 0;
  for (const p of parts) { out.set(p, o); o += p.length; }
  return out;
}

// ---- Encrypt session: container → (deflate) → segments → AEAD → BaseN glyphs → chunks ----
// Plaintext payload stream = [0xDE,0x02,method] || compressed([flags][nameLen][name][content])
// Cipher byte stream       = [12B base IV] || seg0(ct||tag) || seg1(ct||tag) || ...
async function buildEncryptSession(data) {
  const { key, algorithmName, method, baseN, realIndices } = data;
  if (method !== 0 && method !== 2) {
    throw new Error(`Unknown compression method marker: ${method}`);
  }
  const emojiLibrary = resolveEmojiLibrary(data);
  const bitsPerChar = Math.log2(baseN);
  if (!Number.isInteger(bitsPerChar)) throw new Error(`Base ${baseN} is not a power of 2.`);
  const alphabet = realIndices.map((i) => emojiLibrary[i]);
  if (alphabet.length < baseN) {
    throw new Error(`Worker: Real emoji alphabet (size ${alphabet.length}) too small for Base${baseN}.`);
  }

  const cipher = await prepareCipher(key, algorithmName);
  // Test hook (same as v5's ivOverride): regression vectors inject a fixed base IV for
  // determinism. Production never passes iv here, so the CSPRNG draw always applies.
  const baseIv = (data.iv && new Uint8Array(data.iv).length === V6_IV_BYTES)
    ? new Uint8Array(data.iv).slice()
    : crypto.getRandomValues(new Uint8Array(V6_IV_BYTES));

  const nameBytes = stringToUint8Array(data.filename || 'Text.txt');
  if (nameBytes.length > 0xFFFF) throw new Error('Filename too long');
  const containerHeader = new Uint8Array(3 + nameBytes.length);
  containerHeader[0] = data.isBinary ? 1 : 0;
  containerHeader[1] = nameBytes.length & 0xFF;
  containerHeader[2] = (nameBytes.length >>> 8) & 0xFF;
  containerHeader.set(nameBytes, 3);

  // Compression policy (v6.1 semantics on the v6 format):
  //  - method 0 (whitelist hint from the UI): raw stream, decided up front.
  //  - method 2: "compress only if it pays". The first V6_PROBE_LIMIT bytes are buffered; when
  //    they are complete (overflow or finalize) they are deflated once as a probe. If the probe
  //    does not shrink the payload, the WHOLE stream switches to method 0 (v5's smaller-of
  //    guarantee is preserved for every file that fits the probe, and large files are judged by
  //    their first 16 MiB — already-compressed content is uniformly uncompressible, so this
  //    matches the whole-file decision in practice). If the probe pays, a streaming deflate is
  //    started from the buffered head and the rest flows through blind (no second decision).
  const V6_PROBE_LIMIT = 16 * 1024 * 1024;
  let effectiveMethod = method;
  let compress = null;                    // streaming deflate, created when method 2 commits
  let probeBuf = (method === 2) ? [] : null; // buffered parts until the probe decides
  let probeBytes = 0;
  const streamer = createBaseNStreamer(alphabet, bitsPerChar);
  const selfCheck = SELF_CHECK_AFTER_ENCRYPT ? createSelfCheck(realIndices, emojiLibrary, baseN, data.sc) : null;
  // Regression-only overrides: smaller chunk so the sampled self-check regime can be exercised
  // without GB-scale runtimes; a one-shot glyph-stream corruption (caught by the self-check iff
  // it lands in a verified window — that is the point of the fault-injection tests).
  const chunkChars = (data.sc && data.sc.chunkChars) || CHUNK_CHARS;
  const injectAt = (data.sc && typeof data.sc.injectGlyphCorruptionAt === 'number') ? data.sc.injectGlyphCorruptionAt : -1;
  let injected = false;

  let segBuf = [];          // plaintext slices filling the segment being assembled
  let segLen = 0;
  let pendingFull = null;   // a finished 1 MiB segment held back until we know it is not the last
  let segIdx = 0;
  let bodyLength = 0;       // total plaintext payload (marker prefix + compressed stream)
  let glyphBuf = '';
  const chunks = [];
  let totalChars = 0;
  let headerFed = false;
  let originalBytes = 0;

  const flushGlyphChunk = () => {
    if (!glyphBuf) return;
    // Fault injection BEFORE the check sees the chunk: a single code unit flips to 'x'
    // (not an alphabet glyph — the decoder skips it, shifting everything after it).
    if (injectAt >= 0 && !injected && totalChars <= injectAt && injectAt < totalChars + glyphBuf.length) {
      const i = injectAt - totalChars;
      glyphBuf = glyphBuf.slice(0, i) + 'x' + glyphBuf.slice(i + 1);
      injected = true;
    }
    if (selfCheck) {
      selfCheck.feedGlyphsAndCheck(glyphBuf);
      selfCheck.maybeStartSampling();
    }
    totalChars += glyphBuf.length;
    if (data.streamToMain) self.postMessage({ type: 'cipherChunk', data: glyphBuf });
    else chunks.push(glyphBuf);
    glyphBuf = '';
  };

  // Encode ciphertext bytes into the glyph stream; the self-check queue must receive the exact
  // byte array before its glyphs can be decoded back (order enforced here).
  // Flush only when the buffer is over the chunk size AND the encoder sits on a byte boundary
  // (at most a few extra bytes): every chunk/window then starts and ends on an exact glyph and
  // byte boundary, which is what makes the sampled self-check windows independently decodable.
  const pushCipherBytes = (bytes) => {
    if (!bytes.length) return;
    if (selfCheck) selfCheck.queueExpected(bytes);
    glyphBuf += streamer.push(bytes);
    if (glyphBuf.length >= chunkChars && streamer.pendingBits === 0) flushGlyphChunk();
  };

  const emitSegment = async (plain, isFinal) => {
    const nonce = v6SegmentNonce(baseIv, segIdx);
    const aad = v6SegmentAad(baseIv, segIdx, isFinal);
    const ct = toUint8Array(await cipher.encryptSeg(plain, nonce, aad));
    pushCipherBytes(ct);
    bodyLength += plain.length;
    segIdx++;
    await __coopYield(); // pause/stop checkpoint between segments
  };

  // Segment the plaintext stream. A full segment is only *held* (pendingFull) and released with
  // isFinal=0 once more payload arrives — that is how the final segment stays unambiguous without
  // knowing the compressed length up front.
  const absorbPlainBytes = async (bytes) => {
    let off = 0;
    while (off < bytes.length) {
      if (pendingFull && segLen === 0) {
        await emitSegment(pendingFull, false); // more payload follows -> definitively not final
        pendingFull = null;
      }
      const n = Math.min(V6_SEGMENT_BYTES - segLen, bytes.length - off);
      segBuf.push(bytes.subarray(off, off + n));
      off += n;
      segLen += n;
      if (segLen === V6_SEGMENT_BYTES) {
        pendingFull = segBuf.length === 1 ? segBuf[0] : concatBytes(segBuf, segLen);
        segBuf = [];
        segLen = 0;
      }
    }
  };

  const pumpPlainStream = async (bytesArr) => {
    const outs = compress ? await compress.write(bytesArr) : [bytesArr];
    for (const o of outs) await absorbPlainBytes(o);
  };

  // The IV is the first thing in the cipher byte stream. The marker prefix [0xDE,0x02,method]
  // enters the plaintext stream *before any payload*, so it sits inside segment 0 (authenticated)
  // but outside the compression stream — however for method 2 it can only be written once the
  // probe has settled the effective method (deferred below via commitMethod2Probe / init commit).
  pushCipherBytes(baseIv);
  if (method === 0) {
    await absorbPlainBytes(new Uint8Array([0xDE, 0x02, 0])); // decided up front, no probe
  }

  // One-shot deflate used purely for the pay-off probe (input bounded by V6_PROBE_LIMIT).
  const deflateOnce = async (bytes) => {
    const cs = new CompressionStream('deflate');
    const w = cs.writable.getWriter();
    const pump = pumpReader(cs.readable.getReader());
    const { out } = await pumpThrough(w, pump, bytes, 64);
    await w.close();
    const rest = await pump.readAll();
    let total = 0;
    for (const p of out) total += p.length;
    for (const p of rest) total += p.length;
    return concatBytes([...out, ...rest], total);
  };

  // Decide method 2 from the buffered probe: keep deflate only if it actually shrinks the data.
  const decideProbe = async () => {
    const parts = probeBuf;
    const total = probeBytes;
    probeBuf = null;
    const raw = parts.length === 1 ? parts[0] : concatBytes(parts, total);
    const deflated = await deflateOnce(raw);
    if (deflated.length < raw.length) {
      effectiveMethod = 2;
      await absorbPlainBytes(new Uint8Array([0xDE, 0x02, 2])); // commit marker BEFORE payload
      compress = createCompressSession();
      // Replay the buffered head through the streaming deflate. Deflate is deterministic per
      // input, and the probe output itself is discarded — the stream stays a single, continuous
      // deflate stream end to end (no concatenated streams on the decrypt side).
      await pumpPlainStream(raw);
    } else {
      effectiveMethod = 0; // v5 semantics: compression that grows the payload is skipped
      await absorbPlainBytes(new Uint8Array([0xDE, 0x02, 0]));
      await absorbPlainBytes(raw);
    }
    probeBytes = 0;
  };

  return {
    async feed(bytes) {
      originalBytes += bytes.length;
      let input = bytes;
      if (!headerFed) {
        headerFed = true;
        const withHeader = new Uint8Array(containerHeader.length + bytes.length);
        withHeader.set(containerHeader, 0);
        withHeader.set(bytes, containerHeader.length);
        input = withHeader;
      }
      if (probeBuf) {
        probeBuf.push(input);
        probeBytes += input.length;
        if (probeBytes >= V6_PROBE_LIMIT) await decideProbe();
        return;
      }
      await pumpPlainStream(input);
    },
    async finalize() {
      if (!headerFed) {
        headerFed = true;
        if (probeBuf) {
          probeBuf.push(containerHeader);
          probeBytes += containerHeader.length;
        } else {
          await pumpPlainStream(containerHeader); // committed pass-through (method 0)
        }
      }
      if (probeBuf) await decideProbe(); // small input: the whole stream was buffered
      if (compress) {
        const outs = await compress.close();
        for (const o of outs) await absorbPlainBytes(o);
      }
      // Emit the last segment (the marker prefix guarantees at least one exists).
      if (segLen > 0) {
        const last = segBuf.length === 1 ? segBuf[0] : concatBytes(segBuf, segLen);
        segBuf = []; segLen = 0;
        await emitSegment(last, true);
      } else if (pendingFull) {
        await emitSegment(pendingFull, true); // payload was an exact multiple of the segment size
        pendingFull = null;
      } else {
        await emitSegment(new Uint8Array(0), true); // defensive only (unreachable with the prefix)
      }
      const tail = streamer.flushTail();
      if (selfCheck) selfCheck.armTail();
      if (tail) glyphBuf += tail;
      flushGlyphChunk();
      if (selfCheck) selfCheck.finish();
      const compressedSize = bodyLength - 3;
      const compressionInfo = {
        algorithm: effectiveMethod === 2 ? 'deflate' : 'none',
        originalSize: containerHeader.length + originalBytes,
        compressedSize,
        compressionRatio: (compressedSize / Math.max(1, containerHeader.length + originalBytes)).toFixed(2)
      };
      return {
        bodyLength,
        segments: segIdx,
        compressionInfo,
        totalChars,
        chunks: data.streamToMain ? [] : chunks,
        streamed: !!data.streamToMain,
        // Unified chunk-merge protocol on the main thread: streamed chunks arrive as
        // cipherChunk messages, small jobs carry them in result.chunks; main merges both.
        isChunked: true
      };
    }
  };
}

// ---- Decrypt session: glyph chunks → BaseN decode → IV/segment assembly → AEAD → inflate → container ----
// Segment ciphertext lengths are computable from bodyLength alone, so the stream can be cut into
// segments without buffering it all: seg i plaintext = min(1MiB, bodyLength - i*1MiB), + 16B tag.
// Expected total = 12 + N*16 + bodyLength; any extra byte is rejected (fail-closed).
async function buildDecryptSession(data) {
  const { key, algorithmName, baseN, realIndices, bodyLength, skipChars } = data;
  if (!(Number.isFinite(bodyLength) && bodyLength >= 1)) {
    throw new Error(`Invalid bodyLength for v6 decrypt: ${bodyLength}`);
  }
  const emojiLibrary = resolveEmojiLibrary(data);
  const bitsPerChar = Math.log2(baseN);
  if (!Number.isInteger(bitsPerChar)) throw new Error(`Base ${baseN} is not a power of 2.`);

  const cipher = await prepareCipher(key, algorithmName);
  const dec = createEmojiStreamDecoder(realIndices, emojiLibrary, baseN, true, { skipChars: skipChars || 0 });

  const N = Math.max(1, Math.ceil(bodyLength / V6_SEGMENT_BYTES));
  const expectedBodyBytes = V6_IV_BYTES + N * V6_TAG_BYTES + bodyLength;
  const streamPlain = !!data.streamPlainOutput;

  const contentParts = [];   // held in memory only when !streamPlain
  let contentTotal = 0;
  let filename = null;
  let isBinary = false;

  let ivBuf = new Uint8Array(V6_IV_BYTES);
  let ivFill = 0;
  let baseIv = null;
  let segIdx = 0;
  let segBuf = null, segFill = 0, segTarget = 0;
  let decodedTotal = 0;
  let decompress = null;     // created once segment 0 exposes the method byte
  let method = null;
  // Container parse state: stage 0 = header(3B), 1 = name, 2 = content
  let stage = 0;
  let hdr = [];
  let nameLen = 0;
  let nameParts = [], nameGot = 0;

  const emitContentBytes = (bytes) => {
    if (!bytes.length) return;
    contentTotal += bytes.length;
    if (streamPlain) {
      self.postMessage({ type: 'plaintextChunk', data: bytes });
    } else {
      contentParts.push(bytes); // decompressed chunks are fresh arrays; keeping refs is safe
    }
  };

  const parsePlainBytes = (bytes) => {
    let off = 0;
    while (off < bytes.length) {
      if (stage === 0) {
        const n = Math.min(3 - hdr.length, bytes.length - off);
        for (let j = 0; j < n; j++) hdr.push(bytes[off + j]);
        off += n;
        if (hdr.length === 3) {
          isBinary = (hdr[0] & 1) === 1;
          nameLen = hdr[1] | (hdr[2] << 8);
          stage = 1;
          hdr = null;
        }
        continue;
      }
      if (stage === 1) {
        const n = Math.min(nameLen - nameGot, bytes.length - off);
        if (n > 0) { nameParts.push(bytes.subarray(off, off + n)); nameGot += n; off += n; }
        if (nameGot === nameLen) {
          filename = new TextDecoder().decode(concatBytes(nameParts, nameLen)) || 'decrypted.txt';
          stage = 2;
          nameParts = null;
          if (streamPlain) self.postMessage({ type: 'plaintextMeta', filename, isBinary });
        }
        continue;
      }
      emitContentBytes(bytes.subarray(off));
      off = bytes.length;
    }
  };

  const decryptSegment = async (ctBytes) => {
    const isFinal = segIdx === N - 1;
    const nonce = v6SegmentNonce(baseIv, segIdx);
    const aad = v6SegmentAad(baseIv, segIdx, isFinal);
    let plain;
    try {
      plain = toUint8Array(await cipher.decryptSeg(ctBytes, nonce, aad));
    } catch (err) {
      // Same user-facing semantics as v5: any per-segment AEAD failure is wrong key or altered data.
      throw new Error(`Web Crypto decryption failed: segment ${segIdx} AEAD verification failed (wrong password or corrupted data)`);
    }
    if (segIdx === 0) {
      if (!(plain.length >= 3 && plain[0] === 0xDE && plain[1] === 0x02)) {
        throw new Error('Unsupported ciphertext format: missing envelope marker');
      }
      method = plain[2];
      decompress = createDecompressSession(method);
      if (plain.length > 3) {
        const outs = await decompress.write(plain.subarray(3));
        for (const o of outs) parsePlainBytes(o);
      }
    } else {
      const outs = await decompress.write(plain);
      for (const o of outs) parsePlainBytes(o);
    }
    segIdx++;
    await __coopYield(); // pause/stop checkpoint between segments
  };

  const pumpBodyBytes = async (bytes) => {
    let off = 0;
    while (off < bytes.length) {
      if (decodedTotal >= expectedBodyBytes) {
        // Predicted total already reached: whatever the decoder produces past this point came
        // from extra glyphs. Drop the bytes here; finalize() rejects them via the glyph count.
        return;
      }
      if (!baseIv) {
        const n = Math.min(V6_IV_BYTES - ivFill, bytes.length - off);
        ivBuf.set(bytes.subarray(off, off + n), ivFill);
        ivFill += n; off += n; decodedTotal += n;
        if (ivFill === V6_IV_BYTES) { baseIv = ivBuf; ivBuf = null; }
        continue;
      }
      if (!segBuf) {
        segTarget = Math.min(V6_SEGMENT_BYTES, bodyLength - segIdx * V6_SEGMENT_BYTES) + V6_TAG_BYTES;
        segBuf = new Uint8Array(segTarget);
        segFill = 0;
      }
      const n = Math.min(segTarget - segFill, bytes.length - off);
      segBuf.set(bytes.subarray(off, off + n), segFill);
      segFill += n; off += n; decodedTotal += n;
      if (segFill === segTarget) {
        const ct = segBuf;
        segBuf = null; segFill = 0;
        await decryptSegment(ct);
      }
    }
  };

  return {
    streamPlain,
    stats: () => { const s = dec.stats(); s.decodedTotal = decodedTotal; return s; },
    pct: () => Math.min(99, Math.floor((decodedTotal / expectedBodyBytes) * 100)),
    async push(chunkStr) {
      await dec.push(chunkStr);
      await pumpBodyBytes(dec.drain());
    },
    async finalize() {
      const rest = await dec.finish(); // flush the trailing kept-back graphemes
      await pumpBodyBytes(rest);
      if (decodedTotal !== expectedBodyBytes) {
        throw new Error(`Ciphertext truncated: got ${decodedTotal} of ${expectedBodyBytes} declared bytes`);
      }
      if (segIdx !== N || segBuf) {
        throw new Error('Ciphertext ended mid-segment (missing segment or header mismatch)');
      }
      // Byte-level trailing check by glyph count: a legal ciphertext holds exactly
      // ceil(expectedBodyBytes * 8 / bitsPerChar) alphabet glyphs. Any extra matched glyph is
      // trailing garbage (fail-closed, as in v5); non-alphabet junk was skipped, same as v5.
      // (The last partial glyph may decode one extra padding byte — covered by the count, not value.)
      const expectedGlyphs = Math.ceil((expectedBodyBytes * 8) / bitsPerChar);
      const matchedGlyphs = dec.stats().matched;
      if (matchedGlyphs > expectedGlyphs) {
        throw new Error('Ciphertext is longer than the header declares: trailing garbage detected');
      }
      if (decompress) {
        const outs = await decompress.close();
        for (const o of outs) parsePlainBytes(o);
      }
      if (stage !== 2) throw new Error('Corrupt payload: container header incomplete');
      const compressionInfo = {
        algorithm: method === 2 ? 'deflate' : 'none',
        compressedSize: bodyLength - 3,
        decompressedSize: contentTotal
      };
      if (streamPlain) {
        return { filename, isBinary, streamed: true, bytes: contentTotal, compressionInfo };
      }
      const contentBytes = concatBytes(contentParts, contentTotal);
      if (isBinary) {
        return { filename, isBinary: true, content: '', contentBytes, compressionInfo };
      }
      return { filename, isBinary: false, content: new TextDecoder().decode(contentBytes), compressionInfo };
    }
  };
}

let encryptSession = null;
let decryptSession = null;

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

    // ======== Envelope v6: streaming encrypt (one pipeline, every size) ========

    else if (data.task === 'encryptStreamInit') {
      try {
        // A leftover session can only mean the previous job was stopped/failed mid-stream;
        // replacing it is always safe (a normal job inits exactly once per operation).
        encryptSession = await buildEncryptSession(data);
        self.postMessage({ success: true, type: 'result', task: 'encryptStreamInit' });
      } catch (err) {
        encryptSession = null;
        self.postMessage({ success: false, type: 'result', task: 'encryptStreamInit', error: err.message });
      }
      return;
    }
    else if (data.task === 'encryptStreamFeed') {
      try {
        if (!encryptSession) throw new Error('Encrypt session not initialized');
        await encryptSession.feed(new Uint8Array(data.chunk));
        if (typeof data.pct === 'number') {
          self.postMessage({ type: 'progress', task: 'encrypt', progress: Math.min(95, data.pct), subtask: 'streaming' });
        }
        self.postMessage({ success: true, type: 'result', task: 'encryptStreamFeed' });
      } catch (err) {
        encryptSession = null;
        console.error('Streaming encryption (feed) failed:', err.message);
        self.postMessage({ success: false, type: 'result', task: 'encryptStreamFeed', error: err.message });
      }
      return;
    }
    else if (data.task === 'encryptStreamFinal') {
      try {
        if (!encryptSession) throw new Error('Encrypt session not initialized');
        const s = encryptSession;
        encryptSession = null;
        self.postMessage({ type: 'progress', task: 'encrypt', progress: 97, subtask: 'finalizing' });
        const info = await s.finalize();
        self.postMessage({ type: 'progress', task: 'encrypt', progress: 100, subtask: 'complete' });
        self.postMessage({ success: true, type: 'result', task: 'encryptStreamFinal', result: info });
      } catch (err) {
        encryptSession = null;
        console.error('Streaming encryption (final) failed:', err.message);
        self.postMessage({ success: false, type: 'result', task: 'encryptStreamFinal', error: err.message });
      }
      return;
    }

    // ======== Envelope v6: streaming decrypt (same pipeline, glyphs in) ========

    else if (data.task === 'decryptStreamInit') {
      try {
        // Same replacement policy as encryptStreamInit (see note there).
        decryptSession = await buildDecryptSession(data);
        self.postMessage({ success: true, type: 'result', task: 'decryptStreamInit' });
      } catch (err) {
        decryptSession = null;
        self.postMessage({ success: false, type: 'result', task: 'decryptStreamInit', error: err.message });
      }
      return;
    }
    else if (data.task === 'decryptStreamChunk') {
      try {
        if (!decryptSession) throw new Error('Decrypt session not initialized');
        await decryptSession.push(data.chunk);
        self.postMessage({
          success: true, type: 'result', task: 'decryptStreamChunk',
          result: { stats: decryptSession.stats(), pct: decryptSession.pct() }
        });
      } catch (err) {
        decryptSession = null;
        self.postMessage({ success: false, type: 'result', task: 'decryptStreamChunk', error: err.message });
      }
      return;
    }
    else if (data.task === 'decryptStreamFinal') {
      try {
        if (!decryptSession) throw new Error('Decrypt session not initialized');
        const s = decryptSession;
        decryptSession = null;
        self.postMessage({ type: 'progress', task: 'decrypt', progress: 97, subtask: 'finalizing' });
        const result = await s.finalize();
        self.postMessage({ type: 'progress', task: 'decrypt', progress: 100, subtask: 'complete' });
        self.postMessage({ success: true, type: 'result', task: 'decryptStreamFinal', result },
          result && result.contentBytes ? [result.contentBytes.buffer] : []);
      } catch (err) {
        decryptSession = null;
        console.error('Streaming decryption failed:', err.message);
        self.postMessage({ success: false, type: 'result', task: 'decryptStreamFinal', error: err.message });
      }
      return;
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