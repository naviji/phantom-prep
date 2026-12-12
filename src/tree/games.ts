/**
 * Games from any source (chess.com, Lichess, a PGN file) in one compact
 * form, and the player model built from them: profile, one opening tree per
 * colour, ratings.
 */
import { OpeningTree, pgnToSans, type Color, type GameRecord, type Outcome } from './openingTree'

export type Site = 'chesscom' | 'lichess'
export type TimeClass = 'bullet' | 'blitz' | 'rapid' | 'classical' | 'daily'
export const TIME_CLASS_LABEL: Record<TimeClass, string> = {
  bullet: 'Bullet', blitz: 'Blitz', rapid: 'Rapid', classical: 'Classical', daily: 'Daily',
}
export const SITE_TIME_CLASSES: Record<Site, TimeClass[]> = {
  chesscom: ['bullet', 'blitz', 'rapid', 'daily'],
  lichess: ['bullet', 'blitz', 'rapid', 'classical', 'daily'],
}

export interface PlayerRef {
  site: Site
  username: string
}

export interface LoadOptions {
  timeClass: TimeClass
  /** Months of games to use; 0 = all. */
  months: number
  ratedOnly: boolean
}

/** One game, as stored in the cache and in exported files. */
export interface RawGame {
  white: string
  black: string
  whiteRating?: number
  blackRating?: number
  result: '1-0' | '0-1' | '1/2-1/2'
  sans: string[]
  /** Unix seconds. */
  endTime: number
  timeClass: TimeClass
  rated: boolean
  url?: string
}

export interface RatingStats {
  rating?: number
  best?: number
  win?: number
  loss?: number
  draw?: number
  games?: number
}

export interface Profile {
  /** Username with the player's own capitalisation. */
  displayName: string
  avatar?: string
  title?: string
  /** ISO country code, e.g. "US". */
  country?: string
  name?: string
  url?: string
  /** Unix seconds. */
  joined?: number
  followers?: number
  streamer?: boolean
  stats: Partial<Record<TimeClass, RatingStats>>
}

export interface PlayerData {
  ref: PlayerRef
  profile: Profile
  options: LoadOptions
  white: OpeningTree
  black: OpeningTree
  /** Kept games, newest first. */
  games: GameRecord[]
  /** Rating in the loaded time control: from the profile, else the newest game. */
  rating?: number
  /** Where the games came from this time. */
  from: 'network' | 'cache' | 'file' | 'mixed'
  /** The kept games in raw form, for export. */
  raw: RawGame[]
}

/** chess.com's and Lichess's split by estimated game length (base + 40 x increment). */
export function timeClassOf(timeControl: string | undefined): TimeClass {
  if (!timeControl || timeControl === '-' || timeControl.includes('/')) return 'daily'
  const [base, inc = '0'] = timeControl.split('+')
  const total = Number(base) + 40 * Number(inc)
  if (!Number.isFinite(total)) return 'daily'
  if (total < 180) return 'bullet'
  if (total < 600) return 'blitz'
  if (total < 1500) return 'rapid'
  return 'classical'
}

export function monthCutoff(months: number, now = Date.now()): number {
  if (!months) return 0
  const d = new Date(now)
  return Date.UTC(d.getUTCFullYear(), d.getUTCMonth() - (months - 1), 1) / 1000
}

function outcome(game: RawGame, color: Color): Outcome {
  if (game.result === '1/2-1/2') return 'draw'
  return (game.result === '1-0') === (color === 'white') ? 'win' : 'loss'
}

/** Builds the player model from raw games, applying the filters. */
export function buildPlayer(
  ref: PlayerRef,
  profile: Profile,
  raw: RawGame[],
  options: LoadOptions,
  from: PlayerData['from'],
): PlayerData {
  const name = ref.username.toLowerCase()
  const cutoff = monthCutoff(options.months)
  const player: PlayerData = {
    ref,
    profile,
    options,
    white: new OpeningTree('white'),
    black: new OpeningTree('black'),
    games: [],
    from,
    raw: [],
  }
  let newestRating: number | undefined
  for (const g of [...raw].sort((a, b) => b.endTime - a.endTime)) {
    if (g.timeClass !== options.timeClass) continue
    if (options.ratedOnly && !g.rated) continue
    if (g.endTime < cutoff) continue
    const color: Color | null =
      g.white.toLowerCase() === name ? 'white' : g.black.toLowerCase() === name ? 'black' : null
    if (!color || g.sans.length < 2) continue
    const rec: GameRecord = {
      playerColor: color,
      sans: g.sans,
      outcome: outcome(g, color),
      endTime: g.endTime,
      playerRating: color === 'white' ? g.whiteRating : g.blackRating,
      opponentRating: color === 'white' ? g.blackRating : g.whiteRating,
      url: g.url,
      timeClass: g.timeClass,
    }
    if (!(color === 'white' ? player.white : player.black).addGame(rec)) continue
    player.games.push(rec)
    player.raw.push(g)
    newestRating ??= rec.playerRating
  }
  player.rating = profile.stats[options.timeClass]?.rating ?? newestRating
  return player
}

