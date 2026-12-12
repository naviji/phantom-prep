import { useEffect, useRef } from 'react'
import { Chessground } from 'chessground'
import type { Api } from 'chessground/api'
import type { Key } from 'chessground/types'
import type { DrawShape } from 'chessground/draw'
import { Chess, SQUARES } from 'chess.js'
import 'chessground/assets/chessground.base.css'
import 'chessground/assets/chessground.brown.css'
import 'chessground/assets/chessground.cburnett.css'

export interface BoardProps {
  fen: string
  orientation: 'white' | 'black'
  /** Side the user may move now, or undefined when it is not their turn. */
  movable?: 'white' | 'black'
  lastMove?: [string, string]
  shapes?: DrawShape[]
  onMove: (from: string, to: string) => void
}

function legalDests(fen: string): Map<Key, Key[]> {
  const chess = new Chess(fen)
  const dests = new Map<Key, Key[]>()
  for (const sq of SQUARES) {
    const ms = chess.moves({ square: sq, verbose: true })
    if (ms.length) dests.set(sq, ms.map((m) => m.to))
  }
  return dests
}

export function Board({ fen, orientation, movable, lastMove, shapes, onMove }: BoardProps) {
  const el = useRef<HTMLDivElement>(null)
  const api = useRef<Api | null>(null)
  const onMoveRef = useRef(onMove)
  useEffect(() => {
    onMoveRef.current = onMove
  })

  useEffect(() => {
    api.current = Chessground(el.current!, {
      animation: { duration: 150 },
      highlight: { lastMove: true, check: true },
      premovable: { enabled: false },
      movable: { free: false, showDests: true, events: { after: (o, d) => onMoveRef.current(o, d) } },
    })
    // chessground caches the board's position; recompute it when layout moves the board
    const ro = new ResizeObserver(() => api.current?.redrawAll())
    ro.observe(el.current!)
    ro.observe(document.body)
    return () => {
      ro.disconnect()
      api.current?.destroy()
    }
  }, [])

  useEffect(() => {
    const turn = fen.split(' ')[1] === 'w' ? 'white' : 'black'
    const chess = new Chess(fen)
    api.current?.set({
      fen,
      orientation,
      turnColor: turn,
      check: chess.inCheck() ? turn : false,
      lastMove: lastMove as Key[] | undefined,
      movable: { color: movable, dests: movable ? legalDests(fen) : new Map() },
    })
  }, [fen, orientation, movable, lastMove])

  useEffect(() => {
    api.current?.setAutoShapes(shapes ?? [])
  }, [shapes, fen])

  return <div className="board" ref={el} data-testid="board" />
}
