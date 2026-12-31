import { Chess } from 'chess.js'
import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import type { AuthUser } from './authClient'
import { Board } from './Board'
import type { MoveInput, Square } from './chess'
import { t } from './i18n'
import { IconHint, IconSearch, IconX } from './Icons'
import { loadMistakes, upsertMistake } from './mistakes'
import { computePuzzleAnalytics } from './puzzleAnalytics'
import { ensureOnDemandShard, resolveTargetRatingBand } from './datasetManager'
import { PuzzleDataCenter } from './PuzzleDataCenter'
import {
  computeDailyPuzzleSummary,
  createAttemptId,
  deriveLearnerSetsFromProgress,
  finalizeAttempt,
  formatDailyGoalText,
  getPuzzleAttemptHistory,
  migrateLegacyPuzzleState,
  toggleProgressFavorite,
} from './puzzleLifecycle'
import type { AttemptOutcome } from './puzzleLifecycle'
import { builtinPackPuzzles, loadOfflinePuzzlePack } from './puzzlePack'
import type { PackPuzzle } from './puzzlePack'
import { buildPostPuzzleExplanation, localizePuzzleCopy, translateThemeLabel } from './puzzleReview'
import { getDailyPuzzle, loadIndexedPuzzles } from './puzzleStore'
import type { AppSettings } from './settings'
import {
  dailyGoal,
  formatChallengeModeLabel,
  getTrainingStreak,
  loadAttempts,
  loadChallengeHistory,
  loadPuzzleRating,
  loadRushHighScores,
  saveChallengeRun,
  saveRushHighScore,
} from './trainingData'
import type { ChallengeRunRecord, RushMode } from './trainingData'
import {
  DEFAULT_TRAINING_FILTERS,
  countActiveFilters,
  deleteTrainingPreset,
  filterPuzzles,
  isRatingRangeValid,
  loadSavedPresets,
  loadTrainingFilters,
  loadTrainingPreferences,
  pickNextFromFiltered,
  saveTrainingFilters,
  saveTrainingPreferences,
  saveTrainingPreset,
} from './trainingFilters'
import { appStorage } from './remoteStorage'
import type {
  AttemptStatus,
  LengthFilter,
  RatingFilter,
  RelativeOffset,
  SavedTrainingPreset,
  SourceFilter,
  TrainingFilters,
  TrainingPreferences,
} from './trainingFilters'

