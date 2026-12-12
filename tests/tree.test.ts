import { describe, expect, it, vi, afterEach } from 'vitest'
import { readFileSync } from 'node:fs'
import { OpeningTree, pgnToSans, positionKey } from '../src/tree/openingTree'
import { loadChessComPlayer, representativeRating, selectArchives, LoadError } from '../src/tree/chessCom'

const fixture = (name: string) => JSON.parse(readFileSync(new URL(`./fixtures/${name}`, import.meta.url), 'utf8'))
const START = 'rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1'

function mockChessCom() {
  const urls: string[] = []
  vi.stubGlobal('fetch', async (url: string) => {
    urls.push(url)
    const body = url.endsWith('/archives') ? fixture('archives.json')
      : url.endsWith('/2025/12') ? fixture('2025-12.json')
      : url.endsWith('/2025/11') ? fixture('2025-11.json') : null
    return new Response(body ? JSON.stringify(body) : '{}', { status: body ? 200 : 404 })
  })
  return urls
}
afterEach(() => vi.unstubAllGlobals())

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

describe('selectArchives', () => {
  const urls = ['2024/01', '2025/06', '2025/11', '2025/12'].map((m) => `https://api.chess.com/pub/player/x/games/${m}`)
  it('keeps the last N months, newest first', () => {
    expect(selectArchives(urls, 2, new Date(Date.UTC(2025, 11, 15)))).toEqual([urls[3], urls[2]])
    expect(selectArchives(urls, 0)).toEqual([...urls].reverse())
  })
})

describe('loadChessComPlayer', () => {
  it('builds both colour trees from the archives with the filters applied', async () => {
    const urls = mockChessCom()
    const progress: number[] = []
    const p = await loadChessComPlayer(' PhantomTester ', { timeClasses: ['blitz', 'rapid'], months: 0, ratedOnly: true },
      (x) => progress.push(x.archivesDone))
    expect(urls[0]).toBe('https://api.chess.com/pub/player/phantomtester/games/archives')
    expect(urls.slice(1)).toEqual([
      'https://api.chess.com/pub/player/phantomtester/games/2025/12',
      'https://api.chess.com/pub/player/phantomtester/games/2025/11',
    ])
    expect(progress.at(-1)).toBe(2)
    // 6 white (5 Dec + 1 Nov), 3 black; 960, unrated, bullet and others' games dropped
    expect(p.white.games).toBe(6)
    expect(p.black.games).toBe(3)
    expect(p.white.movesAt(START).map((m) => [m.san, m.stats.count])).toEqual([['e4', 5], ['d4', 1]])
    const e4 = p.white.movesAt(START)[0].stats
    expect([e4.wins, e4.draws, e4.losses]).toEqual([4, 1, 0])
    // newest game's rating
    expect(p.ratings.blitz).toBe(1598)
    expect(representativeRating(p)).toBe(1598)
  })

  it('reports an unknown user', async () => {
    vi.stubGlobal('fetch', async () => new Response('{}', { status: 404 }))
    await expect(loadChessComPlayer('nobody_here', { timeClasses: ['blitz'], months: 3, ratedOnly: false }, () => {}))
      .rejects.toThrow(LoadError)
  })
})
