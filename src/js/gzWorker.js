// Gzip worker: compresses the ciphertext into a .gz download OUTSIDE the main thread.
//
// Why this worker exists (measured, not theorised): while CompressionStream runs on the
// main thread, that thread is fully occupied — a page probe measured a 2.9s compression
// during which requestAnimationFrame ran 0 times, a 20ms setInterval ran 0 times and a
// MutationObserver fired 0 times. Every in-page progress bar (its smoothing timer, its
// DOM writes, its button handlers) is starved with everything else, which is the
// structural root of the “bar sits at 0%, then instantly 100%” reports. Moving the
// compression here keeps the main thread free, so the bar animates and its
// resume/pause/stop buttons answer while the work runs.
//
// Second, independent benefit: a DedicatedWorker has its OWN V8 page-heap ceiling. The
// main thread's is ~4GB regardless of installed RAM (that is why a 128GB machine still
// crashed at 78% during a huge compression); the deflate pipeline's live state now lives
// against the worker's ceiling instead.
//
// Protocol (the main thread owns the data source; this worker never reads files):
//   in  {op:'feed',  bytes, seq}   UTF-8 bytes to compress; the ack {op:'fed', seq}
//                                  doubles as backpressure — the next chunk is sent
//                                  only after it, so queued work stays at one chunk
//   in  {op:'drain', seq}          close the stream and send the finished file back
//   in  {op:'reset'}              drop the job (the user paused / stopped)
//   out {op:'ready'}              start pumping
//   out {op:'fed', seq, consumed} bytes fully digested so far (the bar's numerator)
//   out {op:'out', outBytes}      compressed bytes seen, for logs/diagnostics only
//   out {op:'done', blob}         the finished .gz Blob
//   out {op:'err',  message}
//
// Mirror: this file is inlined into src/js/worker-sources.js by
// emoji-generate-tool/build_emoji.py (WORKERS) for the file:// protocol, where
// new Worker('./xx.js') is blocked and createWorkerCompat() builds a Blob-URL worker.

let stream = null;
let writer = null;
let parts = [];
let outBytes = 0;
let consumed = 0;
let pumpPromise = null;
let feeding = false;
let finalizing = false;

function reset() {
    stream = null;
    writer = null;
    parts = [];
    outBytes = 0;
    consumed = 0;
    pumpPromise = null;
    feeding = false;
    finalizing = false;
}

async function finalize() {
    await writer.close();       // flushes the final deflate block + the gzip trailer
    await pumpPromise;
    self.postMessage({ op: 'done', blob: new Blob(parts, { type: 'application/gzip' }) });
    reset();
}

self.onmessage = async (e) => {
    const msg = e.data || {};
    try {
        if (msg.op === 'reset') { reset(); return; }

        if (msg.op === 'feed') {
            if (finalizing) throw new Error('feed after drain');
            consumed += msg.bytes.length;
            if (!stream) {
                stream = new CompressionStream('gzip');
                writer = stream.writable.getWriter();
                const reader = stream.readable.getReader();
                // One chunk per read() — the output arrives in real pieces, which is the
                // fine-grained byte counter of the drain phase.
                pumpPromise = (async () => {
                    for (;;) {
                        const { done, value } = await reader.read();
                        if (done) break;
                        parts.push(value);
                        outBytes += value.length;
                        self.postMessage({ op: 'out', outBytes });
                    }
                })();
            }
            feeding = true;
            await writer.write(msg.bytes);
            // The ack is the backpressure gate: the main thread sends the next chunk only
            // after it, so the deflater's pending queue holds at most one chunk.
            self.postMessage({ op: 'fed', seq: msg.seq, consumed, outBytes });
            return;
        }

        if (msg.op === 'drain') {
            finalizing = true;
            if (!feeding) { self.postMessage({ op: 'done', blob: new Blob([], { type: 'application/gzip' }) }); reset(); return; }
            await finalize();
            return;
        }

        if (msg.op === 'ready') { self.postMessage({ op: 'ready' }); return; }
        throw new Error('unknown op: ' + msg.op);
    } catch (err) {
        self.postMessage({ op: 'err', message: String((err && err.message) || err) });
        reset();
    }
};

self.postMessage({ op: 'ready' });
