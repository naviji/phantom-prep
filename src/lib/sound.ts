/**
 * Game sounds, synthesised with Web Audio so the site ships no audio files
 * (the sounds of chess sites are their own). Each event gets a distinct cue,
 * as players are used to: a wooden tock for a move, a sharper double knock
 * for a capture, a sliding pair for castling, a bright ping for check, a
 * rising chime to start and a two-note bell at the end.
 */
export type SoundKind =
  | 'start' | 'move' | 'move-opponent' | 'capture' | 'castle' | 'check' | 'promote' | 'illegal' | 'end' | 'lowtime'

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

/** A short filtered noise burst: wood on wood. */
function knock(a: AudioContext, at: number, freq: number, gain: number, len = 0.07) {
  const buf = a.createBuffer(1, Math.ceil(a.sampleRate * len), a.sampleRate)
  const d = buf.getChannelData(0)
  for (let i = 0; i < d.length; i++) d[i] = (Math.random() * 2 - 1) * Math.pow(1 - i / d.length, 6)
  const src = a.createBufferSource()
  src.buffer = buf
  const filter = a.createBiquadFilter()
  filter.type = 'bandpass'
  filter.frequency.value = freq
  filter.Q.value = 2.5
  const g = a.createGain()
  g.gain.value = gain
  src.connect(filter).connect(g).connect(a.destination)
  src.start(at)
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
  const t = a.currentTime + 0.005
  switch (kind) {
    case 'move':
      knock(a, t, 1150, 2)
      break
    case 'move-opponent':
      knock(a, t, 950, 2)
      break
    case 'capture':
      knock(a, t, 1500, 2.4)
      knock(a, t + 0.04, 800, 1.8)
      break
    case 'castle':
      knock(a, t, 1100, 1.8)
      knock(a, t + 0.09, 1250, 1.6)
      break
    case 'check':
      knock(a, t, 1200, 1.8)
      tone(a, t + 0.01, 1318.5, 0.18, 0.06, 'triangle')
      break
    case 'promote':
      knock(a, t, 1150, 1.8)
      tone(a, t + 0.02, 784, 0.12, 0.07)
      tone(a, t + 0.1, 1046.5, 0.2, 0.07)
      break
    case 'illegal':
      tone(a, t, 180, 0.12, 0.08, 'square')
      break
    case 'start':
      tone(a, t, 523.25, 0.25, 0.08)
      tone(a, t + 0.09, 783.99, 0.35, 0.08)
      break
    case 'end':
      tone(a, t, 659.25, 0.5, 0.1)
      tone(a, t + 0.16, 523.25, 0.7, 0.1)
      break
    case 'lowtime':
      tone(a, t, 880, 0.08, 0.05, 'square')
      break
  }
}
