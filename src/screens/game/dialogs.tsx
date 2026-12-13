import { useEffect, useRef, useState, type ReactNode } from 'react'
import { PlayerPhoto, SeatAvatar, StockfishAvatar, YouAvatar } from '../../components/avatars'
import { Icons, ProgressBar } from '../../components/ui'
import { LoadingPanel } from '../Loading'
import { NOTABLE, recentPlayers } from '../../data/notable'
import { useLoader } from '../../game/useLoader'
import type { Game } from '../../game/useGame'
import { seatName, type Seat, type Seats } from '../../game/seats'
import { sitesLabel, type LoadOptions, type PlayerData, type Site } from '../../tree/games'
import type { Color } from '../../tree/openingTree'
import type { BotSettings } from '../../bot/phantom'
import { clampRating, MAIA_MAX_RATING, MAIA_MIN_RATING } from '../../maia/encode'
import type { MaiaStatus } from '../../maia/maia'

export function Modal({ title, onClose, children, className = '' }: { title?: string; onClose: () => void; children: ReactNode; className?: string }) {
  const ref = useRef<HTMLDivElement>(null)
  useEffect(() => {
    const prev = document.activeElement as HTMLElement | null
    ref.current?.querySelector<HTMLElement>('input, button.btn-primary, button')?.focus()
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.stopPropagation()
        onClose()
      }
    }
    window.addEventListener('keydown', onKey, true)
    return () => {
      window.removeEventListener('keydown', onKey, true)
      prev?.focus?.()
    }
  }, [onClose])
  return (
    <div className="modal-backdrop" onMouseDown={(e) => e.target === e.currentTarget && onClose()}>
      <div className={`modal ${className}`} role="dialog" aria-modal="true" aria-label={title} ref={ref}>
        {title && (
          <div className="modal-head">
            <h2>{title}</h2>
            <button className="icon-btn" onClick={onClose} aria-label="Close"><Icons.x /></button>
          </div>
        )}
        {children}
      </div>
    </div>
  )
}

// ---------- swap a side ----------

export function SwapDialog({ color, seats, options, maia, onPick, onClose, startMaia }: {
  color: Color
  seats: Seats
  options: LoadOptions
  maia: MaiaStatus
  onPick: (seat: Seat) => void
  onClose: () => void
  startMaia: () => void
}) {
  const [site, setSite] = useState<Site>('chesscom')
  const [name, setName] = useState('')
  const [sfElo, setSfElo] = useState<number | null>(null)
  const loader = useLoader()
  const current = seats[color]
  const others = seats[color === 'white' ? 'black' : 'white']
  const recent = recentPlayers()

  const loadAndPick = async (s: Site, u: string) => {
    startMaia()
    const p = await loader.load(s, u, { ...options, timeClass: s === 'chesscom' && options.timeClass === 'classical' ? 'rapid' : options.timeClass })
    if (p) onPick(phantomSeat(p))
  }

  return (
    <Modal title={`Who plays ${color === 'white' ? 'White' : 'Black'}?`} onClose={() => { loader.cancel(); onClose() }} className="swap">
      {loader.state.status === 'loading' ? (
        <LoadingPanel state={loader.state} timeClass={options.timeClass} onCancel={loader.cancel} maia={maia} compact />
      ) : (
        <>
          <p className="muted small">
            Now: <strong>{seatName(current)}</strong>. The game carries on from this position with whoever you pick.
          </p>
          <div className="swap-options">
            <button className={`swap-opt${current.kind === 'human' ? ' on' : ''}`} onClick={() => onPick({ kind: 'human' })}
              disabled={others.kind === 'human' && current.kind !== 'human'} title={others.kind === 'human' ? 'You already play the other side' : undefined}>
              <YouAvatar size={40} />
              <span><strong>You</strong><span className="muted small">Take over this side</span></span>
            </button>
            <div className={`swap-opt${current.kind === 'stockfish' ? ' on' : ''}`}>
              <StockfishAvatar size={40} />
              <span>
                <strong>Stockfish 19</strong>
                <span className="muted small">The engine: shows how to punish them</span>
              </span>
              <select aria-label="Stockfish strength" value={sfElo ?? 'max'} onChange={(e) => setSfElo(e.target.value === 'max' ? null : Number(e.target.value))}>
                <option value="max">Full strength</option>
                {[2800, 2400, 2000, 1600, 1350].map((e) => <option key={e} value={e}>{e}</option>)}
              </select>
              <button className="btn-primary" onClick={() => onPick({ kind: 'stockfish', elo: sfElo })}>Pick</button>
            </div>
          </div>

          <form className="swap-search" onSubmit={(e) => { e.preventDefault(); if (name.trim()) loadAndPick(site, name) }}>
            <div className="seg small-seg">
              {(['chesscom', 'lichess'] as Site[]).map((s) => (
                <button type="button" key={s} className={site === s ? 'on' : ''} onClick={() => setSite(s)}>{sitesLabel[s]}</button>
              ))}
            </div>
            <label className="search-input">
              <Icons.search size={18} />
              <input value={name} onChange={(e) => setName(e.target.value)} placeholder="Any player's username" aria-label="Username"
                autoCapitalize="none" autoComplete="off" spellCheck={false} />
            </label>
            <button className="btn-primary" type="submit">Load</button>
          </form>
          {loader.state.status === 'error' && <p className="form-error" role="alert">{loader.state.message}</p>}

          <div className="swap-quick">
            {recent.length > 0 && <h3 className="section-title">Recent</h3>}
            <div className="quick-grid">
              {recent.map((r) => (
                <button key={`${r.site}:${r.username}`} className="quick" onClick={() => loadAndPick(r.site, r.username)}>
                  <PlayerPhoto src={r.avatar} seed={r.username} size={28} /> {r.displayName}
                </button>
              ))}
            </div>
            <h3 className="section-title">Grandmasters and streamers</h3>
            <div className="quick-grid">
              {NOTABLE.map((n) => (
                <button key={`${n.site}:${n.username}`} className="quick" onClick={() => loadAndPick(n.site, n.username)}>
                  <PlayerPhoto seed={n.username} size={28} /> {n.label}
                </button>
              ))}
            </div>
            <p className="muted small">Their games in the same time control are used; once they run out, Maia plays at their rating, up to {MAIA_MAX_RATING}.</p>
          </div>
        </>
      )}
    </Modal>
  )
}

