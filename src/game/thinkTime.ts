/**
 * How long a phantom "thinks" before moving, so a game feels like one against
 * a person: quick in their book, slower when Maia is unsure, faster in time
 * trouble. Times are drawn from a log-normal around a median per time control.
 */
import type { Decision } from '../bot/phantom'
import type { TimeClass } from '../tree/games'

const MEDIAN_MS: Record<TimeClass, number> = { bullet: 900, blitz: 2200, rapid: 4500, classical: 7000, daily: 4000 }
/** Without a clock nobody wants to wait long. */
const MAX_UNTIMED_MS = 9000

export interface ThinkInput {
  decision: Decision
  timeClass: TimeClass
  /** Plies played so far. */
  ply: number
  /** The mover's remaining time and increment, when clocks are on. */
  clock?: { remainingMs: number; incrementMs: number }
  /** A standard normal sample, for the log-normal spread. */
  gauss?: number
}

export function gaussian(): number {
  const u = 1 - Math.random()
  const v = Math.random()
  return Math.sqrt(-2 * Math.log(u)) * Math.cos(2 * Math.PI * v)
}

export function thinkTimeMs({ decision, timeClass, ply, clock, gauss = gaussian() }: ThinkInput): number {
  let median = MEDIAN_MS[timeClass]
  if (decision.source === 'tree') {
    // known territory: fast, and fastest for their main line in the first moves
    const share = decision.candidates.find((c) => c.uci === decision.uci)?.p ?? 0.5
    median *= (ply < 8 ? 0.25 : 0.4) * (1.3 - share * 0.6)
  } else {
    // an obvious move (one Maia is sure of) comes quickly; a hard one takes longer
    median *= 1.8 - decision.topP * 1.2
  }
  if (clock) {
    // spend about a 25th of what is left, plus most of the increment
    median = Math.min(median, clock.remainingMs / 25 + clock.incrementMs * 0.7)
  }
  let t = median * Math.exp(0.45 * gauss)
  if (clock) t = Math.min(t, clock.remainingMs * 0.2)
  else t = Math.min(t, MAX_UNTIMED_MS)
  return Math.max(250, t)
}
