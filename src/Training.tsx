import { Chess } from 'chess.js'
import { useEffect, useMemo, useRef, useState } from 'react'
import { Board } from './Board'
import type { MoveInput, Square } from './chess'
import { t } from './i18n'
import { IconHint, IconSearch, IconTrash, IconX } from './Icons'
import { upsertMistake } from './mistakes'
import {
  builtinPackPuzzles,
  loadOfflinePuzzlePack,
  parseLichessCsvWithReport,
  parsePuzzleJsonWithReport,
} from './puzzlePack'
import type { PackPuzzle } from './puzzlePack'
import {
  clearIndexedPuzzles,
  getDailyPuzzle,
  loadFailedPuzzleIds,
  loadFavoritePuzzleIds,
  loadIndexedPuzzles,
  loadSolvedPuzzleIds,
  markPuzzleFailed,
  markPuzzleSolved,
  saveIndexedPuzzles,
  toggleFavoritePuzzle,
} from './puzzleStore'
import type { AppSettings } from './settings'
import {
  dailyGoal,
  getTrainingPlan,
  getTrainingStreak,
  loadAttempts,
  loadPuzzleRating,
  loadRushHighScores,
  saveAttempt,
  saveRushHighScore,
  updatePuzzleRating,
} from './trainingData'
import type { RushMode } from './trainingData'
import {
  DEFAULT_TRAINING_FILTERS,
  countActiveFilters,
  filterPuzzles,
  isRatingRangeValid,
  loadTrainingFilters,
  loadTrainingPreferences,
  pickNextFromFiltered,
  saveTrainingFilters,
  saveTrainingPreferences,
} from './trainingFilters'
import type { AttemptStatus, LengthFilter, RatingFilter, RelativeOffset, TrainingFilters, TrainingPreferences } from './trainingFilters'

type PrimaryMode = 'rated' | 'rush' | 'survival' | 'streak'

const MATE_THEMES = new Set(['Back rank', 'Mate in 1', 'Mate in 2', 'Smothered mate', 'Queen and king', 'mateIn1', 'mateIn2', 'backRankMate'])
const ENDGAME_THEMES = new Set(['Promotion', 'Endgame tactics', 'endgame'])

function themeGroupOf(theme: string): 'mate' | 'tactics' | 'endgame' {
  if (MATE_THEMES.has(theme)) return 'mate'
  if (ENDGAME_THEMES.has(theme)) return 'endgame'
  return 'tactics'
}

function isCorrectMove(pos: Chess, puzzle: PackPuzzle, move: MoveInput, step: number): boolean {
  const expected = puzzle.line[step]
  if (!expected) return false
  const clone = new Chess(pos.fen())
  try {
    clone.move(move)
  } catch {
    return false
  }
  if (puzzle.goal === 'mate' && step === puzzle.line.length - 1 && clone.isCheckmate()) return true
  return move.from === expected.from && move.to === expected.to && move.promotion === expected.promotion
}

function difficultySelectValue(rating: RatingFilter): string {
  if (rating.kind === 'adaptive') return 'adaptive'
  if (rating.kind === 'relative') return `rel:${rating.offset}`
  if (rating.min === undefined && rating.max === 999) return 'band:lt1000'
  if (rating.min === 1000 && rating.max === 1399) return 'band:1000-1400'
  if (rating.min === 1400 && rating.max === 1799) return 'band:1400-1800'
  if (rating.min === 1800 && rating.max === undefined) return 'band:gt1800'
  return 'custom'
}

function ratingFromSelectValue(val: string): RatingFilter {
  if (val === 'adaptive') return { kind: 'adaptive' }
  if (val.startsWith('rel:')) {
    return { kind: 'relative', offset: Number(val.slice(4)) as RelativeOffset }
  }
  if (val === 'band:lt1000') return { kind: 'range', max: 999 }
  if (val === 'band:1000-1400') return { kind: 'range', min: 1000, max: 1399 }
  if (val === 'band:1400-1800') return { kind: 'range', min: 1400, max: 1799 }
  if (val === 'band:gt1800') return { kind: 'range', min: 1800 }
  return { kind: 'adaptive' }
}

