import { useMemo } from 'react'
import { buildPosition, gameOutcome } from './chess'
import type { GameRecord } from './chess'
import { t, translateReason } from './i18n'
import { IconPlay, IconPuzzle, IconReview, IconSparkles } from './Icons'
import { loadMistakes } from './mistakes'
import { reviewSummary } from './reviewStats'
import type { Language } from './settings'
import { dailyGoal, getTrainingPlan, getTrainingStreak, loadAttempts, loadPuzzleRating } from './trainingData'

const formatDate = new Intl.DateTimeFormat(undefined, { dateStyle: 'medium', timeStyle: 'short' })

interface DashboardProps {
  games: GameRecord[]
  language: Language
  onResumeGame: (game: GameRecord) => void
  onReviewGame: (game: GameRecord) => void
  onQuickStart: (config: { mode: 'local' | 'bot'; elo?: number; depth?: number }) => void
  onOpenTraining: () => void
  onOpenHistory: () => void
  onOpenStudy: () => void
}

function classifyGameForUser(entry: GameRecord): 'win' | 'loss' | 'draw' | 'active' {
  const pos = buildPosition(entry)
  const outcome = gameOutcome(entry, pos)
  if (!outcome) return 'active'
  if (outcome.winner === null) return 'draw'
  const userColor = entry.mode === 'bot' ? entry.playerColor ?? 'w' : 'w'
  return outcome.winner === userColor ? 'win' : 'loss'
}

