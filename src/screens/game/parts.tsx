import { useEffect, useRef } from 'react'
import { Flag, SeatAvatar } from '../../components/avatars'
import { Captured, Icons } from '../../components/ui'
import type { Game, Ply } from '../../game/useGame'
import type { ChatLine } from '../../game/chat'
import { seatName, type Seat } from '../../game/seats'
import { material } from '../../lib/material'
import type { Color, OpeningTree } from '../../tree/openingTree'
import { formatEval, whiteWinChance, type Analysis } from '../../engine/stockfish'

// ---------- clock ----------

export function formatClock(ms: number): string {
  if (!Number.isFinite(ms)) return ''
  const t = Math.max(0, ms)
  const m = Math.floor(t / 60000)
  const s = Math.floor((t % 60000) / 1000)
  if (t < 10000) return `${s}.${Math.floor((t % 1000) / 100)}`
  if (m >= 60) return `${Math.floor(m / 60)}:${String(m % 60).padStart(2, '0')}:${String(s).padStart(2, '0')}`
  return `${m}:${String(s).padStart(2, '0')}`
}

function Clock({ ms, running, color }: { ms: number; running: boolean; color: Color }) {
  const low = ms < 20000
  return (
    <div className={`clock clock-${color}${running ? ' running' : ''}${low && running ? ' low' : ''}`} aria-label={`${color} clock`}>
      {running && <span className="clock-tick" aria-hidden="true" />}
      {formatClock(ms)}
    </div>
  )
}

// ---------- player bar ----------

export function PlayerBar({ seat, color, game, fen, chatLine, onCloseChat, thinking, maiaRatingShown }: {
  seat: Seat
  color: Color
  game: Game
  fen: string
  chatLine?: ChatLine
  onCloseChat?: () => void
  thinking: boolean
  maiaRatingShown?: number
}) {
  const m = material(fen)
  const mine = color === 'white' ? m.capturedByWhite : m.capturedByBlack
  const adv = color === 'white' ? m.diff : -m.diff
  const prof = seat.kind === 'phantom' ? seat.player.profile : undefined
  const rating = seat.kind === 'phantom' ? seat.player.rating : seat.kind === 'stockfish' ? (seat.elo ?? 3500) : undefined
  return (
    <div className={`player-bar${thinking ? ' is-thinking' : ''}`}>
      <SeatAvatar seat={seat} size={40} />
      <div className="pb-info">
        <div className="pb-name">
          {prof?.title && <span className="title-badge">{prof.title}</span>}
          <span className="pb-username">{seatName(seat)}</span>
          {rating !== undefined && <span className="pb-rating">({rating})</span>}
          <Flag code={prof?.country} />
          {thinking && (
            <span className="thinking-dots" aria-label="thinking"><i /><i /><i /></span>
          )}
        </div>
        <div className="pb-sub">
          <Captured pieces={mine} color={color === 'white' ? 'black' : 'white'} advantage={adv} />
          {seat.kind === 'phantom' && maiaRatingShown !== undefined && <span className="pb-maia muted">Maia {maiaRatingShown}</span>}
        </div>
      </div>
      {game.clocksOn && <Clock ms={game.clockMs(color)} running={game.clockRunning(color)} color={color} />}
      {chatLine && (
        <div key={chatLine.id} className="chat-bubble" role="status">
          <span className="chat-text">{chatLine.text}</span>
          {onCloseChat && (
            <button type="button" className="chat-close" onClick={onCloseChat} aria-label="Close message" title="Close">×</button>
          )}
        </div>
      )}
    </div>
  )
}

// ---------- move list ----------

function sourceClass(p: Ply) {
  if (p.by === 'human') return 'you'
  if (p.decision?.source === 'tree') return 'tree'
  if (p.decision?.source === 'maia') return 'maia'
  if (p.decision?.source === 'manual') return 'you'
  return 'sf'
}
function sourceTitle(p: Ply) {
  if (p.by === 'human') return 'Your move'
  if (p.decision?.source === 'tree') return `${p.name}: from their games`
  if (p.decision?.source === 'maia') return `${p.name}: Maia (out of their book)`
  if (p.decision?.source === 'manual') return `${p.name}: move chosen by you`
  return 'Stockfish'
}

export function MoveTable({ game }: { game: Game }) {
  const rows: Ply[][] = []
  for (let i = 0; i < game.plies.length; i += 2) rows.push(game.plies.slice(i, i + 2))
  const end = useRef<HTMLDivElement>(null)
  useEffect(() => {
    if (!game.reviewing) end.current?.scrollIntoView({ block: 'nearest' })
  }, [game.plies.length, game.reviewing])
  if (!game.plies.length) return <p className="muted empty-moves">Make your first move, or wait for theirs.</p>
  return (
    <div className="move-table" role="list">
      {rows.map((r, i) => (
        <div key={i} className="move-row" role="listitem">
          <span className="move-no">{i + 1}.</span>
          {r.map((p, j) => {
            const idx = i * 2 + j
            return (
              <button key={j} className={`move ${sourceClass(p)}${idx === game.shown ? ' current' : ''}`} title={sourceTitle(p)} onClick={() => game.go(idx)}>
                <span className="src-dot" aria-hidden="true" />
                {p.san}
              </button>
            )
          })}
        </div>
      ))}
      <div ref={end} />
    </div>
  )
}

