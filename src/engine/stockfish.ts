/**
 * Stockfish 19 (lite, single-threaded WASM) in a Web Worker, talking UCI.
 * One request runs at a time; a new analysis stops the previous one.
 */

export interface Analysis {
  /** Best move in UCI. */
  best?: string
  /** Principal variation in UCI. */
  pv: string[]
  /** Centipawns from White's side, or mate in N (positive: White mates). */
  cp?: number
  mate?: number
  depth: number
}

/** Win chance for White (0..1) from an evaluation, as Lichess draws its eval bar. */
export function whiteWinChance(a: Pick<Analysis, 'cp' | 'mate'>): number {
  if (a.mate !== undefined) return a.mate > 0 ? 1 : a.mate < 0 ? 0 : 0.5
  const cp = Math.max(-1500, Math.min(1500, a.cp ?? 0))
  return 1 / (1 + Math.exp(-0.00368208 * cp))
}

export function formatEval(a: Pick<Analysis, 'cp' | 'mate'>): string {
  if (a.mate !== undefined) return `M${Math.abs(a.mate)}`
  const v = (a.cp ?? 0) / 100
  return `${v > 0 ? '+' : ''}${v.toFixed(1)}`
}

/** Parses one UCI "info" line, converting the score to White's side. */
export function parseInfo(line: string, whiteToMove: boolean): Partial<Analysis> | null {
  if (!line.startsWith('info') || !line.includes(' pv ') || line.includes('lowerbound') || line.includes('upperbound')) return null
  const depth = Number(line.match(/ depth (\d+)/)?.[1] ?? 0)
  const cp = line.match(/ score cp (-?\d+)/)?.[1]
  const mate = line.match(/ score mate (-?\d+)/)?.[1]
  const pv = line.split(' pv ')[1].trim().split(/\s+/)
  const sign = whiteToMove ? 1 : -1
  return {
    depth,
    pv,
    best: pv[0],
    cp: cp !== undefined ? sign * Number(cp) : undefined,
    mate: mate !== undefined ? sign * Number(mate) : undefined,
  }
}

type Job = {
  fen: string
  go: string
  onInfo?: (a: Analysis) => void
  resolve: (a: Analysis) => void
  reject: (e: Error) => void
}

export class Stockfish {
  private worker: Worker
  private ready: Promise<void>
  private job: Job | null = null
  private queue: Job[] = []
  private current: Analysis = { pv: [], depth: 0 }
  private stopping = false
  private elo: number | null = null

  constructor() {
    this.worker = new Worker(`${import.meta.env.BASE_URL}engine/stockfish-19-lite-single.js`)
    let resolveReady!: () => void
    this.ready = new Promise((r) => (resolveReady = r))
    this.worker.onmessage = (e) => {
      const line = String(e.data)
      if (line === 'readyok') resolveReady()
      else this.onLine(line)
    }
    this.worker.onerror = (e) => {
      this.job?.reject(new Error(e.message || 'Stockfish failed to start'))
      this.job = null
    }
    for (const c of ['uci', 'setoption name Hash value 32', 'isready']) this.worker.postMessage(c)
  }

  private onLine(line: string) {
    const job = this.job
    if (!job) return
    if (line.startsWith('info')) {
      const info = parseInfo(line, job.fen.split(' ')[1] === 'w')
      if (info) {
        this.current = { ...this.current, ...info } as Analysis
        job.onInfo?.(this.current)
      }
    } else if (line.startsWith('bestmove')) {
      const best = line.split(' ')[1]
      const result = { ...this.current, best: best && best !== '(none)' ? best : this.current.best }
      this.job = null
      this.stopping = false
      job.resolve(result)
      this.next()
    }
  }

  private next() {
    if (this.job || !this.queue.length) return
    const job = this.queue.shift()!
    this.job = job
    this.current = { pv: [], depth: 0 }
    this.worker.postMessage(`position fen ${job.fen}`)
    this.worker.postMessage(job.go)
  }

  private run(fen: string, go: string, onInfo?: (a: Analysis) => void): Promise<Analysis> {
    return this.ready.then(
      () =>
        new Promise<Analysis>((resolve, reject) => {
          this.queue.push({ fen, go, onInfo, resolve, reject })
          this.next()
        }),
    )
  }

  /** Limits strength (Stockfish's UCI_Elo, 1320-3190), or null for full strength. */
  async setElo(elo: number | null) {
    await this.ready
    if (elo === this.elo) return
    this.elo = elo
    if (elo === null) this.worker.postMessage('setoption name UCI_LimitStrength value false')
    else {
      this.worker.postMessage('setoption name UCI_LimitStrength value true')
      this.worker.postMessage(`setoption name UCI_Elo value ${Math.max(1320, Math.min(3190, Math.round(elo)))}`)
    }
  }

  /** Picks a move with a time budget. */
  async bestMove(fen: string, movetimeMs: number, elo: number | null = null): Promise<Analysis> {
    await this.setElo(elo)
    return this.run(fen, `go movetime ${Math.max(50, Math.round(movetimeMs))}`)
  }

  /** Analyses a position, dropping any analysis still queued or running. */
  analyse(fen: string, movetimeMs: number, onInfo: (a: Analysis) => void): Promise<Analysis> {
    for (const j of this.queue) j.reject(new DOMException('superseded', 'AbortError'))
    this.queue = []
    if (this.job && !this.stopping) {
      this.stopping = true
      this.worker.postMessage('stop')
    }
    return this.run(fen, `go movetime ${movetimeMs}`, onInfo)
  }

  terminate() {
    this.worker.terminate()
  }
}
