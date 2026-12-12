import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { Chess } from 'chess.js'
import type { DrawShape } from 'chessground/draw'
import { Board } from './components/Board'
import {
  loadChessComPlayer,
  representativeRating,
  TIME_CLASSES,
  type ChessComPlayer,
  type LoadFilters,
  type LoadProgress,
  type TimeClass,
} from './tree/chessCom'
import type { Color } from './tree/openingTree'
import { chooseMove, DEFAULT_SETTINGS, type BotSettings, type Decision } from './bot/phantom'
import { Maia, type MaiaStatus } from './maia/maia'
import { clampRating, MAIA_MAX_RATING, MAIA_MIN_RATING } from './maia/encode'

const START_FEN = new Chess().fen()

interface Ply {
  san: string
  uci: string
  fen: string
  by: 'you' | 'phantom'
  decision?: Decision
}

const pct = (p: number) => `${Math.round(p * 100)}%`
const opposite = (c: Color): Color => (c === 'white' ? 'black' : 'white')

function scoreText(w: number, d: number, l: number) {
  const n = w + d + l
  return n ? `${Math.round(((w + d / 2) / n) * 100)}%` : '–'
}

function gameOverText(chess: Chess, phantomColor: Color, username: string) {
  if (chess.isCheckmate()) {
    const loser = chess.turn() === 'w' ? 'white' : 'black'
    return loser === phantomColor ? 'Checkmate. You win.' : `Checkmate. ${username} wins.`
  }
  if (chess.isStalemate()) return 'Stalemate.'
  if (chess.isThreefoldRepetition()) return 'Draw by repetition.'
  if (chess.isInsufficientMaterial()) return 'Draw: insufficient material.'
  if (chess.isDraw()) return 'Draw by the fifty-move rule.'
  return null
}

