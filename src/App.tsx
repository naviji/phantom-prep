import { useCallback, useEffect, useRef, useState } from 'react'
import { Logo } from './components/ui'
import { Home } from './screens/Home'
import { LoadingPanel } from './screens/Loading'
import { Opponent } from './screens/Opponent'
import { GameScreen } from './screens/Game'
import { phantomSeat } from './screens/game/dialogs'
import { useLoader } from './game/useLoader'
import type { ClockSetting } from './game/useGame'
import type { Seat, Seats } from './game/seats'
import { DEFAULT_SETTINGS, type BotSettings } from './bot/phantom'
import { Maia, type MaiaStatus } from './maia/maia'
import { Stockfish } from './engine/stockfish'
import { clampRating } from './maia/encode'
import { SITE_TIME_CLASSES, type LoadOptions, type PlayerData, type Site, type TimeClass } from './tree/games'
import { exportJson, exportPgn, importPlayer } from './tree/player'
import type { Color } from './tree/openingTree'
import { pref, rememberPlayer, setPref } from './data/notable'
import { cacheClear } from './lib/cache'

type Screen = 'home' | 'opponent' | 'game'

function download(name: string, text: string, type: string) {
  const url = URL.createObjectURL(new Blob([text], { type }))
  const a = document.createElement('a')
  a.href = url
  a.download = name
  a.click()
  setTimeout(() => URL.revokeObjectURL(url), 1000)
}

