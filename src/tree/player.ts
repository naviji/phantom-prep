/** Loads a player from chess.com or Lichess (through the cache), or from a file. */
import { fetchChessComGames, fetchChessComProfile, LoadError, type GamesProgress } from './chessCom'
import { fetchLichessGames, fetchLichessProfile } from './lichess'
import { buildPlayer, fromPgn, likelyOwner, toPgn, type LoadOptions, type PlayerData, type PlayerRef, type Profile, type RawGame, type Site } from './games'

export type LoadStage =
  | { stage: 'profile' }
  | { stage: 'games'; progress: GamesProgress; profile: Profile }
  | { stage: 'tree'; profile: Profile }

export function normalizeUsername(site: Site, raw: string): string {
  // accept pasted profile links too
  const s = raw.trim().replace(/\/+$/, '')
  const fromUrl = s.match(/(?:chess\.com\/(?:member|stats\/\w+\/\w+)\/|lichess\.org\/@\/)([\w-]+)/i)?.[1]
  const name = (fromUrl ?? s).replace(/^@/, '').toLowerCase()
  const valid = site === 'chesscom' ? /^[a-z0-9_-]{3,25}$/ : /^[a-z0-9][a-z0-9_-]{1,29}$/
  if (!valid.test(name)) throw new LoadError(`That doesn't look like a ${site === 'chesscom' ? 'chess.com' : 'Lichess'} username.`)
  return name
}

export async function loadPlayer(
  site: Site,
  rawUsername: string,
  options: LoadOptions,
  onStage: (s: LoadStage) => void,
  signal?: AbortSignal,
): Promise<PlayerData> {
  const username = normalizeUsername(site, rawUsername)
  const ref: PlayerRef = { site, username }
  onStage({ stage: 'profile' })
  const profile = await (site === 'chesscom' ? fetchChessComProfile : fetchLichessProfile)(username, signal)
  const onProgress = (progress: GamesProgress) => onStage({ stage: 'games', progress, profile })
  const { games, fromCache, fetched } = await (site === 'chesscom' ? fetchChessComGames : fetchLichessGames)(
    username, options, onProgress, signal,
  )
  onStage({ stage: 'tree', profile })
  await new Promise((r) => setTimeout(r, 0))
  const from = fetched === 0 && fromCache > 0 ? 'cache' : fromCache > 0 ? 'mixed' : 'network'
  const player = buildPlayer(ref, profile, games, options, from)
  if (!player.games.length) {
    throw new LoadError(
      `${profile.displayName} has no ${options.ratedOnly ? 'rated ' : ''}${options.timeClass} games ${
        options.months ? `in the last ${options.months} months` : 'at all'
      }. Try another time control or a longer period.`,
    )
  }
  return player
}

// ---------- files ----------

export interface GamesFile {
  format: 'phantom-prep-games'
  version: 1
  site: Site
  username: string
  profile: Profile
  games: RawGame[]
}

export function exportJson(player: PlayerData): string {
  const file: GamesFile = {
    format: 'phantom-prep-games',
    version: 1,
    site: player.ref.site,
    username: player.ref.username,
    profile: player.profile,
    games: player.raw,
  }
  return JSON.stringify(file)
}

export function exportPgn(player: PlayerData): string {
  return player.raw.map(toPgn).join('\n')
}

/** Builds a player from an exported .json file or any .pgn of their games. */
export function importPlayer(text: string, options: LoadOptions, usernameHint?: string): PlayerData {
  const trimmed = text.trim()
  if (trimmed.startsWith('{')) {
    const file = JSON.parse(trimmed) as GamesFile
    if (file.format !== 'phantom-prep-games') throw new LoadError('This JSON file is not a Phantom Prep games export.')
    const opts = { ...options, months: 0, timeClass: file.games[0]?.timeClass ?? options.timeClass }
    return withGames(buildPlayer({ site: file.site, username: file.username }, file.profile, file.games, opts, 'file'))
  }
  const parsed = fromPgn(trimmed)
  const isLichess = parsed.some((g) => g.url?.includes('lichess.org'))
  // chess.com calls every game of 10 minutes or more "rapid"
  const games = isLichess ? parsed : parsed.map((g) => (g.timeClass === 'classical' ? { ...g, timeClass: 'rapid' as const } : g))
  if (!games.length) throw new LoadError('No complete standard games were found in that file.')
  const owner = usernameHint?.trim().toLowerCase() || likelyOwner(games)
  if (!owner) throw new LoadError("Couldn't tell whose games these are. Type their username first, then import.")
  const counts = new Map<string, number>()
  for (const g of games) counts.set(g.timeClass, (counts.get(g.timeClass) ?? 0) + 1)
  // use the time control with the most games in the file
  const timeClass = [...counts.entries()].sort((a, b) => b[1] - a[1])[0][0] as LoadOptions['timeClass']
  const site: Site = isLichess ? 'lichess' : 'chesscom'
  const name = games.flatMap((g) => [g.white, g.black]).find((n) => n.toLowerCase() === owner) ?? owner
  return withGames(
    buildPlayer({ site, username: owner }, { displayName: name, stats: {} }, games, { ...options, months: 0, timeClass }, 'file'),
  )
}

function withGames(p: PlayerData): PlayerData {
  if (!p.games.length) throw new LoadError('None of those games could be used.')
  return p
}
