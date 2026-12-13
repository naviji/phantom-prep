import { Chess } from 'chess.js'
import type { Color } from '../tree/openingTree'

export interface ParsedFen {
  /** Normalised FEN, ready to start a game from. */
  fen: string
  /** Side to move as written in the FEN. */
  turn: Color
}

/** Parses a user-typed FEN. Returns an error message instead when it is unusable. */
export function parseFen(text: string): ParsedFen | { error: string } {
  const t = text.trim().replace(/\s+/g, ' ')
  if (!t) return { error: 'Paste a FEN first.' }
  // allow just the piece placement, e.g. from a board editor
  const full = t.split(' ').length === 1 ? `${t} w - - 0 1` : t
  try {
    const c = new Chess(full)
    if (!c.moves().length) return { error: 'That position has no legal moves (checkmate or stalemate).' }
    return { fen: c.fen(), turn: c.turn() === 'w' ? 'white' : 'black' }
  } catch (e) {
    return { error: e instanceof Error ? e.message.replace(/^Invalid FEN: ?/, 'Invalid FEN: ') : 'Invalid FEN.' }
  }
}

/** The FEN with the given side to move. En passant is dropped when the side changes. */
export function withTurn(fen: string, turn: Color): string {
  const parts = fen.split(' ')
  const want = turn === 'white' ? 'w' : 'b'
  if (parts[1] === want) return fen
  parts[1] = want
  parts[3] = '-'
  return parts.join(' ')
}