export function phantomSeat(p: PlayerData): Seat {
  return { kind: 'phantom', player: p, rating: clampRating(p.rating ?? 1500) }
}

// ---------- game over ----------

export function GameOverModal({ game, seats, onRematch, onSwitchSides, onNewOpponent, onCopyPgn, lichessUrl, onClose, onTryOther }: {
  game: Game
  seats: Seats
  onRematch: () => void
  onSwitchSides: () => void
  onNewOpponent: () => void
  onCopyPgn: () => void
  lichessUrl: string
  onClose: () => void
  onTryOther: () => void
}) {
  const r = game.result!
  const human = game.humanColor
  const title = r.winner === null ? 'Draw' : human ? (r.winner === human ? 'You Won!' : `${seatName(seats[r.winner])} Won`) : `${r.winner === 'white' ? 'White' : 'Black'} Won`
  const mood = r.winner === null ? 'draw' : human && r.winner === human ? 'win' : human ? 'loss' : 'draw'
  const book = game.plies.filter((p) => p.decision?.source === 'tree').length
  const maia = game.plies.filter((p) => p.decision?.source === 'maia').length
  return (
    <Modal onClose={onClose} className={`game-over ${mood}`}>
      <div className="go-head">
        <button className="icon-btn go-close" onClick={onClose} aria-label="Close"><Icons.x /></button>
        <h2>{title}</h2>
        <div className="muted">{r.reason}</div>
      </div>
      <div className="go-players">
        <div className={`go-p${r.winner === 'white' ? ' winner' : ''}`}><SeatAvatar seat={seats.white} size={64} /><span>{seatName(seats.white)}</span></div>
        <span className="go-vs">{r.winner === 'white' ? '1-0' : r.winner === 'black' ? '0-1' : '½-½'}</span>
        <div className={`go-p${r.winner === 'black' ? ' winner' : ''}`}><SeatAvatar seat={seats.black} size={64} /><span>{seatName(seats.black)}</span></div>
      </div>
      {(book > 0 || maia > 0) && (
        <div className="go-stats small">
          <span><span className="src-dot tree" /> {book} book moves</span>
          <span><span className="src-dot maia" /> {maia} Maia moves</span>
          <span>{Math.ceil(game.plies.length / 2)} moves</span>
        </div>
      )}
      <div className="go-actions">
        <a className="btn-primary btn-xl" href={lichessUrl} target="_blank" rel="noreferrer">Analyse on Lichess</a>
        <div className="go-row">
          <button className="btn-secondary" onClick={onRematch}>Rematch</button>
          <button className="btn-secondary" onClick={onSwitchSides}>Switch sides</button>
        </div>
        <div className="go-row">
          <button className="btn-secondary" onClick={onCopyPgn}>Copy PGN</button>
          <button className="btn-secondary" onClick={onNewOpponent}>New opponent</button>
        </div>
        {human && (
          <button className="link" onClick={onTryOther}>See how a grandmaster or Stockfish would play your side from move 1</button>
        )}
      </div>
    </Modal>
  )
}

// ---------- settings ----------

