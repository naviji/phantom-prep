import type { ReactNode } from 'react'
import type { MaiaStatus } from '../maia/maia'

type IconProps = { size?: number }
const svg = (path: ReactNode, viewBox = '0 0 24 24') =>
  function Icon({ size = 20 }: IconProps) {
    return (
      <svg width={size} height={size} viewBox={viewBox} fill="none" stroke="currentColor" strokeWidth={2.2}
        strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
        {path}
      </svg>
    )
  }

export const Icons = {
  plus: svg(<path d="M12 5v14M5 12h14" />),
  undo: svg(<><path d="M9 14 4 9l5-5" /><path d="M4 9h10.5a5.5 5.5 0 0 1 0 11H11" /></>),
  prev: svg(<path d="m15 18-6-6 6-6" />),
  next: svg(<path d="m9 18 6-6-6-6" />),
  first: svg(<><path d="m17 18-6-6 6-6" /><path d="M7 6v12" /></>),
  last: svg(<><path d="m7 18 6-6-6-6" /><path d="M17 6v12" /></>),
  flip: svg(<><path d="M7 4v16M7 4 3 8M7 4l4 4" /><path d="M17 20V4m0 16-4-4m4 4 4-4" /></>),
  flag: svg(<><path d="M4 22V4" /><path d="M4 4h12l-2 4 2 4H4" /></>),
  book: svg(<><path d="M4 19.5A2.5 2.5 0 0 1 6.5 17H20V3H6.5A2.5 2.5 0 0 0 4 5.5z" /><path d="M4 19.5A2.5 2.5 0 0 0 6.5 22H20v-5" /></>),
  cog: svg(<><circle cx="12" cy="12" r="3" /><path d="M19.4 15a1.7 1.7 0 0 0 .3 1.8l.1.1a2 2 0 1 1-2.8 2.8l-.1-.1a1.7 1.7 0 0 0-1.8-.3 1.7 1.7 0 0 0-1 1.5V21a2 2 0 1 1-4 0v-.1a1.7 1.7 0 0 0-1.1-1.5 1.7 1.7 0 0 0-1.8.3l-.1.1a2 2 0 1 1-2.8-2.8l.1-.1a1.7 1.7 0 0 0 .3-1.8 1.7 1.7 0 0 0-1.5-1H3a2 2 0 1 1 0-4h.1a1.7 1.7 0 0 0 1.5-1.1 1.7 1.7 0 0 0-.3-1.8l-.1-.1a2 2 0 1 1 2.8-2.8l.1.1a1.7 1.7 0 0 0 1.8.3H9a1.7 1.7 0 0 0 1-1.5V3a2 2 0 1 1 4 0v.1a1.7 1.7 0 0 0 1 1.5 1.7 1.7 0 0 0 1.8-.3l.1-.1a2 2 0 1 1 2.8 2.8l-.1.1a1.7 1.7 0 0 0-.3 1.8V9a1.7 1.7 0 0 0 1.5 1H21a2 2 0 1 1 0 4h-.1a1.7 1.7 0 0 0-1.5 1z" /></>),
  list: svg(<><path d="M8 6h13M8 12h13M8 18h13" /><path d="M3 6h.01M3 12h.01M3 18h.01" /></>),
  check: svg(<path d="M20 6 9 17l-5-5" />),
  x: svg(<path d="M18 6 6 18M6 6l12 12" />),
  search: svg(<><circle cx="11" cy="11" r="7" /><path d="m21 21-4.3-4.3" /></>),
  brain: svg(<><path d="M12 5a3 3 0 1 0-5.997.125 4 4 0 0 0-2.526 5.77 4 4 0 0 0 .556 6.588A4 4 0 1 0 12 18Z" /><path d="M12 5a3 3 0 1 1 5.997.125 4 4 0 0 1 2.526 5.77 4 4 0 0 1-.556 6.588A4 4 0 1 1 12 18Z" /><path d="M12 5v13" /></>),
  user: svg(<><circle cx="12" cy="8" r="4" /><path d="M4 21a8 8 0 0 1 16 0" /></>),
  volume: svg(<><path d="M11 5 6 9H2v6h4l5 4z" /><path d="M15.5 8.5a5 5 0 0 1 0 7M19 5a10 10 0 0 1 0 14" /></>),
  mute: svg(<><path d="M11 5 6 9H2v6h4l5 4z" /><path d="m22 9-6 6M16 9l6 6" /></>),
  back: svg(<path d="M19 12H5m7 7-7-7 7-7" />),
  share: svg(<><circle cx="18" cy="5" r="3" /><circle cx="6" cy="12" r="3" /><circle cx="18" cy="19" r="3" /><path d="m8.6 13.5 6.8 4M15.4 6.5l-6.8 4" /></>),
}

