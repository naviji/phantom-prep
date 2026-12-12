/**
 * Chooses the phantom's move: from the player's own games while the position
 * has enough history, and from Maia at the player's rating after that.
 */
import type { OpeningTree, MoveStats } from '../tree/openingTree'

export interface BotSettings {
  /**
   * Games the player must have reached a position in before the tree is
   * trusted there; below this the history is too thin and Maia plays.
   */
  minGames: number
  /** Maia moves below this probability are never sampled. */
  maiaFloor: number
  /** Always play Maia's top move instead of sampling. */
  maiaTopMove: boolean
}

export const DEFAULT_SETTINGS: BotSettings = { minGames: 2, maiaFloor: 0.05, maiaTopMove: false }

export interface Candidate {
  uci: string
  san?: string
  /** Probability the bot gave this move. */
  p: number
  stats?: MoveStats
}

export type Decision =
  | { source: 'tree'; uci: string; san: string; candidates: Candidate[]; games: number }
  | { source: 'maia'; uci: string; candidates: Candidate[]; reason: 'unseen' | 'thin'; games: number }

/** Picks an item with probability proportional to its weight. `rand` is in [0, 1). */
export function weightedPick<T>(items: T[], weight: (t: T) => number, rand: number): T {
  const total = items.reduce((s, t) => s + weight(t), 0)
  let x = rand * total
  for (const t of items) {
    x -= weight(t)
    if (x < 0) return t
  }
  return items[items.length - 1]
}

/** The tree's move distribution here, or null if the history is too thin. */
export function treeChoice(tree: OpeningTree, fen: string, settings: BotSettings) {
  const moves = tree.movesAt(fen)
  const games = moves.reduce((s, m) => s + m.stats.count, 0)
  if (!moves.length || games < settings.minGames) return { moves: null, games }
  return {
    games,
    moves: moves.map((m) => ({ uci: m.uci, san: m.san, p: m.stats.count / games, stats: m.stats })),
  }
}

/** Maia's policy reduced to the moves the bot may sample, renormalised. */
export function maiaCandidates(policy: Record<string, number>, settings: BotSettings): Candidate[] {
  const sorted = Object.entries(policy).sort((a, b) => b[1] - a[1])
  if (!sorted.length) return []
  if (settings.maiaTopMove) return [{ uci: sorted[0][0], p: 1 }]
  const kept = sorted.filter(([, p], i) => i === 0 || p >= settings.maiaFloor)
  const sum = kept.reduce((s, [, p]) => s + p, 0)
  return kept.map(([uci, p]) => ({ uci, p: p / sum }))
}

export async function chooseMove(
  tree: OpeningTree,
  fen: string,
  maia: (fen: string) => Promise<Record<string, number>>,
  settings: BotSettings,
  rand: () => number = Math.random,
): Promise<Decision> {
  const fromTree = treeChoice(tree, fen, settings)
  if (fromTree.moves) {
    const pick = weightedPick(fromTree.moves, (c) => c.p, rand())
    return { source: 'tree', uci: pick.uci, san: pick.san, candidates: fromTree.moves, games: fromTree.games }
  }
  const candidates = maiaCandidates(await maia(fen), settings)
  if (!candidates.length) throw new Error('No legal moves')
  const pick = weightedPick(candidates, (c) => c.p, rand())
  return {
    source: 'maia',
    uci: pick.uci,
    candidates,
    reason: fromTree.games ? 'thin' : 'unseen',
    games: fromTree.games,
  }
}
