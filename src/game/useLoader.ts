import { useCallback, useRef, useState } from 'react'
import { loadPlayer, type LoadStage } from '../tree/player'
import type { LoadOptions, PlayerData, Site } from '../tree/games'

export type LoaderState =
  | { status: 'idle' }
  | { status: 'loading'; site: Site; username: string; stage: LoadStage }
  | { status: 'error'; site: Site; username: string; message: string }

/** Loads one player at a time; a new load cancels the previous one. */
export function useLoader() {
  const [state, setState] = useState<LoaderState>({ status: 'idle' })
  const ctrl = useRef<AbortController | null>(null)

  const load = useCallback(async (site: Site, username: string, options: LoadOptions): Promise<PlayerData | null> => {
    ctrl.current?.abort()
    const c = new AbortController()
    ctrl.current = c
    setState({ status: 'loading', site, username, stage: { stage: 'profile' } })
    try {
      const p = await loadPlayer(site, username, options, (stage) => {
        if (!c.signal.aborted) setState({ status: 'loading', site, username, stage })
      }, c.signal)
      if (c.signal.aborted) return null
      setState({ status: 'idle' })
      return p
    } catch (e) {
      if (c.signal.aborted) return null
      setState({ status: 'error', site, username, message: e instanceof Error ? e.message : String(e) })
      return null
    }
  }, [])

  const cancel = useCallback(() => {
    ctrl.current?.abort()
    setState({ status: 'idle' })
  }, [])

  return { state, load, cancel }
}
