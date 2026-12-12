import { useEffect, useRef } from 'react'
import { Chessground } from 'chessground'
import type { Api } from 'chessground/api'
import type { Key } from 'chessground/types'
import type { DrawShape } from 'chessground/draw'
import { Chess, SQUARES } from 'chess.js'
import 'chessground/assets/chessground.base.css'
import 'chessground/assets/chessground.cburnett.css'

export interface BoardProps {
  fen: string
  orientation: 'white' | 'black'
  /** Side the user may move now, or undefined when they can't move. */
  movable?: 'white' | 'black'
  lastMove?: [string, string]
  shapes?: DrawShape[]
  /** Change to force the board back to `fen` (e.g. after a cancelled promotion). */
  version?: number
  onMove?: (from: string, to: string) => void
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

export function Board({ fen, orientation, movable, lastMove, shapes, version, onMove }: BoardProps) {
  const el = useRef<HTMLDivElement>(null)
  const api = useRef<Api | null>(null)
  const onMoveRef = useRef(onMove)
  const shapesRef = useRef<DrawShape[]>([])
  useEffect(() => {
    onMoveRef.current = onMove
  })
  // Arrows drawn while the board has no size (hidden, or not laid out yet) get NaN coordinates.
  const visible = () => {
    const box = el.current?.isConnected ? el.current.getBoundingClientRect() : null
    return !!box && box.width > 0 && box.height > 0
  }
  const drawShapes = () => {
    const cg = api.current
    if (!cg) return
    if (visible()) cg.setAutoShapes(shapesRef.current)
    else cg.state.drawable.autoShapes = [] // no render: it would measure a zero-size board
  }

  useEffect(() => {
    api.current = Chessground(el.current!, {
      animation: { duration: 180 },
      highlight: { lastMove: true, check: true },
      premovable: { enabled: false },
      draggable: { showGhost: true },
      drawable: { enabled: true },
      movable: { free: false, showDests: true, events: { after: (o, d) => onMoveRef.current?.(o, d) } },
    })
    // chessground caches the board's position; recompute it when layout moves the board
    // React detaches the element before this effect's cleanup runs, so skip boards that aren't laid out.
    const ro = new ResizeObserver(() => {
      if (!visible()) return
      api.current?.redrawAll()
      drawShapes()
    })
    ro.observe(el.current!)
    ro.observe(document.body)
    return () => {
      ro.disconnect()
      if (api.current) api.current.state.drawable.autoShapes = []
      api.current?.destroy()
    }
  }, []) // eslint-disable-line react-hooks/exhaustive-deps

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
    api.current?.selectSquare(null)
  }, [fen, orientation, movable, lastMove?.[0], lastMove?.[1], version]) // eslint-disable-line react-hooks/exhaustive-deps

  useEffect(() => {
    shapesRef.current = shapes ?? []
    drawShapes()
  }, [shapes, fen]) // eslint-disable-line react-hooks/exhaustive-deps

  return <div className="board" ref={el} data-testid="board" />
}