export default function App() {
  const [username, setUsername] = useState('')
  const [filters, setFilters] = useState<LoadFilters>({
    timeClasses: ['blitz', 'rapid'],
    months: 12,
    ratedOnly: true,
  })
  const [progress, setProgress] = useState<LoadProgress | null>(null)
  const [loadError, setLoadError] = useState<string | null>(null)
  const [player, setPlayer] = useState<ChessComPlayer | null>(null)
  const abortRef = useRef<AbortController | null>(null)

  const [maiaStatus, setMaiaStatus] = useState<MaiaStatus>({ state: 'idle' })
  const maiaRef = useRef<Maia | null>(null)

  const [userColor, setUserColor] = useState<Color>('white')
  const [phantomRating, setPhantomRating] = useState(1500)
  const [userRating, setUserRating] = useState(1500)
  const [settings, setSettings] = useState<BotSettings>(DEFAULT_SETTINGS)
  const [showArrows, setShowArrows] = useState(true)

  const [plies, setPlies] = useState<Ply[]>([])
  const [thinking, setThinking] = useState(false)
  const [botError, setBotError] = useState<string | null>(null)
  const gameId = useRef(0)

  const phantomColor = opposite(userColor)
  const tree = player ? player[phantomColor] : null
  const fen = plies.length ? plies[plies.length - 1].fen : START_FEN
  const chess = useMemo(() => new Chess(fen), [fen])
  const turn: Color = chess.turn() === 'w' ? 'white' : 'black'
  const over = player ? gameOverText(chess, phantomColor, player.username) : null

  const startMaia = () => {
    if (!maiaRef.current) maiaRef.current = new Maia(setMaiaStatus)
  }
  useEffect(() => () => maiaRef.current?.terminate(), [])

  async function load(e: React.FormEvent) {
    e.preventDefault()
    abortRef.current?.abort()
    const ctrl = new AbortController()
    abortRef.current = ctrl
    setLoadError(null)
    setPlayer(null)
    setProgress({ archivesDone: 0, archivesTotal: 0, games: 0 })
    startMaia() // download the model while the games load
    try {
      const p = await loadChessComPlayer(username, filters, setProgress, ctrl.signal)
      const r = clampRating(representativeRating(p) ?? 1500)
      setPhantomRating(r)
      setUserRating(r)
      // face the colour they have more games with, where their tree is deepest
      setUserColor(p.black.games >= p.white.games ? 'white' : 'black')
      setPlies([])
      setPlayer(p)
    } catch (err) {
      if (!ctrl.signal.aborted) setLoadError(err instanceof Error ? err.message : String(err))
    } finally {
      if (abortRef.current === ctrl) setProgress(null)
    }
  }

  const newGame = useCallback(() => {
    gameId.current++
    setPlies([])
    setThinking(false)
    setBotError(null)
  }, [])

  // The phantom moves whenever it is its turn.
  useEffect(() => {
    if (!player || !tree || over || turn !== phantomColor) return
    const id = gameId.current
    const maia = maiaRef.current!
    let cancelled = false
    setThinking(true)
    setBotError(null)
    const started = performance.now()
    chooseMove(tree, fen, (f) => maia.evaluate(f, phantomRating, userRating).then((r) => r.policy), settings)
      .then(async (decision) => {
        // a short pause so book moves don't land instantly
        const wait = 350 - (performance.now() - started)
        if (wait > 0) await new Promise((r) => setTimeout(r, wait))
        if (cancelled || id !== gameId.current) return
        const c = new Chess(fen)
        const m = c.move({ from: decision.uci.slice(0, 2), to: decision.uci.slice(2, 4), promotion: decision.uci[4] })
        setPlies((ps) => [...ps, { san: m.san, uci: decision.uci, fen: c.fen(), by: 'phantom', decision }])
      })
      .catch((err) => {
        if (!cancelled) setBotError(err instanceof Error ? err.message : String(err))
      })
      .finally(() => {
        if (!cancelled) setThinking(false)
      })
    return () => {
      cancelled = true
    }
    // settings are read at move time; changing them should not replay a move
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [fen, player, phantomColor, over])

  const onUserMove = (from: string, to: string) => {
    const c = new Chess(fen)
    const piece = c.get(from as never)
    const promotion = piece?.type === 'p' && (to[1] === '8' || to[1] === '1') ? 'q' : undefined
    try {
      const m = c.move({ from, to, promotion })
      setPlies((ps) => [...ps, { san: m.san, uci: from + to + (promotion ?? ''), fen: c.fen(), by: 'you' }])
    } catch {
      setPlies((ps) => [...ps]) // illegal: re-sync the board
    }
  }

  const takeBack = () => {
    gameId.current++
    setThinking(false)
    setPlies((ps) => {
      // drop back to the last position where it was the user's turn
      let n = ps.length - 1
      while (n >= 0 && ps[n].by !== 'you') n--
      return n >= 0 ? ps.slice(0, n) : ps
    })
  }

  const switchSides = (c: Color) => {
    setUserColor(c)
    newGame()
  }

  const treeHere = tree ? tree.movesAt(fen) : []
  const treeGames = treeHere.reduce((s, m) => s + m.stats.count, 0)
  const lastPhantom = [...plies].reverse().find((p) => p.by === 'phantom')
  const lastPly = plies[plies.length - 1]

  const shapes: DrawShape[] = showArrows
    ? treeHere.slice(0, 4).map((m) => ({
        orig: m.uci.slice(0, 2) as never,
        dest: m.uci.slice(2, 4) as never,
        brush: turn === phantomColor ? 'paleBlue' : 'paleGreen',
        modifiers: { lineWidth: 4 + Math.round((m.stats.count / treeGames) * 10) },
      }))
    : []

  const loading = progress !== null

  return (
    <div className="app">
      <header>
        <h1>
          Phantom Prep <span className="tag">play against anyone's chess.com history</span>
        </h1>
      </header>

      <form className="card load" onSubmit={load}>
        <label className="grow">
          chess.com username
          <input
            value={username}
            onChange={(e) => setUsername(e.target.value)}
            placeholder="e.g. hikaru"
            autoComplete="off"
            spellCheck={false}
            required
          />
        </label>
        <fieldset>
          <legend>Time controls</legend>
          {TIME_CLASSES.map((tc) => (
            <label key={tc} className="check">
              <input
                type="checkbox"
                checked={filters.timeClasses.includes(tc)}
                onChange={(e) =>
                  setFilters((f) => ({
                    ...f,
                    timeClasses: e.target.checked
                      ? [...f.timeClasses, tc]
                      : f.timeClasses.filter((x: TimeClass) => x !== tc),
                  }))
                }
              />
              {tc}
            </label>
          ))}
        </fieldset>
        <label>
          Games from
          <select value={filters.months} onChange={(e) => setFilters((f) => ({ ...f, months: Number(e.target.value) }))}>
            <option value={3}>last 3 months</option>
            <option value={6}>last 6 months</option>
            <option value={12}>last 12 months</option>
            <option value={24}>last 2 years</option>
            <option value={0}>all time</option>
          </select>
        </label>
        <label className="check">
          <input
            type="checkbox"
            checked={filters.ratedOnly}
            onChange={(e) => setFilters((f) => ({ ...f, ratedOnly: e.target.checked }))}
          />
          rated only
        </label>
        <button type="submit" disabled={loading || !filters.timeClasses.length}>
          {loading ? 'Loading…' : 'Load games'}
        </button>
      </form>

      {loading && (
        <p className="status" role="status">
          {progress.archivesTotal
            ? `Reading month ${progress.archivesDone} of ${progress.archivesTotal}… ${progress.games} games so far`
            : 'Finding their games…'}
        </p>
      )}
      {loadError && <p className="error" role="alert">{loadError}</p>}
      <MaiaBadge status={maiaStatus} />

      {player && tree && (
        <main className="play">
          <div className="board-col">
            <div className="player-strip">
              <span className={`dot ${phantomColor}`} /> {player.username} (phantom)
              <span className="muted"> · Maia {phantomRating}</span>
            </div>
            <Board
              fen={fen}
              orientation={userColor}
              movable={!over && turn === userColor ? userColor : undefined}
              lastMove={lastPly ? [lastPly.uci.slice(0, 2), lastPly.uci.slice(2, 4)] : undefined}
              shapes={shapes}
              onMove={onUserMove}
            />
            <div className="player-strip">
              <span className={`dot ${userColor}`} /> You
            </div>
            <div className="buttons">
              <button onClick={newGame}>New game</button>
              <button onClick={takeBack} disabled={!plies.some((p) => p.by === 'you')}>
                Take back
              </button>
            </div>
          </div>

          <div className="side">
            <section className="card">
              <div className="summary">
                <strong>{player.username}</strong>: {player.white.games} games as White, {player.black.games} as Black
              </div>
              <div className="row">
                <span>You play</span>
                <div className="seg">
                  {(['white', 'black'] as Color[]).map((c) => (
                    <button key={c} className={userColor === c ? 'on' : ''} onClick={() => switchSides(c)}>
                      {c === 'white' ? 'White' : 'Black'}
                    </button>
                  ))}
                </div>
                <span className="muted">
                  against their {phantomColor} repertoire ({tree.games} games)
                </span>
              </div>
            </section>

            <section className="card" aria-live="polite">
              {over ? (
                <p className="result">{over}</p>
              ) : thinking ? (
                <p>
                  {player.username} is thinking
                  {maiaStatus.state === 'loading' && turn === phantomColor ? ' (waiting for Maia to load)' : ''}…
                </p>
              ) : turn === userColor ? (
                <p>Your move.</p>
              ) : null}
              {botError && <p className="error">{botError}</p>}
              {lastPhantom?.decision && <DecisionView ply={lastPhantom} rating={phantomRating} />}
            </section>

            <section className="card">
              <h2>
                Their games from this position{' '}
                <span className="muted">
                  {turn === phantomColor ? `(${player.username} to move)` : '(what opponents played)'}
                </span>
              </h2>
              {treeHere.length ? (
                <table className="moves">
                  <thead>
                    <tr>
                      <th>Move</th>
                      <th>Games</th>
                      <th>Share</th>
                      <th title={`${player.username}'s score after this move`}>Their score</th>
                    </tr>
                  </thead>
                  <tbody>
                    {treeHere.map((m) => (
                      <tr key={m.san}>
                        <td>{m.san}</td>
                        <td>{m.stats.count}</td>
                        <td>
                          <span className="bar" style={{ width: pct(m.stats.count / treeGames) }} />
                          {pct(m.stats.count / treeGames)}
                        </td>
                        <td>{scoreText(m.stats.wins, m.stats.draws, m.stats.losses)}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              ) : (
                <p className="muted">
                  {player.username} never reached this position in the loaded games
                  {turn === phantomColor ? ', so Maia plays for them here.' : '.'}
                </p>
              )}
            </section>

            <section className="card">
              <h2>Move list</h2>
              <MoveList plies={plies} />
            </section>

            <details className="card">
              <summary>Settings</summary>
              <label className="row">
                <span>Phantom's rating for Maia</span>
                <input
                  type="number"
                  min={MAIA_MIN_RATING}
                  max={MAIA_MAX_RATING}
                  step={50}
                  value={phantomRating}
                  onChange={(e) => setPhantomRating(clampRating(Number(e.target.value) || 1500))}
                />
              </label>
              <label className="row">
                <span>Your rating (Maia's opponent)</span>
                <input
                  type="number"
                  min={MAIA_MIN_RATING}
                  max={MAIA_MAX_RATING}
                  step={50}
                  value={userRating}
                  onChange={(e) => setUserRating(clampRating(Number(e.target.value) || 1500))}
                />
              </label>
              <label className="row">
                <span>Use their games where they reached the position at least</span>
                <input
                  type="number"
                  min={1}
                  max={50}
                  value={settings.minGames}
                  onChange={(e) => setSettings((s) => ({ ...s, minGames: Math.max(1, Number(e.target.value) || 1) }))}
                />
                <span>times</span>
              </label>
              <label className="row check">
                <input
                  type="checkbox"
                  checked={settings.maiaTopMove}
                  onChange={(e) => setSettings((s) => ({ ...s, maiaTopMove: e.target.checked }))}
                />
                Maia always plays its most likely move (otherwise it samples like a human)
              </label>
              <label className="row check">
                <input type="checkbox" checked={showArrows} onChange={(e) => setShowArrows(e.target.checked)} />
                Show arrows for moves from their games
              </label>
              <p className="muted small">
                Maia ratings are Lichess-calibrated, {MAIA_MIN_RATING}–{MAIA_MAX_RATING}. The default is their current
                chess.com rating in the time control they play most.
              </p>
            </details>
          </div>
        </main>
      )}

      <footer className="muted small">
        Opening trees adapted from{' '}
        <a href="https://github.com/openingtree/openingtree">OpeningTree</a>; human-like moves from{' '}
        <a href="https://github.com/CSSLab/maia-platform-frontend">CSSLab's Maia</a>. GPL-3.0.
      </footer>
    </div>
  )
}

function MaiaBadge({ status }: { status: MaiaStatus }) {
  if (status.state === 'idle' || status.state === 'ready') return null
  if (status.state === 'error') return <p className="error">Maia failed to load: {status.message}</p>
  const p = status.total ? status.loaded / status.total : 0
  return (
    <p className="status" role="status">
      Loading Maia{status.total ? ` (${Math.round(p * 100)}% of ${Math.round(status.total / 1e6)} MB)` : '…'}. Only the
      first visit downloads it.
    </p>
  )
}

function DecisionView({ ply, rating }: { ply: Ply; rating: number }) {
  const d = ply.decision!
  if (d.source === 'tree') {
    const chosen = d.candidates.find((c) => c.uci === d.uci)!
    return (
      <div className="decision" data-source="tree">
        <span className="pill tree">from their games</span> played <strong>{ply.san}</strong>, which they chose in{' '}
        {chosen.stats!.count} of {d.games} games here ({pct(chosen.p)}).
      </div>
    )
  }
  return (
    <div className="decision" data-source="maia">
      <span className="pill maia">Maia {rating}</span> played <strong>{ply.san}</strong>, giving it{' '}
      {pct(d.candidates.find((c) => c.uci === d.uci)?.p ?? 0)}.{' '}
      {d.reason === 'unseen'
        ? 'They never reached this position.'
        : `They reached this position only ${d.games === 1 ? 'once' : `${d.games} times`}.`}
    </div>
  )
}

function MoveList({ plies }: { plies: Ply[] }) {
  if (!plies.length) return <p className="muted">No moves yet.</p>
  const rows: Ply[][] = []
  for (let i = 0; i < plies.length; i += 2) rows.push(plies.slice(i, i + 2))
  return (
    <ol className="movelist">
      {rows.map((r, i) => (
        <li key={i}>
          {r.map((p, j) => (
            <span
              key={j}
              className={`mv ${p.by === 'phantom' ? p.decision?.source : 'you'}`}
              title={p.by === 'phantom' ? (p.decision?.source === 'tree' ? 'from their games' : 'Maia') : 'you'}
            >
              {p.san}
            </span>
          ))}
        </li>
      ))}
    </ol>
  )
}

