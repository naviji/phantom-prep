/// <reference lib="webworker" />
/**
 * Runs Maia-3 off the main thread. Messages in:
 *   { type: 'load', url }                       download (or read from cache) and start
 *   { type: 'eval', id, fen, eloSelf, eloOppo } policy for one position
 * Messages out: progress, ready, result, error.
 */
import * as ort from 'onnxruntime-web/wasm'
import wasmUrl from 'onnxruntime-web/ort-wasm-simd-threaded.wasm?url'
import mjsUrl from 'onnxruntime-web/ort-wasm-simd-threaded.mjs?url'
import { encodePosition, decodePolicy, decodeValue, clampRating } from './encode'

ort.env.wasm.wasmPaths = { wasm: wasmUrl, mjs: mjsUrl }
// Threads need cross-origin isolation, which static hosts rarely offer.
ort.env.wasm.numThreads = 1

const CACHE = 'phantom-prep-maia-v1'
let session: ort.InferenceSession | null = null

const post = (msg: unknown) => (self as unknown as DedicatedWorkerGlobalScope).postMessage(msg)

async function download(url: string): Promise<ArrayBuffer> {
  const cache = 'caches' in self ? await caches.open(CACHE).catch(() => null) : null
  const hit = await cache?.match(url)
  if (hit) {
    post({ type: 'progress', loaded: 1, total: 1, cached: true })
    return hit.arrayBuffer()
  }
  const res = await fetch(url)
  if (!res.ok || !res.body) throw new Error(`Model download failed (${res.status})`)
  const total = Number(res.headers.get('content-length')) || 45_683_801
  const reader = res.body.getReader()
  const chunks: Uint8Array[] = []
  let loaded = 0
  let lastPost = 0
  for (;;) {
    const { done, value } = await reader.read()
    if (done) break
    chunks.push(value)
    loaded += value.length
    if (loaded - lastPost > 512 * 1024) {
      lastPost = loaded
      post({ type: 'progress', loaded, total })
    }
  }
  const bytes = new Uint8Array(loaded)
  let off = 0
  for (const c of chunks) {
    bytes.set(c, off)
    off += c.length
  }
  await cache?.put(url, new Response(bytes, { headers: { 'content-type': 'application/octet-stream' } })).catch(() => {})
  post({ type: 'progress', loaded, total })
  return bytes.buffer
}

self.onmessage = async (e: MessageEvent) => {
  const msg = e.data
  try {
    if (msg.type === 'load') {
      const buf = await download(msg.url)
      session = await ort.InferenceSession.create(buf, { executionProviders: ['wasm'] })
      post({ type: 'ready' })
    } else if (msg.type === 'eval') {
      if (!session) throw new Error('Maia is not loaded yet')
      const input = encodePosition(msg.fen)
      const out = await session.run({
        tokens: new ort.Tensor('float32', input.tokens, [1, 64, 12]),
        elo_self: new ort.Tensor('float32', Float32Array.from([clampRating(msg.eloSelf)]), [1]),
        elo_oppo: new ort.Tensor('float32', Float32Array.from([clampRating(msg.eloOppo)]), [1]),
      })
      post({
        type: 'result',
        id: msg.id,
        policy: decodePolicy(input, out.logits_move.data as Float32Array),
        whiteWin: decodeValue(input, out.logits_value.data as Float32Array),
      })
    }
  } catch (err) {
    post({ type: 'error', id: msg.id, message: err instanceof Error ? err.message : String(err) })
  }
}