export function SettingsDialog(p: {
  onClose: () => void
  seats: Seats
  setPhantomRating: (c: Color, r: number) => void
  userRating: number
  setUserRating: (r: number) => void
  settings: BotSettings
  setSettings: (s: BotSettings) => void
  speed: 'instant' | 'human'
  setSpeed: (s: 'instant' | 'human') => void
  sound: boolean
  setSound: (b: boolean) => void
  showArrows: boolean
  setShowArrows: (b: boolean) => void
  onExport: (kind: 'json' | 'pgn') => void
  onClearCache: () => void
}) {
  const varietyLabel = p.settings.variety === 0 ? 'always their main move' : p.settings.variety < 0.8 ? 'mostly their main move' : p.settings.variety <= 1.2 ? 'their real frequencies' : 'surprise me'
  return (
    <Modal title="Settings" onClose={p.onClose} className="settings">
      <section>
        <h3 className="section-title">Phantoms</h3>
        {(['white', 'black'] as Color[]).map((c) => {
          const s = p.seats[c]
          if (s.kind !== 'phantom') return null
          return (
            <label key={c} className="set-row">
              <span>Maia strength for {s.player.profile.displayName}<span className="muted small"> once out of book</span></span>
              <input type="number" min={MAIA_MIN_RATING} max={MAIA_MAX_RATING} step={50} value={s.rating}
                onChange={(e) => p.setPhantomRating(c, clampRating(Number(e.target.value) || 1500))} />
            </label>
          )
        })}
        <label className="set-row">
          <span>Your rating<span className="muted small"> (Maia adapts to its opponent)</span></span>
          <input type="number" min={MAIA_MIN_RATING} max={MAIA_MAX_RATING} step={50} value={p.userRating}
            onChange={(e) => p.setUserRating(clampRating(Number(e.target.value) || 1500))} />
        </label>
        <label className="set-row column">
          <span>Move variety: <strong>{varietyLabel}</strong></span>
          <input type="range" min={0} max={2} step={0.25} value={p.settings.variety}
            onChange={(e) => p.setSettings({ ...p.settings, variety: Number(e.target.value) })} aria-label="Move variety" />
          <span className="muted small">Each move is a weighted dice roll over what they played. Left: always their favourite. Middle: as often as they really play each move. Right: rarer moves come up more.</span>
        </label>
        <label className="set-row">
          <span>Trust their games once they've reached a position at least</span>
          <select value={p.settings.minGames} onChange={(e) => p.setSettings({ ...p.settings, minGames: Number(e.target.value) })}>
            {[1, 2, 3, 5, 10].map((n) => <option key={n} value={n}>{n} time{n > 1 ? 's' : ''}</option>)}
          </select>
        </label>
        <label className="set-row">
          <span>Their move speed</span>
          <div className="seg">
            <button className={p.speed === 'human' ? 'on' : ''} onClick={() => p.setSpeed('human')}>Human</button>
            <button className={p.speed === 'instant' ? 'on' : ''} onClick={() => p.setSpeed('instant')}>Instant</button>
          </div>
        </label>
      </section>
      <section>
        <h3 className="section-title">Board</h3>
        <label className="set-row check"><input type="checkbox" checked={p.sound} onChange={(e) => p.setSound(e.target.checked)} /> Sounds</label>
        <label className="set-row check"><input type="checkbox" checked={p.showArrows} onChange={(e) => p.setShowArrows(e.target.checked)} /> Arrows for their book moves</label>
      </section>
      <section>
        <h3 className="section-title">Games</h3>
        <div className="set-row">
          <span>Export the phantom's games</span>
          <span><button className="btn-secondary" onClick={() => p.onExport('pgn')}>PGN</button> <button className="btn-secondary" onClick={() => p.onExport('json')}>File</button></span>
        </div>
        <div className="set-row">
          <span>Downloaded games are kept in this browser</span>
          <button className="btn-secondary" onClick={p.onClearCache}>Clear</button>
        </div>
      </section>
    </Modal>
  )
}

// ---------- keyboard help ----------

export const SHORTCUTS: [string, string][] = [
  ['← →', 'Previous / next move'],
  ['↑ ↓ or Home End', 'First / last move'],
  ['f', 'Flip the board'],
  ['x', 'Switch colours (keeps the board as is)'],
  ['i', 'Toggle instant / human-time phantom'],
  ['e', 'Engine eval on or off'],
  ['b', 'Show their book'],
  ['t', 'Take back'],
  ['n', 'New game (rematch)'],
  ['space', 'Pause or resume; while paused, choose any move for a phantom'],
  ['s', 'Swap who plays the side at the bottom'],
  ['c', 'Copy PGN'],
  ['l', 'Analyse on Lichess'],
  ['m', 'Sound on or off'],
  ['?', 'This help'],
  ['Esc', 'Close a dialog'],
]

export function ShortcutsDialog({ onClose }: { onClose: () => void }) {
  return (
    <Modal title="Keyboard shortcuts" onClose={onClose} className="shortcuts">
      <table className="kbd-table">
        <tbody>
          {SHORTCUTS.map(([k, v]) => (
            <tr key={k}><td>{k.split(' ').map((x, i) => (x === 'or' ? <span key={i} className="muted"> or </span> : <kbd key={i}>{x}</kbd>))}</td><td>{v}</td></tr>
          ))}
        </tbody>
      </table>
    </Modal>
  )
}

export { ProgressBar }