export function Training({
  settings,
  focusMode = false,
  onToggleFocus,
}: {
  settings: AppSettings
  focusMode?: boolean
  onToggleFocus?: () => void
}) {
  const lang = settings.language
  const [pool, setPool] = useState<PackPuzzle[]>(builtinPackPuzzles)
  const [mode, setMode] = useState<PrimaryMode>('rated')
  const [rushDuration, setRushDuration] = useState<'rush3' | 'rush5'>('rush3')

  // Unified committed filter model & separate display preferences
  const [filters, setFilters] = useState<TrainingFilters>(() => loadTrainingFilters())
  const [prefs, setPrefs] = useState<TrainingPreferences>(() => loadTrainingPreferences())
  const [drawerOpen, setDrawerOpen] = useState(false)
  const [draftFilters, setDraftFilters] = useState<TrainingFilters>(filters)
  const [themePickerOpen, setThemePickerOpen] = useState(false)
  const [themeDraft, setThemeDraft] = useState<string[]>(filters.themeIds)
  const [themeSearch, setThemeSearch] = useState('')
  const [expandedGroups, setExpandedGroups] = useState<Record<'mate' | 'tactics' | 'endgame', boolean>>({
    mate: true,
    tactics: true,
    endgame: true,
  })
  const [libraryOpen, setLibraryOpen] = useState(false)
  const [confirmClear, setConfirmClear] = useState(false)

  // Learner state (separate from catalog)
  const [favorites, setFavorites] = useState<Set<string>>(() => loadFavoritePuzzleIds())
  const [solvedIds, setSolvedIds] = useState<Set<string>>(() => loadSolvedPuzzleIds())
  const [failedIds, setFailedIds] = useState<Set<string>>(() => loadFailedPuzzleIds())
  const [rating, setRating] = useState<number>(() => loadPuzzleRating())
  const [ratingDelta, setRatingDelta] = useState<number | null>(null)
  const [seenIds, setSeenIds] = useState<Set<string>>(() => new Set())
  const [active, setActive] = useState<PackPuzzle | null>(() => builtinPackPuzzles()[0] ?? null)
  const [step, setStep] = useState(0)
  const [status, setStatus] = useState('')
  const [tried, setTried] = useState(false)
  const [hintLevel, setHintLevel] = useState<0 | 1 | 2 | 3>(0)
  const [seconds, setSeconds] = useState(0)
  const [solved, setSolved] = useState(false)
  const [attemptVersion, setAttemptVersion] = useState(0)

  // Challenge state (Rush 3/5, Survival, Streak)
  const [rushActive, setRushActive] = useState(false)
  const [rushScore, setRushScore] = useState(0)
  const [rushStrikes, setRushStrikes] = useState(0)
  const [rushTime, setRushTime] = useState(180)
  const [rushIdx, setRushIdx] = useState(0)
  const [rushFailed, setRushFailed] = useState<PackPuzzle[]>([])
  const [rushHigh, setRushHigh] = useState(() => loadRushHighScores())

  // Import state (inside Library modal)
  const [importText, setImportText] = useState('')
  const [importMsg, setImportMsg] = useState('')
  const [importErr, setImportErr] = useState('')

  const userInteractedRef = useRef(false)
  const activeChallengeMode: RushMode = mode === 'rush' ? rushDuration : mode === 'streak' ? 'streak' : 'survival'

  const themeLabel = (theme: string): string => {
    if (lang !== 'vi') return theme
    const map: Record<string, string> = {
      'Back rank': 'Hàng cuối',
      'Mate in 1': 'Chiếu hết 1 nước',
      'Mate in 2': 'Chiếu hết 2 nước',
      'Smothered mate': 'Chiếu hết ngạt',
      'Queen and king': 'Hậu & Vua',
      'Knight fork': 'Bắt đôi Mã',
      Pin: 'Ghim quân',
      Skewer: 'Xiên quân',
      'Discovered check': 'Chiếu mở',
      'Double attack': 'Tấn công đôi',
      Deflection: 'Đánh lạc hướng',
      Promotion: 'Phong cấp',
      'Endgame tactics': 'Chiến thuật tàn cuộc',
    }
    return map[theme] ?? theme
  }

  // Persist committed filters & preferences
  useEffect(() => {
    saveTrainingFilters(filters)
  }, [filters])

  useEffect(() => {
    saveTrainingPreferences(prefs)
  }, [prefs])

  // Escape closes overlays first; only exits Focus mode when no overlay is open
  useEffect(() => {
    function onKey(e: KeyboardEvent) {
      if (e.key !== 'Escape') return
      if (drawerOpen) {
        setDrawerOpen(false)
      } else if (themePickerOpen) {
        setThemePickerOpen(false)
      } else if (libraryOpen) {
        setLibraryOpen(false)
      } else if (focusMode && onToggleFocus) {
        onToggleFocus()
      }
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [drawerOpen, focusMode, libraryOpen, onToggleFocus, themePickerOpen])

  // Load offline pack + IndexedDB custom imports
  useEffect(() => {
    let mounted = true
    void Promise.all([loadOfflinePuzzlePack(), loadIndexedPuzzles()]).then(([base, indexed]) => {
      if (!mounted) return
      const merged = new Map<string, PackPuzzle>()
      for (const p of base) merged.set(p.id, p)
      for (const p of indexed) merged.set(p.id, p)
      const loaded = Array.from(merged.values()).sort((a, b) => a.rating - b.rating)
      setPool(loaded)
      if (userInteractedRef.current) return
      let restored: PackPuzzle | undefined
      try {
        const lastId = sessionStorage.getItem('gambit-active-puzzle:v1')
        if (lastId) restored = loaded.find((p) => p.id === lastId)
      } catch {
        // Ignore.
      }
      const nextList = filterPuzzles(loaded, loadTrainingFilters(), {
        favorites: loadFavoritePuzzleIds(),
        solved: loadSolvedPuzzleIds(),
        failed: loadFailedPuzzleIds(),
      })
      const picked = restored ?? pickNextFromFiltered(nextList, loadPuzzleRating(), loadTrainingFilters().rating, new Set())
      if (picked) {
        setActive(picked)
        setStep(0)
        setSolved(false)
        setTried(false)
        setStatus('')
      }
    })
    return () => {
      mounted = false
    }
  }, [])

  useEffect(() => {
    if (!active) return
    try {
      sessionStorage.setItem('gambit-active-puzzle:v1', active.id)
    } catch {
      // Ignore.
    }
  }, [active])

  const learnerState = useMemo(
    () => ({ favorites, solved: solvedIds, failed: failedIds }),
    [failedIds, favorites, solvedIds],
  )

  const matchingPool = useMemo(() => filterPuzzles(pool, filters, learnerState), [filters, learnerState, pool])
  const draftMatchCount = useMemo(
    () => filterPuzzles(pool, draftFilters, learnerState).length,
    [draftFilters, learnerState, pool],
  )
  const activeFilterCount = countActiveFilters(filters)

  const themeCounts = useMemo(() => {
    const map = new Map<string, number>()
    for (const p of pool) {
      map.set(p.theme, (map.get(p.theme) ?? 0) + 1)
    }
    return map
  }, [pool])

  const groupedThemes = useMemo(() => {
    const q = themeSearch.trim().toLowerCase()
    const groups: Record<'mate' | 'tactics' | 'endgame', string[]> = { mate: [], tactics: [], endgame: [] }
    for (const th of Array.from(themeCounts.keys()).sort((a, b) => (themeCounts.get(b) ?? 0) - (themeCounts.get(a) ?? 0))) {
      const vi = themeLabel(th).toLowerCase()
      if (q && !vi.includes(q) && !th.toLowerCase().includes(q)) continue
      groups[themeGroupOf(th)].push(th)
    }
    return groups
  }, [themeCounts, themeSearch, lang])

  const attempts = useMemo(() => {
    void attemptVersion
    try {
      return loadAttempts()
    } catch {
      return []
    }
  }, [attemptVersion])

  const plan = useMemo(() => getTrainingPlan(attempts), [attempts])
  const streak = useMemo(() => getTrainingStreak(attempts), [attempts])

  useEffect(() => {
    if (mode !== 'rated' || solved || !active) return
    const timer = window.setInterval(() => setSeconds((s) => s + 1), 1000)
    return () => window.clearInterval(timer)
  }, [active, mode, solved])

  useEffect(() => {
    if (!rushActive || mode !== 'rush') return
    const timer = window.setInterval(() => {
      setRushTime((left) => {
        if (left <= 1) {
          setRushActive(false)
          return 0
        }
        return left - 1
      })
    }, 1000)
    return () => window.clearInterval(timer)
  }, [mode, rushActive])

  useEffect(() => {
    if (!rushActive && mode !== 'rated' && rushScore > 0) {
      setRushHigh(saveRushHighScore(activeChallengeMode, rushScore))
    }
    if (!rushActive && mode !== 'rated' && rushFailed.length > 0) {
      for (const failed of rushFailed) {
        upsertMistake({ fen: failed.fen, bestMove: failed.line[0], source: 'puzzle', label: failed.title })
      }
      setRushFailed([])
    }
  }, [activeChallengeMode, mode, rushActive, rushFailed, rushScore])

  const currentPos = useMemo(() => {
    if (!active) return new Chess()
    const c = new Chess(active.fen)
    for (let i = 0; i < step; i += 1) {
      try {
        c.move(active.line[i])
      } catch {
        break
      }
    }
    return c
  }, [active, step])

  const rushSorted = useMemo(() => [...pool].sort((a, b) => a.rating - b.rating), [pool])
  const rushPuzzle = rushSorted[rushIdx % Math.max(1, rushSorted.length)] ?? pool[0]

  function loadNext(nextFilters: TrainingFilters = filters, baseSeen: Set<string> = seenIds) {
    const nextSeen = new Set(baseSeen)
    if (active) nextSeen.add(active.id)
    const filtered = filterPuzzles(pool, nextFilters, learnerState)
    const picked = pickNextFromFiltered(filtered, rating, nextFilters.rating, nextSeen)
    setSeenIds(nextSeen)
    setActive(picked)
    setStep(0)
    setSolved(false)
    setTried(false)
    setRatingDelta(null)
    setHintLevel(0)
    setStatus('')
    setSeconds(0)
  }

  function applyFilterChanges(nextFilters: TrainingFilters) {
    setFilters(nextFilters)
    // Apply to next puzzle cleanly without interrupting an in-progress attempt
    if (!userInteractedRef.current || solved || !active) {
      loadNext(nextFilters, new Set())
    } else {
      setStatus(
        lang === 'vi'
          ? 'Đã áp dụng bộ lọc — sẽ dùng cho câu đố tiếp theo.'
          : 'Filters applied — will be used for the next puzzle.',
      )
    }
  }

  function handleMove(mv: MoveInput) {
    if (!active || solved) return
    userInteractedRef.current = true
    if (isCorrectMove(currentPos, active, mv, step)) {
      const nextStep = step + 2
      if (nextStep >= active.line.length) {
        const alreadySolved = solvedIds.has(active.id)
        if (!tried && !alreadySolved) {
          const prev = rating
          const nextRating = updatePuzzleRating(true, active.rating)
          setRating(nextRating)
          setRatingDelta(nextRating - prev)
          setSolvedIds(markPuzzleSolved(active.id))
          try {
            saveAttempt({ id: Math.random().toString(36).slice(2), puzzleId: active.id, solved: true, at: Date.now() })
            setAttemptVersion((v) => v + 1)
          } catch {
            // Ignore quota errors.
          }
        }
        setStep(Math.min(step + 1, active.line.length))
        setSolved(true)
        setHintLevel(0)
        setStatus(
          alreadySolved
            ? lang === 'vi'
              ? 'Đã giải trước đó (luyện tập, không cộng rating).'
              : 'Already solved (practice mode, rating unchanged).'
            : t(lang, 'puzzleSolved'),
        )
        if (prefs.autoNext) {
          window.setTimeout(() => loadNext(), 900)
        }
      } else {
        setStep(nextStep)
        setStatus(t(lang, 'drillCorrect'))
      }
    } else {
      if (!tried && !solvedIds.has(active.id)) {
        const prev = rating
        const nextRating = updatePuzzleRating(false, active.rating)
        setRating(nextRating)
        setRatingDelta(nextRating - prev)
        setFailedIds(markPuzzleFailed(active.id))
        upsertMistake({ fen: active.fen, bestMove: active.line[0], source: 'puzzle', label: active.title })
      }
      setTried(true)
      setStatus(t(lang, 'puzzleMissed'))
    }
  }

  function reveal() {
    if (!active) return
    userInteractedRef.current = true
    if (!tried && !solvedIds.has(active.id)) {
      const prev = rating
      const nextRating = updatePuzzleRating(false, active.rating)
      setRating(nextRating)
      setRatingDelta(nextRating - prev)
      setFailedIds(markPuzzleFailed(active.id))
      upsertMistake({ fen: active.fen, bestMove: active.line[0], source: 'puzzle', label: active.title })
    }
    setTried(true)
    setSolved(true)
    setStep(active.line.length)
    let sanLabel = ''
    try {
      const c = new Chess(active.fen)
      const mv = c.move(active.line[0])
      if (mv) sanLabel = `${mv.san} `
    } catch {
      // Fallback to coordinates only.
    }
    setStatus(`${sanLabel}(${active.line[0].from}→${active.line[0].to})`)
  }

  function startChallenge(nextMode: 'rush' | 'survival' | 'streak', duration: 'rush3' | 'rush5' = rushDuration) {
    setMode(nextMode)
    if (nextMode === 'rush') setRushDuration(duration)
    setRushScore(0)
    setRushStrikes(0)
    setRushIdx(0)
    setRushFailed([])
    setRushTime(duration === 'rush3' ? 180 : 300)
    setRushActive(true)
  }

  function handleRushMove(mv: MoveInput) {
    if (!rushActive || !rushPuzzle) return
    const pos = new Chess(rushPuzzle.fen)
    if (isCorrectMove(pos, rushPuzzle, mv, 0)) {
      setRushScore((s) => s + 1)
    } else {
      setRushFailed((prev) => (prev.some((p) => p.id === rushPuzzle.id) ? prev : [...prev, rushPuzzle]))
      const nextStrikes = rushStrikes + 1
      setRushStrikes(nextStrikes)
      if (mode === 'streak' || nextStrikes >= 3) {
        setRushActive(false)
        return
      }
    }
    if (rushIdx + 1 >= rushSorted.length) {
      setRushActive(false)
      return
    }
    setRushIdx((i) => i + 1)
  }

  async function handleImport() {
    try {
      const trimmed = importText.trim()
      const report = trimmed.startsWith('[')
        ? parsePuzzleJsonWithReport(trimmed, 500)
        : parseLichessCsvWithReport(trimmed, 500)
      if (!report.valid.length) throw new Error('No valid puzzles found.')
      await saveIndexedPuzzles(report.valid)
      const [base, indexed] = await Promise.all([loadOfflinePuzzlePack(), loadIndexedPuzzles()])
      const merged = new Map<string, PackPuzzle>()
      for (const p of base) merged.set(p.id, p)
      for (const p of indexed) merged.set(p.id, p)
      setPool(Array.from(merged.values()).sort((a, b) => a.rating - b.rating))
      const extra =
        report.invalidCount > 0 || report.duplicateCount > 0
          ? lang === 'vi'
            ? ` (bỏ qua ${report.invalidCount} lỗi, ${report.duplicateCount} trùng)`
            : ` (skipped ${report.invalidCount} invalid, ${report.duplicateCount} duplicate)`
          : ''
      setImportMsg(`${t(lang, 'importedPuzzlesMsg')} (+${report.valid.length})${extra}`)
      setImportErr('')
      setImportText('')
    } catch (err) {
      setImportMsg('')
      setImportErr(err instanceof Error ? err.message : 'Import failed.')
    }
  }

  const themeSummaryText =
    filters.themeIds.length === 0
      ? t(lang, 'allThemes')
      : filters.themeIds.length === 1
        ? themeLabel(filters.themeIds[0])
        : `${themeLabel(filters.themeIds[0])} +${filters.themeIds.length - 1}`

  const hintSquares: Square[] = active && hintLevel >= 2 && !solved && active.line[step] ? [active.line[step].from] : []
  const hintArrows =
    active && hintLevel >= 3 && !solved && active.line[step]
      ? [{ from: active.line[step].from, to: active.line[step].to, color: '#e3b341' }]
      : []

  const turnLabel = active
    ? new Chess(active.fen).turn() === 'w'
      ? t(lang, 'whiteToMove')
      : t(lang, 'blackToMove')
    : ''

  return (
    <div className="page-container">
      {/* Compact Header */}
      <div className="page-header">
        <div className="page-title-group">
          <h1 className="page-title">{t(lang, 'trainingTitle')}</h1>
          {!focusMode && (
            <p className="page-subtitle" style={{ display: 'flex', alignItems: 'center', gap: '0.5rem', flexWrap: 'wrap' }}>
              <span>
                {t(lang, 'statPuzzleRating')} <strong className="mono">{rating}</strong>
                {ratingDelta !== null && (
                  <span className="mono" style={{ marginInlineStart: '0.25rem', color: ratingDelta >= 0 ? 'var(--cls-best)' : 'var(--cls-blunder)' }}>
                    {ratingDelta >= 0 ? `+${ratingDelta}` : ratingDelta}
                  </span>
                )}
              </span>
              <span>·</span>
              <span>{t(lang, 'statStreak')} <strong className="mono">{streak}d</strong></span>
              <span>·</span>
              <button
                type="button"
                className="btn btn-ghost btn-sm"
                style={{ padding: '0.1rem 0.4rem', minHeight: 'auto' }}
                onClick={() => {
                  const daily = getDailyPuzzle(pool)
                  if (!daily) return
                  setMode('rated')
                  setActive(daily)
                  setStep(0)
                  setSolved(false)
                  setTried(false)
                  setRatingDelta(null)
                  setHintLevel(0)
                  setStatus(lang === 'vi' ? 'Câu đố hôm nay' : 'Daily puzzle')
                  setSeconds(0)
                }}
              >
                {lang === 'vi' ? 'Câu đố hôm nay' : 'Daily puzzle'}
              </button>
            </p>
          )}
        </div>
        <div className="header-actions">
          {!focusMode && (
            <button
              type="button"
              className="btn btn-secondary btn-sm"
              onClick={() => setLibraryOpen(true)}
            >
              {lang === 'vi' ? 'Kho câu đố' : 'Puzzle Library'}
            </button>
          )}
          {onToggleFocus && (
            <button
              type="button"
              className="btn btn-secondary btn-sm"
              aria-pressed={focusMode}
              onClick={onToggleFocus}
            >
              {focusMode ? t(lang, 'exitFocus') : t(lang, 'focusMode')}
            </button>
          )}
        </div>
      </div>

      {/* 4 Primary Modes */}
      <div className="tab-bar" role="tablist" aria-label={lang === 'vi' ? 'Chế độ luyện tập' : 'Training mode'}>
        <button type="button" role="tab" className="tab-btn" aria-selected={mode === 'rated'} onClick={() => { setMode('rated'); setRushActive(false) }}>
          {t(lang, 'tabRated')}
        </button>
        <button type="button" role="tab" className="tab-btn" aria-selected={mode === 'rush'} onClick={() => { setMode('rush'); setRushActive(false) }}>
          Rush
        </button>
        <button type="button" role="tab" className="tab-btn" aria-selected={mode === 'survival'} onClick={() => startChallenge('survival')}>
          {t(lang, 'tabSurvival')}
        </button>
        <button type="button" role="tab" className="tab-btn" aria-selected={mode === 'streak'} onClick={() => startChallenge('streak')}>
          {lang === 'vi' ? 'Chuỗi thắng' : 'Streak'}
        </button>
      </div>

      {mode !== 'rated' ? (
        <div className="play-layout">
          <div className="board-column">
            {rushPuzzle && (
              <Board
                key={`${mode}-${rushIdx}`}
                position={new Chess(rushPuzzle.fen)}
                orientation={new Chess(rushPuzzle.fen).turn()}
                autoQueen={settings.autoQueen}
                showCoordinates={settings.showCoordinates}
                interactive={rushActive}
                onMove={handleRushMove}
              />
            )}
          </div>
          <section className="panel">
            <div className="panel-head">
              <h2>
                {mode === 'rush'
                  ? `Rush (${rushDuration === 'rush3' ? '3m' : '5m'})`
                  : mode === 'streak'
                    ? lang === 'vi'
                      ? 'Chuỗi thắng'
                      : 'Streak'
                    : t(lang, 'tabSurvival')}
              </h2>
              <span className="subtle-text mono">{t(lang, 'rushBest')}: {rushHigh[activeChallengeMode]}</span>
            </div>
            <div className="panel-body">
              {mode === 'rush' && !rushActive && (
                <div className="chip-row" role="group" aria-label={lang === 'vi' ? 'Thời lượng Rush' : 'Rush duration'}>
                  <button
                    type="button"
                    className="chip"
                    aria-pressed={rushDuration === 'rush3'}
                    onClick={() => setRushDuration('rush3')}
                  >
                    3 {t(lang, 'minutesShort')} ({rushHigh.rush3})
                  </button>
                  <button
                    type="button"
                    className="chip"
                    aria-pressed={rushDuration === 'rush5'}
                    onClick={() => setRushDuration('rush5')}
                  >
                    5 {t(lang, 'minutesShort')} ({rushHigh.rush5})
                  </button>
                </div>
              )}
              <div className="vision-prompt">
                <span className="vision-target">{rushScore}</span>
                {mode === 'rush' && (
                  <span className="mono">{Math.floor(rushTime / 60)}:{String(rushTime % 60).padStart(2, '0')}</span>
                )}
                <span className="rush-strikes">
                  {t(lang, 'rushStrikes')}: {rushStrikes}/{mode === 'streak' ? 1 : 3}
                </span>
              </div>
              {!rushActive && (
                <button type="button" className="btn btn-primary" onClick={() => startChallenge(mode, rushDuration)}>
                  {t(lang, 'rushStart')}
                </button>
              )}
              {rushPuzzle && (
                <p className="muted-text">
                  ~{rushPuzzle.rating} · {themeLabel(rushPuzzle.theme)}
                </p>
              )}
            </div>
          </section>
        </div>
      ) : (
        <>
          {/* Single Compact 3-Control Toolbar */}
          {!focusMode && (
            <div className="training-toolbar">
              <select
                className="select"
                style={{ width: 'auto', minHeight: '2.15rem', paddingBlock: '0.25rem', fontSize: '0.82rem' }}
                aria-label={lang === 'vi' ? 'Độ khó' : 'Difficulty'}
                value={difficultySelectValue(filters.rating)}
                onChange={(e) => {
                  const nextRating = ratingFromSelectValue(e.target.value)
                  applyFilterChanges({ ...filters, rating: nextRating })
                }}
              >
                <option value="adaptive">{lang === 'vi' ? 'Độ khó: Tự động' : 'Difficulty: Adaptive'}</option>
                <option value="rel:-400">{lang === 'vi' ? 'Rất dễ (-400)' : 'Very easy (-400)'}</option>
                <option value="rel:-200">{lang === 'vi' ? 'Dễ (-200)' : 'Easy (-200)'}</option>
                <option value="rel:0">{lang === 'vi' ? 'Vừa (±0)' : 'Normal (±0)'}</option>
                <option value="rel:200">{lang === 'vi' ? 'Khó (+200)' : 'Hard (+200)'}</option>
                <option value="rel:400">{lang === 'vi' ? 'Rất khó (+400)' : 'Very hard (+400)'}</option>
                <option value="band:lt1000">&lt;1000</option>
                <option value="band:1000-1400">1000–1400</option>
                <option value="band:1400-1800">1400–1800</option>
                <option value="band:gt1800">1800+</option>
                {difficultySelectValue(filters.rating) === 'custom' && (
                  <option value="custom">{lang === 'vi' ? 'Khoảng tùy chỉnh' : 'Custom range'}</option>
                )}
              </select>

              <div className="theme-picker-wrap">
                <button
                  type="button"
                  className="btn btn-secondary btn-sm"
                  aria-expanded={themePickerOpen}
                  onClick={() => {
                    setThemeDraft(filters.themeIds)
                    setThemeSearch('')
                    setThemePickerOpen((o) => !o)
                  }}
                >
                  {lang === 'vi' ? 'Chủ đề:' : 'Theme:'} {themeSummaryText} ▾
                </button>
                {themePickerOpen && (
                  <div className="theme-picker-popover" role="dialog" aria-label={lang === 'vi' ? 'Chọn chủ đề' : 'Pick themes'}>
                    <div style={{ padding: '0.6rem 0.75rem', borderBottom: '1px solid var(--border)' }}>
                      <div className="search-box">
                        <IconSearch size={14} />
                        <input
                          type="search"
                          className="input"
                          style={{ minHeight: '2rem', fontSize: '0.82rem' }}
                          placeholder={lang === 'vi' ? 'Tìm chủ đề…' : 'Search themes…'}
                          value={themeSearch}
                          onChange={(e) => setThemeSearch(e.target.value)}
                        />
                      </div>
                    </div>
                    <div className="theme-picker-body">
                      <button
                        type="button"
                        className="theme-option-row"
                        style={{ background: themeDraft.length === 0 ? 'var(--accent-soft)' : 'transparent', border: 'none', width: '100%', color: 'var(--text)' }}
                        onClick={() => setThemeDraft([])}
                      >
                        <span>{t(lang, 'allThemes')}</span>
                        <span className="mono subtle-text">{pool.length}</span>
                      </button>
                      {([
                        ['mate', lang === 'vi' ? 'Chiếu hết' : 'Checkmates'],
                        ['tactics', lang === 'vi' ? 'Chiến thuật' : 'Tactics'],
                        ['endgame', lang === 'vi' ? 'Tàn cuộc & Phong cấp' : 'Endgame & Promotion'],
                      ] as const).map(([grp, label]) => {
                        const list = groupedThemes[grp]
                        if (!list.length) return null
                        const expanded = expandedGroups[grp]
                        return (
                          <div key={grp}>
                            <button
                              type="button"
                              className="theme-group-header"
                              aria-expanded={expanded}
                              onClick={() => setExpandedGroups((prev) => ({ ...prev, [grp]: !prev[grp] }))}
                            >
                              <span>{expanded ? '▾' : '▸'} {label}</span>
                              <span className="mono">{list.length}</span>
                            </button>
                            {expanded &&
                              list.map((th) => {
                                const checked = themeDraft.includes(th)
                                return (
                                  <div className="theme-option-row" key={th}>
                                    <label>
                                      <input
                                        type="checkbox"
                                        checked={checked}
                                        onChange={() =>
                                          setThemeDraft((prev) =>
                                            prev.includes(th) ? prev.filter((x) => x !== th) : [...prev, th],
                                          )
                                        }
                                      />
                                      <span>{themeLabel(th)}</span>
                                    </label>
                                    <span className="mono subtle-text">{themeCounts.get(th) ?? 0}</span>
                                  </div>
                                )
                              })}
                          </div>
                        )
                      })}
                    </div>
                    <div className="drawer-foot">
                      <button type="button" className="btn btn-ghost btn-sm" onClick={() => setThemeDraft([])}>
                        {lang === 'vi' ? 'Đặt lại' : 'Reset'}
                      </button>
                      <button
                        type="button"
                        className="btn btn-primary btn-sm"
                        onClick={() => {
                          applyFilterChanges({ ...filters, themeIds: themeDraft })
                          setThemePickerOpen(false)
                        }}
                      >
                        {lang === 'vi' ? 'Áp dụng' : 'Apply'}
                      </button>
                    </div>
                  </div>
                )}
              </div>

              <button
                type="button"
                className="btn btn-secondary btn-sm"
                onClick={() => {
                  setDraftFilters(filters)
                  setDrawerOpen(true)
                }}
              >
                {lang === 'vi' ? 'Bộ lọc' : 'Filters'}
                {activeFilterCount > 0 ? ` (${activeFilterCount})` : ''}
              </button>

              <div className="training-toolbar-meta">
                <span className="mono" aria-live="polite">
                  {matchingPool.length} {lang === 'vi' ? 'phù hợp' : 'matches'}
                </span>
                {activeFilterCount > 0 && (
                  <button
                    type="button"
                    className="btn btn-ghost btn-sm"
                    style={{ minHeight: 'auto', padding: '0.15rem 0.4rem' }}
                    onClick={() => applyFilterChanges(DEFAULT_TRAINING_FILTERS)}
                  >
                    {lang === 'vi' ? 'Xóa lọc' : 'Clear'}
                  </button>
                )}
              </div>
            </div>
          )}

          {/* Board-First Layout */}
          <div className="play-layout">
            <div className="board-column">
              {active ? (
                <Board
                  key={`${active.id}-${step}`}
                  position={currentPos}
                  orientation={new Chess(active.fen).turn()}
                  highlightedSquares={hintSquares}
                  arrows={hintArrows}
                  autoQueen={settings.autoQueen}
                  showCoordinates={settings.showCoordinates}
                  interactive={!solved}
                  onMove={handleMove}
                />
              ) : (
                <div className="panel">
                  <div className="panel-body">
                    <p className="muted-text">
                      {lang === 'vi'
                        ? 'Không có câu đố nào khớp với bộ lọc hiện tại.'
                        : 'No puzzles match the current filters.'}
                    </p>
                    <button
                      type="button"
                      className="btn btn-primary btn-sm"
                      style={{ alignSelf: 'start' }}
                      onClick={() => applyFilterChanges(DEFAULT_TRAINING_FILTERS)}
                    >
                      {lang === 'vi' ? 'Đặt lại bộ lọc' : 'Reset filters'}
                    </button>
                  </div>
                </div>
              )}
            </div>

            {active && (
              <section className="panel">
                <div className="panel-head">
                  <h2>{prefs.hideTheme && !solved ? (lang === 'vi' ? 'Câu đố chiến thuật' : 'Tactical puzzle') : active.title}</h2>
                  <div className="header-actions">
                    <button
                      type="button"
                      className="btn btn-ghost btn-sm"
                      aria-pressed={favorites.has(active.id)}
                      aria-label={lang === 'vi' ? 'Đánh dấu yêu thích' : 'Toggle favorite'}
                      title={lang === 'vi' ? 'Đánh dấu yêu thích' : 'Toggle favorite'}
                      onClick={() => setFavorites(toggleFavoritePuzzle(active.id))}
                    >
                      {favorites.has(active.id) ? '★' : '☆'}
                    </button>
                    {(!prefs.hideRating || solved) && <span className="subtle-text mono">~{active.rating}</span>}
                    <span className="subtle-text mono">{seconds}s</span>
                    {(!prefs.hideTheme || solved) && <span className="badge badge-draw">{themeLabel(active.theme)}</span>}
                  </div>
                </div>
                <div className="panel-body">
                  <div className="subtle-text" style={{ fontWeight: 600 }}>{turnLabel}</div>
                  <p className="muted-text">
                    {prefs.hideTheme && !solved
                      ? lang === 'vi'
                        ? 'Tìm nước đi tốt nhất.'
                        : 'Find the best move.'
                      : (active.prompt ?? `${themeLabel(active.theme)} · ${active.line.length > 1 ? 'Multi-move' : '1 move'}`)}
                  </p>
                  {hintLevel >= 1 && !solved && (
                    <p className="subtle-text">
                      <strong>{lang === 'vi' ? 'Gợi ý' : 'Hint'} ({hintLevel}/3):</strong>{' '}
                      {hintLevel === 1
                        ? `${lang === 'vi' ? 'Chủ đề' : 'Concept'}: ${themeLabel(active.theme)}`
                        : hintLevel === 2
                          ? lang === 'vi'
                            ? 'Chú ý quân được tô sáng trên bàn cờ.'
                            : 'Look at the highlighted piece on the board.'
                          : lang === 'vi'
                            ? 'Theo dõi mũi tên gợi ý trên bàn cờ.'
                            : 'Follow the hint arrow on the board.'}
                    </p>
                  )}
                  {status && <p className={solved ? 'status-ok' : 'status-alert'} role="status">{status}</p>}
                  <div className="progress-track">
                    <div className="progress-fill" style={{ width: `${Math.min(100, (plan.solvedToday / dailyGoal) * 100)}%` }} />
                  </div>
                  <span className="subtle-text mono">
                    {plan.solvedToday}/{dailyGoal} {t(lang, 'solvedToday')}
                  </span>
                </div>
                <div className="action-strip">
                  {solved ? (
                    <button type="button" className="btn btn-primary" onClick={() => loadNext()}>
                      {t(lang, 'nextPuzzle')}
                    </button>
                  ) : (
                    <>
                      <button
                        type="button"
                        className="btn btn-secondary btn-sm"
                        onClick={() => setHintLevel((lv) => (lv < 3 ? ((lv + 1) as 0 | 1 | 2 | 3) : 3))}
                      >
                        <IconHint size={15} />
                        {t(lang, 'hint')} {hintLevel > 0 ? `(${hintLevel}/3)` : ''}
                      </button>
                      <button type="button" className="btn btn-ghost btn-sm" onClick={reveal}>
                        {t(lang, 'showSolution')}
                      </button>
                      <button
                        type="button"
                        className="btn btn-ghost btn-sm"
                        style={{ marginInlineStart: 'auto' }}
                        onClick={() => loadNext()}
                      >
                        {t(lang, 'skipPuzzle')}
                      </button>
                    </>
                  )}
                </div>
              </section>
            )}
          </div>
        </>
      )}

      {/* Advanced Filter Drawer */}
      {drawerOpen && (
        <div className="drawer-backdrop" onClick={() => setDrawerOpen(false)}>
          <div
            className="drawer-panel"
            role="dialog"
            aria-modal="true"
            aria-label={lang === 'vi' ? 'Bộ lọc nâng cao' : 'Advanced filters'}
            onClick={(e) => e.stopPropagation()}
          >
            <div className="drawer-head">
              <h2>{lang === 'vi' ? 'Bộ lọc nâng cao' : 'Advanced filters'}</h2>
              <button
                type="button"
                className="btn btn-ghost btn-icon"
                aria-label={lang === 'vi' ? 'Đóng' : 'Close'}
                onClick={() => setDrawerOpen(false)}
              >
                <IconX size={16} />
              </button>
            </div>
            <div className="drawer-body">
              <div className="field">
                <span>{lang === 'vi' ? 'Trạng thái' : 'Status'}</span>
                <select
                  className="select"
                  value={draftFilters.status}
                  onChange={(e) => setDraftFilters((d) => ({ ...d, status: e.target.value as AttemptStatus }))}
                >
                  <option value="all">{lang === 'vi' ? 'Tất cả' : 'All'}</option>
                  <option value="unsolved">{lang === 'vi' ? 'Chưa giải' : 'Unsolved'}</option>
                  <option value="incorrect">{lang === 'vi' ? 'Đã làm sai' : 'Incorrect'} ({failedIds.size})</option>
                  <option value="favorite">{lang === 'vi' ? 'Yêu thích' : 'Favorites'} ({favorites.size})</option>
                  <option value="completed">{lang === 'vi' ? 'Đã giải' : 'Completed'} ({solvedIds.size})</option>
                </select>
              </div>

              <div className="field">
                <span>{lang === 'vi' ? 'Khoảng rating tùy chỉnh' : 'Custom rating range'}</span>
                <div style={{ display: 'flex', gap: '0.5rem' }}>
                  <input
                    type="number"
                    className="input mono"
                    placeholder="Min (400)"
                    min={400}
                    max={3500}
                    value={draftFilters.rating.kind === 'range' ? draftFilters.rating.min ?? '' : ''}
                    onChange={(e) => {
                      const val = e.target.value === '' ? undefined : Number(e.target.value)
                      const prevMax = draftFilters.rating.kind === 'range' ? draftFilters.rating.max : undefined
                      setDraftFilters((d) => ({
                        ...d,
                        rating: val === undefined && prevMax === undefined ? { kind: 'adaptive' } : { kind: 'range', min: val, max: prevMax },
                      }))
                    }}
                  />
                  <input
                    type="number"
                    className="input mono"
                    placeholder="Max (3500)"
                    min={400}
                    max={3500}
                    value={draftFilters.rating.kind === 'range' ? draftFilters.rating.max ?? '' : ''}
                    onChange={(e) => {
                      const val = e.target.value === '' ? undefined : Number(e.target.value)
                      const prevMin = draftFilters.rating.kind === 'range' ? draftFilters.rating.min : undefined
                      setDraftFilters((d) => ({
                        ...d,
                        rating: prevMin === undefined && val === undefined ? { kind: 'adaptive' } : { kind: 'range', min: prevMin, max: val },
                      }))
                    }}
                  />
                </div>
                {!isRatingRangeValid(draftFilters.rating) && (
                  <span className="status-alert" style={{ fontSize: '0.75rem' }}>
                    {lang === 'vi' ? 'Rating tối thiểu phải ≤ tối đa.' : 'Min rating must be ≤ max rating.'}
                  </span>
                )}
              </div>

              <div className="field">
                <span>{lang === 'vi' ? 'Kết hợp nhiều chủ đề' : 'Multi-theme matching'}</span>
                <select
                  className="select"
                  value={draftFilters.themeMatch}
                  onChange={(e) => setDraftFilters((d) => ({ ...d, themeMatch: e.target.value as 'any' | 'all' }))}
                >
                  <option value="any">{lang === 'vi' ? 'Khớp BẤT KỲ chủ đề nào (OR)' : 'Match ANY theme (OR)'}</option>
                  <option value="all">{lang === 'vi' ? 'Khớp TẤT CẢ chủ đề (AND)' : 'Match ALL themes (AND)'}</option>
                </select>
              </div>

              <div className="field">
                <span>{lang === 'vi' ? 'Độ dài lời giải' : 'Solution length'}</span>
                <select
                  className="select"
                  value={draftFilters.lengthFilter}
                  onChange={(e) => setDraftFilters((d) => ({ ...d, lengthFilter: e.target.value as LengthFilter }))}
                >
                  <option value="all">{lang === 'vi' ? 'Tất cả' : 'All'}</option>
                  <option value="one">{lang === 'vi' ? '1 nước (1 ply)' : '1 move (1 ply)'}</option>
                  <option value="multi">{lang === 'vi' ? 'Nhiều nước (multi-ply)' : 'Multi-move'}</option>
                </select>
              </div>

              <div className="field" style={{ borderTop: '1px solid var(--border)', paddingTop: '0.75rem' }}>
                <span>{lang === 'vi' ? 'Tùy chọn luyện tập (không ảnh hưởng bộ lọc)' : 'Training preferences (do not affect count)'}</span>
                <label className="toggle-row">
                  <span>{lang === 'vi' ? 'Ẩn chủ đề & tiêu đề (chống spoil)' : 'Hide theme & title (no spoiler)'}</span>
                  <input
                    type="checkbox"
                    checked={prefs.hideTheme}
                    onChange={(e) => setPrefs((p) => ({ ...p, hideTheme: e.target.checked }))}
                  />
                </label>
                <label className="toggle-row">
                  <span>{lang === 'vi' ? 'Ẩn rating câu đố' : 'Hide puzzle rating'}</span>
                  <input
                    type="checkbox"
                    checked={prefs.hideRating}
                    onChange={(e) => setPrefs((p) => ({ ...p, hideRating: e.target.checked }))}
                  />
                </label>
                <label className="toggle-row">
                  <span>{lang === 'vi' ? 'Tự động sang câu tiếp khi giải đúng' : 'Auto-advance on solve'}</span>
                  <input
                    type="checkbox"
                    checked={prefs.autoNext}
                    onChange={(e) => setPrefs((p) => ({ ...p, autoNext: e.target.checked }))}
                  />
                </label>
              </div>
            </div>
            <div className="drawer-foot">
              <button
                type="button"
                className="btn btn-ghost btn-sm"
                onClick={() => setDraftFilters(DEFAULT_TRAINING_FILTERS)}
              >
                {lang === 'vi' ? 'Đặt lại' : 'Reset'}
              </button>
              <div className="header-actions">
                <span className="subtle-text mono">
                  {draftMatchCount} {lang === 'vi' ? 'câu' : 'items'}
                </span>
                <button
                  type="button"
                  className="btn btn-primary btn-sm"
                  disabled={!isRatingRangeValid(draftFilters.rating)}
                  onClick={() => {
                    applyFilterChanges(draftFilters)
                    setDrawerOpen(false)
                  }}
                >
                  {lang === 'vi' ? 'Áp dụng' : 'Apply'}
                </button>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* Puzzle Library & Import Modal */}
      {libraryOpen && (
        <div className="modal-backdrop" onClick={() => setLibraryOpen(false)}>
          <div
            className="panel modal-card"
            role="dialog"
            aria-modal="true"
            aria-label={lang === 'vi' ? 'Kho câu đố' : 'Puzzle Library'}
            onClick={(e) => e.stopPropagation()}
          >
            <div className="panel-head">
              <h2>{lang === 'vi' ? 'Kho câu đố & Dữ liệu' : 'Puzzle Library & Data'}</h2>
              <button
                type="button"
                className="btn btn-ghost btn-icon"
                aria-label={lang === 'vi' ? 'Đóng' : 'Close'}
                onClick={() => setLibraryOpen(false)}
              >
                <IconX size={16} />
              </button>
            </div>
            <div className="panel-body">
              <div className="subtle-text">
                {lang === 'vi'
                  ? `Đang có ${pool.length} câu đố khả dụng trên máy (đã giải: ${solvedIds.size} · yêu thích: ${favorites.size} · đã sai: ${failedIds.size}).`
                  : `${pool.length} puzzles available on device (solved: ${solvedIds.size} · favorites: ${favorites.size} · failed: ${failedIds.size}).`}
              </div>
              <label className="field">
                <span>{t(lang, 'importPuzzlePack')}</span>
                <textarea
                  className="textarea mono"
                  rows={5}
                  placeholder="PuzzleId,FEN,Moves,Rating,... or JSON array"
                  value={importText}
                  onChange={(e) => setImportText(e.target.value)}
                />
              </label>
              {importErr && <p className="status-alert">{importErr}</p>}
              {importMsg && <p className="status-ok">{importMsg}</p>}
              <div className="header-actions" style={{ justifyContent: 'space-between', flexWrap: 'wrap' }}>
                <button
                  type="button"
                  className="btn btn-primary btn-sm"
                  disabled={!importText.trim()}
                  onClick={() => void handleImport()}
                >
                  {t(lang, 'importPgnBtn')}
                </button>
                {confirmClear ? (
                  <div className="header-actions">
                    <span className="subtle-text" style={{ fontSize: '0.75rem' }}>
                      {lang === 'vi' ? 'Chỉ xóa câu đã nhập (giữ lịch sử)?' : 'Clear imported only (keep history)?'}
                    </span>
                    <button
                      type="button"
                      className="btn btn-danger btn-sm"
                      onClick={() => {
                        void clearIndexedPuzzles().then(() => loadOfflinePuzzlePack().then(setPool))
                        setConfirmClear(false)
                      }}
                    >
                      {lang === 'vi' ? 'Xác nhận xóa' : 'Confirm'}
                    </button>
                    <button type="button" className="btn btn-ghost btn-sm" onClick={() => setConfirmClear(false)}>
                      {t(lang, 'cancel')}
                    </button>
                  </div>
                ) : (
                  <button type="button" className="btn btn-ghost btn-sm" onClick={() => setConfirmClear(true)}>
                    <IconTrash size={14} />
                    {t(lang, 'clearCustomPuzzles')}
                  </button>
                )}
              </div>
            </div>
          </div>
        </div>
      )}
    </div>
  )
}
