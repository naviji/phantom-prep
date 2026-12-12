/** Who plays each side: you, a player's phantom, or Stockfish. Either side can change at any time. */
import type { PlayerData } from '../tree/games'
import type { Color } from '../tree/openingTree'

export type Seat =
  | { kind: 'human' }
  | { kind: 'phantom'; player: PlayerData; /** Rating Maia plays at once out of their book. */ rating: number }
  | { kind: 'stockfish'; /** null = full strength */ elo: number | null }

export type Seats = Record<Color, Seat>

export const STOCKFISH_NAME = 'Stockfish 19'

export function seatName(seat: Seat): string {
  if (seat.kind === 'human') return 'You'
  if (seat.kind === 'stockfish') return STOCKFISH_NAME
  return seat.player.profile.displayName
}

/** The rating Maia should assume for this seat when it is the opponent. */
export function seatRating(seat: Seat, userRating: number): number {
  if (seat.kind === 'human') return userRating
  if (seat.kind === 'stockfish') return seat.elo ?? 2600
  return seat.rating
}

export function opposite(c: Color): Color {
  return c === 'white' ? 'black' : 'white'
}
