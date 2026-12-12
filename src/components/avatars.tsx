import { useState } from 'react'
import type { Seat } from '../game/seats'

function hash(s: string): number {
  let h = 2166136261
  for (const ch of s.toLowerCase()) h = Math.imul(h ^ ch.charCodeAt(0), 16777619)
  return h >>> 0
}

/**
 * A cartoon ghost generated from a name, for players without a photo
 * (and every Lichess player, as Lichess has no avatars): its own colour,
 * eyes, mouth and hat, the same every time for the same name.
 */
export function CartoonAvatar({ seed, size = 40 }: { seed: string; size?: number }) {
  const h = hash(seed)
  const hue = h % 360
  const eyes = (h >> 9) % 3
  const mouth = (h >> 11) % 4
  const hat = (h >> 13) % 5
  const blush = (h >> 16) % 2 === 0
  return (
    <svg className="avatar cartoon" width={size} height={size} viewBox="0 0 64 64" aria-hidden="true">
      <rect width="64" height="64" rx="10" fill={`hsl(${hue} 45% 42%)`} />
      <circle cx="52" cy="10" r="14" fill={`hsl(${(hue + 40) % 360} 55% 55%)`} opacity="0.35" />
      {/* ghost body */}
      <path d="M14 58V30a18 18 0 0 1 36 0v28l-6-5-6 5-6-5-6 5-6-5z" fill="#f6f4ee" />
      {eyes === 0 && (<><circle cx="26" cy="31" r="3.2" fill="#2b2a27" /><circle cx="38" cy="31" r="3.2" fill="#2b2a27" /></>)}
      {eyes === 1 && (<><ellipse cx="26" cy="31" rx="3" ry="4.2" fill="#2b2a27" /><ellipse cx="38" cy="31" rx="3" ry="4.2" fill="#2b2a27" /><circle cx="27" cy="29.5" r="1" fill="#fff" /><circle cx="39" cy="29.5" r="1" fill="#fff" /></>)}
      {eyes === 2 && (<><path d="M22.5 31.5q3.5-4 7 0M34.5 31.5q3.5-4 7 0" stroke="#2b2a27" strokeWidth="2.4" fill="none" strokeLinecap="round" /></>)}
      {blush && (<><circle cx="21.5" cy="37" r="2.6" fill="#f2a7a7" opacity="0.8" /><circle cx="42.5" cy="37" r="2.6" fill="#f2a7a7" opacity="0.8" /></>)}
      {mouth === 0 && <path d="M27 39q5 5 10 0" stroke="#2b2a27" strokeWidth="2.4" fill="none" strokeLinecap="round" />}
      {mouth === 1 && <ellipse cx="32" cy="40.5" rx="2.6" ry="3.2" fill="#2b2a27" />}
      {mouth === 2 && <path d="M28 40h8" stroke="#2b2a27" strokeWidth="2.4" strokeLinecap="round" />}
      {mouth === 3 && <path d="M27 39q5 6 10 0z" fill="#2b2a27" />}
      {hat === 1 && <path d="M18 18q14-12 28 0l-2 4H20z" fill={`hsl(${(hue + 180) % 360} 60% 50%)`} />}
      {hat === 2 && (<><rect x="21" y="9" width="22" height="9" rx="2" fill="#2b2a27" /><rect x="16" y="17" width="32" height="3.5" rx="1.5" fill="#2b2a27" /></>)}
      {hat === 3 && <path d="M32 3l5 10 10 1-8 6 3 9-10-6-10 6 3-9-8-6 10-1z" fill="#f5c542" transform="translate(0 -1) scale(1)" opacity="0.95" />}
      {hat === 4 && (<><circle cx="26" cy="31" r="6" fill="none" stroke="#2b2a27" strokeWidth="2" /><circle cx="38" cy="31" r="6" fill="none" stroke="#2b2a27" strokeWidth="2" /><path d="M32 31h0" stroke="#2b2a27" strokeWidth="2" /></>)}
    </svg>
  )
}

export function StockfishAvatar({ size = 40 }: { size?: number }) {
  return (
    <svg className="avatar" width={size} height={size} viewBox="0 0 64 64" aria-hidden="true">
      <rect width="64" height="64" rx="10" fill="#1e5f8c" />
      <path d="M10 33c8-12 22-15 34-8l10-8v30l-10-8c-12 7-26 4-34-6z" fill="#7fd3f7" />
      <circle cx="21" cy="30" r="2.6" fill="#0f2f45" />
      <path d="M30 26q4 6 0 12" stroke="#0f2f45" strokeWidth="2" fill="none" opacity="0.6" />
    </svg>
  )
}

export function YouAvatar({ size = 40 }: { size?: number }) {
  return (
    <svg className="avatar" width={size} height={size} viewBox="0 0 64 64" aria-hidden="true">
      <rect width="64" height="64" rx="10" fill="#5d5b57" />
      <circle cx="32" cy="22" r="10" fill="#a7a6a2" />
      <path d="M17 54c1-11 7-17 15-17s14 6 15 17z" fill="#a7a6a2" />
    </svg>
  )
}

/** A real photo when there is one, else the cartoon. Falls back if the photo fails to load. */
export function PlayerPhoto({ src, seed, size = 40 }: { src?: string; seed: string; size?: number }) {
  const [failed, setFailed] = useState(false)
  if (!src || failed) return <CartoonAvatar seed={seed} size={size} />
  return <img className="avatar" src={src} alt="" width={size} height={size} loading="lazy" onError={() => setFailed(true)} />
}

/** The avatar for whoever sits on a side, with the ghost badge on phantoms. */
export function SeatAvatar({ seat, size = 40 }: { seat: Seat; size?: number }) {
  if (seat.kind === 'human') return <YouAvatar size={size} />
  if (seat.kind === 'stockfish') return <StockfishAvatar size={size} />
  return (
    <span className="avatar-wrap" style={{ width: size, height: size }}>
      <PlayerPhoto src={seat.player.profile.avatar} seed={seat.player.ref.username} size={size} />
      <span className="ghost-badge" title="Phantom: plays from this player's games">
        <svg viewBox="0 0 16 16" width={size > 50 ? 18 : 13} height={size > 50 ? 18 : 13} aria-hidden="true">
          <path d="M3 15V7a5 5 0 0 1 10 0v8l-2-1.5L9.5 15 8 13.5 6.5 15 5 13.5z" fill="#fff" />
          <circle cx="6.3" cy="7.3" r="1" fill="#312e2b" /><circle cx="9.7" cy="7.3" r="1" fill="#312e2b" />
        </svg>
      </span>
    </span>
  )
}

/** Country code to flag emoji; chess.com's made-up codes (XE, XS...) show nothing. */
export function Flag({ code }: { code?: string }) {
  if (!code || !/^[A-Z]{2}$/.test(code) || code.startsWith('X')) return null
  const flag = String.fromCodePoint(...[...code].map((c) => 0x1f1e6 + c.charCodeAt(0) - 65))
  return <span className="flag" title={code}>{flag}</span>
}