export default function App() {
  const [screen, setScreen] = useState<Screen>('home')
  const [site, setSite] = useState<Site>(() => pref('site', 'chesscom'))
  const [username, setUsername] = useState(() => pref('username', ''))
  const [options, setOptions] = useState<LoadOptions>(() => pref('options', { timeClass: 'rapid', months: 12, ratedOnly: true }))
  const [player, setPlayer] = useState<PlayerData | null>(null)
  const [homeError, setHomeError] = useState<string>()
  const loader = useLoader()

  const [userColor, setUserColor] = useState<Color | 'random'>('white')
  const [clock, setClock] = useState<ClockSetting | null>(() => pref('clock', null))
  const [speed, setSpeed] = useState<'instant' | 'human'>(() => pref('speed', 'human'))
  const [settings, setSettings] = useState<BotSettings>(() => ({ ...DEFAULT_SETTINGS, ...pref('settings', {}) }))
  const [userRating, setUserRating] = useState(() => pref('userRating', 1500))
  const [seats, setSeats] = useState<Seats>({ white: { kind: 'human' }, black: { kind: 'human' } })
  const [gameKey, setGameKey] = useState(0)
  const [startFen, setStartFen] = useState<string | undefined>()
  const [toastText, setToastText] = useState<string | null>(null)

  useEffect(() => setPref('site', site), [site])
  useEffect(() => setPref('options', options), [options])
  useEffect(() => setPref('clock', clock), [clock])
  useEffect(() => setPref('speed', speed), [speed])
  useEffect(() => setPref('settings', settings), [settings])
  useEffect(() => setPref('userRating', userRating), [userRating])
  useEffect(() => {
    window.scrollTo(0, 0)
  }, [screen])

  // ---- engines, created on first use ----
  const [maiaStatus, setMaiaStatus] = useState<MaiaStatus>({ state: 'idle' })
  const maiaRef = useRef<Maia | null>(null)
  const startMaia = useCallback(() => {
    if (!maiaRef.current) maiaRef.current = new Maia(setMaiaStatus)
  }, [])
  const retryMaia = useCallback(() => {
    maiaRef.current?.terminate()
    maiaRef.current = new Maia(setMaiaStatus)
  }, [])
  const maia = useCallback(() => {
    startMaia()
    return maiaRef.current!
  }, [startMaia])
  const sfRef = useRef<Stockfish | null>(null)
  const stockfish = useCallback(() => (sfRef.current ??= new Stockfish()), [])
  const analysisRef = useRef<Stockfish | null>(null)
  const analysisEngine = useCallback(() => (analysisRef.current ??= new Stockfish()), [])
  useEffect(
    () => () => {
      maiaRef.current?.terminate()
      sfRef.current?.terminate()
      analysisRef.current?.terminate()
    },
    [],
  )

  const toastTimer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined)
  const toast = useCallback((text: string) => {
    setToastText(text)
    clearTimeout(toastTimer.current)
    toastTimer.current = setTimeout(() => setToastText(null), 2500)
  }, [])

  const opened = (p: PlayerData) => {
    setPlayer(p)
    setUserRating((r) => (pref('userRating', null) === null ? clampRating(p.rating ?? r) : r))
    // face the colour they have more games with, where their tree is deepest
    setUserColor(p.black.games >= p.white.games ? 'white' : 'black')
    if (p.from !== 'file') rememberPlayer({ site: p.ref.site, username: p.ref.username, displayName: p.profile.displayName, avatar: p.profile.avatar, title: p.profile.title })
    setScreen('opponent')
    const url = new URL(location.href)
    url.search = p.from === 'file' ? '' : `?site=${p.ref.site}&u=${encodeURIComponent(p.ref.username)}&tc=${p.options.timeClass}`
    history.replaceState(null, '', url)
  }

  const play = async (s: Site, u: string, tc?: TimeClass) => {
    setHomeError(undefined)
    setSite(s)
    setUsername(u)
    setPref('username', u)
    const opts = { ...options, timeClass: tc ?? options.timeClass }
    if (!SITE_TIME_CLASSES[s].includes(opts.timeClass)) opts.timeClass = 'blitz'
    setOptions(opts)
    startMaia() // download the model while the games load
    const p = await loader.load(s, u, opts)
    if (p) opened(p)
  }
  useEffect(() => {
    if (loader.state.status === 'error') setHomeError(loader.state.message)
  }, [loader.state])

  // links like ?site=lichess&u=drnykterstein&tc=bullet open that player
  useEffect(() => {
    const q = new URLSearchParams(location.search)
    const u = q.get('u')
    if (u) {
      const s = (q.get('site') === 'lichess' ? 'lichess' : 'chesscom') as Site
      const tc = q.get('tc') as TimeClass | null
      void play(s, u, tc && SITE_TIME_CLASSES[s].includes(tc) ? tc : undefined)
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])

  const importFile = async (f: File) => {
    setHomeError(undefined)
    try {
      const p = importPlayer(await f.text(), options, username)
      startMaia()
      opened(p)
    } catch (e) {
      setHomeError(e instanceof Error ? e.message : String(e))
    }
  }

  const startGame = (fen?: string) => {
    if (!player) return
    setStartFen(fen)
    const color: Color = userColor === 'random' ? (Math.random() < 0.5 ? 'white' : 'black') : userColor
    const phantom = phantomSeat(player)
    setSeats(color === 'white' ? { white: { kind: 'human' }, black: phantom } : { white: phantom, black: { kind: 'human' } })
    setGameKey((k) => k + 1)
    setScreen('game')
  }

  const exportGames = (kind: 'json' | 'pgn', p: PlayerData | null = player) => {
    if (!p) return
    const base = `${p.ref.username}-${p.options.timeClass}`
    if (kind === 'json') download(`${base}.phantom.json`, exportJson(p), 'application/json')
    else download(`${base}.pgn`, exportPgn(p), 'application/x-chess-pgn')
    toast(`Saved ${p.raw.length} games`)
  }

  const setSeat = (c: Color, s: Seat) => setSeats((ss) => ({ ...ss, [c]: s }))
  // the phantom on the board, for exports from the game screen
  const boardPhantom = seats.white.kind === 'phantom' ? seats.white.player : seats.black.kind === 'phantom' ? seats.black.player : player

  const goHome = () => {
    loader.cancel()
    setScreen('home')
    history.replaceState(null, '', location.pathname)
  }

  return (
    <div className={`app screen-${screen}`}>
      <header className="topbar">
        <button className="brand" onClick={goHome} aria-label="Phantom Prep home">
          <Logo size={30} />
          <span className="brand-name">Phantom Prep</span>
        </button>
        {screen === 'game' && (
          <button className="btn-secondary topbar-new" onClick={goHome}>New opponent</button>
        )}
      </header>

      <main className="main">
        {loader.state.status === 'loading' && screen === 'home' ? (
          <div className="loading-screen">
            <LoadingPanel state={loader.state} maia={maiaStatus} timeClass={options.timeClass} onCancel={loader.cancel} />
          </div>
        ) : screen === 'home' ? (
          <Home
            site={site}
            setSite={setSite}
            options={options}
            setOptions={setOptions}
            username={username}
            setUsername={setUsername}
            error={homeError}
            onPlay={play}
            onImport={importFile}
          />
        ) : screen === 'opponent' && player ? (
          <Opponent
            player={player}
            phantomRating={clampRating(player.rating ?? 1500)}
            userColor={userColor}
            setUserColor={setUserColor}
            clock={clock}
            setClock={setClock}
            speed={speed}
            setSpeed={setSpeed}
            onPlay={(fen) => startGame(fen)}
            onBack={goHome}
            onExport={(k) => exportGames(k)}
          />
        ) : screen === 'game' ? (
          <GameScreen
            seats={seats}
            setSeat={setSeat}
            settings={settings}
            setSettings={setSettings}
            userRating={userRating}
            setUserRating={(r) => {
              setUserRating(r)
              setPref('userRating', r)
            }}
            speed={speed}
            setSpeed={setSpeed}
            clock={clock}
            options={boardPhantom?.options ?? options}
            maia={maia}
            maiaStatus={maiaStatus}
            startMaia={startMaia}
            retryMaia={retryMaia}
            stockfish={stockfish}
            analysisEngine={analysisEngine}
            gameKey={gameKey}
            startFen={startFen}
            onRematch={() => setGameKey((k) => k + 1)}
            onSwapSides={() => setSeats((s) => ({ white: s.black, black: s.white }))}
            onSwitchSides={() => {
              setSeats((s) => ({ white: s.black, black: s.white }))
              setGameKey((k) => k + 1)
            }}
            onNewOpponent={goHome}
            onExport={(k) => exportGames(k, boardPhantom)}
            onClearCache={async () => {
              await cacheClear()
              toast('Saved games cleared')
            }}
            toast={toast}
          />
        ) : null}
      </main>

      {screen === 'home' && (
        <footer className="footer muted small">
          Opening trees adapted from <a href="https://github.com/openingtree/openingtree">OpeningTree</a>; human-like
          moves from <a href="https://github.com/CSSLab/maia-platform-frontend">CSSLab's Maia</a>; engine{' '}
          <a href="https://github.com/nmrugg/stockfish.js">Stockfish.js</a>. GPL-3.0.{' '}
          <a href="https://github.com/naviji/phantom-prep">Source</a>. Not affiliated with chess.com or Lichess.
        </footer>
      )}
      {toastText && <div className="toast" role="status">{toastText}</div>}
    </div>
  )
}
