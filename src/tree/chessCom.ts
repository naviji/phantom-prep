/**
 * chess.com: games, profile and ratings from the public API.
 *
 * Follows OpeningTree's src/app/iterator/ChessComIterator.js (GPL-3.0):
 * read the list of monthly archives, fetch the wanted months one at a time
 * (chess.com answers parallel requests with 429), and keep standard-chess
 * games. Each month is cached: past months never change, so they are
 * fetched once; the current month is refreshed after ten minutes.
 */
import { pgnToSans } from './openingTree'
import { cacheGet, cacheSet } from '../lib/cache'
import type { LoadOptions, Profile, RatingStats, RawGame, TimeClass } from './games'

const API = 'https://api.chess.com/pub/player'
const START = 'rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq -'
const DRAW_RESULTS = new Set(['agreed', 'repetition', 'stalemate', 'insufficient', '50move', 'timevsinsufficient'])
const CURRENT_MONTH_TTL = 10 * 60 * 1000

export class LoadError extends Error {}
/** A 404: the caller decides whether that means "no such player". */
export class NotFoundError extends LoadError {}

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms))

export async function getJson(url: string, signal: AbortSignal | undefined, site = 'chess.com'): Promise<unknown> {
  for (let attempt = 0; ; attempt++) {
    let res: Response
    try {
      res = await fetch(url, { signal })
    } catch (e) {
      if (signal?.aborted) throw e
      throw new LoadError(`Could not reach ${site}. Check your connection, or an extension may be blocking it.`)
    }
    if (res.status === 429 && attempt < 4) {
      await sleep(1000 * 2 ** attempt)
      continue
    }
    if (res.status === 404) throw new NotFoundError(`No ${site} player has that username.`)
    if (!res.ok) throw new LoadError(`${site} answered ${res.status}. Try again in a minute.`)
    return res.json()
  }
}

interface ChessComSide {
  username: string
  rating?: number
  result: string
}
export interface ChessComGame {
  url?: string
  pgn?: string
  end_time: number
  rated: boolean
  time_class: string
  rules: string
  initial_setup?: string
  white: ChessComSide
  black: ChessComSide
}

/** One archive game in our form, or null for variants and set-up positions. */
export function toRawGame(g: ChessComGame): RawGame | null {
  if (g.rules !== 'chess' || !g.pgn) return null
  if (g.initial_setup && !g.initial_setup.startsWith(START)) return null
  const tc = g.time_class as TimeClass
  if (!['bullet', 'blitz', 'rapid', 'daily'].includes(tc)) return null
  const w = g.white.result
  const b = g.black.result
  const result = w === 'win' ? '1-0' : b === 'win' ? '0-1' : DRAW_RESULTS.has(w) ? '1/2-1/2' : null
  if (!result) return null
  return {
    white: g.white.username,
    black: g.black.username,
    whiteRating: g.white.rating,
    blackRating: g.black.rating,
    result,
    sans: pgnToSans(g.pgn),
    endTime: g.end_time,
    timeClass: tc,
    rated: g.rated,
    url: g.url,
  }
}

/** Which months to fetch: archive URLs end in /YYYY/MM. Newest first. */
export function selectArchives(archives: string[], months: number, now = new Date()): string[] {
  if (!months) return [...archives].reverse()
  const cutoff = now.getUTCFullYear() * 12 + now.getUTCMonth() - (months - 1)
  return archives
    .filter((url) => {
      const [y, m] = url.split('/').slice(-2).map(Number)
      return y * 12 + (m - 1) >= cutoff
    })
    .reverse()
}

function isCurrentMonth(url: string, now = new Date()) {
  const [y, m] = url.split('/').slice(-2).map(Number)
  return y === now.getUTCFullYear() && m === now.getUTCMonth() + 1
}

export interface GamesProgress {
  done: number
  /** 0 while unknown. */
  total: number
  games: number
  cached: number
  /** Months chess.com would not serve. */
  skipped?: number
}

