/** What a phantom says during a game: greetings, notes on its book, and a word at the end. */
import type { Decision } from '../bot/phantom'
import type { Color } from '../tree/openingTree'
import { TIME_CLASS_LABEL } from '../tree/games'
import type { Seat } from './seats'

export interface ChatLine {
  id: number
  from: Color | 'system'
  text: string
}

const pick = <T,>(xs: T[], r = Math.random()) => xs[Math.floor(r * xs.length) % xs.length]
const pct = (p: number) => `${Math.round(p * 100)}%`

export function greeting(seat: Seat, color: Color): string | null {
  if (seat.kind === 'stockfish') return 'Stockfish 19 here. Let us see how this repertoire holds up.'
  if (seat.kind !== 'phantom') return null
  const p = seat.player
  const tree = p[color]
  const tc = TIME_CLASS_LABEL[p.options.timeClass].toLowerCase()
  if (!tree.games) return `I've never played ${color} in ${tc} lately, so I'll be improvising the whole way.`
  const first = tree.movesAt('rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1')[0]
  const opening =
    color === 'white' && first ? ` I open ${first.san} in ${pct(first.stats.count / tree.games)} of them.` : ''
  return pick([
    `Hi! I'm built from ${tree.games} of my ${tc} games as ${color}.${opening} Good luck!`,
    `Let's play. I know ${tree.games} of my own ${tc} games as ${color} by heart.${opening}`,
    `Hello! You're up against my ${tc} repertoire: ${tree.games} games as ${color}.${opening}`,
  ])
}

/** A line about the move just played, or null to stay quiet. `previous` is this side's last decision. */
export function moveComment(d: Decision, san: string, previous: Decision | undefined, r = Math.random()): string | null {
  if (d.source === 'maia' && previous?.source === 'tree') {
    return d.reason === 'unseen'
      ? pick(["I've never been in this position before. I'm on my own now.", 'New territory for me. Time to think.', "Hmm, none of my games went here."], r)
      : pick([`I've only been here ${d.games === 1 ? 'once' : `${d.games} times`}. Thinking for myself.`, 'This is where my preparation runs out.'], r)
  }
  if (d.source === 'tree' && previous?.source === 'maia') return pick(['Wait, I know this position!', 'Back in familiar territory.'], r)
  if (d.source !== 'tree' || r > 0.3) return null
  const chosen = d.candidates.find((c) => c.uci === d.uci)
  if (!chosen?.stats) return null
  const share = chosen.stats.count / d.games
  const score = (chosen.stats.wins + chosen.stats.draws / 2) / chosen.stats.count
  if (share >= 0.7 && d.games >= 5) return `${san}, of course. I play it ${pct(share)} of the time here.`
  if (share <= 0.2 && chosen.stats.count >= 1) return `${san}. A rare one for me: ${chosen.stats.count} of ${d.games} games.`
  if (chosen.stats.count >= 4 && score >= 0.7) return `${san}. I score ${pct(score)} with this.`
  return null
}

export function endComment(won: boolean | null): string {
  if (won === null) return pick(['A draw. Good game!', 'Fair result. GG.'])
  return won ? pick(['GG! That one goes in my book.', 'Good game! Want a rematch?']) : pick(['Well played. GG!', 'You got me. Good game!'])
}
