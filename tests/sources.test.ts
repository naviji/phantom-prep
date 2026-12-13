import { afterEach, describe, expect, it, vi } from 'vitest'
import { readFileSync } from 'node:fs'
import { selectArchives, LoadError } from '../src/tree/chessCom'
import { loadPlayer, importPlayer, exportPgn, exportJson, normalizeUsername } from '../src/tree/player'
import { fromPgn, timeClassOf, toPgn, type LoadOptions } from '../src/tree/games'
import { cacheClear } from '../src/lib/cache'

const raw = (name: string) => readFileSync(new URL(`./fixtures/${name}`, import.meta.url), 'utf8')
const START = 'rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1'
const ALL_BLITZ: LoadOptions = { timeClass: 'blitz', months: 0, ratedOnly: true }

function mockFetch() {
  const urls: string[] = []
  vi.stubGlobal('fetch', async (url: string) => {
    urls.push(url)
    const routes: [RegExp, string][] = [
      [/chess\.com.*\/archives$/, 'archives.json'],
      [/chess\.com.*\/2025\/12$/, '2025-12.json'],
      [/chess\.com.*\/2025\/11$/, '2025-11.json'],
      [/chess\.com\/pub\/player\/phantomtester$/, 'profile.json'],
      [/chess\.com\/pub\/player\/phantomtester\/stats$/, 'stats.json'],
      [/lichess\.org\/api\/user\/litester$/, 'lichess-user.json'],
      [/lichess\.org\/api\/games\/user\/litester/, 'lichess.ndjson'],
    ]
    const hit = routes.find(([re]) => re.test(url))
    return new Response(hit ? raw(hit[1]) : '{}', { status: hit ? 200 : 404 })
  })
  return urls
}
afterEach(async () => {
  vi.unstubAllGlobals()
  await cacheClear()
})

describe('chess.com', () => {
  it('loads profile, ratings and both colour trees with the filters applied', async () => {
    const urls = mockFetch()
    const p = await loadPlayer('chesscom', ' PhantomTester ', ALL_BLITZ, () => {})
    expect(p.profile).toMatchObject({ displayName: 'PhantomTester', title: 'FM', country: 'IN' })
    expect(p.profile.stats.blitz).toMatchObject({ rating: 1601, best: 1700, games: 17 })
    expect(p.rating).toBe(1601)
    // 6 white (5 Dec + 1 Nov), 3 black; 960, unrated, bullet and others' games dropped
    expect([p.white.games, p.black.games]).toEqual([6, 3])
    expect(p.white.movesAt(START).map((m) => [m.san, m.stats.count])).toEqual([['e4', 5], ['d4', 1]])
    const e4 = p.white.movesAt(START)[0].stats
    expect([e4.wins, e4.draws, e4.losses]).toEqual([4, 1, 0])
    expect(urls.filter((u) => /\/games\/2025/.test(u))).toHaveLength(2)
    expect(p.from).toBe('network')
  })

  it('serves past months from the cache on the next load', async () => {
    const urls = mockFetch()
    await loadPlayer('chesscom', 'phantomtester', ALL_BLITZ, () => {})
    urls.length = 0
    const again = await loadPlayer('chesscom', 'phantomtester', ALL_BLITZ, () => {})
    expect(urls.filter((u) => /\/games\/2025/.test(u))).toEqual([])
    expect(again.from).toBe('cache')
    expect(again.games).toHaveLength(9)
  })

  it('reports unknown users and empty filters', async () => {
    vi.stubGlobal('fetch', async () => new Response('{}', { status: 404 }))
    await expect(loadPlayer('chesscom', 'nobody_here', ALL_BLITZ, () => {})).rejects.toThrow(LoadError)
    mockFetch()
    await expect(loadPlayer('chesscom', 'phantomtester', { ...ALL_BLITZ, timeClass: 'daily' }, () => {}))
      .rejects.toThrow(/no rated daily games/)
  })

  it('skips a month chess.com will not serve instead of calling the player unknown', async () => {
    mockFetch()
    const ok = globalThis.fetch as (url: string) => Promise<Response>
    vi.stubGlobal('fetch', async (url: string) =>
      /\/2025\/11$/.test(url) ? new Response('{}', { status: 404 }) : ok(url))
    const p = await loadPlayer('chesscom', 'phantomtester', ALL_BLITZ, () => {})
    expect([p.white.games, p.black.games]).toEqual([5, 3])
  })

  it('keeps the last N months, newest first', () => {
    const urls = ['2024/01', '2025/06', '2025/11', '2025/12'].map((m) => `https://api.chess.com/pub/player/x/games/${m}`)
    expect(selectArchives(urls, 2, new Date(Date.UTC(2025, 11, 15)))).toEqual([urls[3], urls[2]])
    expect(selectArchives(urls, 0)).toEqual([...urls].reverse())
  })
})

