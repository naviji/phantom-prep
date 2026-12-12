import { useEffect, useRef, useState } from 'react'
import type { DrawShape } from 'chessground/draw'
import { Board } from '../components/Board'
import { PlayerPhoto } from '../components/avatars'
import { Icons, Logo } from '../components/ui'
import { NOTABLE, recentPlayers, type Notable } from '../data/notable'
import { SITE_TIME_CLASSES, TIME_CLASS_LABEL, sitesLabel, type LoadOptions, type Site, type TimeClass } from '../tree/games'
import { fetchChessComProfile } from '../tree/chessCom'

interface Props {
  site: Site
  setSite: (s: Site) => void
  options: LoadOptions
  setOptions: (o: LoadOptions) => void
  username: string
  setUsername: (u: string) => void
  error?: string
  onPlay: (site: Site, username: string, timeClass?: TimeClass) => void
  onImport: (file: File) => void
}

const TC_ICON: Record<TimeClass, string> = { bullet: '•', blitz: '⚡', rapid: '◷', classical: '♜', daily: '☀' }

// A preview position: the Sicilian, with arrows the way the app draws a player's book
const PREVIEW_FEN = 'rnbqkbnr/pp1ppppp/8/2p5/4P3/5N2/PPPP1PPP/RNBQKB1R b KQkq - 1 2'
const PREVIEW_SHAPES: DrawShape[] = [
  { orig: 'd7', dest: 'd6', brush: 'green', modifiers: { lineWidth: 14 } },
  { orig: 'b8', dest: 'c6', brush: 'green', modifiers: { lineWidth: 8 } },
  { orig: 'e7', dest: 'e6', brush: 'green', modifiers: { lineWidth: 5 } },
]

/** Loads a featured player's avatar from chess.com when the card scrolls into view. */
function NotableCard({ n, onPick }: { n: Notable; onPick: () => void }) {
  const [avatar, setAvatar] = useState<string>()
  const ref = useRef<HTMLButtonElement>(null)
  useEffect(() => {
    if (n.site !== 'chesscom') return
    const el = ref.current
    if (!el || typeof IntersectionObserver === 'undefined') return
    const io = new IntersectionObserver((es) => {
      if (es.some((e) => e.isIntersecting)) {
        io.disconnect()
        fetchChessComProfile(n.username).then((p) => setAvatar(p.avatar)).catch(() => {})
      }
    })
    io.observe(el)
    return () => io.disconnect()
  }, [n])
  return (
    <button ref={ref} className="notable" onClick={onPick} title={`Play ${n.label}'s phantom (${n.timeClass})`}>
      <PlayerPhoto src={avatar} seed={n.username} size={48} />
      <span className="notable-text">
        <strong>{n.label}</strong>
        <span className="muted small">{n.blurb} · {sitesLabel[n.site]}</span>
      </span>
    </button>
  )
}

