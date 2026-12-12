import { describe, expect, it } from 'vitest'
import { encodePosition, decodePolicy, mirrorFen, mirrorMove, MAIA_MOVE_COUNT } from '../src/maia/encode'

describe('Maia-3 encoding', () => {
  it('mirrors positions with Black to move', () => {
    expect(mirrorFen('rnbqkbnr/pppppppp/8/8/4P3/8/PPPP1PPP/RNBQKBNR b KQkq e3 0 1'))
      .toBe('rnbqkbnr/pppp1ppp/8/4p3/8/8/PPPPPPPP/RNBQKBNR w KQkq e6 0 1')
    expect(mirrorFen('8/8/8/8/8/8/8/K6k w Kq - 3 40')).toBe('k6K/8/8/8/8/8/8/8 b Qk - 3 40')
    expect(mirrorMove('e7e5')).toBe('e2e4')
    expect(mirrorMove('a2a1q')).toBe('a7a8q')
  })

  it('encodes pieces and legal moves', () => {
    const inp = encodePosition('rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1')
    expect(MAIA_MOVE_COUNT).toBe(4352)
    expect(inp.legal).toHaveLength(20)
    expect(inp.tokens[4 * 12 + 5]).toBe(1) // white king on e1
    expect(inp.tokens[60 * 12 + 11]).toBe(1) // black king on e8
    expect(inp.tokens.reduce((a, b) => a + b, 0)).toBe(32)
  })

  it('decodes the policy back into real moves for Black', () => {
    const inp = encodePosition('rnbqkbnr/pppppppp/8/8/4P3/8/PPPP1PPP/RNBQKBNR b KQkq - 0 1')
    const logits = new Float32Array(MAIA_MOVE_COUNT)
    // e2e4 in the mirrored frame is e7e5 for Black: index 12*64+28
    logits[12 * 64 + 28] = 10
    const pol = decodePolicy(inp, logits)
    expect(Object.keys(pol)).toHaveLength(20)
    expect(pol.e7e5).toBeGreaterThan(0.99)
  })
})
