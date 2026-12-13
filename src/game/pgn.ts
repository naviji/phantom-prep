import { movetext } from '../tree/games'
import type { GameResult } from './useGame'

export function resultTag(r: GameResult | null): string {
  if (!r) return '*'
  return r.winner === 'white' ? '1-0' : r.winner === 'black' ? '0-1' : '1/2-1/2'
}

export function buildPgn(o: { white: string; black: string; sans: string[]; result: GameResult | null; event?: string; startFen?: string }): string {
  const d = new Date()
  const date = `${d.getFullYear()}.${String(d.getMonth() + 1).padStart(2, '0')}.${String(d.getDate()).padStart(2, '0')}`
  const res = resultTag(o.result)
  return [
    `[Event "${o.event ?? 'Phantom Prep game'}"]`,
    `[Site "Phantom Prep"]`,
    `[Date "${date}"]`,
    `[White "${o.white}"]`,
    `[Black "${o.black}"]`,
    `[Result "${res}"]`,
    o.result ? `[Termination "${o.result.reason}"]` : '',
    o.startFen ? `[SetUp "1"]\n[FEN "${o.startFen}"]` : '',
    '',
    `${o.startFen?.split(' ')[1] === 'b' ? movetext(['…', ...o.sans]).replace('1. … ', '1... ') : movetext(o.sans)} ${res}`.trim(),
    '',
  ].filter((l, i) => l !== '' || i > 5).join('\n')
}

/**
 * Opens the moves on Lichess's analysis board (no account needed). Lichess
 * reads them from the path without decoding it, with _ for spaces, so the
 * moves are written with URL-safe characters only (check marks dropped).
 */
export function lichessAnalysisUrl(sans: string[], orientation: 'white' | 'black', startFen?: string): string {
  if (startFen && !sans.length) return `https://lichess.org/analysis/${startFen.replace(/ /g, '_')}${orientation === 'black' ? '?color=black' : ''}`
  const text = movetext(sans.map((s) => s.replace(/[+#!?]/g, ''))).replace(/ /g, '_')
  return `https://lichess.org/analysis/pgn/${text}${orientation === 'black' ? '?color=black' : ''}`
}