async function getMonth(url: string, signal?: AbortSignal): Promise<{ games?: ChessComGame[] } | null> {
  for (let attempt = 0; attempt < 2; attempt++) {
    try {
      return (await getJson(url, signal)) as { games?: ChessComGame[] }
    } catch (e) {
      if (!(e instanceof NotFoundError)) throw e
      if (attempt === 0) await sleep(1000)
    }
  }
  return null
}

export async function fetchChessComGames(
  username: string,
  options: LoadOptions,
  onProgress: (p: GamesProgress) => void,
  signal?: AbortSignal,
): Promise<{ games: RawGame[]; fromCache: number; fetched: number }> {
  const { archives } = (await getJson(`${API}/${username}/games/archives`, signal)) as { archives?: string[] }
  const wanted = selectArchives(archives ?? [], options.months)
  const games: RawGame[] = []
  const p: GamesProgress = { done: 0, total: wanted.length, games: 0, cached: 0, skipped: 0 }
  onProgress({ ...p })
  let fetched = 0
  for (const url of wanted) {
    const key = `cc:${url.toLowerCase()}`
    const hit = await cacheGet<RawGame[]>(key)
    let month: RawGame[]
    if (hit && !(isCurrentMonth(url) && Date.now() - hit.at > CURRENT_MONTH_TTL)) {
      month = hit.value
      p.cached++
    } else {
      // chess.com lists some months whose archive then answers 404, or
      // answers 404 for a moment. That is a missing month, not a missing
      // player: try once more, then skip it rather than fail the whole load.
      const body = await getMonth(url, signal)
      if (body) {
        month = (body.games ?? []).map(toRawGame).filter((g): g is RawGame => g !== null)
        await cacheSet(key, month)
        fetched++
      } else {
        month = []
        p.skipped = (p.skipped ?? 0) + 1
      }
    }
    games.push(...month)
    p.done++
    p.games += month.filter((g) => g.timeClass === options.timeClass).length
    onProgress({ ...p })
    await sleep(0)
  }
  return { games, fromCache: p.cached, fetched }
}

interface ChessComStatsEntry {
  last?: { rating?: number }
  best?: { rating?: number }
  record?: { win?: number; loss?: number; draw?: number }
}

export async function fetchChessComProfile(username: string, signal?: AbortSignal): Promise<Profile> {
  const key = `ccp:${username}`
  const hit = await cacheGet<Profile>(key)
  if (hit && Date.now() - hit.at < 6 * 3600 * 1000) return hit.value
  // the profile also tells us the account exists; stats are optional
  const p = (await getJson(`${API}/${username}`, signal)) as {
    avatar?: string; title?: string; url?: string; name?: string; country?: string
    joined?: number; followers?: number; is_streamer?: boolean
  }
  let stats: Record<string, ChessComStatsEntry> = {}
  try {
    stats = (await getJson(`${API}/${username}/stats`, signal)) as Record<string, ChessComStatsEntry>
  } catch (e) {
    if (signal?.aborted) throw e
  }
  const fromUrl = p.url?.split('/').pop()
  const profile: Profile = {
    displayName: fromUrl && fromUrl.toLowerCase() === username ? fromUrl : username,
    avatar: p.avatar,
    title: p.title,
    country: p.country?.split('/').pop(),
    name: p.name,
    url: p.url,
    joined: p.joined,
    followers: p.followers,
    streamer: p.is_streamer,
    stats: {},
  }
  for (const tc of ['bullet', 'blitz', 'rapid', 'daily'] as TimeClass[]) {
    const s = stats[`chess_${tc}`]
    if (!s) continue
    const r: RatingStats = {
      rating: s.last?.rating,
      best: s.best?.rating,
      win: s.record?.win,
      loss: s.record?.loss,
      draw: s.record?.draw,
    }
    r.games = (r.win ?? 0) + (r.loss ?? 0) + (r.draw ?? 0)
    profile.stats[tc] = r
  }
  await cacheSet(key, profile)
  return profile
}
