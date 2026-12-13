import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { Chess } from 'chess.js'
import type { DrawShape } from 'chessground/draw'
import { Board } from '../components/Board'
import { SeatAvatar } from '../components/avatars'
import { Icons, MaiaPill } from '../components/ui'
import { useGame, type ClockSetting } from '../game/useGame'
import { opposite, seatName, type Seat, type Seats } from '../game/seats'
import { buildPgn, lichessAnalysisUrl } from '../game/pgn'
import type { ChatLine } from '../game/chat'
import type { BotSettings } from '../bot/phantom'
import type { Maia, MaiaStatus } from '../maia/maia'
import type { Stockfish, Analysis } from '../engine/stockfish'
import { formatEval } from '../engine/stockfish'
import type { LoadOptions } from '../tree/games'
import type { Color } from '../tree/openingTree'
import { useMedia } from '../lib/useMedia'
import { setSoundEnabled, soundEnabled } from '../lib/sound'
import { BookPanel, DecisionNote, EvalBar, MoveStrip, MoveTable, PlayerBar, PromotionPicker } from './game/parts'
import { GameOverModal, SettingsDialog, ShortcutsDialog, SwapDialog } from './game/dialogs'

export interface GameProps {
  seats: Seats
  setSeat: (c: Color, s: Seat) => void
  settings: BotSettings
  setSettings: (s: BotSettings) => void
  userRating: number
  setUserRating: (r: number) => void
  speed: 'instant' | 'human'
  setSpeed: (s: 'instant' | 'human') => void
  clock: ClockSetting | null
  options: LoadOptions
  maia: () => Maia
  maiaStatus: MaiaStatus
  startMaia: () => void
  retryMaia: () => void
  stockfish: () => Stockfish
  analysisEngine: () => Stockfish
  gameKey: number
  startFen?: string
  onRematch: () => void
  onSwitchSides: () => void
  /** Swap who plays White and Black, keeping the position and the board as they are. */
  onSwapSides: () => void
  onNewOpponent: () => void
  onExport: (kind: 'json' | 'pgn') => void
  onClearCache: () => void
  toast: (text: string) => void
}

type Tab = 'moves' | 'book' | 'players'

/** Stockfish's view of the position on the board, refined as it searches. */
function useAnalysis(on: boolean, fen: string, engine: () => Stockfish) {
  const [analysis, setAnalysis] = useState<Analysis | null>(null)
  useEffect(() => {
    if (!on) {
      setAnalysis(null)
      return
    }
    let live = true
    setAnalysis(null)
    if (new Chess(fen).isGameOver()) return
    engine()
      .analyse(fen, 2500, (a) => live && a.depth >= 6 && setAnalysis({ ...a }))
      .then((a) => live && setAnalysis(a))
      .catch(() => {})
    return () => {
      live = false
    }
  }, [on, fen, engine])
  return analysis
}

const BUBBLE_MS = 5000

/**
 * The latest chat line from each side, kept on screen for a few seconds or
 * until closed. Each side has its own timer, so one side speaking does not
 * keep the other side's bubble up.
 */
function useBubbles(chat: ChatLine[]) {
  const [bubbles, setBubbles] = useState<Partial<Record<Color, ChatLine>>>({})
  const timers = useRef<Partial<Record<Color, ReturnType<typeof setTimeout>>>>({})
  const dismiss = useCallback((from: Color) => {
    clearTimeout(timers.current[from])
    setBubbles((b) => (b[from] ? { ...b, [from]: undefined } : b))
  }, [])
  const last = chat[chat.length - 1]
  useEffect(() => {
    if (!last || last.from === 'system') return
    const from = last.from
    clearTimeout(timers.current[from])
    setBubbles((b) => ({ ...b, [from]: last }))
    timers.current[from] = setTimeout(() => setBubbles((b) => (b[from]?.id === last.id ? { ...b, [from]: undefined } : b)), BUBBLE_MS)
  }, [last])
  useEffect(() => () => Object.values(timers.current).forEach(clearTimeout), [])
  return { bubbles, dismiss }
}

