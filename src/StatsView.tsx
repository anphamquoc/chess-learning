import { useCallback, useEffect, useMemo, useState } from 'react'
import { computeAdvancedStats, computeSkillMap } from './advancedStats'
import { computeBotStats } from './bots'
import { buildPosition, gameOutcome, getPersonalPlayerColor } from './chess'
import type { Color, GameRecord } from './chess'
import { endgameExercises, loadCompletedEndgames } from './endgames'
import { t } from './i18n'
import { computeSkillProfile } from './insights'
import { chessLessons, loadCompletedLessons } from './lessons'
import { loadCompletedMiddlegame, middlegameScenarios } from './middlegame'
import { loadCompletedPractice, practiceScenarios } from './practice'
import { computePuzzleAnalytics } from './puzzleAnalytics'
import { computeDailyPuzzleSummary, formatDailyGoalText } from './puzzleLifecycle'
import { loadOfflinePuzzlePack } from './puzzlePack'
import type { PackPuzzle } from './puzzlePack'
import { translateThemeLabel } from './puzzleReview'
import { loadIndexedPuzzles } from './puzzleStore'
import type { Language } from './settings'
import { formatChallengeModeLabel, loadAttempts, loadChallengeHistory } from './trainingData'
import type { RushMode } from './trainingData'

