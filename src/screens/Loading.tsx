import { PlayerPhoto } from '../components/avatars'
import { Icons, ProgressBar, Spinner } from '../components/ui'
import type { LoaderState } from '../game/useLoader'
import type { MaiaStatus } from '../maia/maia'
import { sitesLabel, TIME_CLASS_LABEL, type TimeClass } from '../tree/games'

type StepState = 'todo' | 'active' | 'done'

function Step({ state, title, detail, children }: { state: StepState; title: string; detail?: string; children?: React.ReactNode }) {
  return (
    <li className={`step ${state}`}>
      <span className="step-mark" aria-hidden="true">
        {state === 'done' ? <Icons.check size={14} /> : state === 'active' ? <Spinner size={14} /> : null}
      </span>
      <div className="step-body">
        <div className="step-title">
          {title}
          {detail && <span className="muted"> · {detail}</span>}
        </div>
        {children}
      </div>
    </li>
  )
}

/** Clear progress for each part of getting a phantom ready. */
export function LoadingPanel({ state, maia, timeClass, onCancel, compact }: {
  state: Extract<LoaderState, { status: 'loading' }>
  maia?: MaiaStatus
  timeClass: TimeClass
  onCancel: () => void
  compact?: boolean
}) {
  const s = state.stage
  const profile = s.stage === 'profile' ? undefined : s.profile
  const games = s.stage === 'games' ? s.progress : undefined
  const gamesState: StepState = s.stage === 'profile' ? 'todo' : s.stage === 'games' ? 'active' : 'done'
  const pct = games?.total ? games.done / games.total : undefined
  const maiaPct = maia?.state === 'loading' && maia.total ? maia.loaded / maia.total : undefined

  return (
    <div className={`loading-panel${compact ? ' compact' : ''}`} role="status" aria-live="polite">
      <div className="loading-who">
        {profile ? (
          <PlayerPhoto src={profile.avatar} seed={state.username} size={compact ? 44 : 72} />
        ) : (
          <span className="skeleton avatar-skeleton" style={{ width: compact ? 44 : 72, height: compact ? 44 : 72 }} />
        )}
        <div>
          <div className="loading-name">
            {profile?.title && <span className="title-badge">{profile.title}</span>}
            {profile?.displayName ?? state.username}
          </div>
          <div className="muted small">
            Summoning their {TIME_CLASS_LABEL[timeClass].toLowerCase()} phantom from {sitesLabel[state.site]}
          </div>
        </div>
      </div>
      <ol className="steps">
        <Step state={s.stage === 'profile' ? 'active' : 'done'} title="Finding the player" />
        <Step
          state={gamesState}
          title="Reading their games"
          detail={
            games
              ? `${games.games.toLocaleString()} ${TIME_CLASS_LABEL[timeClass].toLowerCase()} games${games.cached ? ` · ${games.cached} ${state.site === 'chesscom' ? 'months' : 'games'} saved from last time` : ''}${games.skipped ? ` · ${games.skipped} month${games.skipped === 1 ? '' : 's'} unavailable` : ''}`
              : undefined
          }
        >
          {gamesState === 'active' && (
            <>
              <ProgressBar value={pct} indeterminate={pct === undefined} />
              {games && games.total > 0 && (
                <div className="muted small">Month {Math.min(games.done + 1, games.total)} of {games.total}</div>
              )}
            </>
          )}
        </Step>
        <Step state={s.stage === 'tree' ? 'active' : 'todo'} title="Building their opening tree" />
        {maia && maia.state !== 'idle' && (
          <Step
            state={maia.state === 'ready' ? 'done' : maia.state === 'error' ? 'todo' : 'active'}
            title="Warming up Maia, the human-like engine"
            detail={
              maia.state === 'ready'
                ? 'ready'
                : maia.state === 'error'
                  ? 'failed, will retry'
                  : maia.state === 'loading' && maia.cached
                    ? 'from your browser'
                    : maiaPct !== undefined
                      ? `${Math.round(maia.loaded / 1e6)} of ${Math.round(maia.total / 1e6)} MB, only the first time`
                      : 'starting'
            }
          >
            {maia.state === 'loading' && <ProgressBar value={maiaPct} indeterminate={maiaPct === undefined} />}
          </Step>
        )}
      </ol>
      <button className="btn-secondary" onClick={onCancel}>Cancel</button>
    </div>
  )
}
