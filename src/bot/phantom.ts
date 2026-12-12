/**
 * Chooses a phantom's move: from the player's own games while the position
 * has enough history, and from Maia at the player's rating after that.
 */
import type { OpeningTree, MoveStats } from '../tree/openingTree'

export interface BotSettings {
  /**
   * Games the player must have reached a position in before the tree is
   * trusted there; below this the history is too thin and Maia plays.
   */
  minGames: number
  /**
   * How adventurous the dice are. 0: always the most played (or most likely)
   * move. 1: exactly the player's frequencies. 2: flatter, so rarer moves
   * come up more often than they did for real.
   */
  variety: number
  /** Maia moves below this probability are never sampled. */
  maiaFloor: number
}

export const DEFAULT_SETTINGS: BotSettings = { minGames: 2, variety: 1, maiaFloor: 0.05 }

export interface Candidate {
  uci: string
  san?: string
  /** Probability the bot gave this move. */
  p: number
  stats?: MoveStats
}

export type Decision =
  | { source: 'tree'; uci: string; san: string; candidates: Candidate[]; games: number }
  | { source: 'maia'; uci: string; candidates: Candidate[]; reason: 'unseen' | 'thin'; games: number; topP: number }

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

/**
 * Reshapes a distribution by `variety` (see BotSettings) and renormalises.
 * Items must be sorted most likely first.
 */
export function applyVariety<T extends { p: number }>(items: T[], variety: number): T[] {
  if (!items.length) return items
  if (variety <= 0.001) return [{ ...items[0], p: 1 }, ...items.slice(1).map((c) => ({ ...c, p: 0 }))]
  const w = items.map((c) => Math.pow(c.p, 1 / variety))
  const sum = w.reduce((a, b) => a + b, 0)
  return items.map((c, i) => ({ ...c, p: w[i] / sum }))
}

/** The tree's move distribution here, or null if the history is too thin. */
export function treeChoice(tree: OpeningTree, fen: string, settings: BotSettings) {
  const moves = tree.movesAt(fen)
  const games = moves.reduce((s, m) => s + m.stats.count, 0)
  if (!moves.length || games < settings.minGames) return { moves: null, games }
  const raw = moves.map((m) => ({ uci: m.uci, san: m.san, p: m.stats.count / games, stats: m.stats }))
  return { games, moves: applyVariety(raw, settings.variety) }
}

/** Maia's policy reduced to the moves the bot may sample. */
export function maiaCandidates(policy: Record<string, number>, settings: BotSettings): Candidate[] {
  const sorted = Object.entries(policy).sort((a, b) => b[1] - a[1])
  if (!sorted.length) return []
  const kept = sorted.filter(([, p], i) => i === 0 || p >= settings.maiaFloor)
  const sum = kept.reduce((s, [, p]) => s + p, 0)
  return applyVariety(kept.map(([uci, p]) => ({ uci, p: p / sum })), settings.variety)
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
  const policy = await maia(fen)
  const candidates = maiaCandidates(policy, settings)
  if (!candidates.length) throw new Error('No legal moves')
  const pick = weightedPick(candidates, (c) => c.p, rand())
  return {
    source: 'maia',
    uci: pick.uci,
    candidates,
    reason: fromTree.games ? 'thin' : 'unseen',
    games: fromTree.games,
    topP: Math.max(...Object.values(policy)),
  }
}
