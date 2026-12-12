/**
 * Input encoding and output decoding for CSSLab's Maia-3 network.
 *
 * Adapted from CSSLab/maia-platform-frontend (src/lib/engine/tensor.ts and
 * maia.ts), GPL-3.0. Maia-3 always sees the board from White's side: when
 * Black is to move the position is mirrored (ranks flipped, colours swapped)
 * and the chosen move is mirrored back.
 */
import { Chess } from 'chess.js'
import moveIndexJson from './all_moves_maia3.json'

const MOVE_INDEX = moveIndexJson as Record<string, number>
export const MAIA_MOVE_COUNT = Object.keys(MOVE_INDEX).length // 4352
const INDEX_TO_MOVE: string[] = []
for (const [uci, i] of Object.entries(MOVE_INDEX)) INDEX_TO_MOVE[i] = uci

/** The rating range Maia-3 was trained on. */
export const MAIA_MIN_RATING = 600
export const MAIA_MAX_RATING = 2600
export const clampRating = (r: number) =>
  Math.min(MAIA_MAX_RATING, Math.max(MAIA_MIN_RATING, Math.round(r)))

const PIECES = 'PNBRQKpnbrqk'

export function mirrorSquare(sq: string): string {
  return sq[0] + (9 - Number(sq[1]))
}

export function mirrorMove(uci: string): string {
  return mirrorSquare(uci.slice(0, 2)) + mirrorSquare(uci.slice(2, 4)) + uci.slice(4)
}

const swapCase = (s: string) =>
  s.replace(/[a-zA-Z]/g, (c) => (c === c.toUpperCase() ? c.toLowerCase() : c.toUpperCase()))

export function mirrorFen(fen: string): string {
  const [placement, turn, castling, ep, half = '0', full = '1'] = fen.split(' ')
  const board = placement.split('/').reverse().map(swapCase).join('/')
  let rights = ''
  if (castling !== '-') {
    const swapped = swapCase(castling)
    for (const c of 'KQkq') if (swapped.includes(c)) rights += c
  }
  return [
    board,
    turn === 'w' ? 'b' : 'w',
    rights || '-',
    ep === '-' ? '-' : mirrorSquare(ep),
    half,
    full,
  ].join(' ')
}

/** (64 squares x 12 piece planes), a1 = square 0, from White's side. */
function boardTokens(fen: string): Float32Array {
  const t = new Float32Array(64 * 12)
  const rows = fen.split(' ')[0].split('/')
  for (let r = 0; r < 8; r++) {
    const rank = 7 - r
    let file = 0
    for (const ch of rows[r]) {
      const n = Number(ch)
      if (Number.isNaN(n)) {
        const p = PIECES.indexOf(ch)
        if (p >= 0) t[(rank * 8 + file) * 12 + p] = 1
        file++
      } else file += n
    }
  }
  return t
}

export interface MaiaInput {
  tokens: Float32Array
  /** Indices into the 4352-move policy of the legal moves (mirrored frame). */
  legal: number[]
  mirrored: boolean
}

export function encodePosition(fen: string): MaiaInput {
  const mirrored = fen.split(' ')[1] === 'b'
  const seen = mirrored ? mirrorFen(fen) : fen
  const chess = new Chess(seen)
  const legal: number[] = []
  for (const m of chess.moves({ verbose: true })) {
    const i = MOVE_INDEX[m.from + m.to + (m.promotion ?? '')]
    if (i !== undefined) legal.push(i)
  }
  return { tokens: boardTokens(seen), legal, mirrored }
}

/** Softmax over the legal moves only; returns UCI moves in the real frame. */
export function decodePolicy(input: MaiaInput, logits: ArrayLike<number>): Record<string, number> {
  const ls = input.legal.map((i) => logits[i])
  const max = Math.max(...ls)
  const ex = ls.map((l) => Math.exp(l - max))
  const sum = ex.reduce((a, b) => a + b, 0)
  const out: Record<string, number> = {}
  input.legal.forEach((idx, k) => {
    const uci = INDEX_TO_MOVE[idx]
    out[input.mirrored ? mirrorMove(uci) : uci] = ex[k] / sum
  })
  return out
}

/** Win probability (win + draw/2) for White, from [loss, draw, win] logits of the side to move. */
export function decodeValue(input: MaiaInput, v: ArrayLike<number>): number {
  const m = Math.max(v[0], v[1], v[2])
  const [l, d, w] = [v[0], v[1], v[2]].map((x) => Math.exp(x - m))
  const p = (w + d / 2) / (l + d + w)
  return input.mirrored ? 1 - p : p
}
