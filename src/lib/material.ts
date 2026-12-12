/** Captured pieces and material balance from a FEN, as shown beside the player names. */

const START: Record<string, number> = { p: 8, n: 2, b: 2, r: 2, q: 1 }
const VALUE: Record<string, number> = { p: 1, n: 3, b: 3, r: 5, q: 9 }
const ORDER = ['q', 'r', 'b', 'n', 'p']

export interface Material {
  /** Black pieces White has captured, most valuable first; and the reverse. */
  capturedByWhite: string[]
  capturedByBlack: string[]
  /** White's material minus Black's. */
  diff: number
}

export function material(fen: string): Material {
  const count: Record<string, number> = {}
  for (const ch of fen.split(' ')[0]) if (/[pnbrqPNBRQ]/.test(ch)) count[ch] = (count[ch] ?? 0) + 1
  const capturedByWhite: string[] = []
  const capturedByBlack: string[] = []
  let diff = 0
  for (const t of ORDER) {
    const w = count[t.toUpperCase()] ?? 0
    const b = count[t] ?? 0
    diff += (w - b) * VALUE[t]
    // promotions can leave more than the starting count; nothing was captured then
    for (let i = 0; i < START[t] - b; i++) capturedByWhite.push(t)
    for (let i = 0; i < START[t] - w; i++) capturedByBlack.push(t)
  }
  return { capturedByWhite, capturedByBlack, diff }
}