/** The site's mark: a pawn fading out, the phantom. */
export function Logo({ size = 28 }: { size?: number }) {
  return (
    <svg width={size} height={size} viewBox="0 0 32 32" aria-hidden="true">
      <defs>
        <linearGradient id="pp-fade" x1="0" y1="0" x2="0" y2="1">
          <stop offset="0" stopColor="#a3d160" />
          <stop offset="1" stopColor="#81b64c" stopOpacity="0.25" />
        </linearGradient>
      </defs>
      <circle cx="16" cy="8.5" r="5" fill="url(#pp-fade)" />
      <path d="M10.5 15.5h11l-1.6 6.5 3.6 5.5H8.5l3.6-5.5z" fill="url(#pp-fade)" />
      <circle cx="14.2" cy="8.2" r="1" fill="#312e2b" />
      <circle cx="17.8" cy="8.2" r="1" fill="#312e2b" />
    </svg>
  )
}

export function Spinner({ size = 18 }: { size?: number }) {
  return <span className="spinner" style={{ width: size, height: size }} role="presentation" />
}

export function ProgressBar({ value, indeterminate }: { value?: number; indeterminate?: boolean }) {
  return (
    <div className={`progress${indeterminate ? ' indeterminate' : ''}`} role="progressbar"
      aria-valuemin={0} aria-valuemax={100} aria-valuenow={indeterminate ? undefined : Math.round((value ?? 0) * 100)}>
      <div style={indeterminate ? undefined : { width: `${Math.round((value ?? 0) * 100)}%` }} />
    </div>
  )
}

// U+FE0E asks for the text glyph; iOS otherwise draws ♟ as an emoji
const PIECE_CHAR: Record<string, string> = { p: '♟\uFE0E', n: '♞\uFE0E', b: '♝\uFE0E', r: '♜\uFE0E', q: '♛\uFE0E' }

export function Captured({ pieces, color, advantage }: { pieces: string[]; color: 'white' | 'black'; advantage: number }) {
  // group identical pieces like chess.com does
  return (
    <span className="captured" aria-label={`${pieces.length} pieces captured`}>
      {pieces.map((p, i) => (
        <span key={i} className={`cap cap-${color}${pieces[i - 1] === p ? ' stack' : ''}`}>{PIECE_CHAR[p]}</span>
      ))}
      {advantage > 0 && <span className="adv">+{advantage}</span>}
    </span>
  )
}

export function MaiaPill({ status, onRetry }: { status: MaiaStatus; onRetry?: () => void }) {
  if (status.state === 'idle') return null
  if (status.state === 'ready')
    return (
      <span className="maia-pill ready" title="Maia, the human-like engine, is ready">
        <Icons.brain size={14} /> Maia ready
      </span>
    )
  if (status.state === 'error')
    return (
      <span className="maia-pill error">
        <Icons.x size={14} /> Maia failed to load
        {onRetry && <button className="link" onClick={onRetry}>Retry</button>}
      </span>
    )
  const pct = status.total ? Math.round((status.loaded / status.total) * 100) : 0
  return (
    <span className="maia-pill loading" title="Maia downloads once, then stays in your browser">
      <Spinner size={12} /> Maia {status.total ? `${pct}%` : 'starting'}
    </span>
  )
}