describe('Lichess', () => {
  it('streams NDJSON games and reads the profile', async () => {
    const urls = mockFetch()
    const p = await loadPlayer('lichess', 'LiTester', ALL_BLITZ, () => {})
    expect(urls.find((u) => u.includes('/games/user/'))).toMatch(/perfType=blitz/)
    expect(p.profile).toMatchObject({ displayName: 'LiTester', title: 'IM', country: 'NO' })
    expect(p.rating).toBe(2010)
    // the 960 and aborted games are dropped
    expect([p.white.games, p.black.games]).toEqual([2, 1])
    expect(p.white.movesAt(START).map((m) => m.san)).toEqual(['e4'])
  })
})

describe('files', () => {
  it('round-trips games through PGN and the JSON export', async () => {
    mockFetch()
    const p = await loadPlayer('chesscom', 'phantomtester', ALL_BLITZ, () => {})
    const pgn = exportPgn(p)
    expect(fromPgn(pgn)).toHaveLength(9)
    const fromPgnFile = importPlayer(pgn, ALL_BLITZ)
    expect(fromPgnFile.ref.username).toBe('phantomtester')
    expect([fromPgnFile.white.games, fromPgnFile.black.games]).toEqual([6, 3])
    const fromJson = importPlayer(exportJson(p), ALL_BLITZ)
    expect(fromJson.profile.title).toBe('FM')
    expect(fromJson.white.movesAt(START)).toEqual(p.white.movesAt(START))
  })

  it('reads a Lichess-style PGN', () => {
    const pgn = '[Event "Rated Blitz game"]\n[Site "https://lichess.org/abc"]\n[White "a"]\n[Black "b"]\n[Result "0-1"]\n[UTCDate "2025.01.02"]\n[UTCTime "10:00:00"]\n[TimeControl "180+2"]\n\n1. e4 e5 2. Qh5 Nc6 0-1\n'
    const [g] = fromPgn(pgn)
    expect(g).toMatchObject({ white: 'a', result: '0-1', timeClass: 'blitz', rated: true, sans: ['e4', 'e5', 'Qh5', 'Nc6'] })
    expect(g.endTime).toBe(Date.UTC(2025, 0, 2, 10) / 1000)
    expect(fromPgn(toPgn(g))[0]).toMatchObject({ sans: g.sans, timeClass: 'blitz' })
  })

  it('classifies time controls and usernames', () => {
    expect(['60', '180', '180+2', '600', '900+10', '1800', '1/86400'].map(timeClassOf))
      .toEqual(['bullet', 'blitz', 'blitz', 'rapid', 'rapid', 'classical', 'daily'])
    expect(normalizeUsername('chesscom', 'https://www.chess.com/member/Hikaru')).toBe('hikaru')
    expect(normalizeUsername('lichess', 'https://lichess.org/@/DrNykterstein')).toBe('drnykterstein')
    expect(() => normalizeUsername('chesscom', 'a b')).toThrow(LoadError)
  })
})
