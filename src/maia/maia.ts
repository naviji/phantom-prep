/** Main-thread handle on the Maia worker. */

/**
 * Maia-3 from CSSLab's maia-platform-frontend (GPL-3.0), pinned to a commit.
 * Override with VITE_MAIA_MODEL_URL to self-host the file.
 */
export const MAIA_MODEL_URL: string =
  import.meta.env.VITE_MAIA_MODEL_URL ||
  'https://raw.githubusercontent.com/CSSLab/maia-platform-frontend/6c6694a53bdbb606ab59ba9bf36cd5bd37b3d73f/public/maia3/maia3_simplified.onnx'

export type MaiaStatus =
  | { state: 'idle' }
  | { state: 'loading'; loaded: number; total: number; cached?: boolean }
  | { state: 'ready' }
  | { state: 'error'; message: string }

export interface MaiaResult {
  policy: Record<string, number>
  whiteWin: number
}

export class Maia {
  private worker: Worker
  private nextId = 0
  private pending = new Map<number, { resolve: (r: MaiaResult) => void; reject: (e: Error) => void }>()
  private readyPromise: Promise<void>

  constructor(onStatus: (s: MaiaStatus) => void, url = MAIA_MODEL_URL) {
    this.worker = new Worker(new URL('./maia.worker.ts', import.meta.url), { type: 'module' })
    let resolveReady!: () => void
    let rejectReady!: (e: Error) => void
    this.readyPromise = new Promise((res, rej) => ((resolveReady = res), (rejectReady = rej)))
    this.readyPromise.catch(() => {})
    this.worker.onmessage = (e) => {
      const m = e.data
      if (m.type === 'progress') onStatus({ state: 'loading', loaded: m.loaded, total: m.total, cached: m.cached })
      else if (m.type === 'ready') {
        onStatus({ state: 'ready' })
        resolveReady()
      } else if (m.type === 'result') {
        this.pending.get(m.id)?.resolve({ policy: m.policy, whiteWin: m.whiteWin })
        this.pending.delete(m.id)
      } else if (m.type === 'error') {
        if (m.id !== undefined && this.pending.has(m.id)) {
          this.pending.get(m.id)!.reject(new Error(m.message))
          this.pending.delete(m.id)
        } else {
          onStatus({ state: 'error', message: m.message })
          rejectReady(new Error(m.message))
        }
      }
    }
    onStatus({ state: 'loading', loaded: 0, total: 0 })
    this.worker.postMessage({ type: 'load', url })
  }

  async evaluate(fen: string, eloSelf: number, eloOppo: number): Promise<MaiaResult> {
    await this.readyPromise
    const id = this.nextId++
    return new Promise((resolve, reject) => {
      this.pending.set(id, { resolve, reject })
      this.worker.postMessage({ type: 'eval', id, fen, eloSelf, eloOppo })
    })
  }

  terminate() {
    this.worker.terminate()
  }
}