type PrimaryMode = 'rated' | 'rush' | 'survival' | 'streak'
type CatalogState = 'seed_loading' | 'ready' | 'offline_seed'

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
  user = null,
  hydrating = false,
  onOpenAuth,
  focusMode = false,
  initialTheme,
  onClearInitialTheme,
  onToggleFocus,
  onAnalyzeFen,
}: {
  settings: AppSettings
  user?: AuthUser | null
  hydrating?: boolean
  onOpenAuth?: () => void
  focusMode?: boolean
  initialTheme?: string
  onClearInitialTheme?: () => void
  onToggleFocus?: () => void
  onAnalyzeFen?: (fen: string) => void
}) {
  const lang = settings.language
  const [pool, setPool] = useState<PackPuzzle[]>(builtinPackPuzzles)
  const [catalogState, setCatalogState] = useState<CatalogState>('seed_loading')
  const [mode, setMode] = useState<PrimaryMode>('rated')
  const [rushDuration, setRushDuration] = useState<'rush3' | 'rush5'>('rush3')

  // Unified committed filter model & separate display preferences
  const [filters, setFilters] = useState<TrainingFilters>(() => {
    const base = loadTrainingFilters()
    return initialTheme ? { ...base, themeIds: [initialTheme] } : base
  })
  const [prefs, setPrefs] = useState<TrainingPreferences>(() => loadTrainingPreferences())
  const [presets, setPresets] = useState<SavedTrainingPreset[]>(() => loadSavedPresets())
  const [presetName, setPresetName] = useState('')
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
  const [autoStreamState, setAutoStreamState] = useState<'idle' | 'syncing' | 'ready' | 'offline'>('idle')
  const autoAttemptedKeysRef = useRef<Set<string>>(new Set())
  const autoInFlightRef = useRef(false)
  const autoAbortRef = useRef<AbortController | null>(null)

  // Sparse learner state derived from puzzleLifecycle v2 (after non-destructive legacy migration)
  const [favorites, setFavorites] = useState<Set<string>>(() => {
    migrateLegacyPuzzleState()
    return deriveLearnerSetsFromProgress().favorites
  })
  const [solvedIds, setSolvedIds] = useState<Set<string>>(() => deriveLearnerSetsFromProgress().solved)
  const [failedIds, setFailedIds] = useState<Set<string>>(() => deriveLearnerSetsFromProgress().failed)
  const [attemptedIds, setAttemptedIds] = useState<Set<string>>(() => deriveLearnerSetsFromProgress().attempted)
  const [masteredIds, setMasteredIds] = useState<Set<string>>(() => deriveLearnerSetsFromProgress().mastered)

  const [rating, setRating] = useState<number>(() => loadPuzzleRating())
  const [ratingDelta, setRatingDelta] = useState<number | null>(null)
  const [seenIds, setSeenIds] = useState<Set<string>>(() => new Set())
  const [active, setActive] = useState<PackPuzzle | null>(() => builtinPackPuzzles()[0] ?? null)
  const activeRef = useRef<PackPuzzle | null>(active)
  activeRef.current = active
  const [step, setStep] = useState(0)
  const [status, setStatus] = useState('')
  const [terminalOutcome, setTerminalOutcome] = useState<AttemptOutcome | null>(null)
  const [replayStep, setReplayStep] = useState<number | null>(null)
  const [wrongMoves, setWrongMoves] = useState(0)
  const [hintLevel, setHintLevel] = useState<0 | 1 | 2 | 3>(0)
  const [seconds, setSeconds] = useState(0)
  const [solved, setSolved] = useState(false)
  const [attemptVersion, setAttemptVersion] = useState(0)

  // Challenge state (Rush 3/5, Survival, Streak) with pre-start concealment & monotonic deadline
  const [rushActive, setRushActive] = useState(false)
  const [rushFinished, setRushFinished] = useState(false)
  const [rushScore, setRushScore] = useState(0)
  const [rushStrikes, setRushStrikes] = useState(0)
  const [rushTime, setRushTime] = useState(180)
  const [rushIdx, setRushIdx] = useState(0)
  const [rushQueue, setRushQueue] = useState<PackPuzzle[]>([])
  const [rushFailed, setRushFailed] = useState<PackPuzzle[]>([])
  const [rushHigh, setRushHigh] = useState(() => loadRushHighScores())
  const [challengeHistory, setChallengeHistory] = useState<ChallengeRunRecord[]>(() => loadChallengeHistory())
  const rushDeadlineRef = useRef<number | null>(null)
  const runSavedRef = useRef<string | null>(null)

  const sessionIdRef = useRef<string>(createAttemptId())
  const attemptIdRef = useRef<string>(createAttemptId())
  const attemptStartRef = useRef<number>(Date.now())
  const movesUciRef = useRef<string[]>([])
  const finalizedRef = useRef<boolean>(false)
  const autoNextTimerRef = useRef<number | null>(null)
  const userInteractedRef = useRef(false)
  const activeChallengeMode: RushMode = mode === 'rush' ? rushDuration : mode === 'streak' ? 'streak' : 'survival'

  const themeLabel = useCallback((theme: string): string => translateThemeLabel(theme, lang), [lang])

  const syncLearnerSets = useCallback(() => {
    const sets = deriveLearnerSetsFromProgress()
    setFavorites(sets.favorites)
    setSolvedIds(sets.solved)
    setFailedIds(sets.failed)
    setAttemptedIds(sets.attempted)
    setMasteredIds(sets.mastered)
  }, [])

  const cancelAutoNext = useCallback(() => {
    if (autoNextTimerRef.current !== null) {
      window.clearTimeout(autoNextTimerRef.current)
      autoNextTimerRef.current = null
    }
  }, [])

  useEffect(() => () => cancelAutoNext(), [cancelAutoNext])

  useEffect(() => {
    if (initialTheme) {
      setFilters((prev) => ({ ...prev, themeIds: [initialTheme] }))
      onClearInitialTheme?.()
    }
  }, [initialTheme, onClearInitialTheme])

  useEffect(() => {
    saveTrainingFilters(filters)
  }, [filters])

  useEffect(() => {
    saveTrainingPreferences(prefs)
  }, [prefs])

  useEffect(() => {
    function onKey(e: KeyboardEvent) {
      if (e.key !== 'Escape') return
      if (drawerOpen) setDrawerOpen(false)
      else if (themePickerOpen) setThemePickerOpen(false)
      else if (libraryOpen) setLibraryOpen(false)
      else if (focusMode && onToggleFocus) onToggleFocus()
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [drawerOpen, focusMode, libraryOpen, onToggleFocus, themePickerOpen])

  const reloadPool = useCallback(async () => {
    try {
      const [base, indexed] = await Promise.all([loadOfflinePuzzlePack(), loadIndexedPuzzles()])
      const merged = new Map<string, PackPuzzle>()
      for (const p of base) merged.set(p.id, p)
      for (const p of indexed) merged.set(p.id, p)
      const loaded = Array.from(merged.values()).sort((a, b) => a.rating - b.rating)
      setPool(loaded)
      setCatalogState(loaded.length > builtinPackPuzzles().length ? 'ready' : 'offline_seed')
      return loaded
    } catch {
      setCatalogState('offline_seed')
      return builtinPackPuzzles()
    }
  }, [])

  // Load offline pack + IndexedDB custom/catalog/personal puzzles
  useEffect(() => {
    let mounted = true
    void reloadPool().then((loaded) => {
      if (!mounted || userInteractedRef.current) return
      let restored: PackPuzzle | undefined
      try {
        const lastId = appStorage.getItem('gambit-active-puzzle:v1')
        if (lastId) restored = loaded.find((p) => p.id === lastId)
      } catch {
        // Ignore.
      }
      const currentSets = deriveLearnerSetsFromProgress()
      const crossModeSeen = new Set<string>(currentSets.attempted)
      const crossModeFailed = new Set<string>(currentSets.failed)
      for (const m of loadMistakes()) {
        if (m.puzzleId) {
          crossModeSeen.add(m.puzzleId)
          crossModeFailed.add(m.puzzleId)
        }
      }
      for (const run of loadChallengeHistory()) {
        for (const pid of run.failedPuzzleIds) {
          crossModeSeen.add(pid)
          crossModeFailed.add(pid)
        }
      }
      const activeFilters = initialTheme ? { ...loadTrainingFilters(), themeIds: [initialTheme] } : loadTrainingFilters()
      const nextList = filterPuzzles(loaded, activeFilters, {
        favorites: currentSets.favorites,
        solved: currentSets.solved,
        failed: crossModeFailed,
        attempted: crossModeSeen,
        srsSeenIds: crossModeSeen,
      })
      const picked =
        restored && nextList.some((p) => p.id === restored.id)
          ? restored
          : pickNextFromFiltered(
              nextList,
              loadPuzzleRating(),
              activeFilters.rating,
              new Set(),
              crossModeSeen,
              undefined,
              activeFilters.status,
            )
      if (picked) {
        setActive(picked)
        setStep(0)
        setReplayStep(null)
        setSolved(false)
        setTerminalOutcome(null)
        setWrongMoves(0)
        setStatus('')
        attemptIdRef.current = createAttemptId()
        attemptStartRef.current = Date.now()
        movesUciRef.current = []
        finalizedRef.current = false
      }
    })
    return () => {
      mounted = false
    }
  }, [initialTheme, reloadPool])

  useEffect(() => {
    if (!active) return
    try {
      appStorage.setItem('gambit-active-puzzle:v1', active.id)
    } catch {
      // Ignore.
    }
  }, [active])

  const { srsPuzzleIds, dueSrsPuzzleIds } = useMemo(() => {
    void attemptVersion
    const now = Date.now()
    const all = new Set<string>()
    const due = new Set<string>()
    for (const m of loadMistakes()) {
      if (!m.puzzleId) continue
      all.add(m.puzzleId)
      if (!m.mastered && m.dueAt <= now) due.add(m.puzzleId)
    }
    return { srsPuzzleIds: all, dueSrsPuzzleIds: due }
  }, [attemptVersion])

  const challengeFailedIds = useMemo(() => {
    const set = new Set<string>()
    for (const run of challengeHistory) {
      for (const pid of run.failedPuzzleIds) set.add(pid)
    }
    for (const fp of rushFailed) set.add(fp.id)
    return set
  }, [challengeHistory, rushFailed])

  const effectiveAttemptedIds = useMemo(() => {
    const set = new Set<string>(attemptedIds)
    for (const id of srsPuzzleIds) set.add(id)
    for (const id of challengeFailedIds) set.add(id)
    return set
  }, [attemptedIds, challengeFailedIds, srsPuzzleIds])

  const effectiveFailedIds = useMemo(() => {
    const set = new Set<string>(failedIds)
    for (const id of srsPuzzleIds) set.add(id)
    for (const id of challengeFailedIds) set.add(id)
    return set
  }, [challengeFailedIds, failedIds, srsPuzzleIds])

  const learnerState = useMemo(
    () => ({
      favorites,
      solved: solvedIds,
      failed: effectiveFailedIds,
      attempted: effectiveAttemptedIds,
      srsSeenIds: srsPuzzleIds,
    }),
    [effectiveAttemptedIds, effectiveFailedIds, favorites, solvedIds, srsPuzzleIds],
  )

  const matchingPool = useMemo(() => filterPuzzles(pool, filters, learnerState), [filters, learnerState, pool])
  const draftMatchCount = useMemo(
    () => filterPuzzles(pool, draftFilters, learnerState).length,
    [draftFilters, learnerState, pool],
  )
  const activeFilterCount = countActiveFilters(filters)

  const isInitializing = hydrating || catalogState === 'seed_loading'

  // Ensure the initially displayed puzzle always satisfies all restored/active filters after hydration
  useEffect(() => {
    if (isInitializing || mode !== 'rated' || userInteractedRef.current || solved) return
    const activeValid = active ? matchingPool.some((p) => p.id === active.id) : false
    if (activeValid) return
    const picked = pickNextFromFiltered(
      matchingPool,
      rating,
      filters.rating,
      new Set(),
      effectiveAttemptedIds,
      filters.status === 'unseen' ? undefined : dueSrsPuzzleIds,
      filters.status,
    )
    if (picked?.id !== active?.id) {
      setActive(picked)
      setStep(0)
      setReplayStep(null)
      setSolved(false)
      setTerminalOutcome(null)
      setWrongMoves(0)
      setHintLevel(0)
      setStatus('')
      attemptIdRef.current = createAttemptId()
      attemptStartRef.current = Date.now()
      movesUciRef.current = []
      finalizedRef.current = false
    }
  }, [
    active,
    dueSrsPuzzleIds,
    effectiveAttemptedIds,
    filters.rating,
    filters.status,
    isInitializing,
    matchingPool,
    mode,
    rating,
    solved,
  ])

  const wantsLichess = !filters.sourceFilter || filters.sourceFilter === 'all' || filters.sourceFilter === 'lichess'
  const targetBand = useMemo(() => resolveTargetRatingBand(rating, filters.rating), [filters.rating, rating])
  const unattemptedRemoteInBand = useMemo(() => {
    let count = 0
    for (const p of matchingPool) {
      if ((p.packIds?.length ?? 0) > 0 && !effectiveAttemptedIds.has(p.id) && p.rating >= targetBand.min && p.rating <= targetBand.max) {
        count += 1
      }
    }
    return count
  }, [effectiveAttemptedIds, matchingPool, targetBand.max, targetBand.min])

  useEffect(() => {
    autoAbortRef.current?.abort()
    autoAbortRef.current = null
    autoAttemptedKeysRef.current.clear()
    setAutoStreamState('idle')
  }, [user?.id])

  useEffect(() => {
    return () => {
      autoAbortRef.current?.abort()
      autoAbortRef.current = null
    }
  }, [])

  useEffect(() => {
    const publicBaseUrl = import.meta.env.VITE_DATASET_PUBLIC_BASE_URL as string | undefined
    const apiBaseUrl = import.meta.env.VITE_DATASET_API_BASE_URL as string | undefined
    if (catalogState === 'seed_loading') return
    if (!wantsLichess) return
    if (!user && !publicBaseUrl) return
    if (unattemptedRemoteInBand >= 20) return
    if (autoInFlightRef.current) return

    const guardKey = `${user?.id ?? 'public'}:${Math.floor(targetBand.min / 200)}-${Math.floor(targetBand.max / 200)}:${filters.themeIds.join(',')}:${pool.length}`
    if (autoAttemptedKeysRef.current.has(guardKey)) return
    autoAttemptedKeysRef.current.add(guardKey)
    autoInFlightRef.current = true

    const controller = new AbortController()
    autoAbortRef.current = controller
    setAutoStreamState('syncing')
    void ensureOnDemandShard({
      targetRating: rating,
      ratingFilter: filters.rating,
      themeIds: filters.themeIds,
      apiBaseUrl,
      publicBaseUrl,
      useSessionAuth: Boolean(user),
      signal: controller.signal,
    })
      .then(async (res) => {
        if (controller.signal.aborted) return
        if (res.status === 'installed') {
          const loaded = await reloadPool()
          if (controller.signal.aborted) return
          if (!activeRef.current && loaded.length > 0) {
            const currentSets = deriveLearnerSetsFromProgress()
            const nextList = filterPuzzles(loaded, filters, {
              favorites: currentSets.favorites,
              solved: currentSets.solved,
              failed: currentSets.failed,
              attempted: currentSets.attempted,
            })
            const picked = pickNextFromFiltered(nextList, rating, filters.rating, new Set(), currentSets.attempted)
            if (picked) setActive(picked)
          }
        }
        setAutoStreamState('ready')
      })
      .catch(() => {
        if (controller.signal.aborted) {
          autoAttemptedKeysRef.current.delete(guardKey)
        } else {
          setAutoStreamState('offline')
        }
      })
      .finally(() => {
        autoInFlightRef.current = false
        if (autoAbortRef.current === controller) {
          autoAbortRef.current = null
        }
      })
  }, [
    catalogState,
    filters,
    pool.length,
    rating,
    reloadPool,
    targetBand.max,
    targetBand.min,
    unattemptedRemoteInBand,
    user,
    wantsLichess,
  ])

  const dailySummary = useMemo(() => {
    void attemptVersion
    return computeDailyPuzzleSummary()
  }, [attemptVersion])

  const activeHistory = useMemo(() => {
    void attemptVersion
    return active ? getPuzzleAttemptHistory(active.id) : []
  }, [active, attemptVersion])

  const curatedCount = useMemo(() => pool.filter((p) => (p.source ?? 'curated') === 'curated').length, [pool])
  const r2CachedCount = useMemo(() => pool.filter((p) => (p.packIds?.length ?? 0) > 0).length, [pool])

  const analytics = useMemo(() => {
    void attemptVersion
    return computePuzzleAnalytics(pool)
  }, [attemptVersion, pool])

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
  }, [themeCounts, themeLabel, themeSearch])

  const attempts = useMemo(() => {
    void attemptVersion
    try {
      return loadAttempts()
    } catch {
      return []
    }
  }, [attemptVersion])

  const streak = useMemo(() => getTrainingStreak(attempts), [attempts])

  // Monotonic elapsed timer for active rated puzzle (freezes immediately when solved/revealed/skipped)
  useEffect(() => {
    if (mode !== 'rated' || solved || !active) return
    const timer = window.setInterval(() => {
      setSeconds(Math.max(0, Math.floor((Date.now() - attemptStartRef.current) / 1000)))
    }, 500)
    return () => window.clearInterval(timer)
  }, [active, mode, solved])

  // Monotonic deadline timer for Rush (survives Focus Mode toggles & background tab throttling)
  useEffect(() => {
    if (!rushActive || mode !== 'rush') return
    const timer = window.setInterval(() => {
      const deadline = rushDeadlineRef.current
      if (!deadline) return
      const left = Math.max(0, Math.ceil((deadline - Date.now()) / 1000))
      setRushTime(left)
      if (left <= 0) {
        rushDeadlineRef.current = null
        setRushActive(false)
        setRushFinished(true)
      }
    }, 250)
    return () => window.clearInterval(timer)
  }, [mode, rushActive])

  useEffect(() => {
    if (!rushActive && rushFinished && mode !== 'rated') {
      if (rushScore > 0) setRushHigh(saveRushHighScore(activeChallengeMode, rushScore))
      if (rushFailed.length > 0) {
        for (const failed of rushFailed) {
          upsertMistake({
            fen: failed.fen,
            bestMove: failed.line[0],
            source: 'puzzle',
            puzzleId: failed.id,
            objective: failed.goal,
            label: failed.title,
          })
        }
      }
      if (runSavedRef.current) {
        const savedId = runSavedRef.current
        runSavedRef.current = null
        setChallengeHistory(
          saveChallengeRun({
            id: savedId,
            mode: activeChallengeMode,
            score: rushScore,
            strikes: rushStrikes,
            failedPuzzleIds: rushFailed.map((f) => f.id),
            at: Date.now(),
          }),
        )
        setAttemptVersion((v) => v + 1)
      }
    }
  }, [activeChallengeMode, mode, rushActive, rushFailed, rushFinished, rushScore, rushStrikes])

  const effectiveStep = replayStep !== null ? replayStep : step
  const currentPos = useMemo(() => {
    if (!active) return new Chess()
    const c = new Chess(active.fen)
    for (let i = 0; i < effectiveStep; i += 1) {
      try {
        c.move(active.line[i])
      } catch {
        break
      }
    }
    return c
  }, [active, effectiveStep])

  const rushPuzzle = rushQueue[rushIdx] ?? null
  const localizedCopy = useMemo(
    () => (active ? localizePuzzleCopy(active, lang, prefs.hideTheme && !solved) : null),
    [active, lang, prefs.hideTheme, solved],
  )
  const explanation = useMemo(
    () => (active && solved ? buildPostPuzzleExplanation(active, lang) : null),
    [active, lang, solved],
  )

  function beginNewPuzzle(picked: PackPuzzle | null, nextSeen: Set<string>) {
    cancelAutoNext()
    setSeenIds(nextSeen)
    setActive(picked)
    setStep(0)
    setReplayStep(null)
    setSolved(false)
    setTerminalOutcome(null)
    setWrongMoves(0)
    setRatingDelta(null)
    setHintLevel(0)
    setStatus('')
    setSeconds(0)
    attemptIdRef.current = createAttemptId()
    attemptStartRef.current = Date.now()
    movesUciRef.current = []
    finalizedRef.current = false
  }

  function loadNext(nextFilters: TrainingFilters = filters, baseSeen: Set<string> = seenIds, recordSkip = false) {
    if (recordSkip && active && !solved && !finalizedRef.current) {
      finalizedRef.current = true
      finalizeAttempt({
        attemptId: attemptIdRef.current,
        puzzleId: active.id,
        contentVersion: active.contentVersion,
        sessionId: sessionIdRef.current,
        mode: 'rated',
        outcome: 'SKIPPED',
        movesUci: movesUciRef.current,
        wrongMoveCount: wrongMoves,
        hintCount: hintLevel,
        solutionRevealed: false,
        startedAt: new Date(attemptStartRef.current).toISOString(),
        activeDurationMs: Math.max(0, Date.now() - attemptStartRef.current),
        puzzleRating: active.rating,
        isProvisional: Boolean(active.provisional),
        isRatedMode: true,
      })
      syncLearnerSets()
      setAttemptVersion((v) => v + 1)
    }

    const nextSeen = new Set(baseSeen)
    if (active) nextSeen.add(active.id)
    const filtered = filterPuzzles(pool, nextFilters, learnerState)
    const picked = pickNextFromFiltered(
      filtered,
      rating,
      nextFilters.rating,
      nextSeen,
      effectiveAttemptedIds,
      nextFilters.status === 'unseen' ? undefined : dueSrsPuzzleIds,
      nextFilters.status,
    )
    beginNewPuzzle(picked, nextSeen)
  }

  function applyFilterChanges(nextFilters: TrainingFilters) {
    setFilters(nextFilters)
    if (!userInteractedRef.current || solved || !active) {
      loadNext(nextFilters, new Set(), false)
    } else {
      setStatus(
        lang === 'vi'
          ? 'Đã áp dụng bộ lọc — sẽ dùng cho câu đố tiếp theo.'
          : 'Filters applied — will be used for the next puzzle.',
      )
    }
  }

  function outcomeLabel(outcome: AttemptOutcome): string {
    if (lang === 'vi') {
      switch (outcome) {
        case 'SOLVED':
          return 'Hoàn thành · Chính xác!'
        case 'ASSISTED':
          return 'Hoàn thành · Có hỗ trợ'
        case 'REVEALED':
          return 'Đã xem lời giải'
        case 'SKIPPED':
          return 'Đã bỏ qua'
        case 'FAILED':
          return 'Chưa đúng'
        case 'ABANDONED':
          return 'Đã dừng'
      }
    }
    switch (outcome) {
      case 'SOLVED':
        return 'Completed · Solved!'
      case 'ASSISTED':
        return 'Completed · Assisted'
      case 'REVEALED':
        return 'Solution revealed'
      case 'SKIPPED':
        return 'Skipped'
      case 'FAILED':
        return 'Failed'
      case 'ABANDONED':
        return 'Abandoned'
    }
  }

  function handleMove(mv: MoveInput) {
    if (!active || solved || replayStep !== null) return
    userInteractedRef.current = true
    const uci = mv.from + mv.to + (mv.promotion ?? '')
    movesUciRef.current = [...movesUciRef.current, uci]

    if (isCorrectMove(currentPos, active, mv, step)) {
      const nextStep = step + 2
      if (nextStep >= active.line.length) {
        const alreadySolved = solvedIds.has(active.id)
        const elapsedMs = Math.max(0, Date.now() - attemptStartRef.current)
        let outcome: AttemptOutcome = 'SOLVED'
        let delta = 0

        if (!finalizedRef.current) {
          finalizedRef.current = true
          const res = finalizeAttempt({
            attemptId: attemptIdRef.current,
            puzzleId: active.id,
            contentVersion: active.contentVersion,
            sessionId: sessionIdRef.current,
            mode: active.provisional || alreadySolved ? 'practice' : 'rated',
            outcome: 'SOLVED',
            movesUci: movesUciRef.current,
            wrongMoveCount: wrongMoves,
            hintCount: hintLevel,
            solutionRevealed: false,
            startedAt: new Date(attemptStartRef.current).toISOString(),
            activeDurationMs: elapsedMs,
            puzzleRating: active.rating,
            isProvisional: Boolean(active.provisional),
            isRatedMode: !alreadySolved && !active.provisional,
          })
          outcome = res.attempt.outcome ?? 'SOLVED'
          delta = res.ratingDelta
          if (res.ratingDelta !== 0) {
            setRating(res.ratingAfter)
            setRatingDelta(res.ratingDelta)
          }
          syncLearnerSets()
          setAttemptVersion((v) => v + 1)
        }

        setStep(Math.min(step + 1, active.line.length))
        setSolved(true)
        setTerminalOutcome(outcome)
        setSeconds(Math.floor(elapsedMs / 1000))
        setStatus(
          alreadySolved
            ? lang === 'vi'
              ? 'Đã giải trước đó (luyện tập, không cộng rating).'
              : 'Already solved (practice mode, rating unchanged).'
            : active.provisional
              ? lang === 'vi'
                ? 'Chính xác! (Câu đố tạm tính — không tính rating.)'
                : 'Solved! (Provisional puzzle — unrated.)'
              : outcome === 'ASSISTED'
                ? lang === 'vi'
                  ? 'Đúng (có dùng gợi ý / thử lại — không tính giải độc lập).'
                  : 'Solved (assisted — not counted as independent first solve).'
                : `${t(lang, 'puzzleSolved')}${delta > 0 ? ` (+${delta})` : ''}`,
        )
        if (prefs.autoNext) {
          cancelAutoNext()
          autoNextTimerRef.current = window.setTimeout(() => {
            autoNextTimerRef.current = null
            loadNext()
          }, 1200)
        }
      } else {
        setStep(nextStep)
        setStatus(t(lang, 'drillCorrect'))
      }
    } else {
      const nextWrong = wrongMoves + 1
      setWrongMoves(nextWrong)
      if (nextWrong === 1 && !solvedIds.has(active.id)) {
        upsertMistake({
          fen: active.fen,
          bestMove: active.line[0],
          source: 'puzzle',
          puzzleId: active.id,
          objective: active.goal,
          label: active.title,
        })
      }
      setStatus(
        lang === 'vi'
          ? 'Chưa đúng mục tiêu. Thử lại nhé (lượt này sẽ tính là có hỗ trợ).'
          : 'That move misses the objective. Try again (will be logged as assisted).',
      )
    }
  }

  function reveal() {
    if (!active || solved) return
    cancelAutoNext()
    userInteractedRef.current = true
    const elapsedMs = Math.max(0, Date.now() - attemptStartRef.current)
    if (!finalizedRef.current) {
      finalizedRef.current = true
      const res = finalizeAttempt({
        attemptId: attemptIdRef.current,
        puzzleId: active.id,
        contentVersion: active.contentVersion,
        sessionId: sessionIdRef.current,
        mode: active.provisional ? 'practice' : 'rated',
        outcome: 'REVEALED',
        movesUci: movesUciRef.current,
        wrongMoveCount: wrongMoves,
        hintCount: hintLevel,
        solutionRevealed: true,
        startedAt: new Date(attemptStartRef.current).toISOString(),
        activeDurationMs: elapsedMs,
        puzzleRating: active.rating,
        isProvisional: Boolean(active.provisional),
        isRatedMode: !solvedIds.has(active.id) && !active.provisional,
      })
      if (res.ratingDelta !== 0) {
        setRating(res.ratingAfter)
        setRatingDelta(res.ratingDelta)
      }
      upsertMistake({
        fen: active.fen,
        bestMove: active.line[0],
        source: 'puzzle',
        puzzleId: active.id,
        objective: active.goal,
        label: active.title,
      })
      syncLearnerSets()
      setAttemptVersion((v) => v + 1)
    }
    setSolved(true)
    setTerminalOutcome('REVEALED')
    setStep(active.line.length)
    setReplayStep(active.line.length)
    setSeconds(Math.floor(elapsedMs / 1000))
    const exp = buildPostPuzzleExplanation(active, lang)
    setStatus(exp.sanText || `${active.line[0].from}→${active.line[0].to}`)
  }

  function startChallenge(nextMode: 'rush' | 'survival' | 'streak', duration: 'rush3' | 'rush5' = rushDuration) {
    // Exclude provisional uncalibrated generated puzzles from timed challenge records
    const calibrated = pool.filter((p) => !p.provisional).sort((a, b) => a.rating - b.rating)
    setMode(nextMode)
    if (nextMode === 'rush') setRushDuration(duration)
    setRushQueue(calibrated.length ? calibrated : [...pool].sort((a, b) => a.rating - b.rating))
    setRushScore(0)
    setRushStrikes(0)
    setRushIdx(0)
    setRushFailed([])
    setRushFinished(false)
    const totalSec = duration === 'rush3' ? 180 : 300
    setRushTime(totalSec)
    rushDeadlineRef.current = nextMode === 'rush' ? Date.now() + totalSec * 1000 : null
    runSavedRef.current = createAttemptId()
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
        rushDeadlineRef.current = null
        setRushActive(false)
        setRushFinished(true)
        return
      }
    }
    if (rushIdx + 1 >= rushQueue.length) {
      rushDeadlineRef.current = null
      setRushActive(false)
      setRushFinished(true)
      return
    }
    setRushIdx((i) => i + 1)
  }

  function selectModeTab(next: PrimaryMode) {
    cancelAutoNext()
    setMode(next)
    setRushActive(false)
    setRushFinished(false)
    rushDeadlineRef.current = null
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

  const protectedIds = useMemo(() => {
    const set = new Set<string>(favorites)
    for (const id of failedIds) set.add(id)
    if (active) set.add(active.id)
    return set
  }, [active, failedIds, favorites])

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
              <span className="mono" style={{ fontSize: '0.78rem' }}>{formatDailyGoalText(dailySummary, lang)}</span>
              <span>·</span>
              <span className="subtle-text" style={{ fontSize: '0.75rem' }}>
                {autoStreamState === 'syncing'
                  ? lang === 'vi'
                    ? `${curatedCount} cục bộ · Đang tải thêm R2…`
                    : `${curatedCount} local · Streaming R2…`
                  : autoStreamState === 'offline'
                    ? lang === 'vi'
                      ? `R2 lỗi tải · ${pool.length} câu cục bộ sẵn dùng`
                      : `R2 unavailable · ${pool.length} local ready`
                    : catalogState === 'seed_loading'
                      ? lang === 'vi'
                        ? 'Đang tải kho…'
                        : 'Loading catalog…'
                      : r2CachedCount > 0
                        ? lang === 'vi'
                          ? `${curatedCount} curated + ${r2CachedCount.toLocaleString()} R2 đã cache`
                          : `${curatedCount} curated + ${r2CachedCount.toLocaleString()} R2 cached`
                        : lang === 'vi'
                          ? `${curatedCount} curated cục bộ`
                          : `${curatedCount} local curated`}
              </span>
              {autoStreamState === 'offline' && (user || Boolean(import.meta.env.VITE_DATASET_PUBLIC_BASE_URL)) && (
                <button
                  type="button"
                  className="btn btn-ghost btn-sm"
                  style={{ padding: '0.1rem 0.4rem', minHeight: 'auto' }}
                  onClick={() => {
                    autoAttemptedKeysRef.current.clear()
                    setAutoStreamState('idle')
                  }}
                >
                  {lang === 'vi' ? 'Thử lại R2' : 'Retry R2'}
                </button>
              )}
              <span>·</span>
              <button
                type="button"
                className="btn btn-ghost btn-sm"
                style={{ padding: '0.1rem 0.4rem', minHeight: 'auto' }}
                onClick={() => {
                  const daily = getDailyPuzzle(pool)
                  if (!daily) return
                  selectModeTab('rated')
                  beginNewPuzzle(daily, seenIds)
                  setStatus(lang === 'vi' ? 'Câu đố hôm nay' : 'Daily puzzle')
                }}
              >
                {lang === 'vi' ? 'Câu đố hôm nay' : 'Daily puzzle'}
              </button>
            </p>
          )}
        </div>
        <div className="header-actions">
          {!focusMode && (
            <button type="button" className="btn btn-secondary btn-sm" onClick={() => setLibraryOpen(true)}>
              {lang === 'vi' ? 'Kho câu đố' : 'Puzzle Library'}
            </button>
          )}
          {onToggleFocus && (
            <button type="button" className="btn btn-secondary btn-sm" aria-pressed={focusMode} onClick={onToggleFocus}>
              {focusMode ? t(lang, 'exitFocus') : t(lang, 'focusMode')}
            </button>
          )}
        </div>
      </div>

      {/* 4 Primary Modes */}
      <div className="tab-bar" role="tablist" aria-label={lang === 'vi' ? 'Chế độ luyện tập' : 'Training mode'}>
        <button type="button" role="tab" className="tab-btn" aria-selected={mode === 'rated'} onClick={() => selectModeTab('rated')}>
          {t(lang, 'tabRated')}
        </button>
        <button type="button" role="tab" className="tab-btn" aria-selected={mode === 'rush'} onClick={() => selectModeTab('rush')}>
          Rush
        </button>
        <button type="button" role="tab" className="tab-btn" aria-selected={mode === 'survival'} onClick={() => selectModeTab('survival')}>
          {t(lang, 'tabSurvival')}
        </button>
        <button type="button" role="tab" className="tab-btn" aria-selected={mode === 'streak'} onClick={() => selectModeTab('streak')}>
          {lang === 'vi' ? 'Chuỗi thắng' : 'Streak'}
        </button>
      </div>

      {mode !== 'rated' ? (
        <div className="play-layout">
          <div className="board-column">
            {rushActive && rushPuzzle ? (
              <Board
                key={`${mode}-${rushIdx}-${rushPuzzle.id}`}
                position={new Chess(rushPuzzle.fen)}
                orientation={new Chess(rushPuzzle.fen).turn()}
                autoQueen={settings.autoQueen}
                showCoordinates={settings.showCoordinates}
                language={lang}
                interactive={true}
                onMove={handleRushMove}
              />
            ) : (
              <div className="panel" style={{ minHeight: '320px', display: 'grid', placeItems: 'center', textAlign: 'center' }}>
                <div className="panel-body">
                  <strong>
                    {rushFinished
                      ? t(lang, 'rushOver')
                      : mode === 'rush'
                        ? `Rush (${rushDuration === 'rush3' ? '3m' : '5m'})`
                        : mode === 'streak'
                          ? lang === 'vi' ? 'Chuỗi thắng (1 lỗi dừng)' : 'Streak (1 strike)'
                          : `${t(lang, 'tabSurvival')} (3 ${t(lang, 'rushStrikes')})`}
                  </strong>
                  <p className="muted-text" style={{ maxWidth: '32ch' }}>
                    {rushFinished
                      ? lang === 'vi'
                        ? `Điểm: ${rushScore} · Lỗi: ${rushStrikes}. Bấm Bắt đầu để chơi lượt mới.`
                        : `Score: ${rushScore} · Strikes: ${rushStrikes}. Press Start for a new run.`
                      : lang === 'vi'
                        ? 'Thế cờ, chủ đề và rating sẽ được ẩn cho đến khi bạn bấm Bắt đầu.'
                        : 'Position, theme, and rating stay hidden until you press Start.'}
                  </p>
                </div>
              </div>
            )}
          </div>
          <section className="panel">
            <div className="panel-head">
              <h2>
                {mode === 'rush'
                  ? `Rush (${rushDuration === 'rush3' ? '3m' : '5m'})`
                  : mode === 'streak'
                    ? lang === 'vi' ? 'Chuỗi thắng' : 'Streak'
                    : t(lang, 'tabSurvival')}
              </h2>
              <span className="subtle-text mono">{t(lang, 'rushBest')}: {rushHigh[activeChallengeMode]}</span>
            </div>
            <div className="panel-body">
              {mode === 'rush' && !rushActive && (
                <div className="chip-row" role="group" aria-label={lang === 'vi' ? 'Thời lượng Rush' : 'Rush duration'}>
                  <button type="button" className="chip" aria-pressed={rushDuration === 'rush3'} onClick={() => setRushDuration('rush3')}>
                    3 {t(lang, 'minutesShort')} ({rushHigh.rush3})
                  </button>
                  <button type="button" className="chip" aria-pressed={rushDuration === 'rush5'} onClick={() => setRushDuration('rush5')}>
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
              {rushActive && rushPuzzle && (
                <div className="field" style={{ gap: '0.4rem' }}>
                  <p className="muted-text" style={{ fontSize: '0.82rem' }}>
                    {lang === 'vi'
                      ? 'Tìm nước đi đúng nhanh nhất có thể. Đổi tab chế độ hoặc rời trang sẽ hủy lượt đang chạy.'
                      : 'Find the winning move as fast as you can. Switching tabs or leaving the page ends this run.'}
                  </p>
                  <button
                    type="button"
                    className="btn btn-secondary btn-sm"
                    style={{ alignSelf: 'start' }}
                    onClick={() => {
                      rushDeadlineRef.current = null
                      setRushActive(false)
                      setRushFinished(true)
                    }}
                  >
                    {lang === 'vi' ? 'Dừng lượt' : 'End run'}
                  </button>
                </div>
              )}
              {rushFinished && rushFailed.length > 0 && (
                <div className="field">
                  <span>{lang === 'vi' ? 'Câu đã làm sai (đã thêm vào SRS):' : 'Missed puzzles (added to SRS):'}</span>
                  <div className="chip-row">
                    {rushFailed.map((fp) => (
                      <button
                        key={fp.id}
                        type="button"
                        className="chip"
                        onClick={() => {
                          selectModeTab('rated')
                          beginNewPuzzle(fp, seenIds)
                        }}
                      >
                        {localizePuzzleCopy(fp, lang).title}
                      </button>
                    ))}
                  </div>
                </div>
              )}
              {challengeHistory.length > 0 && (
                <div className="field" style={{ gap: '0.3rem', marginTop: '0.25rem' }}>
                  <span className="stat-label">{lang === 'vi' ? 'Lịch sử lượt gần đây' : 'Recent challenge runs'}</span>
                  <ul className="list-stack" style={{ maxHeight: '160px', overflowY: 'auto' }}>
                    {challengeHistory.slice(0, 6).map((run) => (
                      <li key={run.id} className="kv-row" style={{ fontSize: '0.76rem' }}>
                        <span>
                          <strong>{formatChallengeModeLabel(run.mode, lang)}</strong> ·{' '}
                          <span className="mono">{run.score}</span> {lang === 'vi' ? 'điểm' : 'pts'} ·{' '}
                          <span className="mono">{run.strikes}</span> {lang === 'vi' ? 'lỗi' : 'strikes'}
                        </span>
                        <span className="subtle-text mono">
                          {new Date(run.at).toLocaleDateString(lang === 'vi' ? 'vi-VN' : 'en-US')}
                        </span>
                      </li>
                    ))}
                  </ul>
                </div>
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
                onChange={(e) => applyFilterChanges({ ...filters, rating: ratingFromSelectValue(e.target.value) })}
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
                              list.map((th) => (
                                <div className="theme-option-row" key={th}>
                                  <label>
                                    <input
                                      type="checkbox"
                                      checked={themeDraft.includes(th)}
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
                              ))}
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
                  {isInitializing
                    ? lang === 'vi'
                      ? 'Đang tải…'
                      : 'Loading…'
                    : `${matchingPool.length} ${lang === 'vi' ? 'phù hợp' : 'matches'}`}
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
                  key={`${active.id}-${effectiveStep}`}
                  position={currentPos}
                  orientation={new Chess(active.fen).turn()}
                  highlightedSquares={hintSquares}
                  arrows={hintArrows}
                  autoQueen={settings.autoQueen}
                  showCoordinates={settings.showCoordinates}
                  language={lang}
                  interactive={!isInitializing && !solved && replayStep === null}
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
                    <div className="header-actions">
                      <button type="button" className="btn btn-primary btn-sm" onClick={() => applyFilterChanges(DEFAULT_TRAINING_FILTERS)}>
                        {lang === 'vi' ? 'Đặt lại bộ lọc' : 'Reset filters'}
                      </button>
                      <button type="button" className="btn btn-secondary btn-sm" onClick={() => setLibraryOpen(true)}>
                        {lang === 'vi' ? 'Mở Kho câu đố' : 'Open Data Center'}
                      </button>
                    </div>
                  </div>
                </div>
              )}
            </div>

            {active && localizedCopy && (
              <section className="panel">
                <div className="panel-head">
                  <h2>{localizedCopy.title}</h2>
                  <div className="header-actions">
                    <button
                      type="button"
                      className="btn btn-ghost btn-sm"
                      aria-pressed={favorites.has(active.id)}
                      aria-label={lang === 'vi' ? 'Đánh dấu yêu thích' : 'Toggle favorite'}
                      onClick={() => {
                        setFavorites(toggleProgressFavorite(active.id).favorites)
                        setAttemptVersion((v) => v + 1)
                      }}
                    >
                      {favorites.has(active.id) ? '★' : '☆'}
                    </button>
                    {(!prefs.hideRating || solved) && (
                      <span className="subtle-text mono">
                        {active.provisional ? `Lv.${active.estimatedLevel ?? '?'}` : `~${active.rating}`}
                      </span>
                    )}
                    <span className="subtle-text mono">{seconds}s</span>
                    {(!prefs.hideTheme || solved) && (
                      <span className="badge badge-draw">{themeLabel(active.theme)}</span>
                    )}
                  </div>
                </div>
                <div className="panel-body">
                  {active.provisional && (
                    <span className="badge badge-active" style={{ alignSelf: 'start' }}>
                      {lang === 'vi' ? 'Tạm tính · Không tính rating' : 'Provisional · Unrated'}
                    </span>
                  )}

                  {(dueSrsPuzzleIds.has(active.id) || attemptedIds.has(active.id)) && !solved && (
                    <span className="badge badge-draw" style={{ alignSelf: 'start', fontSize: '0.74rem' }}>
                      {dueSrsPuzzleIds.has(active.id)
                        ? lang === 'vi'
                          ? 'Ôn lại · Đến hạn SRS'
                          : 'Review · SRS due'
                        : lang === 'vi'
                          ? 'Ôn lại · Đã gặp trước đó (lưu lượt thử riêng)'
                          : 'Review · Previously seen (tracked as new attempt)'}
                    </span>
                  )}

                  {activeHistory.length > 0 && (
                    <div className="subtle-text mono" style={{ fontSize: '0.72rem' }}>
                      {lang === 'vi'
                        ? `Lịch sử câu này: ${activeHistory.length} lượt · gần nhất: ${activeHistory[0].outcome ?? '—'}`
                        : `History: ${activeHistory.length} attempt(s) · last: ${activeHistory[0].outcome ?? '—'}`}
                    </div>
                  )}

                  {solved && terminalOutcome ? (
                    <div className={terminalOutcome === 'SOLVED' ? 'status-ok' : 'status-alert'} role="status" style={{ fontWeight: 700 }}>
                      {outcomeLabel(terminalOutcome)}
                    </div>
                  ) : (
                    <div className="subtle-text" style={{ fontWeight: 600 }}>{turnLabel}</div>
                  )}

                  <p className="muted-text">{localizedCopy.prompt}</p>

                  {hintLevel >= 1 && !solved && (
                    <p className="subtle-text">
                      <strong>{lang === 'vi' ? 'Gợi ý' : 'Hint'} ({hintLevel}/3):</strong>{' '}
                      {hintLevel === 1
                        ? `${lang === 'vi' ? 'Chủ đề' : 'Concept'}: ${themeLabel(active.theme)}`
                        : hintLevel === 2
                          ? lang === 'vi' ? 'Chú ý quân được tô sáng trên bàn cờ.' : 'Look at the highlighted piece on the board.'
                          : lang === 'vi' ? 'Theo dõi mũi tên gợi ý trên bàn cờ.' : 'Follow the hint arrow on the board.'}
                    </p>
                  )}

                  {status && !solved && <p className="status-alert" role="status">{status}</p>}

                  {solved && explanation && (
                    <div className="coach-card" style={{ display: 'flex', flexDirection: 'column', gap: '0.4rem' }}>
                      <div>
                        <strong>{explanation.sanText}</strong> — {explanation.summary}
                      </div>
                      <div className="subtle-text" style={{ fontSize: '0.82rem' }}>{explanation.tacticalNote}</div>
                      <div className="header-actions" style={{ flexWrap: 'wrap', marginTop: '0.2rem' }}>
                        <button
                          type="button"
                          className="btn btn-ghost btn-sm"
                          onClick={() => {
                            cancelAutoNext()
                            setReplayStep(0)
                          }}
                        >
                          ⏮ {lang === 'vi' ? 'Xem lại' : 'Replay'}
                        </button>
                        <button
                          type="button"
                          className="btn btn-ghost btn-sm"
                          disabled={effectiveStep <= 0}
                          onClick={() => {
                            cancelAutoNext()
                            setReplayStep((s) => Math.max(0, (s ?? step) - 1))
                          }}
                        >
                          ◀
                        </button>
                        <button
                          type="button"
                          className="btn btn-ghost btn-sm"
                          disabled={effectiveStep >= active.line.length}
                          onClick={() => {
                            cancelAutoNext()
                            setReplayStep((s) => Math.min(active.line.length, (s ?? step) + 1))
                          }}
                        >
                          ▶
                        </button>
                        {onAnalyzeFen && (
                          <button
                            type="button"
                            className="btn btn-ghost btn-sm"
                            onClick={() => {
                              cancelAutoNext()
                              onAnalyzeFen(active.fen)
                            }}
                          >
                            {lang === 'vi' ? 'Phân tích thế cờ' : 'Analyze'}
                          </button>
                        )}
                        <button
                          type="button"
                          className="btn btn-ghost btn-sm"
                          onClick={() => applyFilterChanges({ ...filters, themeIds: [active.theme] })}
                        >
                          {lang === 'vi' ? 'Chủ đề tương tự' : 'Similar theme'}
                        </button>
                      </div>
                    </div>
                  )}

                  <div className="progress-track">
                    <div className="progress-fill" style={{ width: `${Math.min(100, (dailySummary.uniqueSolvedToday / dailyGoal) * 100)}%` }} />
                  </div>
                  <span className="subtle-text mono">
                    {formatDailyGoalText(dailySummary, lang)}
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
                        onClick={() => loadNext(filters, seenIds, true)}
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
              <button type="button" className="btn btn-ghost btn-icon" aria-label={lang === 'vi' ? 'Đóng' : 'Close'} onClick={() => setDrawerOpen(false)}>
                <IconX size={16} />
              </button>
            </div>
            <div className="drawer-body">
              <div className="field">
                <span>{lang === 'vi' ? 'Chế độ nhanh' : 'Quick presets'}</span>
                <div className="chip-row">
                  <button
                    type="button"
                    className="chip"
                    onClick={() => setDraftFilters((d) => ({ ...d, status: 'unseen' }))}
                  >
                    {lang === 'vi' ? 'Chưa từng gặp' : 'Unseen only'}
                  </button>
                  <button
                    type="button"
                    className="chip"
                    disabled={!analytics.weakThemes.length}
                    onClick={() =>
                      setDraftFilters((d) => ({
                        ...d,
                        themeIds: analytics.weakThemes.slice(0, 2).map((w) => w.theme),
                        themeMatch: 'any',
                      }))
                    }
                  >
                    {lang === 'vi' ? 'Điểm yếu' : 'Weak themes'} ({analytics.weakThemes.length})
                  </button>
                  <button
                    type="button"
                    className="chip"
                    onClick={() => setDraftFilters((d) => ({ ...d, status: 'favorite' }))}
                  >
                    {lang === 'vi' ? 'Yêu thích' : 'Favorites'}
                  </button>
                </div>
              </div>

              <div className="field">
                <span>{lang === 'vi' ? 'Trạng thái' : 'Status'}</span>
                <select
                  className="select"
                  value={draftFilters.status}
                  onChange={(e) => setDraftFilters((d) => ({ ...d, status: e.target.value as AttemptStatus }))}
                >
                  <option value="all">{lang === 'vi' ? 'Tất cả' : 'All'}</option>
                  <option value="unseen">{lang === 'vi' ? 'Chưa từng gặp (tất cả chế độ)' : 'Unseen (all modes)'}</option>
                  <option value="unsolved">{lang === 'vi' ? 'Chưa giải độc lập' : 'Unsolved independently'}</option>
                  <option value="incorrect">{lang === 'vi' ? 'Đã làm sai' : 'Incorrect'} ({effectiveFailedIds.size})</option>
                  <option value="favorite">{lang === 'vi' ? 'Yêu thích' : 'Favorites'} ({favorites.size})</option>
                  <option value="completed">{lang === 'vi' ? 'Đã giải độc lập' : 'Solved independently'} ({solvedIds.size})</option>
                </select>
              </div>

              <div className="field">
                <span>{lang === 'vi' ? 'Nguồn câu đố' : 'Source'}</span>
                <select
                  className="select"
                  value={draftFilters.sourceFilter ?? 'all'}
                  onChange={(e) => setDraftFilters((d) => ({ ...d, sourceFilter: e.target.value as SourceFilter }))}
                >
                  <option value="all">{lang === 'vi' ? 'Tất cả nguồn' : 'All sources'}</option>
                  <option value="curated">{lang === 'vi' ? 'Gói chuẩn (Curated)' : 'Curated'}</option>
                  <option value="lichess">Lichess</option>
                  <option value="generated">{lang === 'vi' ? 'Tự tạo (Tạm tính)' : 'Generated (Provisional)'}</option>
                  <option value="personal">{lang === 'vi' ? 'Cá nhân (từ ván đấu)' : 'Personal'}</option>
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
                <span>{lang === 'vi' ? 'Lưu preset cá nhân' : 'Saved presets'}</span>
                <div style={{ display: 'flex', gap: '0.4rem' }}>
                  <input
                    className="input"
                    placeholder={lang === 'vi' ? 'Tên preset…' : 'Preset name…'}
                    value={presetName}
                    onChange={(e) => setPresetName(e.target.value)}
                  />
                  <button
                    type="button"
                    className="btn btn-secondary btn-sm"
                    disabled={!presetName.trim()}
                    onClick={() => {
                      setPresets(saveTrainingPreset(presetName, draftFilters))
                      setPresetName('')
                    }}
                  >
                    {lang === 'vi' ? 'Lưu' : 'Save'}
                  </button>
                </div>
                {presets.length > 0 && (
                  <div className="chip-row" style={{ marginTop: '0.35rem' }}>
                    {presets.map((pr) => (
                      <span key={pr.id} className="chip" style={{ display: 'inline-flex', alignItems: 'center', gap: '0.25rem' }}>
                        <button
                          type="button"
                          style={{ background: 'none', border: 'none', color: 'inherit', cursor: 'pointer', padding: 0 }}
                          onClick={() => setDraftFilters(pr.filters)}
                        >
                          {pr.name}
                        </button>
                        <button
                          type="button"
                          aria-label={lang === 'vi' ? 'Xóa preset' : 'Delete preset'}
                          style={{ background: 'none', border: 'none', color: 'inherit', cursor: 'pointer', padding: 0 }}
                          onClick={() => setPresets(deleteTrainingPreset(pr.id))}
                        >
                          ×
                        </button>
                      </span>
                    ))}
                  </div>
                )}
              </div>

              <div className="field" style={{ borderTop: '1px solid var(--border)', paddingTop: '0.75rem' }}>
                <span>{lang === 'vi' ? 'Tùy chọn luyện tập (không ảnh hưởng bộ lọc)' : 'Training preferences (do not affect count)'}</span>
                <label className="toggle-row">
                  <span>{lang === 'vi' ? 'Ẩn chủ đề & tiêu đề (chống spoil)' : 'Hide theme & title (no spoiler)'}</span>
                  <input type="checkbox" checked={prefs.hideTheme} onChange={(e) => setPrefs((p) => ({ ...p, hideTheme: e.target.checked }))} />
                </label>
                <label className="toggle-row">
                  <span>{lang === 'vi' ? 'Ẩn rating câu đố' : 'Hide puzzle rating'}</span>
                  <input type="checkbox" checked={prefs.hideRating} onChange={(e) => setPrefs((p) => ({ ...p, hideRating: e.target.checked }))} />
                </label>
                <label className="toggle-row">
                  <span>{lang === 'vi' ? 'Tự động sang câu tiếp khi giải đúng' : 'Auto-advance on solve'}</span>
                  <input type="checkbox" checked={prefs.autoNext} onChange={(e) => setPrefs((p) => ({ ...p, autoNext: e.target.checked }))} />
                </label>
              </div>
            </div>
            <div className="drawer-foot">
              <button type="button" className="btn btn-ghost btn-sm" onClick={() => setDraftFilters(DEFAULT_TRAINING_FILTERS)}>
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

      {/* Tabbed Data Center Modal */}
      <PuzzleDataCenter
        open={libraryOpen}
        lang={lang}
        pool={pool}
        catalogLoading={catalogState === 'seed_loading'}
        user={user}
        onOpenAuth={onOpenAuth}
        solvedCount={solvedIds.size}
        attemptedCount={attemptedIds.size}
        masteredCount={masteredIds.size}
        favoriteCount={favorites.size}
        failedCount={failedIds.size}
        protectedIds={protectedIds}
        onClose={() => setLibraryOpen(false)}
        onReloadPool={async () => {
          await reloadPool()
          syncLearnerSets()
          setAttemptVersion((v) => v + 1)
        }}
      />
    </div>
  )
}