export function Dashboard({
  games,
  language,
  onResumeGame,
  onReviewGame,
  onQuickStart,
  onOpenTraining,
  onOpenHistory,
  onOpenStudy,
}: DashboardProps) {
  const stats = useMemo(() => {
    let wins = 0
    let draws = 0
    let losses = 0
    let unfinished: GameRecord | null = null
    for (const entry of games) {
      const result = classifyGameForUser(entry)
      if (result === 'active' && !unfinished) unfinished = entry
      else if (result === 'win') wins += 1
      else if (result === 'draw') draws += 1
      else if (result === 'loss') losses += 1
    }
    const completed = wins + draws + losses
    return { total: games.length, completed, wins, draws, losses, unfinished }
  }, [games])

  const { plan, streak, puzzleRating } = useMemo(() => {
    try {
      const attempts = loadAttempts()
      return {
        plan: getTrainingPlan(attempts),
        streak: getTrainingStreak(attempts),
        puzzleRating: loadPuzzleRating(),
      }
    } catch {
      return { plan: { solvedToday: 0, due: [], weaknesses: [] }, streak: 0, puzzleRating: 1200 }
    }
  }, [])

  const dueMistakes = useMemo(
    () => loadMistakes().filter((m) => !m.mastered && m.dueAt <= Date.now()).length,
    [],
  )

  const reviewed = useMemo(() => reviewSummary(), [])
  const recent = games.slice(0, 6)
  const winPct = stats.completed ? (stats.wins / stats.completed) * 100 : 0
  const drawPct = stats.completed ? (stats.draws / stats.completed) * 100 : 0
  const lossPct = stats.completed ? (stats.losses / stats.completed) * 100 : 0
  const puzzlePct = Math.min(100, (plan.solvedToday / dailyGoal) * 100)

  return (
    <div className="page-container">
      <div className="page-header">
        <div className="page-title-group">
          <h1 className="page-title">{t(language, 'dashboardTitle')}</h1>
          <p className="page-subtitle">{t(language, 'dashboardSubtitle')}</p>
        </div>
        <div className="header-actions">
          <button
            type="button"
            className="btn btn-primary"
            onClick={() => onQuickStart({ mode: 'bot', elo: 1400, depth: 8 })}
          >
            <IconPlay size={16} />
            {t(language, 'quickBot1400')}
          </button>
        </div>
      </div>

      {stats.unfinished && (
        <section className="resume-banner" aria-label={t(language, 'resumeGameTitle')}>
          <div className="resume-info">
            <strong>{t(language, 'resumeGameTitle')}</strong>
            <span>
              {stats.unfinished.mode === 'bot'
                ? `${t(language, 'opponentBot')}${stats.unfinished.botElo ? ` ~${stats.unfinished.botElo}` : ''}`
                : t(language, 'opponentLocal')}
              {' · '}
              {stats.unfinished.moves.length} {t(language, 'pliesUnit')}
              {' · '}
              {formatDate.format(new Date(stats.unfinished.updatedAt))}
            </span>
          </div>
          <div className="header-actions">
            <button type="button" className="btn btn-primary btn-sm" onClick={() => onResumeGame(stats.unfinished!)}>
              <IconPlay size={15} />
              {t(language, 'resumeAction')}
            </button>
          </div>
        </section>
      )}

      <section className="stat-strip" aria-label="Statistics">
        <div className="stat-card">
          <span className="stat-label">{t(language, 'statTotalGames')}</span>
          <span className="stat-value">{stats.total}</span>
          <span className="subtle-text">
            {stats.wins}W · {stats.draws}D · {stats.losses}L
          </span>
        </div>

        <div className="stat-card">
          <span className="stat-label">{t(language, 'statRecord')}</span>
          <span className="stat-value">
            {stats.completed ? `${Math.round(winPct)}%` : '—'}
          </span>
          <div className="wdl-bar" aria-hidden="true">
            <div className="wdl-win" style={{ width: `${winPct}%` }} />
            <div className="wdl-draw" style={{ width: `${drawPct}%` }} />
            <div className="wdl-loss" style={{ width: `${lossPct}%` }} />
          </div>
        </div>

        <div className="stat-card">
          <span className="stat-label">{t(language, 'statDailyPuzzles')}</span>
          <span className="stat-value">
            {plan.solvedToday}/{dailyGoal}
          </span>
          <div className="progress-track" aria-hidden="true">
            <div className="progress-fill" style={{ width: `${puzzlePct}%` }} />
          </div>
        </div>

        <div className="stat-card">
          <span className="stat-label">{t(language, 'statPuzzleRating')}</span>
          <span className="stat-value">{puzzleRating}</span>
          <span className="subtle-text">
            {t(language, 'statStreak')}: {streak} {t(language, 'streakDays')}
          </span>
        </div>

        <button
          type="button"
          className="stat-card"
          style={{ textAlign: 'left', cursor: 'pointer' }}
          onClick={onOpenStudy}
        >
          <span className="stat-label">{t(language, 'statDueMistakes')}</span>
          <span className="stat-value">{dueMistakes}</span>
          <span className="subtle-text">
            {reviewed?.enoughEvidence
              ? `${reviewed.largeLosses} / ${reviewed.sampleCount} ${t(language, 'pliesUnit')}`
              : t(language, 'reviewInsightEmpty')}
          </span>
        </button>
      </section>

      <section className="panel" aria-labelledby="quick-play-heading">
        <div className="panel-head">
          <h2 id="quick-play-heading">{t(language, 'quickPlayTitle')}</h2>
        </div>
        <div className="panel-body">
          <div className="quick-actions-grid">
            <button
              type="button"
              className="btn btn-secondary"
              onClick={() => onQuickStart({ mode: 'bot', elo: 1000, depth: 5 })}
            >
              <IconSparkles size={16} />
              {t(language, 'quickBot1000')}
            </button>
            <button
              type="button"
              className="btn btn-secondary"
              onClick={() => onQuickStart({ mode: 'bot', elo: 1400, depth: 8 })}
            >
              <IconSparkles size={16} />
              {t(language, 'quickBot1400')}
            </button>
            <button
              type="button"
              className="btn btn-secondary"
              onClick={() => onQuickStart({ mode: 'bot', elo: 1800, depth: 12 })}
            >
              <IconSparkles size={16} />
              {t(language, 'quickBot1800')}
            </button>
            <button type="button" className="btn btn-secondary" onClick={() => onQuickStart({ mode: 'local' })}>
              <IconPlay size={16} />
              {t(language, 'quickLocal')}
            </button>
            <button type="button" className="btn btn-secondary" onClick={onOpenTraining}>
              <IconPuzzle size={16} />
              {t(language, 'quickPuzzle')}
            </button>
          </div>
        </div>
      </section>

      <div className="dash-grid">
        <section className="panel" aria-labelledby="recent-games-heading">
          <div className="panel-head">
            <h2 id="recent-games-heading">{t(language, 'recentGamesTitle')}</h2>
            {games.length > 0 && (
              <button type="button" className="btn btn-ghost btn-sm" onClick={onOpenHistory}>
                {t(language, 'viewAllHistory')}
              </button>
            )}
          </div>
          {recent.length === 0 ? (
            <div className="panel-body">
              <p className="muted-text">{t(language, 'noGamesYet')}</p>
            </div>
          ) : (
            <div className="game-row-list">
              {recent.map((entry) => {
                const pos = buildPosition(entry)
                const outcome = gameOutcome(entry, pos)
                const cls = classifyGameForUser(entry)
                const badgeClass =
                  cls === 'win'
                    ? 'badge-win'
                    : cls === 'loss'
                    ? 'badge-loss'
                    : cls === 'draw'
                    ? 'badge-draw'
                    : 'badge-active'
                const badgeText = outcome
                  ? outcome.winner === 'w'
                    ? t(language, 'whiteWins')
                    : outcome.winner === 'b'
                    ? t(language, 'blackWins')
                    : t(language, 'draw')
                  : t(language, 'inProgress')
                return (
                  <div className="game-row" key={entry.id}>
                    <div className="game-row-main">
                      <div className="game-row-title">
                        <span className={`badge ${badgeClass}`}>{badgeText}</span>
                        <span>
                          {entry.mode === 'bot'
                            ? `${t(language, 'opponentBot')}${entry.botElo ? ` ~${entry.botElo}` : ''}`
                            : t(language, 'opponentLocal')}
                        </span>
                      </div>
                      <span className="game-row-meta">
                        {outcome ? `${translateReason(language, outcome.reason)} · ` : ''}
                        {entry.moves.length} {t(language, 'pliesUnit')} ·{' '}
                        {formatDate.format(new Date(entry.updatedAt))}
                      </span>
                    </div>
                    <div className="game-row-actions">
                      {entry.moves.length > 0 && (
                        <button
                          type="button"
                          className="btn btn-ghost btn-sm"
                          onClick={() => onReviewGame(entry)}
                        >
                          <IconReview size={14} />
                          {t(language, 'reviewAction')}
                        </button>
                      )}
                      <button
                        type="button"
                        className="btn btn-secondary btn-sm"
                        onClick={() => onResumeGame(entry)}
                      >
                        {cls === 'active' ? t(language, 'resumeAction') : t(language, 'replayAction')}
                      </button>
                    </div>
                  </div>
                )
              })}
            </div>
          )}
        </section>

        <section className="panel" aria-labelledby="weakness-heading">
          <div className="panel-head">
            <h2 id="weakness-heading">{t(language, 'weaknessTitle')}</h2>
          </div>
          <div className="panel-body">
            {plan.weaknesses.length > 0 ? (
              <ul className="list-stack">
                {plan.weaknesses.map((item) => (
                  <li key={item.theme} className="kv-row">
                    <span>{item.theme}</span>
                    <span className="mono">
                      {item.solved}/{item.attempts}
                    </span>
                  </li>
                ))}
              </ul>
            ) : (
              <p className="muted-text">{t(language, 'noWeaknessYet')}</p>
            )}
            <button type="button" className="btn btn-secondary btn-sm" onClick={onOpenTraining}>
              <IconPuzzle size={15} />
              {t(language, 'quickPuzzle')}
            </button>
          </div>
        </section>
      </div>
    </div>
  )
}
