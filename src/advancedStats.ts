import { buildPosition, gameOutcome, getGameStartMeta, getMoveAttribution, getPersonalPlayerColor, toUci } from './chess'
import type { Color, GameRecord } from './chess'
import { endgameExercises, loadCompletedEndgames } from './endgames'
import { chessLessons, loadCompletedLessons } from './lessons'
import { loadCompletedMiddlegame, middlegameScenarios } from './middlegame'
import { loadMistakes } from './mistakes'
import { loadCompletedPractice, practiceScenarios } from './practice'
import { loadFinalizedAttempts } from './puzzleLifecycle'
import { appStorage } from './remoteStorage'
import { classifyGamePhase, evaluateReviewedMove } from './reviewInsights'
import type { GamePhase } from './reviewInsights'
import { loadReview } from './reviewStats'

export interface AdvancedStatsFilters {
  days: 7 | 30 | 90 | 'all'
  color: 'all' | Color
  source: 'all' | 'bot' | 'local' | 'imported'
  now?: number
  storage?: Storage
}

export interface PhaseErrorStat {
  plies: number
  mistakes: number
  blunders: number
  errorRatePct: number | null
}

export interface AdvancedStatsResult {
  includedGames: number
  excludedNeutral: number
  excludedUnfinished: number
  excludedPractice: number
  wins: number
  draws: number
  losses: number
  winRatePct: number | null
  analyzedUserPlies: number
  meanAccuracyPct: number | null
  medianAccuracyPct: number | null
  mistakesPer100Plies: number | null
  blundersPer100Plies: number | null
  missedWins: number
  depthBreakdown: Record<string, number>
  phaseErrors: Record<GamePhase, PhaseErrorStat>
  clockStats: { available: false; reason: 'no_clock_data' }
  previousPeriodWinRatePct: number | null
}

function accuracyFromAcpl(acpl: number): number {
  return Math.max(0, Math.min(100, Math.round(100 * Math.exp(-0.004 * acpl))))
}

function median(values: number[]): number | null {
  if (!values.length) return null
  const sorted = [...values].sort((a, b) => a - b)
  const mid = Math.floor(sorted.length / 2)
  return sorted.length % 2 === 1 ? sorted[mid] : Math.round((sorted[mid - 1] + sorted[mid]) / 2)
}

function matchesSource(game: GameRecord, source: AdvancedStatsFilters['source']): boolean {
  if (source === 'all') return true
  const isImported = Boolean(game.imported)
  if (source === 'imported') return isImported
  if (source === 'bot') return !isImported && game.mode === 'bot'
  return !isImported && game.mode !== 'bot'
}

/**
 * Computes transparent personal game analytics with strict denominators:
 * neutral, unfinished, and practice games are counted in excluded fields and
 * NEVER mixed into official personal win/loss/draw or accuracy rates.
 */