// ---------- PGN export and import ----------

const tag = (k: string, v: string | number | undefined) => (v === undefined ? '' : `[${k} "${String(v).replace(/"/g, "'")}"]\n`)

export function movetext(sans: string[]): string {
  return sans.map((s, i) => (i % 2 === 0 ? `${i / 2 + 1}. ${s}` : s)).join(' ')
}

export function toPgn(g: RawGame): string {
  const d = new Date(g.endTime * 1000)
  const date = `${d.getUTCFullYear()}.${String(d.getUTCMonth() + 1).padStart(2, '0')}.${String(d.getUTCDate()).padStart(2, '0')}`
  return (
    tag('Event', `${g.rated ? 'Rated' : 'Casual'} ${g.timeClass} game`) +
    tag('Site', g.url) +
    tag('Date', date) +
    tag('White', g.white) +
    tag('Black', g.black) +
    tag('Result', g.result) +
    tag('WhiteElo', g.whiteRating) +
    tag('BlackElo', g.blackRating) +
    tag('EndTime', g.endTime) +
    tag('PhantomTimeClass', g.timeClass) +
    `\n${movetext(g.sans)} ${g.result}\n`
  )
}

/** Parses a multi-game PGN (chess.com, Lichess or our own export). Games from a set-up position are skipped. */
export function fromPgn(text: string): RawGame[] {
  const games: RawGame[] = []
  const chunks = text.replace(/\r/g, '').split(/\n\s*\n(?=\[)/)
  for (const chunk of chunks) {
    const headers: Record<string, string> = {}
    for (const m of chunk.matchAll(/^\[(\w+)\s+"([^"]*)"\]/gm)) headers[m[1]] = m[2]
    if (!headers.White || !headers.Black) continue
    if (headers.SetUp === '1' || (headers.Variant && headers.Variant.toLowerCase() !== 'standard')) continue
    const result = headers.Result
    if (result !== '1-0' && result !== '0-1' && result !== '1/2-1/2') continue
    const sans = pgnToSans(chunk)
    const dateStr = (headers.UTCDate ?? headers.EndDate ?? headers.Date ?? '').replace(/\./g, '-')
    const parsed = Date.parse(`${dateStr}T${headers.UTCTime ?? headers.EndTime?.split(' ')[0] ?? '00:00:00'}Z`)
    const endTime = headers.EndTime && /^\d+$/.test(headers.EndTime)
      ? Number(headers.EndTime)
      : Number.isFinite(parsed) ? Math.floor(parsed / 1000) : 0
    const event = (headers.Event ?? '').toLowerCase()
    games.push({
      white: headers.White,
      black: headers.Black,
      whiteRating: Number(headers.WhiteElo) || undefined,
      blackRating: Number(headers.BlackElo) || undefined,
      result,
      sans,
      endTime,
      timeClass: (headers.PhantomTimeClass as TimeClass) || timeClassOf(headers.TimeControl),
      rated: !event.includes('casual'),
      url: headers.Link ?? (headers.Site?.startsWith('http') ? headers.Site : undefined),
    })
  }
  return games
}

/** The most common opponent-independent name in a PGN: whose games these are. */
export function likelyOwner(games: RawGame[]): string | undefined {
  const n = new Map<string, number>()
  for (const g of games) for (const p of [g.white, g.black]) n.set(p.toLowerCase(), (n.get(p.toLowerCase()) ?? 0) + 1)
  let best: string | undefined
  let count = 0
  for (const [k, v] of n) if (v > count) [best, count] = [k, v]
  return count > games.length / 2 ? best : undefined
}

export const sitesLabel: Record<Site, string> = { chesscom: 'chess.com', lichess: 'Lichess' }
