import { expect, it } from 'vitest'
import { material } from '../src/lib/material'

it('lists captured pieces and the balance', () => {
  expect(material('rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1'))
    .toEqual({ capturedByWhite: [], capturedByBlack: [], diff: 0 })
  // White has taken a knight and a pawn, Black a bishop
  const m = material('r1bqkbnr/ppp1pppp/8/8/8/8/PPPPPPPP/RN1QKBNR w KQkq - 0 5')
  expect(m.capturedByWhite).toEqual(['n', 'p'])
  expect(m.capturedByBlack).toEqual(['b'])
  expect(m.diff).toBe(1)
})

it('ignores promotions when counting captures', () => {
  const m = material('QQ5k/8/8/8/8/8/8/7K w - - 0 60')
  expect(m.capturedByBlack).toEqual(['p', 'p', 'p', 'p', 'p', 'p', 'p', 'p', 'r', 'r', 'b', 'b', 'n', 'n'].sort((a, b) => 'qrbnp'.indexOf(a) - 'qrbnp'.indexOf(b)))
  expect(m.diff).toBe(18)
})