export function Home({ site, setSite, options, setOptions, username, setUsername, error, onPlay, onImport }: Props) {
  const [more, setMore] = useState(false)
  const recent = recentPlayers()
  const file = useRef<HTMLInputElement>(null)
  const tcs = SITE_TIME_CLASSES[site]

  return (
    <div className="home">
      <section className="hero">
        <div className="hero-copy">
          <h1>
            Play anyone's <span className="accent">phantom</span>.
          </h1>
          <p className="lede">
            Type a chess.com or Lichess username. You'll face a bot that plays their openings, move for move and as
            often as they really play them. Once they're out of their book, it plays like a human at their rating.
          </p>

          <form
            className="search-card"
            onSubmit={(e) => {
              e.preventDefault()
              onPlay(site, username)
            }}
          >
            <div className="seg site-seg" role="tablist" aria-label="Site">
              {(['chesscom', 'lichess'] as Site[]).map((s) => (
                <button type="button" key={s} role="tab" aria-selected={site === s} className={site === s ? 'on' : ''}
                  onClick={() => {
                    setSite(s)
                    if (!SITE_TIME_CLASSES[s].includes(options.timeClass)) setOptions({ ...options, timeClass: 'blitz' })
                  }}>
                  {sitesLabel[s]}
                </button>
              ))}
            </div>
            <label className="search-input">
              <Icons.search size={20} />
              <input
                value={username}
                onChange={(e) => setUsername(e.target.value)}
                placeholder={site === 'chesscom' ? 'chess.com username' : 'Lichess username'}
                aria-label={`${sitesLabel[site]} username`}
                autoComplete="off"
                autoCapitalize="none"
                spellCheck={false}
                enterKeyHint="go"
                required
              />
            </label>
            <div className="tc-chips" role="radiogroup" aria-label="Time control you'll face">
              {tcs.map((tc) => (
                <button type="button" key={tc} role="radio" aria-checked={options.timeClass === tc}
                  className={`chip${options.timeClass === tc ? ' on' : ''}`}
                  onClick={() => setOptions({ ...options, timeClass: tc })}>
                  <span className="chip-icon" aria-hidden="true">{TC_ICON[tc]}</span> {TIME_CLASS_LABEL[tc]}
                </button>
              ))}
            </div>
            {error && <p className="form-error" role="alert">{error}</p>}
            <button className="btn-primary btn-xl" type="submit">
              Play
            </button>
            <button type="button" className="link more-toggle" onClick={() => setMore(!more)} aria-expanded={more}>
              {more ? 'Fewer options' : 'More options'}
            </button>
            {more && (
              <div className="more">
                <label>
                  Games from
                  <select aria-label="Games from" value={options.months}
                    onChange={(e) => setOptions({ ...options, months: Number(e.target.value) })}>
                    <option value={3}>Last 3 months</option>
                    <option value={6}>Last 6 months</option>
                    <option value={12}>Last 12 months</option>
                    <option value={24}>Last 2 years</option>
                    <option value={0}>All time</option>
                  </select>
                </label>
                <label className="check">
                  <input type="checkbox" checked={options.ratedOnly}
                    onChange={(e) => setOptions({ ...options, ratedOnly: e.target.checked })} />
                  Rated games only
                </label>
                <button type="button" className="btn-secondary" onClick={() => file.current?.click()}>
                  Import games from a file…
                </button>
                <input ref={file} type="file" accept=".pgn,.json,application/json,application/x-chess-pgn,text/plain" hidden
                  onChange={(e) => {
                    const f = e.target.files?.[0]
                    if (f) onImport(f)
                    e.target.value = ''
                  }} />
                <p className="muted small">
                  A PGN of anyone's games, or a file you exported from here. Nothing is downloaded.
                </p>
              </div>
            )}
          </form>

          {recent.length > 0 && (
            <div className="recent">
              <h2 className="section-title">Recently played</h2>
              <div className="recent-list">
                {recent.map((r) => (
                  <button key={`${r.site}:${r.username}`} className="recent-chip" onClick={() => onPlay(r.site, r.username)}>
                    <PlayerPhoto src={r.avatar} seed={r.username} size={28} />
                    {r.title && <span className="title-badge">{r.title}</span>}
                    {r.displayName}
                  </button>
                ))}
              </div>
            </div>
          )}
        </div>

        <div className="hero-board" aria-hidden="true">
          <div className="preview-bar"><span className="preview-avatar" /> Their phantom <span className="muted">· from their games</span></div>
          <Board fen={PREVIEW_FEN} orientation="white" shapes={PREVIEW_SHAPES} />
          <div className="preview-caption">
            Arrows show what they really play: thicker means more often.
          </div>
        </div>
      </section>

      <section className="notables">
        <h2 className="section-title">Or take on a famous player</h2>
        <div className="notable-grid">
          {NOTABLE.map((n) => (
            <NotableCard key={`${n.site}:${n.username}`} n={n} onPick={() => onPlay(n.site, n.username, n.timeClass)} />
          ))}
        </div>
        <p className="muted small">Phantoms are built from public games and are not affiliated with these players.</p>
      </section>

      <section className="how">
        <div className="how-step">
          <span className="how-icon"><Icons.book size={22} /></span>
          <h3>Their openings</h3>
          <p>Every move comes from their own games, picked as often as they really pick it.</p>
        </div>
        <div className="how-step">
          <span className="how-icon maia"><Icons.brain size={22} /></span>
          <h3>Their level</h3>
          <p>Once they're out of book, Maia, a neural net trained on human games, plays like a human at their rating.</p>
        </div>
        <div className="how-step">
          <span className="how-icon sf"><Logo size={22} /></span>
          <h3>Swap anyone in</h3>
          <p>Hand either side to a grandmaster's phantom or to Stockfish mid-game, and watch how they'd play it.</p>
        </div>
      </section>
    </div>
  )
}
