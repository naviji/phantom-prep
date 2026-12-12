import { describe, expect, it } from 'vitest'
import { thinkTimeMs } from '../src/game/thinkTime'
import { moveComment } from '../src/game/chat'
import { buildPgn, lichessAnalysisUrl } from '../src/game/pgn'
import { parseInfo, whiteWinChance, formatEval } from '../src/engine/stockfish'
import type { Decision } from '../src/bot/phantom'

const book = (p: number): Decision => ({
  source: 'tree', uci: 'e2e4', san: 'e4', games: 10,
  candidates: [{ uci: 'e2e4', san: 'e4', p, stats: { count: 10 * p, wins: 5, draws: 0, losses: 0, lastPlayed: 0 } }],
})
const maia = (topP: number): Decision => ({ source: 'maia', uci: 'e2e4', candidates: [{ uci: 'e2e4', p: 1 }], reason: 'unseen', games: 0, topP })

describe('think time', () => {
  it('is quick in the book and slower when Maia is unsure', () => {
    const t = (d: Decision) => thinkTimeMs({ decision: d, timeClass: 'blitz', ply: 10, gauss: 0 })
    expect(t(book(0.9))).toBeLessThan(t(maia(0.9)))
    expect(t(maia(0.2))).toBeGreaterThan(t(maia(0.9)))
  })

  it('hurries in time trouble and never uses more than a fifth of the clock', () => {
    const slow = thinkTimeMs({ decision: maia(0.1), timeClass: 'rapid', ply: 30, gauss: 3 })
    const pressed = thinkTimeMs({ decision: maia(0.1), timeClass: 'rapid', ply: 30, gauss: 3, clock: { remainingMs: 5000, incrementMs: 0 } })
    expect(pressed).toBeLessThanOrEqual(1000)
    expect(slow).toBeLessThanOrEqual(9000)
    expect(thinkTimeMs({ decision: book(1), timeClass: 'bullet', ply: 0, gauss: -5 })).toBe(250)
  })
})

describe('chat', () => {
  it('notices leaving the book and coming back', () => {
    expect(moveComment(maia(0.5), 'e4', book(0.5), 0.9)).toMatch(/never|new territory|none of my games/i)
    expect(moveComment(book(0.5), 'e4', maia(0.5), 0.1)).toMatch(/know this|familiar/i)
    expect(moveComment(book(0.9), 'e4', book(0.9), 0.99)).toBeNull()
  })
})

describe('pgn and links', () => {
  it('builds a PGN and a Lichess analysis link', () => {
    const pgn = buildPgn({ white: 'You', black: 'hikaru', sans: ['e4', 'e5', 'Qh5', 'Nc6', 'Bc4', 'Nf6', 'Qxf7#'], result: { winner: 'white', reason: 'by checkmate' } })
    expect(pgn).toContain('[White "You"]')
    expect(pgn).toContain('[Result "1-0"]')
    expect(pgn).toContain('1. e4 e5 2. Qh5 Nc6 3. Bc4 Nf6 4. Qxf7# 1-0')
    expect(lichessAnalysisUrl(['e4', 'e5', 'Qh5', 'Nc6', 'Bc4', 'Nf6', 'Qxf7#'], 'black'))
      .toBe('https://lichess.org/analysis/pgn/1._e4_e5_2._Qh5_Nc6_3._Bc4_Nf6_4._Qxf7?color=black')
  })
})

describe('Stockfish output', () => {
  it('reads scores from White’s side', () => {
    expect(parseInfo('info depth 12 seldepth 18 multipv 1 score cp 35 nodes 1 pv e2e4 e7e5', true)).toMatchObject({ cp: 35, best: 'e2e4', depth: 12 })
    expect(parseInfo('info depth 9 score cp 35 pv e7e5', false)).toMatchObject({ cp: -35 })
    expect(parseInfo('info depth 9 score mate 2 pv h5f7', false)).toMatchObject({ mate: -2 })
    expect(parseInfo('info depth 9 score cp 35 lowerbound pv e7e5', true)).toBeNull()
    expect(whiteWinChance({ cp: 0 })).toBeCloseTo(0.5)
    expect(whiteWinChance({ mate: -3 })).toBe(0)
    expect(formatEval({ cp: 123 })).toBe('+1.2')
    expect(formatEval({ mate: -3 })).toBe('M3')
  })
})
