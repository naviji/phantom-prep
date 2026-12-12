import { describe, expect, it, vi } from 'vitest'
import { OpeningTree } from '../src/tree/openingTree'
import { applyVariety, chooseMove, DEFAULT_SETTINGS, maiaCandidates, weightedPick } from '../src/bot/phantom'

const START = 'rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1'
const AFTER_E4 = 'rnbqkbnr/pppppppp/8/8/4P3/8/PPPP1PPP/RNBQKBNR b KQkq - 0 1'

function blackTree() {
  const t = new OpeningTree('black')
  const add = (s: string, n: number) => {
    for (let i = 0; i < n; i++) t.addGame({ playerColor: 'black', sans: s.split(' '), outcome: 'draw', endTime: 1 })
  }
  add('e4 c5 Nf3 d6', 3)
  add('e4 e6 d4 d5', 1)
  add('d4 Nf6', 1)
  return t
}

describe('weightedPick', () => {
  it('maps the random number onto cumulative weights', () => {
    const items = [{ w: 3 }, { w: 1 }]
    expect(weightedPick(items, (x) => x.w, 0)).toBe(items[0])
    expect(weightedPick(items, (x) => x.w, 0.74)).toBe(items[0])
    expect(weightedPick(items, (x) => x.w, 0.76)).toBe(items[1])
  })
})

describe('chooseMove', () => {
  it('plays from the tree in proportion to how often the player chose each move', async () => {
    const maia = vi.fn()
    const d = await chooseMove(blackTree(), AFTER_E4, maia, DEFAULT_SETTINGS, () => 0.8)
    expect(d.source).toBe('tree')
    expect(d.candidates.map((c) => [c.san, c.p])).toEqual([['c5', 0.75], ['e6', 0.25]])
    expect(d.uci).toBe('e7e6')
    expect((await chooseMove(blackTree(), AFTER_E4, maia, DEFAULT_SETTINGS, () => 0.1)).uci).toBe('c7c5')
    expect(maia).not.toHaveBeenCalled()
  })

  it('falls back to Maia when the position has too few games', async () => {
    const maia = vi.fn(async () => ({ g8f6: 0.6, d7d5: 0.38, a7a6: 0.02 }))
    const afterD4 = 'rnbqkbnr/pppppppp/8/8/3P4/8/PPP1PPPP/RNBQKBNR b KQkq - 0 1'
    const d = await chooseMove(blackTree(), afterD4, maia, DEFAULT_SETTINGS, () => 0.99)
    expect(d).toMatchObject({ source: 'maia', reason: 'thin', games: 1, uci: 'd7d5' })
    // with the threshold at 1, that single game is enough
    const d1 = await chooseMove(blackTree(), afterD4, maia, { ...DEFAULT_SETTINGS, minGames: 1 }, () => 0.99)
    expect(d1).toMatchObject({ source: 'tree', uci: 'g8f6' })
  })

  it('falls back to Maia in positions the player never reached', async () => {
    const maia = vi.fn(async () => ({ e7e5: 1 }))
    const d = await chooseMove(blackTree(), START.replace(' w ', ' b '), maia, DEFAULT_SETTINGS)
    expect(d).toMatchObject({ source: 'maia', reason: 'unseen', uci: 'e7e5' })
  })
})

describe('variety', () => {
  const dist = [{ p: 0.75 }, { p: 0.25 }]
  it('keeps true frequencies at 1, sharpens below and flattens above', () => {
    expect(applyVariety(dist, 1).map((c) => c.p)).toEqual([0.75, 0.25])
    expect(applyVariety(dist, 0).map((c) => c.p)).toEqual([1, 0])
    const flat = applyVariety(dist, 2).map((c) => c.p)
    expect(flat[0]).toBeCloseTo(Math.sqrt(0.75) / (Math.sqrt(0.75) + Math.sqrt(0.25)))
    expect(flat[1]).toBeGreaterThan(0.25)
  })

  it('makes the bot always play the main move at 0', async () => {
    const d = await chooseMove(blackTree(), AFTER_E4, vi.fn(), { ...DEFAULT_SETTINGS, variety: 0 }, () => 0.99)
    expect(d.uci).toBe('c7c5')
  })
})

describe('maiaCandidates', () => {
  it('drops unlikely moves and renormalises', () => {
    const pol = { a: 0.5, b: 0.3, c: 0.04, d: 0.16 }
    const kept = maiaCandidates(pol, DEFAULT_SETTINGS)
    expect(kept.map((c) => c.uci)).toEqual(['a', 'b', 'd'])
    expect(kept[0].p).toBeCloseTo(0.5 / 0.96)
    expect(kept.reduce((s, c) => s + c.p, 0)).toBeCloseTo(1)
    // the top move survives even under the floor
    expect(maiaCandidates({ x: 0.03, y: 0.02 }, DEFAULT_SETTINGS).map((c) => c.uci)).toEqual(['x'])
  })
})