function dayKey(ts: number | string): string {
  const d = new Date(ts)
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`
}

export function StatsView({
  games,
  language,
  onPracticeTheme,
}: {
  games: GameRecord[]
  language: Language
  onPracticeTheme?: (theme: string) => void
}) {
  const [puzzlePool, setPuzzlePool] = useState<PackPuzzle[]>([])
  const [catalogStatus, setCatalogStatus] = useState<'loading' | 'ready' | 'error'>('loading')
  const [advDays, setAdvDays] = useState<7 | 30 | 90 | 'all'>(30)
  const [advColor, setAdvColor] = useState<'all' | Color>('all')
  const [advSource, setAdvSource] = useState<'all' | 'bot' | 'local' | 'imported'>('all')

  const loadInventory = useCallback(() => {
    setCatalogStatus('loading')
    return Promise.all([loadOfflinePuzzlePack(), loadIndexedPuzzles()])
      .then(([base, indexed]) => {
        const merged = new Map<string, PackPuzzle>()
        for (const p of base) merged.set(p.id, p)
        for (const p of indexed) merged.set(p.id, p)
        return Array.from(merged.values())
      })
  }, [])

  useEffect(() => {
    let active = true
    void loadInventory()
      .then((merged) => {
        if (!active) return
        setPuzzlePool(merged)
        setCatalogStatus('ready')
      })
      .catch(() => {
        if (!active) return
        setCatalogStatus('error')
      })
    return () => {
      active = false
    }
  }, [loadInventory])

  const retryInventory = () => {
    void loadInventory()
      .then((merged) => {
        setPuzzlePool(merged)
        setCatalogStatus('ready')
      })
      .catch(() => setCatalogStatus('error'))
  }

  const puzzleStats = useMemo(() => computePuzzleAnalytics(puzzlePool), [puzzlePool])
  const dailySummary = useMemo(() => computeDailyPuzzleSummary(), [])
  const challengeHistory = useMemo(() => loadChallengeHistory(), [])
  const { heatmap, totalActivities } = useMemo(() => {
    const counts = new Map<string, number>()
    for (const g of games) {
      const k = dayKey(g.updatedAt)
      counts.set(k, (counts.get(k) ?? 0) + 1)
    }
    try {
      for (const a of loadAttempts()) {
        const k = dayKey(a.at)
        counts.set(k, (counts.get(k) ?? 0) + 1)
      }
    } catch {
      // Ignore storage errors.
    }
    const weeks: Array<Array<{ key: string; count: number; level: number }>> = []
    let sum = 0
    const today = new Date()
    today.setHours(0, 0, 0, 0)
    const start = new Date(today)
    start.setDate(start.getDate() - 83)
    for (let w = 0; w < 12; w += 1) {
      const col: Array<{ key: string; count: number; level: number }> = []
      for (let d = 0; d < 7; d += 1) {
        const cur = new Date(start)
        cur.setDate(start.getDate() + w * 7 + d)
        const key = dayKey(cur.getTime())
        const count = counts.get(key) ?? 0
        sum += count
        const level = count === 0 ? 0 : count === 1 ? 1 : count <= 3 ? 2 : count <= 6 ? 3 : 4
        col.push({ key, count, level })
      }
      weeks.push(col)
    }
    return { heatmap: weeks, totalActivities: sum }
  }, [games])

  const dayLabels = useMemo(() => {
    const today = new Date()
    today.setHours(0, 0, 0, 0)
    const start = new Date(today)
    start.setDate(start.getDate() - 83)
    const locale = language === 'vi' ? 'vi-VN' : 'en-US'
    const fmt = new Intl.DateTimeFormat(locale, { weekday: 'short' })
    return Array.from({ length: 7 }, (_, d) => {
      if (d % 2 === 1) return ''
      const cur = new Date(start)
      cur.setDate(start.getDate() + d)
      return fmt.format(cur)
    })
  }, [language])

  const wdlText = (bucket: { win: number; draw: number; loss: number }) =>
    language === 'vi'
      ? `${bucket.win}T / ${bucket.draw}H / ${bucket.loss}B`
      : `${bucket.win}W / ${bucket.draw}D / ${bucket.loss}L`

  const colorSplit = useMemo(() => {
    const stats = { w: { win: 0, draw: 0, loss: 0 }, b: { win: 0, draw: 0, loss: 0 } }
    for (const g of games) {
      const outcome = gameOutcome(g, buildPosition(g))
      if (!outcome) continue
      const side = getPersonalPlayerColor(g)
      if (!side) continue
      if (outcome.winner === null) stats[side].draw += 1
      else if (outcome.winner === side) stats[side].win += 1
      else stats[side].loss += 1
    }
    return stats
  }, [games])

  const botStats = useMemo(() => computeBotStats(games), [games])
  const advancedStats = useMemo(
    () => computeAdvancedStats(games, { days: advDays, color: advColor, source: advSource }),
    [advColor, advDays, advSource, games],
  )
  const skillMap = useMemo(() => computeSkillMap(), [])

  const skillProfile = useMemo(() => {
    let gamesCompleted = 0
    let gamesWon = 0
    for (const g of games) {
      const outcome = gameOutcome(g, buildPosition(g))
      if (!outcome) continue
      const side = getPersonalPlayerColor(g)
      if (!side) continue
      gamesCompleted += 1
      if (outcome.winner === side) gamesWon += 1
    }
    let puzzleAttempts = 0
    let puzzleSolved = 0
    try {
      const attempts = loadAttempts()
      puzzleAttempts = attempts.length
      puzzleSolved = attempts.filter((a) => a.solved).length
    } catch {
      // Ignore storage errors.
    }
    return computeSkillProfile({
      gamesCompleted,
      gamesWon,
      puzzleAttempts,
      puzzleSolved,
      lessonsDone: loadCompletedLessons().size,
      lessonsTotal: chessLessons.length,
      endgamesVerified: loadCompletedEndgames().size,
      endgamesTotal: endgameExercises.length,
      middlegameDone: loadCompletedMiddlegame().size,
      middlegameTotal: middlegameScenarios.length,
      practiceDone: loadCompletedPractice().size,
      practiceTotal: practiceScenarios.length,
    })
  }, [games])

  const barGames = games.slice(0, 14).reverse()
  const maxPlies = Math.max(10, ...barGames.map((g) => g.moves.length))

  const renderColorBar = (label: string, bucket: { win: number; draw: number; loss: number }) => {
    const total = bucket.win + bucket.draw + bucket.loss
    const wPct = total ? (bucket.win / total) * 100 : 0
    const dPct = total ? (bucket.draw / total) * 100 : 0
    const lPct = total ? (bucket.loss / total) * 100 : 0
    return (
      <div className="field">
        <div style={{ display: 'flex', justifyContent: 'space-between', gap: '0.5rem' }}>
          <span>{label}</span>
          <span className="mono">
            {wdlText(bucket)} <span className="subtle-text">(n={total})</span>
          </span>
        </div>
        <div className="wdl-bar">
          <div className="wdl-win" style={{ width: `${wPct}%` }} />
          <div className="wdl-draw" style={{ width: `${dPct}%` }} />
          <div className="wdl-loss" style={{ width: `${lPct}%` }} />
        </div>
        {total < 5 && (
          <span className="subtle-text" style={{ fontSize: '0.7rem' }}>
            {language === 'vi'
              ? `Chưa đủ dữ liệu (${total}/5 ván hoàn thành)`
              : `Low sample size (${total}/5 completed games)`}
          </span>
        )}
      </div>
    )
  }

  return (
    <div className="page-container">
      <div className="page-header">
        <div className="page-title-group">
          <h1 className="page-title">{t(language, 'statsTitle')}</h1>
          <p className="page-subtitle">{t(language, 'statsSubtitle')}</p>
        </div>
      </div>

      <section className="panel">
        <div className="panel-head">
          <h2>{t(language, 'heatmapTitle')}</h2>
          <span className="subtle-text mono">
            {totalActivities} {language === 'vi' ? 'hoạt động (12 tuần)' : 'activities (12 wks)'}
          </span>
        </div>
        <div className="panel-body">
          <div className="heatmap-wrap">
            <div className="heatmap-body">
              <div className="heatmap-days" aria-hidden="true">
                {dayLabels.map((lbl, idx) => (
                  <span key={idx}>{lbl}</span>
                ))}
              </div>
              <div className="heatmap-grid" aria-label={t(language, 'heatmapTitle')}>
                {heatmap.map((col, wIdx) => (
                  <div className="heatmap-col" key={wIdx}>
                    {col.map((cell) => (
                      <div
                        key={cell.key}
                        className="heatmap-cell"
                        data-level={cell.level}
                        title={`${cell.key}: ${cell.count} ${language === 'vi' ? 'hoạt động' : 'activities'}`}
                        aria-label={`${cell.key}: ${cell.count} ${language === 'vi' ? 'hoạt động' : 'activities'}`}
                      />
                    ))}
                  </div>
                ))}
              </div>
            </div>
            <div className="heatmap-legend">
              <span>{language === 'vi' ? '12 tuần gần nhất' : 'Last 12 weeks'}</span>
              <span className="heatmap-legend-cells" aria-hidden="true">
                <span>{language === 'vi' ? 'Ít' : 'Less'}</span>
                {[0, 1, 2, 3, 4].map((lv) => (
                  <span key={lv} className="heatmap-cell" data-level={lv} />
                ))}
                <span>{language === 'vi' ? 'Nhiều' : 'More'}</span>
              </span>
            </div>
          </div>
        </div>
      </section>

      <div className="dash-grid">
        <section className="panel">
          <div className="panel-head">
            <h2>{t(language, 'whiteVsBlack')}</h2>
          </div>
          <div className="panel-body">
            {renderColorBar(t(language, 'white'), colorSplit.w)}
            {renderColorBar(t(language, 'black'), colorSplit.b)}
          </div>
        </section>

        <section className="panel">
          <div className="panel-head">
            <h2>{t(language, 'accuracyTrendTitle')}</h2>
          </div>
          <div className="panel-body">
            {barGames.length === 0 ? (
              <p className="muted-text">{t(language, 'noGamesYet')}</p>
            ) : (
              <svg
                role="img"
                aria-label={
                  language === 'vi'
                    ? `Biểu đồ số nước đi của ${barGames.length} ván gần nhất`
                    : `Game length chart for the last ${barGames.length} games`
                }
                viewBox="0 0 320 96"
                style={{ width: '100%', height: '96px' }}
              >
                {barGames.map((g, idx) => {
                  const h = Math.max(6, (g.moves.length / maxPlies) * 80)
                  const w = Math.max(8, 280 / barGames.length - 4)
                  const x = 10 + idx * (300 / barGames.length)
                  const outcome = gameOutcome(g, buildPosition(g))
                  const fill =
                    !outcome
                      ? 'var(--warning)'
                      : outcome.winner === null
                      ? 'var(--text-subtle)'
                      : outcome.winner === (g.playerColor ?? 'w')
                      ? 'var(--cls-best)'
                      : 'var(--cls-blunder)'
                  return <rect key={g.id} x={x} y={88 - h} width={w} height={h} rx="2" fill={fill} />
                })}
              </svg>
            )}
          </div>
        </section>
      </div>

      <section className="panel" aria-labelledby="advanced-stats-heading">
        <div className="panel-head">
          <h2 id="advanced-stats-heading">
            {language === 'vi' ? 'Thống kê nâng cao cá nhân' : 'Advanced Personal Stats'}
          </h2>
          <div className="header-actions" style={{ flexWrap: 'wrap' }}>
            <select
              className="select"
              style={{ width: 'auto', minHeight: '2rem', fontSize: '0.75rem' }}
              aria-label={language === 'vi' ? 'Khoảng thời gian' : 'Time period'}
              value={advDays}
              onChange={(e) => setAdvDays(e.target.value === 'all' ? 'all' : (Number(e.target.value) as 7 | 30 | 90))}
            >
              <option value={7}>{language === 'vi' ? '7 ngày' : '7 days'}</option>
              <option value={30}>{language === 'vi' ? '30 ngày' : '30 days'}</option>
              <option value={90}>{language === 'vi' ? '90 ngày' : '90 days'}</option>
              <option value="all">{language === 'vi' ? 'Tất cả' : 'All time'}</option>
            </select>
            <select
              className="select"
              style={{ width: 'auto', minHeight: '2rem', fontSize: '0.75rem' }}
              aria-label={language === 'vi' ? 'Lọc màu cờ' : 'Color filter'}
              value={advColor}
              onChange={(e) => setAdvColor(e.target.value as 'all' | Color)}
            >
              <option value="all">{language === 'vi' ? 'Màu: Cả hai' : 'Color: Both'}</option>
              <option value="w">{t(language, 'white')}</option>
              <option value="b">{t(language, 'black')}</option>
            </select>
            <select
              className="select"
              style={{ width: 'auto', minHeight: '2rem', fontSize: '0.75rem' }}
              aria-label={language === 'vi' ? 'Lọc nguồn ván' : 'Source filter'}
              value={advSource}
              onChange={(e) => setAdvSource(e.target.value as 'all' | 'bot' | 'local' | 'imported')}
            >
              <option value="all">{language === 'vi' ? 'Nguồn: Tất cả' : 'Source: All'}</option>
              <option value="bot">Bot</option>
              <option value="local">Local</option>
              <option value="imported">Import</option>
            </select>
          </div>
        </div>
        <div className="panel-body">
          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(160px, 1fr))', gap: '0.6rem' }}>
            <div className="stat-card">
              <span className="stat-label">{language === 'vi' ? 'Ván cá nhân (n)' : 'Personal games (n)'}</span>
              <strong className="mono">{advancedStats.includedGames}</strong>
              <span className="subtle-text" style={{ fontSize: '0.7rem' }}>
                {advancedStats.wins}W/{advancedStats.draws}D/{advancedStats.losses}L
                {advancedStats.winRatePct !== null ? ` (${advancedStats.winRatePct}%)` : ''}
                {advancedStats.previousPeriodWinRatePct !== null
                  ? language === 'vi'
                    ? ` · kỳ trước: ${advancedStats.previousPeriodWinRatePct}%`
                    : ` · prev: ${advancedStats.previousPeriodWinRatePct}%`
                  : ''}
              </span>
            </div>
            <div className="stat-card">
              <span className="stat-label">{language === 'vi' ? 'Độ chính xác TB / Trung vị' : 'Mean / Median acc.'}</span>
              <strong className="mono">
                {advancedStats.meanAccuracyPct !== null ? `${advancedStats.meanAccuracyPct}%` : '—'} /{' '}
                {advancedStats.medianAccuracyPct !== null ? `${advancedStats.medianAccuracyPct}%` : '—'}
              </strong>
              <span className="subtle-text" style={{ fontSize: '0.7rem' }}>
                {advancedStats.analyzedUserPlies} {language === 'vi' ? 'nước đã phân tích' : 'analyzed plies'}
              </span>
            </div>
            <div className="stat-card">
              <span className="stat-label">{language === 'vi' ? 'Lỗi / 100 nước' : 'Errors / 100 plies'}</span>
              <strong className="mono">
                {advancedStats.mistakesPer100Plies !== null ? advancedStats.mistakesPer100Plies : 'N/A'}
              </strong>
              <span className="subtle-text" style={{ fontSize: '0.7rem' }}>
                {language === 'vi'
                  ? `Blunder: ${advancedStats.blundersPer100Plies ?? 'N/A'} · Bỏ lỡ thắng: ${advancedStats.missedWins}`
                  : `Blunders: ${advancedStats.blundersPer100Plies ?? 'N/A'} · Missed wins: ${advancedStats.missedWins}`}
              </span>
            </div>
            <div className="stat-card">
              <span className="stat-label">{language === 'vi' ? 'Quản lý thời gian' : 'Time management'}</span>
              <strong className="mono">N/A</strong>
              <span className="subtle-text" style={{ fontSize: '0.7rem' }}>
                {language === 'vi'
                  ? 'Chưa có dữ liệu đồng hồ từng nước'
                  : 'No per-move clock telemetry yet'}
              </span>
            </div>
          </div>
          <div className="subtle-text" style={{ fontSize: '0.72rem' }}>
            {language === 'vi'
              ? `Đã loại trừ khỏi mẫu số: ${advancedStats.excludedNeutral} trung lập · ${advancedStats.excludedUnfinished} đang chơi · ${advancedStats.excludedPractice} luyện tập.${
                  Object.keys(advancedStats.depthBreakdown).length > 0
                    ? ` Độ sâu: ${Object.entries(advancedStats.depthBreakdown).map(([k, v]) => `${k} (${v})`).join(', ')}.`
                    : ''
                }`
              : `Excluded from denominator: ${advancedStats.excludedNeutral} neutral · ${advancedStats.excludedUnfinished} active · ${advancedStats.excludedPractice} practice.${
                  Object.keys(advancedStats.depthBreakdown).length > 0
                    ? ` Depths: ${Object.entries(advancedStats.depthBreakdown).map(([k, v]) => `${k} (${v})`).join(', ')}.`
                    : ''
                }`}
          </div>
        </div>
      </section>

      <section className="panel" aria-labelledby="skill-map-heading">
        <div className="panel-head">
          <h2 id="skill-map-heading">
            {language === 'vi' ? 'Bản đồ kỹ năng (dựa trên bằng chứng)' : 'Evidence-Based Skill Map'}
          </h2>
        </div>
        <div className="panel-body">
          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(210px, 1fr))', gap: '0.6rem' }}>
            {skillMap.map((entry) => (
              <div key={entry.id} className="stat-card">
                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'baseline', gap: '0.5rem' }}>
                  <span className="stat-label">{language === 'vi' ? entry.labelVi : entry.labelEn}</span>
                  <strong className="mono">{entry.score !== null ? `${entry.score}%` : '—'}</strong>
                </div>
                <span className="subtle-text" style={{ fontSize: '0.72rem' }}>
                  {entry.status === 'insufficient'
                    ? language === 'vi'
                      ? `Chưa đủ mẫu (${entry.sampleCount}/${entry.minSample})`
                      : `Insufficient data (${entry.sampleCount}/${entry.minSample})`
                    : language === 'vi'
                      ? entry.detailVi
                      : entry.detailEn}
                </span>
                {entry.dueDrills > 0 && (
                  <span className="subtle-text mono" style={{ fontSize: '0.68rem' }}>
                    {language === 'vi' ? `${entry.dueDrills} bài gợi ý` : `${entry.dueDrills} suggested`}
                  </span>
                )}
              </div>
            ))}
          </div>
        </div>
      </section>

      <section className="panel">
        <div className="panel-head">
          <h2>{language === 'vi' ? 'Hồ sơ kỹ năng (dữ liệu thực)' : 'Skill Profile (Evidence-Based)'}</h2>
        </div>
        <div className="panel-body">
          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(220px, 1fr))', gap: '0.75rem' }}>
            {skillProfile.map((metric) => (
              <div key={metric.id} className="stat-card">
                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'baseline', gap: '0.5rem' }}>
                  <span className="stat-label">{language === 'vi' ? metric.labelVi : metric.labelEn}</span>
                  <strong className="mono" style={{ fontSize: '0.95rem' }}>
                    {metric.score !== null ? `${metric.score}%` : '—'}
                  </strong>
                </div>
                <div className="progress-track" aria-hidden="true">
                  <div className="progress-fill" style={{ width: `${metric.score ?? 0}%` }} />
                </div>
                <span className="subtle-text" style={{ fontSize: '0.72rem' }}>
                  {metric.score !== null
                    ? language === 'vi'
                      ? metric.detailVi
                      : metric.detailEn
                    : language === 'vi'
                      ? `Chưa đủ dữ liệu (${metric.sampleCount}/${metric.minSample})`
                      : `Insufficient data (${metric.sampleCount}/${metric.minSample})`}
                </span>
              </div>
            ))}
          </div>
        </div>
      </section>

      <section className="panel">
        <div className="panel-head">
          <h2>{language === 'vi' ? 'Phân tích câu đố (v5)' : 'Puzzle Analytics (v5)'}</h2>
          <span className="subtle-text mono" aria-live="polite">
            {catalogStatus === 'loading'
              ? language === 'vi'
                ? 'Đang tải kho…'
                : 'Loading inventory…'
              : catalogStatus === 'error'
                ? language === 'vi'
                  ? 'Lỗi đọc kho câu đố'
                  : 'Inventory load error'
                : `${puzzleStats.installedUnique.toLocaleString()} ${language === 'vi' ? 'đã cài' : 'installed'} · ${puzzleStats.dueSrsCount} SRS`}
          </span>
        </div>
        <div className="panel-body">
          {catalogStatus === 'error' && (
            <div className="status-alert" role="alert" style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: '0.5rem' }}>
              <span>
                {language === 'vi'
                  ? 'Không thể đọc toàn bộ kho câu đố từ IndexedDB.'
                  : 'Could not read puzzle inventory from IndexedDB.'}
              </span>
              <button type="button" className="btn btn-secondary btn-sm" onClick={retryInventory}>
                {language === 'vi' ? 'Thử lại' : 'Retry'}
              </button>
            </div>
          )}
          <div className="subtle-text" style={{ fontSize: '0.76rem' }}>
            {formatDailyGoalText(dailySummary, language)} ·{' '}
            {language === 'vi'
              ? 'Nguồn: ván đấu hoàn thành, lượt thử câu đố v2, và bài học/tàn cuộc đã xác thực bằng nước đi (không tính tự đánh dấu).'
              : 'Source: completed games, finalized v2 puzzle attempts, and move-verified lessons/endgames (excludes self-marked items).'}
          </div>
          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(150px, 1fr))', gap: '0.6rem' }}>
            <div className="stat-card">
              <span className="stat-label">{language === 'vi' ? 'Giải độc lập / Chưa gặp' : 'Indep. solved / Unseen'}</span>
              <strong className="mono">
                {catalogStatus === 'loading'
                  ? language === 'vi'
                    ? 'Đang tải…'
                    : 'Loading…'
                  : catalogStatus === 'error'
                    ? '—'
                    : `${puzzleStats.independentlySolvedInScope.toLocaleString()} / ${puzzleStats.unseenInScope.toLocaleString()}`}
              </strong>
              <span className="subtle-text" style={{ fontSize: '0.7rem' }}>
                {catalogStatus === 'ready'
                  ? language === 'vi'
                    ? `Trong kho máy (${puzzleStats.installedUnique.toLocaleString()} câu) · Đã gặp: ${puzzleStats.seenInScope.toLocaleString()} · Thành thạo: ${puzzleStats.masteredInScope}${
                        puzzleStats.allTimeSolved !== puzzleStats.independentlySolvedInScope ||
                        puzzleStats.allTimeAttempted > puzzleStats.attemptedInScope
                          ? ` · Toàn tài khoản: ${puzzleStats.allTimeSolved} giải độc lập / ${puzzleStats.allTimeAttempted} đã thử`
                          : ''
                      }`
                    : `Local cache (${puzzleStats.installedUnique.toLocaleString()}) · Seen: ${puzzleStats.seenInScope.toLocaleString()} · Mastered: ${puzzleStats.masteredInScope}${
                        puzzleStats.allTimeSolved !== puzzleStats.independentlySolvedInScope ||
                        puzzleStats.allTimeAttempted > puzzleStats.attemptedInScope
                          ? ` · Account total: ${puzzleStats.allTimeSolved} solved / ${puzzleStats.allTimeAttempted} attempted`
                          : ''
                      }`
                  : language === 'vi'
                    ? 'Đang đồng bộ danh mục câu đố trên máy…'
                    : 'Reading installed puzzle inventory…'}
              </span>
            </div>
            <div className="stat-card">
              <span className="stat-label">{language === 'vi' ? 'Chính xác lần đầu' : 'First-attempt acc.'}</span>
              <strong className="mono">
                {puzzleStats.firstAttemptIndependentAccuracy.rate !== null
                  ? `${puzzleStats.firstAttemptIndependentAccuracy.rate}%`
                  : '—'}
              </strong>
              <span className="subtle-text" style={{ fontSize: '0.7rem' }}>
                {puzzleStats.firstAttemptIndependentAccuracy.independentFirstSolves}/
                {puzzleStats.firstAttemptIndependentAccuracy.eligibleFirstAttempts}{' '}
                {language === 'vi' ? 'câu duy nhất (câu đố thường)' : 'unique rated puzzles'}
              </span>
            </div>
            <div className="stat-card">
              <span className="stat-label">{language === 'vi' ? 'Gợi ý / Lời giải / Bỏ qua' : 'Hint / Reveal / Skip'}</span>
              <strong className="mono">
                {puzzleStats.hintRate ?? '—'}% / {puzzleStats.revealRate ?? '—'}% / {puzzleStats.skipRate ?? '—'}%
              </strong>
              <span className="subtle-text" style={{ fontSize: '0.7rem' }}>
                {language === 'vi' ? 'Tính trên lượt câu đố thường đã kết thúc' : 'Over finalized regular attempts'}
              </span>
            </div>
          </div>
          <div className="field">
            <span className="stat-label">{language === 'vi' ? 'Kỷ lục thử thách theo chế độ' : 'Challenge high scores by mode'}</span>
            <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(120px, 1fr))', gap: '0.5rem' }}>
              {(['rush3', 'rush5', 'survival', 'streak'] as const satisfies readonly RushMode[]).map((m) => (
                <div key={m} className="stat-card" data-high-score-mode={m}>
                  <span className="stat-label">{formatChallengeModeLabel(m, language)}</span>
                  <strong className="mono">{puzzleStats.rushHighScores[m]}</strong>
                </div>
              ))}
            </div>
            {challengeHistory.length > 0 && (
              <div className="subtle-text mono" style={{ fontSize: '0.72rem' }}>
                {language === 'vi'
                  ? `Lượt gần nhất: ${formatChallengeModeLabel(challengeHistory[0].mode, 'vi')} — ${challengeHistory[0].score} điểm · ${challengeHistory[0].strikes} lỗi`
                  : `Latest run: ${formatChallengeModeLabel(challengeHistory[0].mode, 'en')} — ${challengeHistory[0].score} pts · ${challengeHistory[0].strikes} strikes`}
              </div>
            )}
          </div>
          {puzzleStats.weakThemes.length > 0 && (
            <div className="field">
              <span>{language === 'vi' ? 'Chủ đề cần ưu tiên ôn luyện:' : 'Weak themes to drill:'}</span>
              <div className="chip-row">
                {puzzleStats.weakThemes.map((w) => (
                  <button
                    key={w.theme}
                    type="button"
                    className="chip"
                    onClick={() => onPracticeTheme?.(w.theme)}
                  >
                    {translateThemeLabel(w.theme, language)} ({w.rate}%, n={w.attempts})
                  </button>
                ))}
              </div>
            </div>
          )}
        </div>
      </section>

      <section className="panel">
        <div className="panel-head">
          <h2>{t(language, 'botScoreboard')}</h2>
        </div>
        <div className="panel-body">
          <div className="bot-grid">
            {botStats.map(({ bot, wins, draws, losses }) => (
              <div className="bot-card" key={bot.id}>
                <div className="bot-card-head">
                  <strong style={{ fontSize: '0.875rem' }}>{bot.name}</strong>
                  <span className="bot-avatar" style={{ background: bot.color }} />
                </div>
                <span className="subtle-text mono">~{bot.elo}</span>
                <span className="subtle-text">
                  {language === 'vi' ? bot.styleVi : bot.styleEn}
                </span>
                <span className="mono" style={{ fontSize: '0.75rem', marginTop: '0.2rem' }}>
                  {wdlText({ win: wins, draw: draws, loss: losses })}
                </span>
              </div>
            ))}
          </div>
        </div>
      </section>
    </div>
  )
}