export function computeAdvancedStats(
  games: readonly GameRecord[],
  filters: AdvancedStatsFilters,
): AdvancedStatsResult {
  const { days, color, source, now = Date.now() } = filters
  const cutoff = days === 'all' ? 0 : now - days * 86_400_000
  const prevCutoff = days === 'all' ? 0 : now - days * 2 * 86_400_000

  let includedGames = 0
  let excludedNeutral = 0
  let excludedUnfinished = 0
  let excludedPractice = 0
  let wins = 0
  let draws = 0
  let losses = 0
  let prevWins = 0
  let prevDraws = 0
  let prevLosses = 0

  let analyzedUserPlies = 0
  let totalMistakes = 0
  let totalBlunders = 0
  let missedWins = 0
  const perGameAccuracies: number[] = []
  const depthBreakdown: Record<string, number> = {}
  const phaseErrors: Record<GamePhase, PhaseErrorStat> = {
    opening: { plies: 0, mistakes: 0, blunders: 0, errorRatePct: null },
    middlegame: { plies: 0, mistakes: 0, blunders: 0, errorRatePct: null },
    endgame: { plies: 0, mistakes: 0, blunders: 0, errorRatePct: null },
  }

  for (const game of games) {
    if (game.isPractice || game.playVariant === 'guided') {
      excludedPractice += 1
      continue
    }
    const outcome = gameOutcome(game, buildPosition(game))
    if (!outcome) {
      excludedUnfinished += 1
      continue
    }
    const userColor = getPersonalPlayerColor(game)
    if (!userColor) {
      excludedNeutral += 1
      continue
    }
    if (color !== 'all' && userColor !== color) continue
    if (!matchesSource(game, source)) continue

    const ts = Date.parse(game.updatedAt)
    const inPrevPeriod =
      days !== 'all' && Number.isFinite(ts) && ts >= prevCutoff && ts < cutoff
    if (inPrevPeriod) {
      if (outcome.winner === null) prevDraws += 1
      else if (outcome.winner === userColor) prevWins += 1
      else prevLosses += 1
      continue
    }
    if (cutoff > 0 && Number.isFinite(ts) && ts < cutoff) continue

    includedGames += 1
    if (outcome.winner === null) draws += 1
    else if (outcome.winner === userColor) wins += 1
    else losses += 1

    const startMeta = getGameStartMeta(game)
    let gameLossSum = 0
    let gamePlyCount = 0

    for (let i = 0; i < game.moves.length; i += 1) {
      const attr = getMoveAttribution(startMeta, i)
      if (attr.color !== userColor) continue
      const pos = buildPosition(game, i)
      const mv = game.moves[i]
      const uci = toUci(mv)
      const sig = `${pos.fen()} ${uci}`
      const saved = loadReview(game.id, i, sig)
      if (!saved) continue

      const ev = evaluateReviewedMove({
        fenBefore: pos.fen(),
        playedUci: uci,
        before: saved.before,
        after: saved.after,
      })
      if (ev.lossCp === null || !ev.cls) continue

      analyzedUserPlies += 1
      gameLossSum += ev.lossCp
      gamePlyCount += 1

      const dKey = `D${saved.before.depth ?? '?'}`
      depthBreakdown[dKey] = (depthBreakdown[dKey] ?? 0) + 1

      const phase = classifyGamePhase(i, pos.fen())
      phaseErrors[phase].plies += 1
      if (ev.cls === 'mistake') {
        totalMistakes += 1
        phaseErrors[phase].mistakes += 1
      } else if (ev.cls === 'blunder') {
        totalBlunders += 1
        phaseErrors[phase].blunders += 1
      }

      const beforeScore = saved.before.score
      const afterScore = saved.after?.score
      const beforeWinning =
        (beforeScore?.kind === 'mate' && beforeScore.value > 0) ||
        (beforeScore?.kind === 'cp' && beforeScore.value >= 250)
      const afterLostWin =
        afterScore?.kind === 'cp' && -afterScore.value <= 100
      if (beforeWinning && afterLostWin) missedWins += 1
    }

    if (gamePlyCount > 0) {
      perGameAccuracies.push(accuracyFromAcpl(gameLossSum / gamePlyCount))
    }
  }

  for (const phase of ['opening', 'middlegame', 'endgame'] as const) {
    const p = phaseErrors[phase]
    p.errorRatePct =
      p.plies > 0 ? Math.round(((p.mistakes + p.blunders) / p.plies) * 100) : null
  }

  const prevTotal = prevWins + prevDraws + prevLosses
  const meanAccuracyPct =
    perGameAccuracies.length > 0
      ? Math.round(perGameAccuracies.reduce((a, b) => a + b, 0) / perGameAccuracies.length)
      : null

  return {
    includedGames,
    excludedNeutral,
    excludedUnfinished,
    excludedPractice,
    wins,
    draws,
    losses,
    winRatePct: includedGames > 0 ? Math.round((wins / includedGames) * 100) : null,
    analyzedUserPlies,
    meanAccuracyPct,
    medianAccuracyPct: median(perGameAccuracies),
    mistakesPer100Plies:
      analyzedUserPlies > 0
        ? Math.round(((totalMistakes + totalBlunders) / analyzedUserPlies) * 1000) / 10
        : null,
    blundersPer100Plies:
      analyzedUserPlies > 0
        ? Math.round((totalBlunders / analyzedUserPlies) * 1000) / 10
        : null,
    missedWins,
    depthBreakdown,
    phaseErrors,
    clockStats: { available: false, reason: 'no_clock_data' },
    previousPeriodWinRatePct: prevTotal > 0 ? Math.round((prevWins / prevTotal) * 100) : null,
  }
}

