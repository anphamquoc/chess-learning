import { useMemo } from 'react'
import { computeBotStats } from './bots'
import { buildPosition, gameOutcome } from './chess'
import type { GameRecord } from './chess'
import { t } from './i18n'
import type { Language } from './settings'
import { loadAttempts } from './trainingData'

function dayKey(ts: number | string): string {
  const d = new Date(ts)
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`
}

export function StatsView({ games, language }: { games: GameRecord[]; language: Language }) {
  const heatmap = useMemo(() => {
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
        const level = count === 0 ? 0 : count === 1 ? 1 : count <= 3 ? 2 : count <= 6 ? 3 : 4
        col.push({ key, count, level })
      }
      weeks.push(col)
    }
    return weeks
  }, [games])

  const colorSplit = useMemo(() => {
    const stats = { w: { win: 0, draw: 0, loss: 0 }, b: { win: 0, draw: 0, loss: 0 } }
    for (const g of games) {
      const outcome = gameOutcome(g, buildPosition(g))
      if (!outcome) continue
      const side = g.mode === 'bot' ? g.playerColor ?? 'w' : 'w'
      if (outcome.winner === null) stats[side].draw += 1
      else if (outcome.winner === side) stats[side].win += 1
      else stats[side].loss += 1
    }
    return stats
  }, [games])

  const botStats = useMemo(() => computeBotStats(games), [games])

  const barGames = games.slice(0, 14).reverse()
  const maxPlies = Math.max(10, ...barGames.map((g) => g.moves.length))

  const renderColorBar = (label: string, bucket: { win: number; draw: number; loss: number }) => {
    const total = bucket.win + bucket.draw + bucket.loss
    const wPct = total ? (bucket.win / total) * 100 : 0
    const dPct = total ? (bucket.draw / total) * 100 : 0
    const lPct = total ? (bucket.loss / total) * 100 : 0
    return (
      <div className="field">
        <div style={{ display: 'flex', justifyContent: 'space-between' }}>
          <span>{label}</span>
          <span className="mono">{bucket.win}W / {bucket.draw}D / {bucket.loss}L</span>
        </div>
        <div className="wdl-bar">
          <div className="wdl-win" style={{ width: `${wPct}%` }} />
          <div className="wdl-draw" style={{ width: `${dPct}%` }} />
          <div className="wdl-loss" style={{ width: `${lPct}%` }} />
        </div>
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
        </div>
        <div className="panel-body">
          <div className="heatmap-grid" aria-label={t(language, 'heatmapTitle')}>
            {heatmap.map((col, wIdx) => (
              <div className="heatmap-col" key={wIdx}>
                {col.map((cell) => (
                  <div
                    key={cell.key}
                    className="heatmap-cell"
                    data-level={cell.level}
                    title={`${cell.key}: ${cell.count}`}
                  />
                ))}
              </div>
            ))}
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
              <svg viewBox="0 0 320 96" style={{ width: '100%', height: '96px' }}>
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
                  {wins}W / {draws}D / {losses}L
                </span>
              </div>
            ))}
          </div>
        </div>
      </section>
    </div>
  )
}