export function MoveStrip({ game }: { game: Game }) {
  const ref = useRef<HTMLDivElement>(null)
  useEffect(() => {
    const el = ref.current?.querySelector('.current') as HTMLElement | null
    el?.scrollIntoView({ inline: 'center', block: 'nearest', behavior: 'smooth' })
  }, [game.shown])
  return (
    <div className="move-strip" ref={ref}>
      {game.plies.length === 0 && <span className="muted small">No moves yet</span>}
      {game.plies.map((p, i) => (
        <button key={i} className={`strip-move ${sourceClass(p)}${i === game.shown ? ' current' : ''}`} onClick={() => game.go(i)}>
          {i % 2 === 0 && <span className="move-no">{i / 2 + 1}.</span>}
          {p.san}
        </button>
      ))}
    </div>
  )
}

// ---------- why the phantom played that ----------

const pct = (p: number) => `${Math.round(p * 100)}%`

export function DecisionNote({ ply }: { ply?: Ply }) {
  if (!ply?.decision) return null
  const d = ply.decision
  if (d.source === 'stockfish') {
    return (
      <div className="note sf">
        <span className="pill sf">Stockfish</span> played <strong>{ply.san}</strong>
        {d.cp !== undefined || d.mate !== undefined ? <> ({formatEval(d)})</> : null}.
      </div>
    )
  }
  if (d.source === 'manual') {
    return (
      <div className="note">
        You chose <strong>{ply.san}</strong> for {ply.name}.
      </div>
    )
  }
  if (d.source === 'tree') {
    const c = d.candidates.find((x) => x.uci === d.uci)
    return (
      <div className="note tree">
        <span className="pill tree"><Icons.book size={12} /> Book</span> {ply.name} played <strong>{ply.san}</strong>
        {c?.stats && <> in {c.stats.count} of {d.games} games here ({pct(c.stats.count / d.games)})</>}.
      </div>
    )
  }
  return (
    <div className="note maia">
      <span className="pill maia"><Icons.brain size={12} /> Maia</span> <strong>{ply.san}</strong>
      {' '}({pct(d.candidates.find((c) => c.uci === d.uci)?.p ?? 0)}).{' '}
      {d.reason === 'unseen' ? `${ply.name} never reached this position.` : `${ply.name} was here only ${d.games === 1 ? 'once' : `${d.games} times`}.`}
    </div>
  )
}

// ---------- their book here ----------

export function BookPanel({ tree, fen, name, toMove, onPick }: { tree?: OpeningTree; fen: string; name?: string; toMove: boolean; onPick?: (uci: string) => void }) {
  if (!tree || !name) return <p className="muted pad">Book stats appear when a phantom is playing.</p>
  const moves = tree.movesAt(fen)
  const total = moves.reduce((s, m) => s + m.stats.count, 0)
  const playerWhite = tree.playerColor === 'white'
  return (
    <div className="book">
      <div className="book-head">
        <strong>{name}'s games</strong>{' '}
        <span className="muted small">{toMove ? 'their choices here' : 'what their opponents played here'}</span>
      </div>
      {moves.length ? (
        <div className="explorer">
          {moves.map((m) => {
            const { wins, draws, losses, count } = m.stats
            const w = playerWhite ? wins : losses
            const b = playerWhite ? losses : wins
            return (
              <div key={m.san} className={`ex-row${onPick ? ' pickable' : ''}`} onClick={onPick && (() => onPick(m.uci))} title={onPick ? `Play ${m.san} for ${name}` : undefined}>
                <span className="ex-move">{m.san}</span>
                <span className="ex-games">{count}</span>
                <span className="ex-pct">{pct(count / total)}</span>
                <span className="ex-bar" title={`White ${w} · Draw ${draws} · Black ${b}`}>
                  <span className="exw" style={{ flexGrow: w }}>{w / count >= 0.2 ? pct(w / count) : ''}</span>
                  <span className="exd" style={{ flexGrow: draws }}>{draws / count >= 0.2 ? pct(draws / count) : ''}</span>
                  <span className="exb" style={{ flexGrow: b }}>{b / count >= 0.2 ? pct(b / count) : ''}</span>
                </span>
              </div>
            )
          })}
        </div>
      ) : (
        <p className="muted small pad">{name} never reached this position{toMove ? ', so Maia decides here.' : '.'}</p>
      )}
    </div>
  )
}

// ---------- engine ----------

export function EvalBar({ analysis, orientation }: { analysis: Analysis | null; orientation: Color }) {
  const w = analysis ? whiteWinChance(analysis) : 0.5
  const whitePct = Math.round(w * 1000) / 10
  return (
    <div className={`eval-bar ${orientation}`} aria-label={analysis ? `Evaluation ${formatEval(analysis)}` : 'Evaluation'}>
      <div className="eval-white" style={{ height: `${whitePct}%` }} />
      <span className={`eval-text ${w >= 0.5 ? 'on-white' : 'on-black'}`}>{analysis ? formatEval(analysis).replace('+', '') : ''}</span>
    </div>
  )
}

// ---------- promotion ----------

export function PromotionPicker({ color, file, orientation, onPick, onCancel }: {
  color: Color
  file: number
  orientation: Color
  onPick: (piece: 'q' | 'r' | 'b' | 'n') => void
  onCancel: () => void
}) {
  const col = orientation === 'white' ? file : 7 - file
  const top = color === orientation
  return (
    <div className="promo-overlay" onClick={onCancel}>
      <div className={`promo-col cg-wrap${top ? ' top' : ' bottom'}`} style={{ left: `${col * 12.5}%` }} onClick={(e) => e.stopPropagation()}>
        {(['q', 'n', 'r', 'b'] as const).map((p) => (
          <button key={p} className="promo-piece" onClick={() => onPick(p)} aria-label={`Promote to ${p}`}>
            <piece className={`${color} ${{ q: 'queen', n: 'knight', r: 'rook', b: 'bishop' }[p]}`} />
          </button>
        ))}
      </div>
    </div>
  )
}
