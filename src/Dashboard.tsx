import { useMemo, useState } from 'react'
import { buildPosition, classifyPersonalGameResult, gameOutcome } from './chess'
import type { GameRecord } from './chess'
import { loadCompletedEndgames, endgameExercises } from './endgames'
import { loadLastGameBackupMeta } from './GameData'
import { t, translateReason } from './i18n'
import { IconPlay, IconPuzzle, IconReview, IconSparkles } from './Icons'
import { buildAdaptiveDailyPlan, loadDailyPlanProgress, saveDailyPlanProgress } from './insights'
import { chessLessons, loadCompletedLessons } from './lessons'
import { loadMistakes } from './mistakes'
import { loadCompletedPractice, practiceScenarios } from './practice'
import { computeDailyPuzzleSummary, formatDailyGoalText } from './puzzleLifecycle'
import { appStorage } from './remoteStorage'
import { reviewSummary } from './reviewStats'
import type { Language } from './settings'
import { dailyGoal, getTrainingPlan, getTrainingStreak, loadAttempts, loadPuzzleRating } from './trainingData'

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
  const formatDate = useMemo(
    () => new Intl.DateTimeFormat(language === 'vi' ? 'vi-VN' : 'en-US', { dateStyle: 'medium', timeStyle: 'short' }),
    [language],
  )

  const stats = useMemo(() => {
    let wins = 0
    let draws = 0
    let losses = 0
    let neutralCompleted = 0
    let activeCount = 0
    let unfinished: GameRecord | null = null
    for (const entry of games) {
      const result = classifyPersonalGameResult(entry)
      if (result === 'active') {
        activeCount += 1
        if (!unfinished) unfinished = entry
      } else if (result === 'win') wins += 1
      else if (result === 'draw') draws += 1
      else if (result === 'loss') losses += 1
      else neutralCompleted += 1
    }
    const personalCompleted = wins + draws + losses
    const completed = personalCompleted + neutralCompleted
    return { total: games.length, completed, personalCompleted, neutralCompleted, activeCount, wins, draws, losses, unfinished }
  }, [games])
  const backupMeta = useMemo(() => loadLastGameBackupMeta(), [])

  const { plan, dailySummary, streak, puzzleRating } = useMemo(() => {
    try {
      const attempts = loadAttempts()
      return {
        plan: getTrainingPlan(attempts),
        dailySummary: computeDailyPuzzleSummary(),
        streak: getTrainingStreak(attempts),
        puzzleRating: loadPuzzleRating(),
      }
    } catch {
      return {
        plan: { solvedToday: 0, due: [], weaknesses: [] },
        dailySummary: computeDailyPuzzleSummary(),
        streak: 0,
        puzzleRating: 1200,
      }
    }
  }, [])

  const { dueMistakes, personalDueMistakes } = useMemo(() => {
    const now = Date.now()
    const due = loadMistakes().filter((m) => !m.mastered && m.dueAt <= now)
    return {
      dueMistakes: due.length,
      personalDueMistakes: due.filter((m) => m.source === 'review').length,
    }
  }, [])
  const [planProgress, setPlanProgress] = useState(() => loadDailyPlanProgress(appStorage))
  const planBudget = planProgress.budgetMinutes
  const updatePlanProgress = (next: typeof planProgress) => {
    saveDailyPlanProgress(next, appStorage)
    setPlanProgress(next)
  }
  const dailyPlanBlocks = useMemo(
    () =>
      buildAdaptiveDailyPlan(planBudget, {
        dueMistakes,
        solvedToday: plan.solvedToday,
        dailyGoal,
        weakestTheme: plan.weaknesses[0]?.theme,
        remainingLessons: Math.max(0, chessLessons.length - loadCompletedLessons().size),
        remainingEndgames: Math.max(0, endgameExercises.length - loadCompletedEndgames().size),
        remainingPractice: Math.max(0, practiceScenarios.length - loadCompletedPractice().size),
      }),
    [dueMistakes, plan.solvedToday, plan.weaknesses, planBudget],
  )
  const weeklySummary = useMemo(() => {
    const cutoff = Date.now() - 7 * 86_400_000
    const recentPersonal = games.filter((g) => {
      const ts = Date.parse(g.updatedAt)
      return !g.isPractice && Number.isFinite(ts) && ts >= cutoff && classifyPersonalGameResult(g) !== 'active' && classifyPersonalGameResult(g) !== 'neutral'
    }).length
    return { recentPersonal }
  }, [games])

  const reviewed = useMemo(() => reviewSummary(), [])
  const recent = games.slice(0, 6)
  const winPct = stats.personalCompleted ? (stats.wins / stats.personalCompleted) * 100 : 0
  const drawPct = stats.personalCompleted ? (stats.draws / stats.personalCompleted) * 100 : 0
  const lossPct = stats.personalCompleted ? (stats.losses / stats.personalCompleted) * 100 : 0
  const puzzlePct = Math.min(100, (dailySummary.uniqueSolvedToday / dailyGoal) * 100)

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
            {language === 'vi'
              ? `${stats.completed} hoàn thành · ${stats.activeCount} đang chơi`
              : `${stats.completed} completed · ${stats.activeCount} active`}
          </span>
        </div>

        <div className="stat-card">
          <span className="stat-label">{t(language, 'statRecord')}</span>
          <span className="stat-value">
            {stats.personalCompleted ? `${Math.round(winPct)}%` : '—'}
          </span>
          <div className="wdl-bar" aria-hidden="true">
            <div className="wdl-win" style={{ width: `${winPct}%` }} />
            <div className="wdl-draw" style={{ width: `${drawPct}%` }} />
            <div className="wdl-loss" style={{ width: `${lossPct}%` }} />
          </div>
          <span className="subtle-text mono">
            {language === 'vi'
              ? `${stats.wins}T · ${stats.draws}H · ${stats.losses}B${stats.neutralCompleted > 0 ? ` (${stats.neutralCompleted} trung lập)` : ''}`
              : `${stats.wins}W · ${stats.draws}D · ${stats.losses}L${stats.neutralCompleted > 0 ? ` (${stats.neutralCompleted} neutral)` : ''}`}
          </span>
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
            {language === 'vi'
              ? `Lỗi từ ván của mình: ${personalDueMistakes} đến hạn`
              : `From my games: ${personalDueMistakes} due`}
          </span>
          <span className="subtle-text" style={{ fontSize: '0.7rem' }}>
            {reviewed?.enoughEvidence
              ? `${reviewed.largeLosses} / ${reviewed.sampleCount} ${t(language, 'pliesUnit')}`
              : t(language, 'reviewInsightEmpty')}
          </span>
        </button>
      </section>

      <section className="panel" aria-labelledby="today-training-heading">
        <div className="panel-head">
          <h2 id="today-training-heading">{t(language, 'todayPlanTitle')}</h2>
          <div className="tab-bar" role="group" aria-label={language === 'vi' ? 'Thời lượng luyện tập' : 'Session budget'}>
            {([10, 20, 30, 60] as const).map((mins) => (
              <button
                key={mins}
                type="button"
                className="tab-btn"
                aria-selected={planBudget === mins}
                onClick={() => updatePlanProgress({ ...planProgress, budgetMinutes: mins })}
              >
                {mins}{language === 'vi' ? 'p' : 'm'}
              </button>
            ))}
          </div>
        </div>
        <div className="panel-body">
          <div style={{ display: 'flex', flexDirection: 'column', gap: '0.5rem' }}>
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'baseline', gap: '0.5rem', flexWrap: 'wrap', fontSize: '0.82rem' }}>
              <span>{t(language, 'statDailyPuzzles')}</span>
              <strong className="mono">{formatDailyGoalText(dailySummary, language)}</strong>
            </div>
            <div className="progress-track" aria-hidden="true">
              <div className="progress-fill" style={{ width: `${puzzlePct}%` }} />
            </div>
            <span className="subtle-text" style={{ fontSize: '0.73rem' }}>
              {language === 'vi'
                ? 'Mục tiêu đếm câu duy nhất giải trong ngày (làm lại câu cũ được lưu trong lịch sử lượt thử).'
                : 'Daily goal counts unique puzzles solved today (repeats stay in attempt history).'}
            </span>
            <ul className="list-stack">
              {dailyPlanBlocks.map((block) => {
                const isDone = planProgress.completedIds.includes(block.id)
                const isSkipped = planProgress.skippedIds.includes(block.id)
                return (
                <li key={block.id} className="kv-row" style={{ gap: '0.75rem', alignItems: 'center', opacity: isSkipped ? 0.6 : 1 }}>
                  <div style={{ display: 'flex', flexDirection: 'column' }}>
                    <strong style={{ fontSize: '0.85rem', textDecoration: isDone ? 'line-through' : undefined }}>
                      {language === 'vi' ? block.titleVi : block.titleEn}
                    </strong>
                    <span className="subtle-text" style={{ fontSize: '0.75rem' }}>
                      {language === 'vi' ? block.reasonVi : block.reasonEn}
                    </span>
                  </div>
                  <div className="header-actions" style={{ flexWrap: 'wrap' }}>
                    <span className="subtle-text mono">{block.minutes}{language === 'vi' ? 'p' : 'm'}</span>
                    <button
                      type="button"
                      className={isDone ? 'btn btn-primary btn-sm' : 'btn btn-ghost btn-sm'}
                      aria-pressed={isDone}
                      onClick={() =>
                        updatePlanProgress({
                          ...planProgress,
                          completedIds: isDone
                            ? planProgress.completedIds.filter((id) => id !== block.id)
                            : [...planProgress.completedIds.filter((id) => id !== block.id), block.id],
                          skippedIds: planProgress.skippedIds.filter((id) => id !== block.id),
                        })
                      }
                    >
                      {isDone ? (language === 'vi' ? 'Đã xong' : 'Done') : (language === 'vi' ? 'Xong' : 'Mark done')}
                    </button>
                    <button
                      type="button"
                      className="btn btn-ghost btn-sm"
                      aria-pressed={isSkipped}
                      onClick={() =>
                        updatePlanProgress({
                          ...planProgress,
                          skippedIds: isSkipped
                            ? planProgress.skippedIds.filter((id) => id !== block.id)
                            : [...planProgress.skippedIds.filter((id) => id !== block.id), block.id],
                          completedIds: planProgress.completedIds.filter((id) => id !== block.id),
                        })
                      }
                    >
                      {isSkipped ? (language === 'vi' ? 'Đã bỏ qua' : 'Skipped') : (language === 'vi' ? 'Bỏ qua' : 'Skip')}
                    </button>
                    <button
                      type="button"
                      className="btn btn-secondary btn-sm"
                      onClick={() => {
                        if (block.target === 'training') onOpenTraining()
                        else if (block.target === 'study') onOpenStudy()
                        else onQuickStart({ mode: 'bot', elo: 1400, depth: 8 })
                      }}
                    >
                      {language === 'vi' ? 'Bắt đầu' : 'Start'}
                    </button>
                  </div>
                </li>
                )
              })}
            </ul>
            <div className="subtle-text" style={{ fontSize: '0.73rem' }}>
              {language === 'vi'
                ? `Báo cáo 7 ngày: ${weeklySummary.recentPersonal} ván cá nhân hoàn thành · ${planProgress.completedIds.length}/${dailyPlanBlocks.length} mục xong hôm nay${planProgress.skippedIds.length > 0 ? ` · ${planProgress.skippedIds.length} bỏ qua` : ''}.`
                : `7-day report: ${weeklySummary.recentPersonal} personal games completed · ${planProgress.completedIds.length}/${dailyPlanBlocks.length} blocks done today${planProgress.skippedIds.length > 0 ? ` · ${planProgress.skippedIds.length} skipped` : ''}.`}
            </div>
          </div>
        </div>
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
          <div style={{ padding: '0.45rem 1rem 0', fontSize: '0.72rem' }} className="subtle-text">
            {language === 'vi'
              ? `Lịch sử ván lưu cục bộ (IndexedDB) · Sao lưu thủ công (/api/sync): ${
                  backupMeta
                    ? `Rev ${backupMeta.revision} · ${backupMeta.count} ván`
                    : 'Chưa sao lưu'
                } (khác với đồng bộ tiến độ tự động).`
              : `Games stored locally (IndexedDB) · Manual backup (/api/sync): ${
                  backupMeta
                    ? `Rev ${backupMeta.revision} · ${backupMeta.count} games`
                    : 'Not backed up yet'
                } (separate from auto progress sync).`}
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
                const cls = classifyPersonalGameResult(entry)
                const badgeClass =
                  cls === 'win'
                    ? 'badge-win'
                    : cls === 'loss'
                    ? 'badge-loss'
                    : cls === 'draw' || cls === 'neutral'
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
