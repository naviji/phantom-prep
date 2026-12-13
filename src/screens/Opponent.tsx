import { useState } from 'react'
import { parseFen, withTurn } from '../game/fen'
import { Flag, SeatAvatar } from '../components/avatars'
import { Icons } from '../components/ui'
import type { ClockSetting } from '../game/useGame'
import { SITE_TIME_CLASSES, TIME_CLASS_LABEL, sitesLabel, type PlayerData } from '../tree/games'
import type { Color } from '../tree/openingTree'

export const CLOCK_PRESETS: (ClockSetting | null)[] = [
  null,
  { base: 60, increment: 0 },
  { base: 180, increment: 0 },
  { base: 180, increment: 2 },
  { base: 300, increment: 0 },
  { base: 600, increment: 0 },
  { base: 900, increment: 10 },
  { base: 1800, increment: 0 },
]
export const clockLabel = (c: ClockSetting | null) => (c ? `${c.base / 60} | ${c.increment}` : 'No clock')

const START = 'rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1'
const AFTER_E4 = 'rnbqkbnr/pppppppp/8/8/4P3/8/PPPP1PPP/RNBQKBNR b KQkq - 0 1'
const AFTER_D4 = 'rnbqkbnr/pppppppp/8/8/3P4/8/PPP1PPPP/RNBQKBNR b KQkq - 0 1'

/** "1.e4 (83%)" lines describing what to expect. */
function expectations(p: PlayerData): string[] {
  const out: string[] = []
  const pct = (n: number, d: number) => `${Math.round((n / d) * 100)}%`
  const w = p.white.movesAt(START)
  if (w.length) out.push(`As White: ${w.slice(0, 2).map((m) => `1.${m.san} ${pct(m.stats.count, p.white.games)}`).join(', ')}`)
  for (const [fen, first] of [[AFTER_E4, 'e4'], [AFTER_D4, 'd4']] as const) {
    const b = p.black.movesAt(fen)
    const n = b.reduce((s, m) => s + m.stats.count, 0)
    if (n >= 2) out.push(`Against 1.${first}: ${b.slice(0, 2).map((m) => `1…${m.san} ${pct(m.stats.count, n)}`).join(', ')}`)
  }
  return out
}

interface Props {
  player: PlayerData
  phantomRating: number
  userColor: Color | 'random'
  setUserColor: (c: Color | 'random') => void
  clock: ClockSetting | null
  setClock: (c: ClockSetting | null) => void
  speed: 'instant' | 'human'
  setSpeed: (s: 'instant' | 'human') => void
  /** Starts the game, from `fen` when given or the standard position. */
  onPlay: (fen?: string) => void
  onBack: () => void
  onExport: (kind: 'json' | 'pgn') => void
}

