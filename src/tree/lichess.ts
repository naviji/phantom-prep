/**
 * Lichess: games and profile from the public API.
 *
 * Follows OpeningTree's src/app/iterator/LichessIterator.js (GPL-3.0), which
 * streams a user's games from /api/games/user filtered by perf type and
 * date. Here the stream is read as NDJSON, and the games are cached per
 * user and time control; later loads only ask for games since the newest
 * one already held.
 */
import { cacheGet, cacheSet } from '../lib/cache'
import { getJson, LoadError, type GamesProgress } from './chessCom'
import { monthCutoff, type LoadOptions, type Profile, type RawGame, type TimeClass } from './games'

const API = 'https://lichess.org/api'
/** Most games read per load: the export streams at about 20-30 games a second. */
export const LICHESS_MAX_GAMES = 2000

const PERF: Record<TimeClass, string> = {
  bullet: 'bullet', blitz: 'blitz', rapid: 'rapid', classical: 'classical', daily: 'correspondence',
}

interface LichessGame {
  id: string
  rated: boolean
  variant: string
  speed: string
  lastMoveAt: number
  status: string
  initialFen?: string
  winner?: 'white' | 'black'
  moves?: string
  players: Record<'white' | 'black', { user?: { name: string }; rating?: number }>
}

export function lichessToRawGame(g: LichessGame, timeClass: TimeClass): RawGame | null {
  if (g.variant !== 'standard' || g.initialFen || !g.moves) return null
  if (['created', 'started', 'aborted', 'noStart', 'unknownFinish'].includes(g.status)) return null
  const white = g.players.white.user?.name
  const black = g.players.black.user?.name
  if (!white || !black) return null // games against the AI or anonymous players
  return {
    white,
    black,
    whiteRating: g.players.white.rating,
    blackRating: g.players.black.rating,
    result: g.winner === 'white' ? '1-0' : g.winner === 'black' ? '0-1' : '1/2-1/2',
    sans: g.moves.split(' '),
    endTime: Math.floor(g.lastMoveAt / 1000),
    timeClass,
    rated: g.rated,
    url: `https://lichess.org/${g.id}`,
  }
}

/** Reads an NDJSON response line by line. */
async function* ndjson(res: Response): AsyncGenerator<unknown> {
  const reader = res.body!.getReader()
  const decoder = new TextDecoder()
  let buf = ''
  for (;;) {
    const { done, value } = await reader.read()
    if (value) buf += decoder.decode(value, { stream: true })
    let nl: number
    while ((nl = buf.indexOf('\n')) >= 0) {
      const line = buf.slice(0, nl).trim()
      buf = buf.slice(nl + 1)
      if (line) yield JSON.parse(line)
    }
    if (done) break
  }
  if (buf.trim()) yield JSON.parse(buf)
}

export async function fetchLichessGames(
  username: string,
  options: LoadOptions,
  onProgress: (p: GamesProgress) => void,
  signal?: AbortSignal,
): Promise<{ games: RawGame[]; fromCache: number; fetched: number }> {
  const key = `li:${username}:${options.timeClass}`
  const hit = await cacheGet<{ games: RawGame[]; since: number }>(key)
  const cutoffMs = monthCutoff(options.months) * 1000
  // fetch only what the cache lacks: newer games, or older ones if the period grew
  const cachedFrom = hit ? hit.value.since : Infinity
  const held = hit?.value.games ?? []
  const newest = held.reduce((m, g) => Math.max(m, g.endTime * 1000), 0)
  const since = cachedFrom <= cutoffMs && newest ? newest + 1 : cutoffMs
  const params = new URLSearchParams({
    perfType: PERF[options.timeClass],
    max: String(LICHESS_MAX_GAMES),
    moves: 'true',
    tags: 'false',
    clocks: 'false',
    evals: 'false',
    opening: 'false',
  })
  if (since) params.set('since', String(since))
  const p: GamesProgress = { done: 0, total: 0, games: held.length, cached: held.length }
  onProgress({ ...p })
  let res: Response
  try {
    res = await fetch(`${API}/games/user/${encodeURIComponent(username)}?${params}`, {
      signal,
      headers: { Accept: 'application/x-ndjson' },
    })
  } catch (e) {
    if (signal?.aborted) throw e
    throw new LoadError('Could not reach Lichess. Check your connection, or an extension may be blocking it.')
  }
  if (res.status === 404) throw new LoadError('No Lichess player has that username.')
  if (res.status === 429) throw new LoadError('Lichess is rate-limiting requests. Wait a minute and try again.')
  if (!res.ok) throw new LoadError(`Lichess answered ${res.status}.`)
  const fresh: RawGame[] = []
  for await (const line of ndjson(res)) {
    const g = lichessToRawGame(line as LichessGame, options.timeClass)
    if (g) fresh.push(g)
    p.games = held.length + fresh.length
    if (fresh.length % 25 === 0) onProgress({ ...p })
  }
  const seen = new Set(fresh.map((g) => g.url))
  const games = [...fresh, ...held.filter((g) => !seen.has(g.url))]
  await cacheSet(key, { games, since: Math.min(cachedFrom, since || 0) })
  p.done = 1
  p.total = 1
  onProgress({ ...p })
  return { games, fromCache: held.length, fetched: fresh.length }
}

export async function fetchLichessProfile(username: string, signal?: AbortSignal): Promise<Profile> {
  const key = `lip:${username}`
  const hit = await cacheGet<Profile>(key)
  if (hit && Date.now() - hit.at < 6 * 3600 * 1000) return hit.value
  const u = (await getJson(`${API}/user/${encodeURIComponent(username)}`, signal, 'Lichess')) as {
    username: string; title?: string; createdAt?: number; disabled?: boolean
    profile?: { flag?: string; country?: string; realName?: string }
    perfs?: Record<string, { rating?: number; games?: number; prov?: boolean }>
    count?: { win?: number; loss?: number; draw?: number }
  }
  if (u.disabled) throw new LoadError('That Lichess account is closed.')
  const profile: Profile = {
    displayName: u.username,
    title: u.title,
    country: (u.profile?.flag ?? u.profile?.country)?.split('-')[0],
    name: u.profile?.realName,
    url: `https://lichess.org/@/${u.username}`,
    joined: u.createdAt ? Math.floor(u.createdAt / 1000) : undefined,
    stats: {},
  }
  for (const tc of Object.keys(PERF) as TimeClass[]) {
    const s = u.perfs?.[PERF[tc]]
    if (s?.games) profile.stats[tc] = { rating: s.rating, games: s.games }
  }
  await cacheSet(key, profile)
  return profile
}
