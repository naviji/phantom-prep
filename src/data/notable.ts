import type { Site, TimeClass } from '../tree/games'

/**
 * Well-known players whose public games make interesting phantoms. Their
 * avatars and ratings are read live from the sites; nothing here claims to
 * be them: the phantom is built from their public games.
 */
export interface Notable {
  site: Site
  username: string
  label: string
  blurb: string
  timeClass: TimeClass
}

export const NOTABLE: Notable[] = [
  { site: 'chesscom', username: 'hikaru', label: 'Hikaru Nakamura', blurb: 'Speed-chess king', timeClass: 'blitz' },
  { site: 'chesscom', username: 'magnuscarlsen', label: 'Magnus Carlsen', blurb: 'World #1', timeClass: 'blitz' },
  { site: 'chesscom', username: 'gothamchess', label: 'Levy Rozman', blurb: 'GothamChess', timeClass: 'blitz' },
  { site: 'chesscom', username: 'danielnaroditsky', label: 'Daniel Naroditsky', blurb: 'Speedrun legend', timeClass: 'blitz' },
  { site: 'chesscom', username: 'fabianocaruana', label: 'Fabiano Caruana', blurb: 'Elite GM', timeClass: 'blitz' },
  { site: 'chesscom', username: 'firouzja2003', label: 'Alireza Firouzja', blurb: 'Elite GM', timeClass: 'blitz' },
  { site: 'chesscom', username: 'annacramling', label: 'Anna Cramling', blurb: 'Streamer', timeClass: 'blitz' },
  { site: 'chesscom', username: 'alexandrabotez', label: 'Alexandra Botez', blurb: 'BotezLive', timeClass: 'blitz' },
  { site: 'lichess', username: 'drnykterstein', label: 'DrNykterstein', blurb: 'Magnus on Lichess', timeClass: 'bullet' },
  { site: 'lichess', username: 'penguingim1', label: 'Andrew Tang', blurb: 'Bullet wizard', timeClass: 'bullet' },
  { site: 'lichess', username: 'ericrosen', label: 'Eric Rosen', blurb: 'Stafford trapper', timeClass: 'blitz' },
]

export interface Recent {
  site: Site
  username: string
  displayName: string
  avatar?: string
  title?: string
}

const KEY = 'pp-recent'
export function recentPlayers(): Recent[] {
  try {
    return JSON.parse(localStorage.getItem(KEY) ?? '[]') as Recent[]
  } catch {
    return []
  }
}
export function rememberPlayer(r: Recent) {
  const list = [r, ...recentPlayers().filter((x) => !(x.site === r.site && x.username === r.username))].slice(0, 8)
  try {
    localStorage.setItem(KEY, JSON.stringify(list))
  } catch {
    /* private mode */
  }
}

/** Reads and writes a preference in localStorage. */
export function pref<T>(key: string, fallback: T): T {
  try {
    const v = localStorage.getItem(`pp-${key}`)
    return v === null ? fallback : (JSON.parse(v) as T)
  } catch {
    return fallback
  }
}
export function setPref<T>(key: string, value: T) {
  try {
    localStorage.setItem(`pp-${key}`, JSON.stringify(value))
  } catch {
    /* private mode */
  }
}