export function Opponent(p: Props) {
  const { player } = p
  const [fenText, setFenText] = useState('')
  const [fenTurn, setFenTurn] = useState<Color | null>(null)
  const parsed = fenText.trim() ? parseFen(fenText) : null
  const fenError = parsed && 'error' in parsed ? parsed.error : null
  const fenOk = parsed && !('error' in parsed) ? parsed : null
  const turn = fenTurn ?? fenOk?.turn ?? 'white'
  const play = () => p.onPlay(fenOk ? withTurn(fenOk.fen, turn) : undefined)
  const prof = player.profile
  const tc = player.options.timeClass
  const stats = prof.stats[tc]
  const joined = prof.joined ? new Date(prof.joined * 1000).getFullYear() : undefined
  const seat = { kind: 'phantom' as const, player, rating: p.phantomRating }
  const fromLabel = player.from === 'file' ? 'from your file' : player.from === 'cache' ? 'saved in this browser' : `from ${sitesLabel[player.ref.site]}`

  return (
    <div className="opponent">
      <button className="link back" onClick={p.onBack}><Icons.back size={16} /> Choose someone else</button>
      <div className="opponent-card">
        <div className="opponent-head">
          <SeatAvatar seat={seat} size={96} />
          <div className="opponent-id">
            <div className="opponent-name">
              {prof.title && <span className="title-badge">{prof.title}</span>}
              <h1>{prof.displayName}</h1>
              <Flag code={prof.country} />
            </div>
            {prof.name && <div className="muted">{prof.name}</div>}
            <div className="muted small">
              {sitesLabel[player.ref.site]}
              {joined && ` · joined ${joined}`}
              {prof.followers ? ` · ${prof.followers.toLocaleString()} followers` : ''}
              {prof.streamer && ' · streamer'}
            </div>
          </div>
        </div>

        <div className="bubble">
          {player.games.length.toLocaleString()} {TIME_CLASS_LABEL[tc].toLowerCase()} games loaded, {fromLabel}:{' '}
          {player.white.games} as White, {player.black.games} as Black. I'll play exactly what they played; when they
          run out of moves, Maia takes over at {p.phantomRating}.
        </div>

        <div className="rating-tiles">
          {SITE_TIME_CLASSES[player.ref.site].filter((t) => prof.stats[t]?.rating).map((t) => (
            <div key={t} className={`rating-tile${t === tc ? ' on' : ''}`}>
              <span className="muted small">{TIME_CLASS_LABEL[t]}</span>
              <strong>{prof.stats[t]!.rating}</strong>
            </div>
          ))}
          {!Object.keys(prof.stats).length && player.rating && (
            <div className="rating-tile on"><span className="muted small">{TIME_CLASS_LABEL[tc]}</span><strong>{player.rating}</strong></div>
          )}
        </div>
        {stats?.win !== undefined && (
          <div className="record small">
            <span className="w">{stats.win} W</span> <span className="d">{stats.draw} D</span> <span className="l">{stats.loss} L</span>
            {stats.best && <span className="muted"> · best {stats.best}</span>}
          </div>
        )}

        {expectations(player).length > 0 && (
          <ul className="expect">
            {expectations(player).map((l) => <li key={l}>{l}</li>)}
          </ul>
        )}

        <div className="setup">
          <div className="setup-row">
            <span className="setup-label">I play</span>
            <div className="color-pick" role="radiogroup" aria-label="Your colour">
              {(['white', 'random', 'black'] as const).map((c) => (
                <button key={c} role="radio" aria-checked={p.userColor === c} aria-label={c}
                  className={`color-btn ${c}${p.userColor === c ? ' on' : ''}`} onClick={() => p.setUserColor(c)}>
                  <span className="king">{c === 'white' ? '♔' : c === 'black' ? '♚' : '?'}</span>
                </button>
              ))}
            </div>
          </div>
          <div className="setup-row">
            <span className="setup-label">Clock</span>
            <div className="chips-wrap">
              {CLOCK_PRESETS.map((c) => (
                <button key={clockLabel(c)} className={`chip${clockLabel(c) === clockLabel(p.clock) ? ' on' : ''}`} onClick={() => p.setClock(c)}>
                  {clockLabel(c)}
                </button>
              ))}
            </div>
          </div>
          <div className="setup-row">
            <span className="setup-label">Their moves</span>
            <div className="seg">
              <button className={p.speed === 'human' ? 'on' : ''} onClick={() => p.setSpeed('human')}>Take human time</button>
              <button className={p.speed === 'instant' ? 'on' : ''} onClick={() => p.setSpeed('instant')}>Instant</button>
            </div>
          </div>
          <div className="setup-row">
            <span className="setup-label">Start from</span>
            <input
              className="fen-input"
              style={{ flex: 1, minWidth: 220 }}
              placeholder="Paste a FEN (optional, default: starting position)"
              aria-label="FEN"
              spellCheck={false}
              value={fenText}
              onChange={(e) => {
                setFenText(e.target.value)
                setFenTurn(null)
              }}
            />
          </div>
          {fenText.trim() && (
            <div className="setup-row">
              <span className="setup-label">To move</span>
              <div className="seg" role="radiogroup" aria-label="Side to move">
                {(['white', 'black'] as const).map((c) => (
                  <button key={c} role="radio" aria-checked={fenOk ? turn === c : false} className={fenOk && turn === c ? 'on' : ''} disabled={!fenOk} onClick={() => setFenTurn(c)}>
                    {c === 'white' ? 'White' : 'Black'}
                  </button>
                ))}
              </div>
              {fenError && <span className="small" style={{ color: 'var(--red, #e5534b)' }} role="alert">{fenError}</span>}
            </div>
          )}
        </div>

        <button className="btn-primary btn-xl" onClick={play} disabled={!!fenError} autoFocus>Play</button>
        <div className="export-links small">
          Save these games: <button className="link" onClick={() => p.onExport('pgn')}>PGN</button> ·{' '}
          <button className="link" onClick={() => p.onExport('json')}>Phantom Prep file</button>
        </div>
      </div>
    </div>
  )
}
