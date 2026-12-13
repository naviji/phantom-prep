import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { Chess } from 'chess.js'
import { chooseMove, type BotSettings, type Decision } from '../bot/phantom'
import type { Color } from '../tree/openingTree'
import type { TimeClass } from '../tree/games'
import type { Maia } from '../maia/maia'
import type { Stockfish } from '../engine/stockfish'
import { playSound } from '../lib/sound'
import { opposite, seatRating, type Seat, type Seats } from './seats'
import { thinkTimeMs } from './thinkTime'
import { endComment, greeting, moveComment, type ChatLine } from './chat'

export const START_FEN = new Chess().fen()

export type MoveSource =
  | Decision
  | { source: 'stockfish'; uci: string; cp?: number; mate?: number }
  /** Chosen by the user on behalf of a phantom or engine while the game was paused. */
  | { source: 'manual'; uci: string }

export interface Ply {
  san: string
  uci: string
  fen: string
  color: Color
  /** Who played it: 'human' or the seat kind at the time. */
  by: Seat['kind']
  /** Name of whoever played it. */
  name: string
  decision?: MoveSource
  /** Milliseconds the mover spent. */
  spentMs?: number
}

export interface GameResult {
  winner: Color | null
  /** e.g. "by checkmate", "by resignation", "on time". */
  reason: string
}

export interface ClockSetting {
  /** Seconds. */
  base: number
  increment: number
}

export function resultOf(chess: Chess): GameResult | null {
  if (chess.isCheckmate()) return { winner: chess.turn() === 'w' ? 'black' : 'white', reason: 'by checkmate' }
  if (chess.isStalemate()) return { winner: null, reason: 'by stalemate' }
  if (chess.isThreefoldRepetition()) return { winner: null, reason: 'by repetition' }
  if (chess.isInsufficientMaterial()) return { winner: null, reason: 'by insufficient material' }
  if (chess.isDraw()) return { winner: null, reason: 'by the 50-move rule' }
  return null
}

/** True if `color` has nothing but a king, so it cannot win on time. */
function bareKing(fen: string, color: Color): boolean {
  const pieces = fen.split(' ')[0].replace(/[^a-zA-Z]/g, '')
  const own = color === 'white' ? pieces.replace(/[a-z]/g, '') : pieces.replace(/[A-Z]/g, '')
  return own.length === 1
}

interface Options {
  seats: Seats
  maia: () => Maia
  stockfish: () => Stockfish
  settings: BotSettings
  userRating: number
  /** 'instant' moves as soon as a move is found; 'human' takes human-like time. */
  speed: 'instant' | 'human'
  clock: ClockSetting | null
  timeClass: TimeClass
  /** Changes when a new game starts. */
  gameKey: number
  /** Position the game starts from; the standard start when omitted. */
  startFen?: string
}

interface ClockState {
  white: number
  black: number
  /** When the side to move started thinking, or null while the clock is stopped. */
  since: number | null
}

