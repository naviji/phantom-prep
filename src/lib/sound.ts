/**
 * Game sounds. Moves, captures, check, the start and the end of a game use
 * Lichess's "sfx" sound set by Enigmahack (AGPLv3+, see
 * public/sound/lichess-sfx/README.md), decoded once with Web Audio so they
 * play without delay. Lichess has no free sound for an illegal move, so that
 * one is still synthesised.
 */
export type SoundKind =
  | 'start' | 'move' | 'move-opponent' | 'capture' | 'castle' | 'check' | 'promote' | 'illegal' | 'lowtime'
  | 'victory' | 'defeat' | 'draw'

const FILES: Partial<Record<SoundKind, string>> = {
  start: 'GenericNotify',
  move: 'Move',
  'move-opponent': 'Move',
  castle: 'Move',
  promote: 'Move',
  capture: 'Capture',
  check: 'Check',
  lowtime: 'LowTime',
  victory: 'Victory',
  defeat: 'Defeat',
  draw: 'Draw',
}
const buffers = new Map<string, AudioBuffer>()
let loading: Promise<void> | null = null

/** Fetches and decodes every sound once; later calls reuse the result. */
function load(a: AudioContext): Promise<void> {
  loading ??= Promise.all(
    [...new Set(Object.values(FILES))].map(async (name) => {
      try {
        const res = await fetch(`${import.meta.env.BASE_URL}sound/lichess-sfx/${name}.mp3`)
        if (!res.ok) return
        buffers.set(name, await a.decodeAudioData(await res.arrayBuffer()))
      } catch {
        /* offline or undecodable: that sound stays silent */
      }
    }),
  ).then(() => undefined)
  return loading
}

function playBuffer(a: AudioContext, name: string) {
  const buf = buffers.get(name)
  if (!buf) return false
  const src = a.createBufferSource()
  src.buffer = buf
  const g = a.createGain()
  g.gain.value = 0.8
  src.connect(g).connect(a.destination)
  src.start()
  return true
}

let ctx: AudioContext | null = null
let enabled = typeof localStorage === 'undefined' || localStorage.getItem('pp-sound') !== 'off'

export const soundEnabled = () => enabled
export function setSoundEnabled(on: boolean) {
  enabled = on
  try {
    localStorage.setItem('pp-sound', on ? 'on' : 'off')
  } catch {
    /* private mode */
  }
}

function audio(): AudioContext | null {
  if (!enabled || typeof AudioContext === 'undefined') return null
  try {
    ctx ??= new AudioContext()
    if (ctx.state === 'suspended') void ctx.resume()
    return ctx
  } catch {
    return null
  }
}

function tone(a: AudioContext, at: number, freq: number, dur: number, gain = 0.12, type: OscillatorType = 'sine') {
  const o = a.createOscillator()
  const g = a.createGain()
  o.type = type
  o.frequency.value = freq
  g.gain.setValueAtTime(0.0001, at)
  g.gain.exponentialRampToValueAtTime(gain, at + 0.015)
  g.gain.exponentialRampToValueAtTime(0.0001, at + dur)
  o.connect(g).connect(a.destination)
  o.start(at)
  o.stop(at + dur + 0.05)
}

export function playSound(kind: SoundKind) {
  const a = audio()
  if (!a) return
  const file = FILES[kind]
  if (file) {
    // the first sound of a session may arrive before the files are decoded
    if (!playBuffer(a, file)) void load(a).then(() => playBuffer(a, file))
    return
  }
  if (kind === 'illegal') tone(a, a.currentTime + 0.005, 180, 0.12, 0.08, 'square')
}