export function GameScreen(p: GameProps) {
  const { seats } = p
  const game = useGame({
    seats,
    maia: p.maia,
    stockfish: p.stockfish,
    settings: p.settings,
    userRating: p.userRating,
    speed: p.speed,
    clock: p.clock,
    timeClass: p.options.timeClass,
    gameKey: p.gameKey,
    startFen: p.startFen,
  })
  const mobile = useMedia('(max-width: 860px)')
  const [tab, setTab] = useState<Tab>('moves')
  // The board only turns when asked to; changing who plays which side never rotates it.
  const [orientation, setOrientation] = useState<Color>(() => (seats.white.kind !== 'human' && seats.black.kind === 'human' ? 'black' : 'white'))
  const [engineOn, setEngineOn] = useState(false)
  const [showArrows, setShowArrows] = useState(true)
  const [sound, setSound] = useState(soundEnabled())
  const [swap, setSwap] = useState<Color | null>(null)
  const [dialog, setDialog] = useState<'settings' | 'help' | null>(null)
  const [overOpen, setOverOpen] = useState(false)
  const [confirmResign, setConfirmResign] = useState(false)
  const [promo, setPromo] = useState<{ from: string; to: string } | null>(null)
  const [boardVersion, setBoardVersion] = useState(0)
  const [rematchSwap, setRematchSwap] = useState(false)

  const bottom = orientation
  const top = opposite(orientation)
  const analysis = useAnalysis(engineOn, game.shownFen, p.analysisEngine)
  const { bubbles, dismiss: dismissBubble } = useBubbles(game.chat)

  // The game-over dialog opens once per result. game.result is a new object
  // on every render, so key on what it says, not on the object: otherwise any
  // re-render (a clock tick, a chat bubble) would reopen a dialog just closed.
  const resultKey = game.result ? `${p.gameKey}|${game.plies.length}|${game.result.winner}|${game.result.reason}` : null
  useEffect(() => {
    if (resultKey) {
      const t = setTimeout(() => setOverOpen(true), 600)
      return () => clearTimeout(t)
    }
    setOverOpen(false)
  }, [resultKey])
  useEffect(() => setOrientation(game.humanColor ?? 'white'), [p.gameKey]) // eslint-disable-line react-hooks/exhaustive-deps
  const flip = () => setOrientation((o) => opposite(o))

  const names = { white: seatName(seats.white), black: seatName(seats.black) }
  const pgn = () => buildPgn({ white: names.white === 'You' ? 'You' : names.white, black: names.black, sans: game.plies.map((x) => x.san), result: game.result, startFen: p.startFen })
  const lichessUrl = lichessAnalysisUrl(game.plies.map((x) => x.san), orientation, p.startFen)
  const copyPgn = useCallback(async () => {
    try {
      await navigator.clipboard.writeText(pgn())
      p.toast('PGN copied')
    } catch {
      p.toast("Couldn't copy: your browser blocked the clipboard")
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [game.plies, game.result])

  // ---- moves from the board ----
  const onBoardMove = (from: string, to: string) => {
    const c = new Chess(game.fen)
    const piece = c.get(from as never)
    if (piece?.type === 'p' && (to[1] === '8' || to[1] === '1')) {
      setPromo({ from, to })
      return
    }
    if (!(choosing ? game.forceMove(from + to) : game.userMove(from, to))) setBoardVersion((v) => v + 1)
  }

  const humanToMove = !game.result && !game.reviewing && !game.paused && seats[game.turn].kind === 'human'
  // while paused, the user can play any legal move for whoever is on the move
  const choosing = !game.result && !game.reviewing && game.paused
  const lastPly = game.shown >= 0 ? game.plies[game.shown] : undefined
  const lastPhantom = [...game.plies].reverse().find((x) => x.by !== 'human' && x.decision)

  // the phantom whose book is shown: the one to move, else the other side's
  const bookSeatColor: Color | null =
    seats[game.turn].kind === 'phantom' ? game.turn : seats[opposite(game.turn)].kind === 'phantom' ? opposite(game.turn) : null
  const bookSeat = bookSeatColor ? seats[bookSeatColor] : undefined
  const bookTree = bookSeat?.kind === 'phantom' ? bookSeat.player[bookSeatColor!] : undefined

  const shapes = useMemo<DrawShape[]>(() => {
    const out: DrawShape[] = []
    if (showArrows && bookTree) {
      const moves = bookTree.movesAt(game.shownFen)
      const total = moves.reduce((s, m) => s + m.stats.count, 0)
      for (const m of moves.slice(0, 4)) {
        out.push({ orig: m.uci.slice(0, 2) as never, dest: m.uci.slice(2, 4) as never, brush: 'green', modifiers: { lineWidth: 4 + Math.round((m.stats.count / total) * 10) } })
      }
    }
    if (engineOn && analysis?.best) {
      out.push({ orig: analysis.best.slice(0, 2) as never, dest: analysis.best.slice(2, 4) as never, brush: 'blue', modifiers: { lineWidth: 9 } })
    }
    return out
  }, [showArrows, bookTree, game.shownFen, engineOn, analysis?.best])

  // ---- keyboard ----
  const keyActions = useRef<Record<string, () => void>>({})
  keyActions.current = {
    ArrowLeft: () => game.go(game.shown - 1),
    ArrowRight: () => game.go(game.shown + 1),
    ArrowUp: () => game.go(-1),
    ArrowDown: () => game.go(game.plies.length - 1),
    Home: () => game.go(-1),
    End: () => game.go(game.plies.length - 1),
    f: () => flip(),
    x: () => p.onSwapSides(),
    i: () => p.setSpeed(p.speed === 'instant' ? 'human' : 'instant'),
    e: () => setEngineOn((x) => !x),
    b: () => setTab('book'),
    t: () => game.canTakeBack && game.takeBack(),
    n: () => p.onRematch(),
    ' ': () => game.setPaused(!game.paused),
    s: () => setSwap(bottom),
    c: () => void copyPgn(),
    l: () => window.open(lichessUrl, '_blank', 'noopener'),
    m: () => toggleSound(),
    '?': () => setDialog('help'),
  }
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.metaKey || e.ctrlKey || e.altKey) return
      const t = e.target as HTMLElement
      if (t.closest('input, select, textarea, [contenteditable], .modal')) return
      const fn = keyActions.current[e.key]
      if (fn) {
        e.preventDefault()
        fn()
      }
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [])

  const toggleSound = () => {
    setSound((s) => {
      setSoundEnabled(!s)
      p.toast(!s ? 'Sound on' : 'Sound off')
      return !s
    })
  }

  const watching = !game.hasHuman

  // ---- pieces of the layout ----
  const bar = (c: Color) => (
    <PlayerBar
      seat={seats[c]}
      color={c}
      game={game}
      fen={game.shownFen}
      chatLine={bubbles[c]}
      onCloseChat={() => dismissBubble(c)}
      thinking={game.thinking === c}
      maiaRatingShown={seats[c].kind === 'phantom' ? (seats[c] as Extract<Seat, { kind: 'phantom' }>).rating : undefined}
    />
  )

  const navButtons = (
    <div className="nav-buttons">
      <button className="icon-btn" onClick={() => game.go(-1)} aria-label="First move" title="First (↑)"><Icons.first /></button>
      <button className="icon-btn" onClick={() => game.go(game.shown - 1)} aria-label="Previous move" title="Previous (←)"><Icons.prev /></button>
      <button className="icon-btn" onClick={() => game.go(game.shown + 1)} aria-label="Next move" title="Next (→)"><Icons.next /></button>
      <button className="icon-btn" onClick={() => game.go(game.plies.length - 1)} aria-label="Last move" title="Last (↓)"><Icons.last /></button>
    </div>
  )

  const status = (
    <div className="status-line" aria-live="polite">
      {game.error ? (
        <span className="error">{game.error}</span>
      ) : game.result ? (
        <span><strong>{game.result.winner ? `${game.result.winner === 'white' ? 'White' : 'Black'} wins` : 'Draw'}</strong> {game.result.reason}</span>
      ) : game.reviewing ? (
        <span>Reviewing move {Math.floor(game.shown / 2) + 1}. <button className="link" onClick={() => game.go(game.plies.length - 1)}>Back to the game</button></span>
      ) : game.thinking ? (
        <span>
          {seatName(seats[game.thinking])} is thinking
          {p.maiaStatus.state === 'loading' && seats[game.thinking].kind === 'phantom' ? ', waiting for Maia to download' : ''}…
        </span>
      ) : choosing ? (
        <span>Paused. Move a piece, or pick from their book, to choose {seats[game.turn].kind === 'human' ? 'your' : `${seatName(seats[game.turn])}'s`} move.</span>
      ) : game.paused ? (
        <span>Paused.</span>
      ) : watching ? (
        <span>Watching.</span>
      ) : humanToMove ? (
        <span>Your move.</span>
      ) : null}
    </div>
  )

  const actions = (
    <div className="actions">
      <button className={`btn-secondary${game.paused ? ' on' : ''}`} onClick={() => game.setPaused(!game.paused)} title="Pause: play any move for either side (space)" disabled={!!game.result}>{game.paused ? '▶ Resume' : '❚❚ Pause'}</button>
      {!watching && <button className="btn-secondary" onClick={game.takeBack} disabled={!game.canTakeBack} title="Take back (t)"><Icons.undo size={18} /> Take back</button>}
      <button className="btn-secondary" onClick={flip} title="Flip board (f)" aria-label="Flip board"><Icons.flip size={18} /></button>
      <button
        className={`btn-secondary${p.speed === 'instant' ? ' on' : ''}`}
        onClick={() => { p.setSpeed(p.speed === 'instant' ? 'human' : 'instant'); p.toast(p.speed === 'instant' ? 'Phantoms take human time' : 'Phantoms move instantly') }}
        title="Phantom speed: instant or human time (i)"
        aria-pressed={p.speed === 'instant'}
      >⚡ Instant</button>
      <button className={`btn-secondary${engineOn ? ' on' : ''}`} onClick={() => setEngineOn((x) => !x)} title="Engine eval (e)" aria-pressed={engineOn}>
        <Icons.brain size={18} /> Eval
      </button>
      {game.result ? (
        <button className="btn-primary" onClick={p.onRematch}>Rematch</button>
      ) : game.humanColor ? (
        confirmResign ? (
          <button className="btn-danger" onClick={() => { game.resign(); setConfirmResign(false) }} onBlur={() => setConfirmResign(false)} autoFocus>Confirm resign</button>
        ) : (
          <button className="btn-secondary" onClick={() => setConfirmResign(true)} title="Resign"><Icons.flag size={18} /> Resign</button>
        )
      ) : (
        <button className="btn-secondary" onClick={p.onRematch}><Icons.plus size={18} /> Restart</button>
      )}
    </div>
  )

  const engineLine = engineOn && (
    <div className="engine-line">
      <span className="pill sf">SF 19</span>
      {analysis ? (
        <>
          <strong>{formatEval(analysis)}</strong>
          <span className="muted small">depth {analysis.depth}</span>
          <span className="pv">{pvSan(game.shownFen, analysis.pv)}</span>
        </>
      ) : (
        <span className="muted small">Thinking…</span>
      )}
    </div>
  )

  const players = (
    <div className="players-tab">
      {(['white', 'black'] as Color[]).map((c) => (
        <div key={c} className="seat-card">
          <SeatAvatar seat={seats[c]} size={44} />
          <div className="seat-info">
            <span className="muted small">{c === 'white' ? 'White' : 'Black'}</span>
            <strong>{seatName(seats[c])}</strong>
            <span className="muted small">
              {seats[c].kind === 'phantom' ? `Their games, then Maia ${(seats[c] as Extract<Seat, { kind: 'phantom' }>).rating}` : seats[c].kind === 'stockfish' ? 'Engine' : 'Human'}
            </span>
          </div>
          <button className="btn-secondary" onClick={() => setSwap(c)}>Swap</button>
        </div>
      ))}
      <p className="muted small">Swap either side for any chess.com or Lichess player, Stockfish, or yourself, at any point. The game carries on from the current position.</p>
    </div>
  )

  const chatLog = game.chat.length > 0 && (
    <div className="chat-log" aria-label="Chat">
      {game.chat.slice(-6).map((l) => (
        <div key={l.id} className={`chat-line ${l.from}`}>
          {l.from !== 'system' && <strong>{seatName(seats[l.from])}: </strong>}
          {l.text}
        </div>
      ))}
    </div>
  )

  const tabs = (
    <div className="tabs" role="tablist">
      {([['moves', 'Moves', Icons.list], ['book', 'Their book', Icons.book], ['players', 'Players', Icons.user]] as const).map(([id, label, Icon]) => (
        <button key={id} role="tab" aria-selected={tab === id} className={tab === id ? 'on' : ''} onClick={() => setTab(id)}>
          <Icon size={16} /> {label}
        </button>
      ))}
    </div>
  )

  const tabBody =
    tab === 'moves' ? (
      <>
        {!mobile && <MoveTable game={game} />}
        <DecisionNote ply={lastPhantom} />
        {chatLog}
      </>
    ) : tab === 'book' ? (
      <BookPanel tree={bookTree} fen={game.shownFen} name={bookSeat ? seatName(bookSeat) : undefined} toMove={bookSeatColor === game.turn} onPick={choosing && seats[game.turn].kind === 'phantom' && bookSeatColor === game.turn ? game.forceMove : undefined} />
    ) : (
      players
    )

  return (
    <div className={`game-screen${mobile ? ' mobile' : ''}`}>
      <div className="board-area">
        {engineOn && <EvalBar analysis={analysis} orientation={orientation} />}
        <div className="board-column">
          {bar(top)}
          <div className="board-wrap">
            <Board
              fen={game.shownFen}
              orientation={orientation}
              movable={humanToMove || choosing ? game.turn : undefined}
              lastMove={lastPly ? [lastPly.uci.slice(0, 2), lastPly.uci.slice(2, 4)] : undefined}
              shapes={shapes}
              version={boardVersion}
              onMove={onBoardMove}
            />
            {promo && (
              <PromotionPicker
                color={game.turn}
                file={promo.to.charCodeAt(0) - 97}
                orientation={orientation}
                onPick={(piece) => {
                  if (!(choosing ? game.forceMove(promo.from + promo.to + piece) : game.userMove(promo.from, promo.to, piece))) setBoardVersion((v) => v + 1)
                  setPromo(null)
                }}
                onCancel={() => {
                  setPromo(null)
                  setBoardVersion((v) => v + 1)
                }}
              />
            )}
            {game.reviewing && <div className="review-badge">Reviewing</div>}
          </div>
          {bar(bottom)}
        </div>
      </div>

      {mobile ? (
        <div className="mobile-panel">
          <div className="strip-row">
            <MoveStrip game={game} />
          </div>
          {status}
          {engineLine}
          <div className="mobile-actions-inline">{actions}</div>
          {tabs}
          <div className="tab-body">{tabBody}</div>
          <div className="maia-row"><MaiaPill status={p.maiaStatus} onRetry={p.retryMaia} /></div>
          <nav className="bottom-bar" aria-label="Game controls">
            <button onClick={() => setDialog('settings')} aria-label="Settings"><Icons.cog size={22} /><span>Settings</span></button>
            <button onClick={() => setSwap(bottom)} aria-label="Swap players"><Icons.user size={22} /><span>Swap</span></button>
            <button onClick={p.onSwapSides} aria-label="Switch colours"><Icons.flip size={22} /><span>Colours</span></button>
            <button onClick={() => game.go(game.shown - 1)} aria-label="Previous move"><Icons.prev size={26} /><span>Back</span></button>
            <button onClick={() => game.go(game.shown + 1)} aria-label="Next move"><Icons.next size={26} /><span>Forward</span></button>
            <button onClick={p.onNewOpponent} aria-label="New opponent"><Icons.plus size={22} /><span>New</span></button>
          </nav>
        </div>
      ) : (
        <aside className="sidebar">
          <div className="sidebar-head">
            {tabs}
            <div className="sidebar-tools">
              <MaiaPill status={p.maiaStatus} onRetry={p.retryMaia} />
              <button className="icon-btn" onClick={() => setDialog('help')} aria-label="Keyboard shortcuts" title="Keyboard shortcuts (?)">?</button>
              <button className="icon-btn" onClick={() => setDialog('settings')} aria-label="Settings" title="Settings"><Icons.cog /></button>
            </div>
          </div>
          {engineLine}
          <div className="tab-body">{tabBody}</div>
          {status}
          {navButtons}
          {actions}
          <div className="sidebar-foot">
            <button className="link" onClick={copyPgn}>Copy PGN</button>
            <a className="link" href={lichessUrl} target="_blank" rel="noreferrer">Analyse on Lichess</a>
            <button className="link" onClick={() => setSwap(bottom)}>Swap players</button>
            <button className="link" onClick={p.onSwapSides} title="Swap colours (x)">Switch colours</button>
          </div>
        </aside>
      )}

      {swap && (
        <SwapDialog
          color={swap}
          seats={seats}
          options={p.options}
          maia={p.maiaStatus}
          startMaia={p.startMaia}
          onClose={() => {
            setSwap(null)
            setRematchSwap(false)
          }}
          onPick={(s) => {
            p.setSeat(swap, s)
            setSwap(null)
            if (rematchSwap) {
              setRematchSwap(false)
              p.onRematch()
            }
          }}
        />
      )}
      {overOpen && game.result && (
        <GameOverModal
          game={game}
          seats={seats}
          lichessUrl={lichessUrl}
          onClose={() => setOverOpen(false)}
          onRematch={p.onRematch}
          onSwitchSides={p.onSwitchSides}
          onNewOpponent={p.onNewOpponent}
          onCopyPgn={copyPgn}
          onTryOther={() => {
            setOverOpen(false)
            setRematchSwap(true)
            setSwap(game.humanColor!)
          }}
        />
      )}
      {dialog === 'settings' && (
        <SettingsDialog
          onClose={() => setDialog(null)}
          seats={seats}
          setPhantomRating={(c, r) => {
            const s = seats[c]
            if (s.kind === 'phantom') p.setSeat(c, { ...s, rating: r })
          }}
          userRating={p.userRating}
          setUserRating={p.setUserRating}
          settings={p.settings}
          setSettings={p.setSettings}
          speed={p.speed}
          setSpeed={p.setSpeed}
          sound={sound}
          setSound={(b) => {
            setSoundEnabled(b)
            setSound(b)
          }}
          showArrows={showArrows}
          setShowArrows={setShowArrows}
          onExport={p.onExport}
          onClearCache={p.onClearCache}
        />
      )}
      {dialog === 'help' && <ShortcutsDialog onClose={() => setDialog(null)} />}
    </div>
  )
}

/** The engine's line in SAN, first few moves. */
function pvSan(fen: string, pv: string[]): string {
  const c = new Chess(fen)
  const out: string[] = []
  for (const uci of pv.slice(0, 6)) {
    try {
      out.push(c.move({ from: uci.slice(0, 2), to: uci.slice(2, 4), promotion: uci[4] }).san)
    } catch {
      break
    }
  }
  return out.join(' ')
}
