/**
 * Loads a chess.com player's games from the public API and builds their
 * opening trees (one per colour).
 *
 * Follows OpeningTree's src/app/iterator/ChessComIterator.js (GPL-3.0):
 * read the list of monthly archives, fetch the wanted months one at a time
 * (chess.com answers parallel requests with 429), keep standard-chess games
 * the player took part in that pass the filters, and replay their PGNs.
 */
import { OpeningTree, pgnToSans, type Color, type GameRecord, type Outcome } from './openingTree'

export type TimeClass = 'bullet' | 'blitz' | 'rapid' | 'daily'
export const TIME_CLASSES: TimeClass[] = ['bullet', 'blitz', 'rapid', 'daily']

export interface LoadFilters {
  timeClasses: TimeClass[]
  /** Only months this recent; 0 means every archive. */
  months: number
  ratedOnly: boolean
}

export interface ChessComPlayer {
  username: string
  white: OpeningTree
  black: OpeningTree
  /** Games kept, newest first. */
  games: GameRecord[]
  /** The player's most recent rating per time class in the kept games. */
  ratings: Partial<Record<TimeClass, number>>
}

export interface LoadProgress {
  archivesDone: number
  archivesTotal: number
  games: number
}

interface ChessComSide {
  username: string
  rating?: number
  result: string
}
interface ChessComGame {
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

const API = 'https://api.chess.com/pub/player'
const START = 'rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq -'
const DRAW_RESULTS = new Set([
  'agreed', 'repetition', 'stalemate', 'insufficient', '50move', 'timevsinsufficient',
])

export class LoadError extends Error {}

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms))

async function getJson(url: string, signal?: AbortSignal): Promise<unknown> {
  for (let attempt = 0; ; attempt++) {
    let res: Response
    try {
      res = await fetch(url, { signal })
    } catch (e) {
      if (signal?.aborted) throw e
      throw new LoadError('Could not reach chess.com. It may be down, or an extension may be blocking it.')
    }
    if (res.status === 429 && attempt < 4) {
      await sleep(1000 * 2 ** attempt)
      continue
    }
    if (res.status === 404) throw new LoadError('No chess.com player has that username.')
    if (!res.ok) throw new LoadError(`chess.com answered ${res.status}.`)
    return res.json()
  }
}

function outcomeFor(side: ChessComSide): Outcome {
  if (side.result === 'win') return 'win'
  return DRAW_RESULTS.has(side.result) ? 'draw' : 'loss'
}

/** Which months to fetch: archive URLs end in /YYYY/MM. */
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

/** Converts one archive game to a record for `username`, or null to skip it. */
export function toRecord(game: ChessComGame, username: string, filters: LoadFilters): GameRecord | null {
  if (game.rules !== 'chess' || !game.pgn) return null
  if (game.initial_setup && !game.initial_setup.startsWith(START)) return null
  if (filters.ratedOnly && !game.rated) return null
  if (!filters.timeClasses.includes(game.time_class as TimeClass)) return null
  const name = username.toLowerCase()
  const color: Color | null =
    game.white.username.toLowerCase() === name ? 'white'
      : game.black.username.toLowerCase() === name ? 'black' : null
  if (!color) return null
  const me = game[color]
  const them = game[color === 'white' ? 'black' : 'white']
  const sans = pgnToSans(game.pgn)
  if (sans.length < 2) return null
  return {
    playerColor: color,
    sans,
    outcome: outcomeFor(me),
    endTime: game.end_time,
    playerRating: me.rating,
    opponentRating: them.rating,
    url: game.url,
    timeClass: game.time_class,
  }
}

export async function loadChessComPlayer(
  rawUsername: string,
  filters: LoadFilters,
  onProgress: (p: LoadProgress) => void,
  signal?: AbortSignal,
): Promise<ChessComPlayer> {
  const username = rawUsername.trim().toLowerCase()
  if (!/^[a-z0-9_-]{3,25}$/.test(username)) {
    throw new LoadError('That is not a valid chess.com username.')
  }
  const { archives } = (await getJson(`${API}/${username}/games/archives`, signal)) as { archives: string[] }
  const wanted = selectArchives(archives ?? [], filters.months)
  const player: ChessComPlayer = {
    username,
    white: new OpeningTree('white'),
    black: new OpeningTree('black'),
    games: [],
    ratings: {},
  }
  const progress = { archivesDone: 0, archivesTotal: wanted.length, games: 0 }
  onProgress(progress)

  for (const url of wanted) {
    const { games } = (await getJson(url, signal)) as { games: ChessComGame[] }
    // newest first, so the first rating seen per time class is the current one
    const sorted = [...(games ?? [])].sort((a, b) => b.end_time - a.end_time)
    for (const g of sorted) {
      const rec = toRecord(g, username, filters)
      if (!rec) continue
      if (!(rec.playerColor === 'white' ? player.white : player.black).addGame(rec)) continue
      player.games.push(rec)
      const tc = g.time_class as TimeClass
      if (player.ratings[tc] === undefined && rec.playerRating) player.ratings[tc] = rec.playerRating
    }
    progress.archivesDone++
    progress.games = player.games.length
    onProgress({ ...progress })
    // let the page paint between months
    await sleep(0)
  }
  if (!player.games.length) {
    throw new LoadError('No games matched those filters. Try another time control or a longer period.')
  }
  return player
}

/** The rating to give Maia: the player's current rating in their most played time class. */
export function representativeRating(player: ChessComPlayer): number | undefined {
  const played = new Map<string, number>()
  for (const g of player.games) if (g.timeClass) played.set(g.timeClass, (played.get(g.timeClass) ?? 0) + 1)
  const ranked = [...played.entries()].sort((a, b) => b[1] - a[1])
  for (const [tc] of ranked) {
    const r = player.ratings[tc as TimeClass]
    if (r) return r
  }
  return undefined
}