export interface SkillMapEntry {
  id: 'fundamentals' | 'tactics' | 'middlegame' | 'endgame' | 'calculation' | 'time'
  labelVi: string
  labelEn: string
  score: number | null
  sampleCount: number
  minSample: number
  status: 'insufficient' | 'developing' | 'solid'
  dueDrills: number
  target: 'study' | 'training' | 'stats'
  detailVi: string
  detailEn: string
}

/**
 * Evidence-based 6-domain Skill Map derived strictly from verified independent records.
 * Never fabricates 0% fail scores when sampleCount < minSample.
 */
export function computeSkillMap(storage: Storage = appStorage): SkillMapEntry[] {
  const now = Date.now()
  const attempts = loadFinalizedAttempts(storage).filter(
    (a) => a.outcome !== 'ABANDONED' && a.outcome !== 'SKIPPED',
  )
  const independentSolves = attempts.filter(
    (a) => a.outcome === 'SOLVED' && a.independentFirstCorrect,
  ).length
  const dueMistakes = loadMistakes(storage).filter((m) => !m.mastered && m.dueAt <= now).length
  const lessonsDone = loadCompletedLessons(storage).size
  const endgamesDone = loadCompletedEndgames(storage).size
  const midDone = loadCompletedMiddlegame(storage).size
  const pracDone = loadCompletedPractice(storage).size

  const makeEntry = (
    id: SkillMapEntry['id'],
    labelVi: string,
    labelEn: string,
    score: number | null,
    sampleCount: number,
    minSample: number,
    dueDrills: number,
    target: SkillMapEntry['target'],
    detailVi: string,
    detailEn: string,
  ): SkillMapEntry => ({
    id,
    labelVi,
    labelEn,
    score: sampleCount >= minSample ? score : null,
    sampleCount,
    minSample,
    status:
      sampleCount < minSample
        ? 'insufficient'
        : (score ?? 0) >= 75
          ? 'solid'
          : 'developing',
    dueDrills,
    target,
    detailVi,
    detailEn,
  })

  return [
    makeEntry(
      'fundamentals',
      'Nền tảng',
      'Fundamentals',
      Math.round((lessonsDone / chessLessons.length) * 100),
      lessonsDone,
      1,
      Math.max(0, chessLessons.length - lessonsDone),
      'study',
      `${lessonsDone}/${chessLessons.length} bài học hoàn thành`,
      `${lessonsDone}/${chessLessons.length} lessons completed`,
    ),
    makeEntry(
      'tactics',
      'Chiến thuật',
      'Tactics',
      attempts.length > 0 ? Math.round((independentSolves / attempts.length) * 100) : null,
      attempts.length,
      5,
      dueMistakes,
      'training',
      `${independentSolves}/${attempts.length} lượt đúng độc lập (loại assisted/skip)`,
      `${independentSolves}/${attempts.length} independent solves (excludes assisted/skip)`,
    ),
    makeEntry(
      'middlegame',
      'Trung cuộc & Chiến lược',
      'Middlegame & Strategy',
      Math.round((midDone / middlegameScenarios.length) * 100),
      midDone,
      1,
      Math.max(0, middlegameScenarios.length - midDone),
      'study',
      `${midDone}/${middlegameScenarios.length} tình huống hoàn thành`,
      `${midDone}/${middlegameScenarios.length} scenarios completed`,
    ),
    makeEntry(
      'endgame',
      'Tàn cuộc',
      'Endgames',
      Math.round((endgamesDone / endgameExercises.length) * 100),
      endgamesDone,
      1,
      Math.max(0, endgameExercises.length - endgamesDone),
      'study',
      `${endgamesDone}/${endgameExercises.length} thế tàn cuộc xác thực`,
      `${endgamesDone}/${endgameExercises.length} verified endgames`,
    ),
    makeEntry(
      'calculation',
      'Tính toán & Thực hành',
      'Calculation & Drills',
      Math.round((pracDone / practiceScenarios.length) * 100),
      pracDone,
      1,
      Math.max(0, practiceScenarios.length - pracDone),
      'study',
      `${pracDone}/${practiceScenarios.length} bài thực hành`,
      `${pracDone}/${practiceScenarios.length} practice drills`,
    ),
    makeEntry(
      'time',
      'Quản lý thời gian',
      'Time management',
      null,
      0,
      5,
      0,
      'stats',
      'Chưa có dữ liệu thời gian từng nước (N/A)',
      'No per-move clock telemetry yet (N/A)',
    ),
  ]
}
