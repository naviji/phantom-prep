import { describe, expect, it } from 'vitest'
import { OpeningTree, pgnToSans, positionKey } from '../src/tree/openingTree'

const START = 'rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1'


describe('pgnToSans', () => {
  it('strips headers, clock comments, move numbers and the result', () => {
    const pgn = '[White "a"]\n[Black "b"]\n\n1. e4 {[%clk 0:05:00]} 1... e5 {[%clk 0:04:59]} 2. Nf3 $1 Nc6 (2... d6 3. d4) 3. O-O-O+ 1-0\n'
    expect(pgnToSans(pgn)).toEqual(['e4', 'e5', 'Nf3', 'Nc6', 'O-O-O+'])
  })
})

describe('OpeningTree', () => {
  it('counts moves per position and merges transpositions', () => {
    const t = new OpeningTree('white')
    const g = (sans: string) => ({ playerColor: 'white' as const, sans: sans.split(' '), outcome: 'win' as const, endTime: 1 })
    t.addGame(g('d4 Nf6 c4 e6 Nc3'))
    t.addGame(g('c4 e6 d4 Nf6 Nf3'))
    t.addGame(g('d4 d5'))
    expect(t.movesAt(START).map((m) => [m.san, m.stats.count])).toEqual([['d4', 2], ['c4', 1]])
    // both orders reach the same position after 2 moves each: 3 is White's move there
    const after = 'rnbqkb1r/pppp1ppp/4pn2/8/2PP4/8/PP2PPPP/RNBQKBNR w KQkq - 0 3'
    expect(t.nodes.has(positionKey(after))).toBe(true)
    expect(t.movesAt(after).map((m) => [m.san, m.stats.count])).toEqual([['Nc3', 1], ['Nf3', 1]])
    expect(t.games).toBe(3)
  })

  it('rejects games with an illegal move and games of the other colour', () => {
    const t = new OpeningTree('white')
    expect(t.addGame({ playerColor: 'white', sans: ['e4', 'e5', 'Ke2', 'Ke7'], outcome: 'loss', endTime: 1 })).toBe(true)
    expect(t.addGame({ playerColor: 'white', sans: ['e4', 'e5', 'Ke3'], outcome: 'loss', endTime: 1 })).toBe(false)
    expect(t.addGame({ playerColor: 'black', sans: ['e4', 'e5'], outcome: 'loss', endTime: 1 })).toBe(false)
    expect(t.games).toBe(1)
  })
})