export function useGame(o: Options) {
  const { seats, clock, gameKey } = o
  const [plies, setPlies] = useState<Ply[]>([])
  const [viewIndex, setViewIndex] = useState<number | null>(null)
  const [thinking, setThinking] = useState<Color | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [ended, setEnded] = useState<GameResult | null>(null)
  const [paused, setPaused] = useState(false)
  const pausedRef = useRef(false)
  useEffect(() => {
    pausedRef.current = paused
  }, [paused])
  const [chat, setChat] = useState<ChatLine[]>([])
  const [clocks, setClocksState] = useState<ClockState | null>(null)
  // the ref is the source of truth so a move can read and update it at once
  const clocksRef = useRef<ClockState | null>(null)
  const setClocks = useCallback((next: ClockState | null | ((cs: ClockState | null) => ClockState | null)) => {
    clocksRef.current = typeof next === 'function' ? next(clocksRef.current) : next
    setClocksState(clocksRef.current)
  }, [])
  const [now, setNow] = useState(() => Date.now())
  const live = useRef(o)
  useEffect(() => {
    live.current = o
  })
  const chatId = useRef(0)
  const say = useCallback((from: ChatLine['from'], text: string | null) => {
    if (text) setChat((c) => [...c.slice(-60), { id: chatId.current++, from, text }])
  }, [])

  const chess = useMemo(() => {
    const c = new Chess(o.startFen ?? START_FEN)
    for (const p of plies) c.move(p.san)
    return c
  }, [plies, o.startFen])
  const fen = chess.fen()
  const turn: Color = chess.turn() === 'w' ? 'white' : 'black'
  const result = ended ?? resultOf(chess)
  const hasHuman = seats.white.kind === 'human' || seats.black.kind === 'human'

  // ---- new game ----
  useEffect(() => {
    setPlies([])
    setViewIndex(null)
    setThinking(null)
    setError(null)
    setEnded(null)
    setPaused(false)
    setChat([])
    setClocks(clock ? { white: clock.base * 1000, black: clock.base * 1000, since: null } : null)
    const s = live.current.seats
    for (const c of ['white', 'black'] as Color[]) {
      // a little stagger so greetings read like chat
      const text = greeting(s[c], c)
      if (text) setTimeout(() => say(c, text), c === 'white' ? 200 : 700)
    }
    playSound('start')
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [gameKey])

  // announce seat changes mid-game
  const seatIds = useRef<Record<Color, Seat>>(seats)
  useEffect(() => {
    for (const c of ['white', 'black'] as Color[]) {
      if (seatIds.current[c] !== seats[c] && plies.length) {
        const s = seats[c]
        const who = s.kind === 'human' ? 'You' : s.kind === 'stockfish' ? 'Stockfish' : `${s.player.profile.displayName}'s phantom`
        say('system', `${who} now ${s.kind === 'human' ? 'play' : 'plays'} ${c === 'white' ? 'White' : 'Black'}.`)
      }
    }
    seatIds.current = seats
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [seats.white, seats.black])

  // ---- clocks ----
  const remaining = (c: Color, cs = clocks, at = now): number => {
    if (!cs) return Infinity
    return cs[c] - (cs.since !== null && c === turn ? at - cs.since : 0)
  }
  const running = !!clocks && clocks.since !== null && !result && !paused
  useEffect(() => {
    if (!running) return
    const t = setInterval(() => setNow(Date.now()), 100)
    return () => clearInterval(t)
  }, [running])
  // flag fall
  useEffect(() => {
    if (!running || !clocks) return
    if (remaining(turn) <= 0) {
      setClocks((cs) => (cs ? { ...cs, [turn]: 0, since: null } : cs))
      const other = opposite(turn)
      setEnded(bareKing(fen, other) ? { winner: null, reason: 'timeout vs insufficient material' } : { winner: other, reason: 'on time' })
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [now])
  // stop the clock while paused or after the game
  useEffect(() => {
    if ((paused || result) && clocks?.since != null) {
      const t = Date.now()
      setClocks((cs) => (cs && cs.since !== null ? { ...cs, [turn]: cs[turn] - (t - cs.since), since: null } : cs))
    } else if (!paused && !result && clocks && clocks.since === null && plies.length >= 2) {
      setClocks((cs) => (cs ? { ...cs, since: Date.now() } : cs))
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [paused, !!result])

  const push = useCallback(
    (ply: Omit<Ply, 'spentMs'>, captured: boolean, flags: { check: boolean; castle: boolean; promo: boolean }) => {
      const t = Date.now()
      let spentMs: number | undefined
      const cs = clocksRef.current
      if (cs) {
        const mover = ply.color
        const spent = cs.since !== null ? t - cs.since : 0
        spentMs = cs.since !== null ? spent : undefined
        const inc = (live.current.clock?.increment ?? 0) * 1000
        // the clocks start once both sides have moved, as on Lichess
        const started = cs.since !== null || mover === 'black'
        setClocks({ ...cs, [mover]: cs[mover] - spent + (cs.since !== null ? inc : 0), since: started && !pausedRef.current ? t : null })
      }
      setNow(t)
      setPlies((ps) => [...ps, { ...ply, spentMs }])
      setViewIndex(null)
      playSound(flags.check ? 'check' : flags.promo ? 'promote' : flags.castle ? 'castle' : captured ? 'capture' : ply.by === 'human' ? 'move' : 'move-opponent')
    },
    [setClocks],
  )

  // ---- engine and phantom moves ----
  const seat = seats[turn]
  useEffect(() => {
    if (result || paused || seat.kind === 'human') return
    let cancelled = false
    const mover = turn
    setThinking(mover)
    setError(null)
    const started = performance.now()
    const { settings, userRating, timeClass } = live.current
    const other = live.current.seats[opposite(mover)]
    const left = remaining(mover)
    const clockInfo = Number.isFinite(left) ? { remainingMs: left, incrementMs: (live.current.clock?.increment ?? 0) * 1000 } : undefined

    const decide = async (): Promise<{ uci: string; decision: MoveSource; waitMs: number }> => {
      if (seat.kind === 'stockfish') {
        const budget = clockInfo ? Math.min(1500, clockInfo.remainingMs / 30 + clockInfo.incrementMs / 2) : 1000
        const a = await live.current.stockfish().bestMove(fen, budget, seat.elo)
        if (!a.best) throw new Error('Stockfish found no move')
        return { uci: a.best, decision: { source: 'stockfish', uci: a.best, cp: a.cp, mate: a.mate }, waitMs: 0 }
      }
      if (seat.kind !== 'phantom') throw new Error('unreachable')
      const oppRating = seatRating(other, userRating)
      const d = await chooseMove(
        seat.player[mover],
        fen,
        (f) => live.current.maia().evaluate(f, seat.rating, oppRating).then((r) => r.policy),
        settings,
      )
      const humanMs = thinkTimeMs({ decision: d, timeClass, ply: plies.length, clock: clockInfo })
      return { uci: d.uci, decision: d, waitMs: humanMs }
    }

    decide()
      .then(async ({ uci, decision, waitMs }) => {
        // the speed setting is read live, so switching it mid-think takes effect at once
        while (!cancelled && seat.kind === 'phantom') {
          const target = live.current.speed === 'instant' ? 120 : waitMs
          const wait = target - (performance.now() - started)
          if (wait <= 0) break
          await new Promise((r) => setTimeout(r, Math.min(wait, 100)))
        }
        if (cancelled) return
        const c = new Chess(fen)
        const m = c.move({ from: uci.slice(0, 2), to: uci.slice(2, 4), promotion: uci[4] })
        const name = seat.kind === 'stockfish' ? 'Stockfish' : seat.player.profile.displayName
        push(
          { san: m.san, uci, fen: c.fen(), color: mover, by: seat.kind, name, decision },
          !!m.captured,
          { check: c.inCheck(), castle: m.isKingsideCastle() || m.isQueensideCastle(), promo: !!m.promotion },
        )
        if (decision.source === 'tree' || decision.source === 'maia') {
          const previous = [...plies].reverse().find((p) => p.color === mover && p.decision)?.decision
          say(mover, moveComment(decision, m.san, previous?.source === 'tree' || previous?.source === 'maia' ? previous : undefined))
        }
      })
      .catch((err) => {
        if (!cancelled) setError(err instanceof Error ? err.message : String(err))
      })
      .finally(() => {
        if (!cancelled) setThinking(null)
      })
    return () => {
      cancelled = true
      setThinking(null)
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [fen, seat, !!result, paused, gameKey])

  // a word from the phantoms at the end
  useEffect(() => {
    if (!result) return
    // a win or loss from the human's side; a draw, or a game between bots, sounds neutral
    const human = (['white', 'black'] as Color[]).find((c) => live.current.seats[c].kind === 'human')
    playSound(!human || result.winner === null ? 'draw' : result.winner === human ? 'victory' : 'defeat')
    for (const c of ['white', 'black'] as Color[]) {
      if (live.current.seats[c].kind === 'phantom') say(c, endComment(result.winner === null ? null : result.winner === c))
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [!!result])

  /** Plays the human's move. Returns false if it is illegal. */
  const userMove = useCallback(
    (from: string, to: string, promotion?: string): boolean => {
      if (result || paused || live.current.seats[turn].kind !== 'human') return false
      const c = new Chess(fen)
      try {
        const m = c.move({ from, to, promotion })
        push(
          { san: m.san, uci: from + to + (m.promotion ?? ''), fen: c.fen(), color: turn, by: 'human', name: 'You' },
          !!m.captured,
          { check: c.inCheck(), castle: m.isKingsideCastle() || m.isQueensideCastle(), promo: !!m.promotion },
        )
        return true
      } catch {
        playSound('illegal')
        return false
      }
    },
    [fen, push, result, turn, paused],
  )

  /** While paused, plays `uci` for whoever is on the move, whatever the seat: the user decides any side's move. */
  const forceMove = useCallback(
    (uci: string): boolean => {
      const s = live.current.seats[turn]
      if (result || !pausedRef.current) return false
      const c = new Chess(fen)
      try {
        const m = c.move({ from: uci.slice(0, 2), to: uci.slice(2, 4), promotion: uci[4] })
        push(
          { san: m.san, uci: uci.slice(0, 4) + (m.promotion ?? ''), fen: c.fen(), color: turn, by: s.kind, name: s.kind === 'human' ? 'You' : s.kind === 'stockfish' ? 'Stockfish' : s.player.profile.displayName, decision: s.kind === 'human' ? undefined : { source: 'manual', uci } },
          !!m.captured,
          { check: c.inCheck(), castle: m.isKingsideCastle() || m.isQueensideCastle(), promo: !!m.promotion },
        )
        return true
      } catch {
        playSound('illegal')
        return false
      }
    },
    [fen, push, result, turn],
  )

  const takeBack = useCallback(() => {
    setEnded(null)
    setViewIndex(null)
    setPlies((ps) => {
      // back to the last position where a human was to move
      let n = ps.length - 1
      while (n >= 0 && live.current.seats[ps[n].color].kind !== 'human') n--
      return n >= 0 ? ps.slice(0, n) : ps
    })
    setClocks((cs) => (cs && cs.since !== null ? { ...cs, since: Date.now() } : cs))
  }, [])

  const shown = viewIndex === null ? plies.length - 1 : viewIndex
  const go = useCallback(
    (index: number) => {
      const i = Math.max(-1, Math.min(plies.length - 1, index))
      setViewIndex(i === plies.length - 1 ? null : i)
    },
    [plies.length],
  )

  const humanColor: Color | null = seats.white.kind === 'human' ? 'white' : seats.black.kind === 'human' ? 'black' : null

  return {
    plies,
    fen,
    turn,
    result,
    thinking,
    error,
    chat,
    paused,
    setPaused,
    hasHuman,
    humanColor,
    clockMs: (c: Color) => remaining(c),
    clockRunning: (c: Color) => running && turn === c,
    clocksOn: !!clocks,
    shown,
    reviewing: viewIndex !== null,
    shownFen: shown >= 0 ? plies[shown].fen : (o.startFen ?? START_FEN),
    go,
    userMove,
    forceMove,
    takeBack,
    resign: () => humanColor && setEnded({ winner: opposite(humanColor), reason: 'by resignation' }),
    canTakeBack: plies.some((p) => p.by === 'human') && !(result && result.reason === 'on time'),
  }
}

export type Game = ReturnType<typeof useGame>
