/**
 * A player's opening tree: for every position reached in their games, which
 * moves were played from it and how often.
 *
 * Ported from OpeningTree (github.com/openingtree/openingtree, GPL-3.0):
 * src/app/OpeningGraph.js and the game replay in src/app/PGNReader.js.
 * As there, positions are keyed by a simplified FEN (placement, side to
 * move, castling rights) so that transpositions share a node, and a move
 * that is recorded but illegal in a transposed position (en passant, see
 * OpeningTree issue #306) is skipped when the tree is read.
 */
import { Chess } from 'chess.js'

export type Color = 'white' | 'black'
export type Outcome = 'win' | 'draw' | 'loss'

export interface MoveStats {
  /** Times this move was played from the position. */
  count: number
  /** Results of those games, from the player's side. */
  wins: number
  draws: number
  losses: number
  /** Unix seconds of the most recent game with this move. */
  lastPlayed: number
}

export interface TreeNode {
  /** SAN -> stats. Moves by both sides are kept, as in OpeningTree. */
  moves: Record<string, MoveStats>
}

/** One game, reduced to what the tree needs. */
export interface GameRecord {
  /** The colour the tree's player had in this game. */
  playerColor: Color
  /** SAN moves from the standard starting position. */
  sans: string[]
  outcome: Outcome
  endTime: number
  playerRating?: number
  opponentRating?: number
  url?: string
  /** e.g. blitz; informational. */
  timeClass?: string
}

/** OpeningTree's simplifiedFen: drop en passant and the move counters. */
export function positionKey(fen: string): string {
  const [placement, turn, castling] = fen.split(' ')
  return `${placement} ${turn} ${castling}`
}

export class OpeningTree {
  readonly nodes = new Map<string, TreeNode>()
  games = 0

  /** The colour the player had in every game of this tree. */
  readonly playerColor: Color
  /** Plies of each game to keep; deeper positions almost never repeat. */
  readonly maxPlies: number

  constructor(playerColor: Color, maxPlies = 60) {
    this.playerColor = playerColor
    this.maxPlies = maxPlies
  }

  /** Replays a game into the tree. Returns false if a move was illegal. */
  addGame(game: GameRecord): boolean {
    if (game.playerColor !== this.playerColor) return false
    const chess = new Chess()
    const steps: { key: string; san: string }[] = []
    for (const san of game.sans.slice(0, this.maxPlies)) {
      const key = positionKey(chess.fen())
      let move
      try {
        move = chess.move(san)
      } catch {
        return false
      }
      steps.push({ key, san: move.san })
    }
    for (const { key, san } of steps) {
      let node = this.nodes.get(key)
      if (!node) this.nodes.set(key, (node = { moves: {} }))
      const s = (node.moves[san] ??= { count: 0, wins: 0, draws: 0, losses: 0, lastPlayed: 0 })
      s.count++
      if (game.outcome === 'win') s.wins++
      else if (game.outcome === 'draw') s.draws++
      else s.losses++
      s.lastPlayed = Math.max(s.lastPlayed, game.endTime)
    }
    this.games++
    return true
  }

  /**
   * The moves recorded from this position that are legal in it, most played
   * first. Empty if the position never occurred.
   */
  movesAt(fen: string): { san: string; uci: string; stats: MoveStats }[] {
    const node = this.nodes.get(positionKey(fen))
    if (!node) return []
    const chess = new Chess(fen)
    const out: { san: string; uci: string; stats: MoveStats }[] = []
    for (const [san, stats] of Object.entries(node.moves)) {
      try {
        const m = chess.move(san)
        chess.undo()
        out.push({ san: m.san, uci: m.from + m.to + (m.promotion ?? ''), stats })
      } catch {
        // recorded in a transposed position where it is not legal (#306)
      }
    }
    return out.sort((a, b) => b.stats.count - a.stats.count)
  }
}

/** Splits a PGN's movetext into SAN tokens (comments, numbers, NAGs removed). */
export function pgnToSans(pgn: string): string[] {
  const movetext = pgn
    .replace(/\r/g, '')
    .split('\n')
    .filter((l) => !l.startsWith('['))
    .join(' ')
    .replace(/\{[^}]*\}/g, ' ')
    .replace(/;[^\n]*/g, ' ')
  // chess.com movetext has no variations, but drop any nested ones safely
  let flat = movetext
  for (let prev = ''; prev !== flat; ) {
    prev = flat
    flat = flat.replace(/\([^()]*\)/g, ' ')
  }
  return flat
    .split(/\s+/)
    .map((t) => t.replace(/^\d+\.+/, ''))
    .filter((t) => t && !/^(1-0|0-1|1\/2-1\/2|\*|\$\d+|\d+\.+)$/.test(t))
}
