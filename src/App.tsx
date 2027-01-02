import { Chess } from 'chess.js'
import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { fetchCurrentUser, logoutAccount } from './authClient'
import type { AuthUser } from './authClient'
import { AuthModal } from './AuthModal'
import { updateAdaptiveElo } from './bots'
import { agreeDraw, buildPosition, createGame, fromUci, gameOutcome, playMove, resign, settleTimeout, toUci, undoMoves } from './chess'
import type { Color, GameRecord, GuidedConfig, MoveInput, PlayVariant } from './chess'
import { createClock, pauseClock } from './clock'
import { CommandPalette } from './CommandPalette'
import type { CommandItem } from './CommandPalette'
import { Dashboard } from './Dashboard'
import { createEngine } from './engine'
import { GameHistory } from './GameHistory'
import {
  clearGuidedGameData,
  evaluateGuidedCandidate,
  getGuidedTurnMeta,
  loadGuidedPending,
  loadGuidedTurns,
  markGuidedTurnAccepted,
  markGuidedTurnAssisted,
  recordGuidedAttempt,
  saveGuidedPending,
  saveGuidedTurns,
} from './guidedAnalysis'
import type { GuidedPendingSnapshot, GuidedPendingState, GuidedSrsCandidate, GuidedTurnRecord } from './guidedAnalysis'
import { t } from './i18n'
import {
  IconBook,
  IconBrandKnight,
  IconDashboard,
  IconHistory,
  IconLogOut,
  IconMenu,
  IconMoon,
  IconPanelLeft,
  IconPlay,
  IconPuzzle,
  IconReview,
  IconSearch,
  IconSettings,
  IconSparkles,
  IconSun,
  IconUser,
  IconX,
} from './Icons'
import { Notebook } from './NotebookView'
import { loadFullOpeningBook } from './openings'
import type { PackPuzzle } from './puzzlePack'
import { pinPersonalPuzzle } from './puzzleStore'
import {
  appStorage,
  clearAppStorage,
  flushPendingProgress,
  getProgressSyncMeta,
  hydrateProgressFromServer,
  retryProgressSync,
  setProgressSyncEnabled,
  subscribeProgressSyncMeta,
} from './remoteStorage'
import type { ProgressSyncMeta } from './remoteStorage'
import { PlayView, timeControls } from './PlayView'
import { PositionEditor } from './PositionEditor'
import { Repertoire } from './Repertoire'
import { Review } from './Review'
import { Settings } from './SettingsView'
import { applySettingsToDom, loadSettings, saveSettings } from './settings'
import type { AppSettings } from './settings'
import { playChessSound } from './sound'
import { StatsView } from './StatsView'
import { deleteGame, loadGames, saveGame } from './storage'
import { deleteMistakesForGame, detachMistakesForGame, loadMistakes, upsertMistake } from './mistakes'
import { StudyHub } from './StudyHub'
import { Training } from './Training'
import { useGameRuntime } from './useGameRuntime'

type Screen =
  | 'dashboard'
  | 'play'
  | 'review'
  | 'editor'
  | 'training'
  | 'study'
  | 'repertoire'
  | 'notebook'
  | 'history'
  | 'stats'
  | 'settings'

const VALID_SCREENS = new Set<Screen>([
  'dashboard',
  'play',
  'review',
  'editor',
  'training',
  'study',
  'repertoire',
  'notebook',
  'history',
  'stats',
  'settings',
])

function screenFromHash(): Screen {
  if (typeof window === 'undefined') return 'dashboard'
  const raw = window.location.hash.replace(/^#\/?/, '').trim() as Screen
  return VALID_SCREENS.has(raw) ? raw : 'dashboard'
}

function setScreenHash(next: Screen) {
  if (typeof window === 'undefined') return
  const target = `#/${next}`
  if (window.location.hash !== target) {
    window.location.hash = target
  }
}

export function App() {
  const [settings, setSettings] = useState<AppSettings>(() => loadSettings())
  const [games, setGames] = useState<GameRecord[]>([])
  const [game, setGame] = useState(createGame)
  const activeGame = useRef(game)
  const [screen, setScreen] = useState<Screen>(() => screenFromHash())
  const [analysisFen, setAnalysisFen] = useState<string | undefined>(undefined)
  const [trainingTheme, setTrainingTheme] = useState<string | undefined>(undefined)
  const [authUser, setAuthUser] = useState<AuthUser | null>(null)
  const [authHydrating, setAuthHydrating] = useState(true)
  const [authOpen, setAuthOpen] = useState(false)
  const [syncMeta, setSyncMeta] = useState<ProgressSyncMeta>(() => getProgressSyncMeta())
  const [dataVersion, setDataVersion] = useState(0)
  const [menuOpen, setMenuOpen] = useState(false)
  const [sidebarCollapsed, setSidebarCollapsed] = useState<boolean>(() => {
    try {
      return appStorage.getItem('gambit-sidebar-collapsed:v1') === 'true'
    } catch {
      return false
    }
  })
  const [setupOpen, setSetupOpen] = useState(false)
  const [focusMode, setFocusMode] = useState(false)
  const [evePaused, setEvePaused] = useState(false)
  const [eveDelayMs, setEveDelayMs] = useState(1000)
  const [cmdOpen, setCmdOpen] = useState(false)
  const [replayPly, setReplayPly] = useState<number | null>(null)
  const [loading, setLoading] = useState(true)
  const [loadError, setLoadError] = useState(false)
  const [saveStates, setSaveStates] = useState<Record<string, 'saving' | 'saved' | 'error'>>({})
  const pendingSaves = useRef(new Map<string, GameRecord>())
  const adaptiveSettledIds = useRef(new Set<string>())
  const [guidedPending, setGuidedPending] = useState<GuidedPendingState | null>(null)
  const [guidedTurns, setGuidedTurns] = useState<GuidedTurnRecord[]>([])
  const guidedEngineRef = useRef<ReturnType<typeof createEngine> | null>(null)
  const guidedRequestIdRef = useRef(0)
  const guidedAttemptCounterRef = useRef(0)
  const guidedCommitLockRef = useRef<string | null>(null)
  const guidedRestoredKeyRef = useRef<string | null>(null)
  const guidedTurnsRef = useRef<GuidedTurnRecord[]>([])
  const persistRef = useRef<(next: GameRecord) => void>(() => {})
  const updateGameRef = useRef<(next: GameRecord, withSound?: boolean) => void>(() => {})

  useEffect(
    () => () => {
      guidedEngineRef.current?.dispose()
    },
    [],
  )

  const persistGuidedMetaOnGame = useCallback(
    (gameId: string, patch: { guidedTurns?: GuidedTurnRecord[]; guidedPending?: GuidedPendingSnapshot | null }) => {
      const current = activeGame.current
      if (current.id !== gameId) return
      const next: GameRecord = {
        ...current,
        ...(patch.guidedTurns !== undefined ? { guidedTurns: patch.guidedTurns } : {}),
        ...(patch.guidedPending !== undefined ? { guidedPending: patch.guidedPending } : {}),
        updatedAt: new Date().toISOString(),
      }
      activeGame.current = next
      setGame(next)
      persistRef.current(next)
    },
    [],
  )

  const runGuidedEval = useCallback(
    (
      targetGame: GameRecord,
      ply: number,
      beforeFen: string,
      candidateMove: MoveInput,
      existingHintLevel: 0 | 1 | 2 | 3 = 0,
      existingRevealed = false,
      forcePauseForFeedback = false,
    ) => {
      const attemptId = ++guidedAttemptCounterRef.current
      const requestId = ++guidedRequestIdRef.current
      let afterFen: string
      try {
        const temp = new Chess(beforeFen)
        const mv = temp.move(candidateMove)
        if (!mv) return
        afterFen = temp.fen()
      } catch {
        return
      }
      const humanColor: Color = targetGame.playerColor ?? 'w'
      const freq = targetGame.guidedConfig?.feedbackFrequency ?? 'every'

      setGuidedPending({
        gameId: targetGame.id,
        ply,
        beforeFen,
        afterFen,
        candidateMove,
        attemptId,
        status: 'evaluating',
        feedback: null,
        hintLevel: existingHintLevel,
        revealed: existingRevealed,
        sandboxIndex: null,
      })
      const pendingSnapshot: GuidedPendingSnapshot = {
        gameId: targetGame.id,
        ply,
        beforeFen,
        candidateMove,
        hintLevel: existingHintLevel,
        revealed: existingRevealed,
      }
      saveGuidedPending(targetGame.id, pendingSnapshot)
      persistGuidedMetaOnGame(targetGame.id, { guidedPending: pendingSnapshot })

      const analyzeFn = async (fen: string, opts: { depth: number; multiPv?: number; movetimeMs?: number }) => {
        const worker = (guidedEngineRef.current ??= createEngine())
        return worker.search({ fen, depth: opts.depth, multiPv: opts.multiPv ?? 1 })
      }

      void evaluateGuidedCandidate({
        beforeFen,
        candidateMove,
        humanColor,
        analyzePosition: analyzeFn,
        depth: 9,
        timeoutMs: 8000,
      }).then((feedback) => {
        if (requestId !== guidedRequestIdRef.current) return
        const current = activeGame.current
        if (current.id !== targetGame.id || current.moves.length !== ply) return

        const meta = getGuidedTurnMeta(current, ply)
        const savedTurns = recordGuidedAttempt({
          turns: guidedTurnsRef.current,
          ply,
          fenBefore: beforeFen,
          moveNumber: meta.moveNumber,
          color: meta.color,
          uci: toUci(candidateMove),
          verdict: feedback.verdict,
          lossCp: feedback.lossCp,
          beforeHumanLabel: feedback.beforeHumanLabel,
          afterHumanLabel: feedback.afterHumanLabel,
          missedMate: feedback.missedMate,
          allowedMate: feedback.allowedMate,
          missedMateIn: feedback.missedMateIn,
          bestUci: feedback.bestUci,
          bestPv: feedback.candidates[0]?.pvUci ?? [],
        })
        guidedTurnsRef.current = savedTurns
        setGuidedTurns(savedTurns)
        saveGuidedTurns(current.id, savedTurns)
        persistGuidedMetaOnGame(current.id, { guidedTurns: savedTurns })

        const isGoodEnough =
          feedback.verdict === 'forced' ||
          feedback.verdict === 'best' ||
          feedback.verdict === 'excellent' ||
          feedback.verdict === 'good'

        if (!forcePauseForFeedback && freq === 'mistakes' && isGoodEnough) {
          saveGuidedPending(current.id, null)
          setGuidedPending(null)
          const lockKey = `${current.id}:${ply}`
          if (guidedCommitLockRef.current !== lockKey) {
            guidedCommitLockRef.current = lockKey
            const uci = toUci(candidateMove)
            const acceptedTurns = markGuidedTurnAccepted(savedTurns, ply, uci, feedback.verdict === 'ungraded')
            guidedTurnsRef.current = acceptedTurns
            setGuidedTurns(acceptedTurns)
            saveGuidedTurns(current.id, acceptedTurns)
            const nextGame = playMove(
              { ...current, guidedTurns: acceptedTurns, guidedPending: null },
              candidateMove,
            )
            if (nextGame) updateGameRef.current(nextGame, true)
          }
          return
        }

        setGuidedPending((prev) =>
          prev && prev.attemptId === attemptId
            ? {
                ...prev,
                status: feedback.verdict === 'ungraded' ? 'error' : 'feedback',
                feedback,
                ...(feedback.verdict === 'ungraded' ? { errorText: feedback.errorMessage } : {}),
              }
            : prev,
        )
      })
    },
    [persistGuidedMetaOnGame],
  )

  useEffect(() => {
    if (loading) return
    if (game.playVariant !== 'guided') {
      guidedRequestIdRef.current += 1
      guidedEngineRef.current?.cancel()
      setGuidedPending(null)
      guidedTurnsRef.current = []
      setGuidedTurns([])
      guidedRestoredKeyRef.current = null
      return
    }
    const localTurns = loadGuidedTurns(game.id)
    const idbTurns = Array.isArray(game.guidedTurns) ? (game.guidedTurns as GuidedTurnRecord[]) : []
    const mergedMap = new Map<number, GuidedTurnRecord>()
    for (const t of localTurns) mergedMap.set(t.ply, t)
    for (const t of idbTurns) {
      const existing = mergedMap.get(t.ply)
      if (!existing || t.attempts.length >= existing.attempts.length) mergedMap.set(t.ply, t)
    }
    const mergedTurns = Array.from(mergedMap.values()).sort((a, b) => a.ply - b.ply)
    guidedTurnsRef.current = mergedTurns
    setGuidedTurns(mergedTurns)
    if (mergedTurns.length > 0) saveGuidedTurns(game.id, mergedTurns)

    const savedPending =
      (game.guidedPending as GuidedPendingSnapshot | null | undefined) ?? loadGuidedPending(game.id)
    const restoreKey = savedPending ? `${game.id}:${savedPending.ply}:${toUci(savedPending.candidateMove)}` : null
    if (
      savedPending &&
      restoreKey &&
      guidedRestoredKeyRef.current !== restoreKey &&
      !guidedPending &&
      savedPending.gameId === game.id &&
      savedPending.ply === game.moves.length &&
      !gameOutcome(game, buildPosition(game))
    ) {
      guidedRestoredKeyRef.current = restoreKey
      runGuidedEval(
        game,
        savedPending.ply,
        savedPending.beforeFen,
        savedPending.candidateMove,
        savedPending.hintLevel,
        savedPending.revealed,
        true,
      )
    }
  }, [game.id, game.playVariant, dataVersion, loading])

  useEffect(() => {
    const unsub = subscribeProgressSyncMeta(setSyncMeta)
    void loadFullOpeningBook()
    void fetchCurrentUser()
      .then(async ({ user }) => {
        if (user) {
          setProgressSyncEnabled(true, user.id)
          await hydrateProgressFromServer((p) => pinPersonalPuzzle(p as unknown as PackPuzzle, { skipRemoteSync: true }))
          setSettings(loadSettings())
          setSidebarCollapsed(appStorage.getItem('gambit-sidebar-collapsed:v1') === 'true')
          setAuthUser(user)
          setDataVersion((v) => v + 1)
        } else {
          setAuthUser(null)
          setProgressSyncEnabled(false)
        }
      })
      .finally(() => {
        setAuthHydrating(false)
      })
    return unsub
  }, [])

  useEffect(() => {
    applySettingsToDom(settings)
    if (!authHydrating) {
      saveSettings(settings)
    }
  }, [authHydrating, settings])

  useEffect(() => {
    function onHashChange() {
      setScreen(screenFromHash())
    }
    window.addEventListener('hashchange', onHashChange)
    return () => window.removeEventListener('hashchange', onHashChange)
  }, [])

  useEffect(() => {
    function onKey(event: KeyboardEvent) {
      if ((event.ctrlKey || event.metaKey) && event.key.toLowerCase() === 'k') {
        event.preventDefault()
        setCmdOpen((open) => !open)
      }
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [])

  const livePosition = useMemo(() => buildPosition(game), [game])
  const position = useMemo(
    () => (replayPly === null ? livePosition : buildPosition(game, replayPly)),
    [game, livePosition, replayPly],
  )
  const notation = useMemo(() => livePosition.history(), [livePosition])
  const outcome = useMemo(() => gameOutcome(game, livePosition), [game, livePosition])
  const isOver = outcome !== null
  const clockRunning = game.clock?.startedAt != null && !isOver
  const turn = livePosition.turn()
  const saveState = saveStates[game.id]
  const lang = settings.language

  useEffect(() => {
    let active = true
    loadGames()
      .then((saved) => {
        if (!active) return
        setGames(saved)
        const unfinished = saved.find((candidate) => !gameOutcome(candidate))
        if (unfinished) {
          activeGame.current = unfinished
          setGame(unfinished)
        }
      })
      .catch(() => {
        if (active) setLoadError(true)
      })
      .finally(() => {
        if (active) setLoading(false)
      })
    return () => {
      active = false
    }
  }, [])

  const persist = useCallback((next: GameRecord) => {
    pendingSaves.current.set(next.id, next)
    setSaveStates((previous) => ({ ...previous, [next.id]: 'saving' }))
    setGames((previous) => [next, ...previous.filter((entry) => entry.id !== next.id)])
    function finish(state: 'saved' | 'error') {
      if (pendingSaves.current.get(next.id) !== next) return
      pendingSaves.current.delete(next.id)
      setSaveStates((previous) => ({ ...previous, [next.id]: state }))
    }
    saveGame(next).then(
      () => finish('saved'),
      () => finish('error'),
    )
  }, [])
  persistRef.current = persist

  const playSoundForTransition = useCallback(
    (next: GameRecord) => {
      if (!settings.soundEnabled) return
      const pos = buildPosition(next)
      if (gameOutcome(next, pos)) {
        playChessSound('gameOver', true)
        return
      }
      if (pos.isCheck()) {
        playChessSound('check', true)
        return
      }
      const last = pos.history({ verbose: true }).at(-1)
      if (!last) return
      if (last.flags.includes('k') || last.flags.includes('q')) playChessSound('castle', true)
      else if (last.flags.includes('c') || last.flags.includes('e')) playChessSound('capture', true)
      else playChessSound('move', true)
    },
    [settings.soundEnabled],
  )

  const updateGame = useCallback(
    (next: GameRecord, withSound = false) => {
      activeGame.current = next
      setGame(next)
      setReplayPly(null)
      persist(next)
      if (withSound) playSoundForTransition(next)
    },
    [persist, playSoundForTransition],
  )
  updateGameRef.current = updateGame

  const updateFromRuntime = useCallback(
    (next: GameRecord, expected: GameRecord) => {
      if (activeGame.current === expected) {
        updateGame(next, next.moves.length > expected.moves.length)
      }
    },
    [updateGame],
  )

  const guidedPaused = game.playVariant === 'guided' && guidedPending !== null
  const runtime = useGameRuntime(
    game,
    livePosition,
    !loading && !isOver && screen === 'play' && replayPly === null,
    updateFromRuntime,
    { evePaused, eveDelayMs, botPaused: guidedPaused },
  )

  useEffect(() => {
    if (!outcome || game.playVariant !== 'adaptive') return
    if (adaptiveSettledIds.current.has(game.id)) return
    adaptiveSettledIds.current.add(game.id)
    const userColor = game.playerColor ?? 'w'
    const result = outcome.winner === null ? 'draw' : outcome.winner === userColor ? 'win' : 'loss'
    updateAdaptiveElo(result)
  }, [game.id, game.playVariant, game.playerColor, outcome])

  const handleMove = useCallback(
    (move: MoveInput) => {
      if (loading || replayPly !== null || runtime.botTurn) return
      if (game.playVariant === 'guided' && guidedPending !== null) return
      const freq = game.guidedConfig?.feedbackFrequency ?? 'every'
      if (
        game.playVariant === 'guided' &&
        game.mode === 'bot' &&
        freq !== 'manual' &&
        livePosition.turn() === (game.playerColor ?? 'w')
      ) {
        runGuidedEval(game, game.moves.length, livePosition.fen(), move)
        return
      }
      const next = playMove(game, move)
      if (next) updateGame(next, true)
    },
    [game, guidedPending, livePosition, loading, replayPly, runGuidedEval, runtime.botTurn, updateGame],
  )

  const handleGuidedRetry = useCallback(() => {
    guidedRequestIdRef.current += 1
    guidedEngineRef.current?.cancel()
    guidedRestoredKeyRef.current = null
    if (guidedPending) {
      saveGuidedPending(guidedPending.gameId, null)
      persistGuidedMetaOnGame(guidedPending.gameId, { guidedPending: null })
    }
    setGuidedPending(null)
  }, [guidedPending, persistGuidedMetaOnGame])

  const handleGuidedHint = useCallback(() => {
    if (!guidedPending || !guidedPending.feedback) return
    const nextLevel = Math.min(3, guidedPending.hintLevel + 1) as 0 | 1 | 2 | 3
    // Level 3 reveals the exact best move/PV and arrow, so it counts as revealed.
    const nextRevealed = guidedPending.revealed || nextLevel >= 3
    setGuidedPending((prev) => (prev ? { ...prev, hintLevel: nextLevel, revealed: nextRevealed } : prev))
    const snap: GuidedPendingSnapshot = {
      gameId: guidedPending.gameId,
      ply: guidedPending.ply,
      beforeFen: guidedPending.beforeFen,
      candidateMove: guidedPending.candidateMove,
      hintLevel: nextLevel,
      revealed: nextRevealed,
    }
    saveGuidedPending(guidedPending.gameId, snap)
    const updatedTurns = markGuidedTurnAssisted(guidedTurnsRef.current, guidedPending.ply, {
      hintLevel: nextLevel,
      ...(nextRevealed ? { revealed: true } : {}),
    })
    guidedTurnsRef.current = updatedTurns
    setGuidedTurns(updatedTurns)
    saveGuidedTurns(guidedPending.gameId, updatedTurns)
    persistGuidedMetaOnGame(guidedPending.gameId, { guidedTurns: updatedTurns, guidedPending: snap })
  }, [guidedPending, persistGuidedMetaOnGame])

  const handleGuidedReveal = useCallback(() => {
    if (!guidedPending) return
    setGuidedPending((prev) => (prev ? { ...prev, revealed: true } : prev))
    const snap: GuidedPendingSnapshot = {
      gameId: guidedPending.gameId,
      ply: guidedPending.ply,
      beforeFen: guidedPending.beforeFen,
      candidateMove: guidedPending.candidateMove,
      hintLevel: guidedPending.hintLevel,
      revealed: true,
    }
    saveGuidedPending(guidedPending.gameId, snap)
    const updatedTurns = markGuidedTurnAssisted(guidedTurnsRef.current, guidedPending.ply, { revealed: true })
    guidedTurnsRef.current = updatedTurns
    setGuidedTurns(updatedTurns)
    saveGuidedTurns(guidedPending.gameId, updatedTurns)
    persistGuidedMetaOnGame(guidedPending.gameId, { guidedTurns: updatedTurns, guidedPending: snap })
  }, [guidedPending, persistGuidedMetaOnGame])

  const handleGuidedAccept = useCallback(
    (useBest = false) => {
      if (!guidedPending) return
      const current = activeGame.current
      if (current.id !== guidedPending.gameId || current.moves.length !== guidedPending.ply) {
        setGuidedPending(null)
        saveGuidedPending(guidedPending.gameId, null)
        return
      }
      const lockKey = `${current.id}:${guidedPending.ply}`
      if (guidedCommitLockRef.current === lockKey) return
      guidedCommitLockRef.current = lockKey

      const bestMove =
        useBest && guidedPending.feedback?.bestUci ? fromUci(guidedPending.feedback.bestUci) : null
      const chosen = bestMove ?? guidedPending.candidateMove
      const chosenUci = toUci(chosen)
      const isUngraded = guidedPending.feedback?.verdict === 'ungraded' || guidedPending.status === 'error'

      guidedRequestIdRef.current += 1
      guidedEngineRef.current?.cancel()
      guidedRestoredKeyRef.current = null
      saveGuidedPending(current.id, null)
      setGuidedPending(null)
      const updatedTurns = markGuidedTurnAccepted(guidedTurnsRef.current, guidedPending.ply, chosenUci, isUngraded)
      guidedTurnsRef.current = updatedTurns
      setGuidedTurns(updatedTurns)
      saveGuidedTurns(current.id, updatedTurns)
      const nextGame = playMove(
        { ...current, guidedTurns: updatedTurns, guidedPending: null },
        chosen,
      )
      if (nextGame) updateGame(nextGame, true)
    },
    [guidedPending, updateGame],
  )

  const handleGuidedSkipEval = useCallback(() => {
    if (!guidedPending) return
    const current = activeGame.current
    if (current.id !== guidedPending.gameId || current.moves.length !== guidedPending.ply) {
      setGuidedPending(null)
      saveGuidedPending(guidedPending.gameId, null)
      return
    }
    const lockKey = `${current.id}:${guidedPending.ply}`
    if (guidedCommitLockRef.current === lockKey) return
    guidedCommitLockRef.current = lockKey

    guidedRequestIdRef.current += 1
    guidedEngineRef.current?.cancel()
    guidedRestoredKeyRef.current = null
    saveGuidedPending(current.id, null)
    const meta = getGuidedTurnMeta(current, guidedPending.ply)
    const chosenUci = toUci(guidedPending.candidateMove)
    const recorded = recordGuidedAttempt({
      turns: guidedTurnsRef.current,
      ply: guidedPending.ply,
      fenBefore: guidedPending.beforeFen,
      moveNumber: meta.moveNumber,
      color: meta.color,
      uci: chosenUci,
      verdict: 'ungraded',
      lossCp: null,
      bestUci: null,
      bestPv: [],
    })
    const accepted = markGuidedTurnAccepted(recorded, guidedPending.ply, chosenUci, true)
    guidedTurnsRef.current = accepted
    setGuidedTurns(accepted)
    saveGuidedTurns(current.id, accepted)
    setGuidedPending(null)
    const nextGame = playMove(
      { ...current, guidedTurns: accepted, guidedPending: null },
      guidedPending.candidateMove,
    )
    if (nextGame) updateGame(nextGame, true)
  }, [guidedPending, updateGame])

  const handleGuidedSandboxStep = useCallback((stepIndex: number | null) => {
    setGuidedPending((prev) => (prev ? { ...prev, sandboxIndex: stepIndex } : prev))
  }, [])

  const handleGuidedManualEvalLast = useCallback(() => {
    if (game.playVariant !== 'guided' || game.moves.length === 0) return
    const humanColor: Color = game.playerColor ?? 'w'
    let targetPly = -1
    for (let i = game.moves.length - 1; i >= 0; i -= 1) {
      if (getGuidedTurnMeta(game, i).color === humanColor) {
        targetPly = i
        break
      }
    }
    if (targetPly < 0) return
    const beforeFen = buildPosition(game, targetPly).fen()
    const mv = game.moves[targetPly]
    const analyzeFn = async (fen: string, opts: { depth: number; multiPv?: number; movetimeMs?: number }) => {
      const worker = (guidedEngineRef.current ??= createEngine())
      return worker.search({ fen, depth: opts.depth, multiPv: opts.multiPv ?? 1 })
    }
    const requestId = ++guidedRequestIdRef.current
    const attemptId = ++guidedAttemptCounterRef.current
    const afterFen = buildPosition(game, targetPly + 1).fen()
    setGuidedPending({
      gameId: game.id,
      ply: game.moves.length,
      beforeFen,
      afterFen,
      candidateMove: mv,
      attemptId,
      status: 'evaluating',
      feedback: null,
      hintLevel: 0,
      revealed: true,
      sandboxIndex: null,
    })
    void evaluateGuidedCandidate({
      beforeFen,
      candidateMove: mv,
      humanColor,
      analyzePosition: analyzeFn,
      depth: 9,
      timeoutMs: 8000,
    }).then((feedback) => {
      if (requestId !== guidedRequestIdRef.current) return
      const meta = getGuidedTurnMeta(game, targetPly)
      setGuidedTurns((prev) => {
        const next = recordGuidedAttempt({
          turns: prev,
          ply: targetPly,
          fenBefore: beforeFen,
          moveNumber: meta.moveNumber,
          color: meta.color,
          uci: toUci(mv),
          verdict: feedback.verdict,
          lossCp: feedback.lossCp,
          bestUci: feedback.bestUci,
          bestPv: feedback.candidates[0]?.pvUci ?? [],
        })
        saveGuidedTurns(game.id, next)
        return next
      })
      setGuidedPending((prev) =>
        prev && prev.attemptId === attemptId
          ? { ...prev, status: feedback.verdict === 'ungraded' ? 'error' : 'feedback', feedback, revealed: true }
          : prev,
      )
    })
  }, [game])

  const handleGuidedAddToSrs = useCallback(
    (candidates: GuidedSrsCandidate[]): { added: number; existing: number } => {
      const existingKeys = new Set(loadMistakes().map((m) => `${m.fen}|${m.bestMove}`))
      let added = 0
      let existing = 0
      for (const c of candidates) {
        const key = `${c.fen}|${c.bestMove}`
        if (existingKeys.has(key)) {
          existing += 1
          continue
        }
        const mistakeKind = c.missedMate ? 'mate_missed' : c.allowedMate ? 'allowed_mate' : c.verdict
        const moveTag = `${c.moveNumber}.${c.color === 'b' ? '..' : ''}${c.playedSan}`
        // Strictly spoiler-free label: NEVER include bestMove UCI or bestSan!
        const label = c.missedMate
          ? lang === 'vi'
            ? `${moveTag} · Bỏ lỡ chiếu hết`
            : `${moveTag} · Missed mate`
          : c.allowedMate
            ? lang === 'vi'
              ? `${moveTag} · Để lộ chiếu hết`
              : `${moveTag} · Allowed mate`
            : `${moveTag} (${c.verdict})`
        upsertMistake({
          fen: c.fen,
          bestMove: c.bestMove,
          playedMove: c.playedMove,
          ...(c.missedMate || c.allowedMate ? {} : { lossCp: c.lossCp }),
          mistakeKind,
          objective: c.missedMate ? 'mate' : 'move',
          label,
          source: 'review',
          sourceGameId: game.id,
          sourceGameLabel: lang === 'vi' ? 'Học từng nước (Guided)' : 'Guided Learning',
          sourcePly: c.ply,
        })
        existingKeys.add(key)
        added += 1
      }
      return { added, existing }
    },
    [game.id, lang],
  )

  function persistPausedGame() {
    if (!clockRunning || !game.clock) return
    const now = Date.now()
    const settled = settleTimeout(game, now, livePosition)
    const paused =
      settled !== game
        ? settled
        : { ...game, clock: pauseClock(game.clock, turn, now), updatedAt: new Date(now).toISOString() }
    updateGame(paused)
  }

  function openGame(next: GameRecord, targetScreen: Screen = 'play') {
    guidedRequestIdRef.current += 1
    guidedEngineRef.current?.cancel()
    setGuidedPending(null)
    if (next.id !== game.id) {
      persistPausedGame()
      activeGame.current = next
      setGame(next)
      setReplayPly(null)
    } else {
      setReplayPly(null)
    }
    if (targetScreen === 'review') setAnalysisFen(undefined)
    setScreen(targetScreen)
    setScreenHash(targetScreen)
    setMenuOpen(false)
  }

  function openScreen(next: Screen) {
    if (next !== 'play') {
      guidedRequestIdRef.current += 1
      guidedEngineRef.current?.cancel()
      setGuidedPending(null)
    }
    if (next !== screen) persistPausedGame()
    if (next === 'review') setAnalysisFen(undefined)
    setScreen(next)
    setScreenHash(next)
    setMenuOpen(false)
  }

  function createConfiguredGame(config: {
    mode: 'local' | 'bot'
    playVariant?: PlayVariant
    guidedConfig?: GuidedConfig
    botId?: string
    eveBotWhiteId?: string
    eveBotBlackId?: string
    handicapLabel?: string
    playerColor?: Color | 'random'
    botElo?: number
    depth?: number
    timeControlIndex?: number
    customMinutes?: number
    customIncrement?: number
    startingFen?: string
    initialMoves?: MoveInput[]
  }) {
    guidedRequestIdRef.current += 1
    guidedEngineRef.current?.cancel()
    guidedCommitLockRef.current = null
    setGuidedPending(null)
    guidedTurnsRef.current = []
    setGuidedTurns([])
    const chosenColor: Color =
      config.playerColor === 'random'
        ? Math.random() < 0.5
          ? 'w'
          : 'b'
        : config.playerColor ?? 'w'
    const tc =
      config.timeControlIndex === -2 && config.customMinutes
        ? {
            label: `${config.customMinutes}+${config.customIncrement ?? 0}`,
            minutes: Math.max(1, Math.min(180, config.customMinutes)),
            incrementSeconds: Math.max(0, Math.min(60, config.customIncrement ?? 0)),
          }
        : config.timeControlIndex !== undefined && config.timeControlIndex >= 0
        ? timeControls[config.timeControlIndex]
        : undefined
    const next: GameRecord = {
      ...createGame(),
      mode: config.mode,
      ...(config.initialMoves && { moves: config.initialMoves }),
      ...(config.startingFen && { startingFen: config.startingFen }),
      ...(config.playVariant && { playVariant: config.playVariant }),
      ...(config.playVariant === 'guided' && {
        guidedConfig: config.guidedConfig ?? {
          feedbackFrequency: 'every',
          detailLevel: 'basic',
          showEvalAfterFeedback: false,
        },
      }),
      ...(config.eveBotWhiteId && { eveBotWhiteId: config.eveBotWhiteId }),
      ...(config.eveBotBlackId && { eveBotBlackId: config.eveBotBlackId }),
      ...(config.handicapLabel && { handicapLabel: config.handicapLabel }),
      ...(config.mode === 'bot' && {
        ...(config.botId && { botId: config.botId }),
        playerColor: chosenColor,
        botElo: config.botElo ?? 1400,
        engineDepth: config.depth ?? settings.defaultEngineDepth,
      }),
      ...(tc && {
        clock: createClock({ minutes: tc.minutes, incrementSeconds: tc.incrementSeconds }),
        timeControlLabel: tc.label,
      }),
    }
    persistPausedGame()
    activeGame.current = next
    setGame(next)
    setReplayPly(null)
    setSetupOpen(false)
    setScreen('play')
    setScreenHash('play')
    setMenuOpen(false)
  }

  function handlePlayFromFen(
    fen: string,
    options?: {
      isPractice?: boolean
      practiceGoal?: 'win' | 'draw' | 'best'
      sourceGameId?: string
      sourcePly?: number
      orientation?: Color
    },
  ) {
    const turnPart = fen.trim().split(/\s+/)[1]
    const inferredColor: Color = turnPart === 'b' ? 'b' : 'w'
    const base = createGame()
    const entry: GameRecord = {
      ...base,
      mode: 'bot',
      startingFen: fen,
      playerColor: options?.orientation ?? inferredColor,
      botElo: 1400,
      engineDepth: settings.defaultEngineDepth,
      ...(options?.isPractice ? { isPractice: true } : {}),
      ...(options?.practiceGoal ? { practiceGoal: options.practiceGoal } : {}),
      ...(options?.sourceGameId ? { sourceGameId: options.sourceGameId } : {}),
      ...(options?.sourcePly !== undefined ? { sourcePly: options.sourcePly } : {}),
    }
    persist(entry)
    activeGame.current = entry
    setGame(entry)
    setReplayPly(null)
    setSetupOpen(false)
    setScreen('play')
    setScreenHash('play')
    setMenuOpen(false)
  }

  function handleAnalyzeFen(fen: string) {
    setAnalysisFen(fen)
    setScreen('review')
    setScreenHash('review')
    setMenuOpen(false)
  }

  function handleUndo() {
    guidedRequestIdRef.current += 1
    guidedEngineRef.current?.cancel()
    if (guidedPending) {
      saveGuidedPending(guidedPending.gameId, null)
      setGuidedPending(null)
      return
    }
    if (game.moves.length === 0) return
    const removeCount = game.mode === 'bot' && !runtime.botTurn && game.moves.length >= 2 ? 2 : 1
    updateGame(undoMoves(game, removeCount))
  }

  function handleRematch() {
    createConfiguredGame({
      mode: game.mode ?? 'bot',
      ...(game.playVariant && { playVariant: game.playVariant }),
      ...(game.guidedConfig && { guidedConfig: game.guidedConfig }),
      ...(game.botId && { botId: game.botId }),
      playerColor: game.playerColor ?? 'w',
      botElo: game.botElo ?? 1400,
      depth: game.engineDepth ?? settings.defaultEngineDepth,
    })
  }

  function handleDeleteGame(id: string, removeLinkedSrs = false) {
    if (removeLinkedSrs) deleteMistakesForGame(id)
    else detachMistakesForGame(id)
    clearGuidedGameData(id)
    setGames((prev) => prev.filter((g) => g.id !== id))
    void deleteGame(id).catch(() => {})
    if (game.id === id) {
      guidedRequestIdRef.current += 1
      guidedEngineRef.current?.cancel()
      setGuidedPending(null)
      setGuidedTurns([])
      const fresh = createGame()
      activeGame.current = fresh
      setGame(fresh)
      setReplayPly(null)
    }
  }

  function reloadGameList(records: GameRecord[]) {
    setGames(records)
    const current = activeGame.current
    const latest = records.find((entry) => entry.id === current.id && entry.updatedAt > current.updatedAt)
    if (latest) {
      activeGame.current = latest
      setGame(latest)
      setReplayPly(null)
    }
  }

  function goToPly(ply: number) {
    if (clockRunning) return
    const next = Math.max(0, Math.min(ply, notation.length))
    setReplayPly(next === notation.length ? null : next)
  }

  function toggleClock() {
    if (!game.clock) return
    if (clockRunning) {
      persistPausedGame()
      return
    }
    const now = Date.now()
    updateGame({ ...game, clock: { ...game.clock, startedAt: now }, updatedAt: new Date(now).toISOString() })
  }

  const playNav: Array<{ id: Screen; label: string; icon: typeof IconDashboard }> = [
    { id: 'play', label: t(lang, 'navPlay'), icon: IconPlay },
    { id: 'review', label: t(lang, 'navReview'), icon: IconReview },
    { id: 'editor', label: t(lang, 'navEditor'), icon: IconSparkles },
  ]

  const learnNav: Array<{ id: Screen; label: string; icon: typeof IconDashboard }> = [
    { id: 'training', label: t(lang, 'navTraining'), icon: IconPuzzle },
    { id: 'study', label: t(lang, 'navStudy'), icon: IconBook },
    { id: 'repertoire', label: t(lang, 'navRepertoire'), icon: IconBook },
  ]

  const libraryNav: Array<{ id: Screen; label: string; icon: typeof IconDashboard }> = [
    { id: 'notebook', label: t(lang, 'navNotebook'), icon: IconBook },
    { id: 'history', label: t(lang, 'navHistory'), icon: IconHistory },
    { id: 'stats', label: t(lang, 'navStats'), icon: IconReview },
  ]

  const cmdItems: CommandItem[] = [
    { id: 'page-dashboard', group: 'pages' as const, label: t(lang, 'navDashboard'), run: () => openScreen('dashboard') },
    ...[...playNav, ...learnNav, ...libraryNav].map((item) => ({
      id: `page-${item.id}`,
      group: 'pages' as const,
      label: item.label,
      run: () => openScreen(item.id),
    })),
    { id: 'page-settings', group: 'pages' as const, label: t(lang, 'navSettings'), run: () => openScreen('settings') },
    {
      id: 'act-bot',
      group: 'actions',
      label: t(lang, 'quickBot1400'),
      run: () => createConfiguredGame({ mode: 'bot', botElo: 1400, depth: 8 }),
    },
    {
      id: 'act-theme',
      group: 'actions',
      label: settings.theme === 'dark' ? t(lang, 'themeLight') : t(lang, 'themeDark'),
      run: () => setSettings((s) => ({ ...s, theme: s.theme === 'dark' ? 'light' : 'dark' })),
    },
    {
      id: 'act-lang',
      group: 'actions',
      label: lang === 'vi' ? 'Switch to English' : 'Chuyển sang Tiếng Việt',
      run: () => setSettings((s) => ({ ...s, language: s.language === 'vi' ? 'en' : 'vi' })),
    },
  ]

  const syncState = syncMeta.state
  const syncDotState = authHydrating ? 'loading' : authUser ? syncState : 'guest'
  const syncedTime = syncMeta.lastSyncedAt
    ? new Intl.DateTimeFormat(lang === 'vi' ? 'vi-VN' : 'en-US', { hour: '2-digit', minute: '2-digit' }).format(
        new Date(syncMeta.lastSyncedAt),
      )
    : ''
  const syncLabel = authHydrating
    ? lang === 'vi'
      ? 'Đang khôi phục phiên…'
      : 'Restoring session…'
    : authUser
      ? syncState === 'saving' || syncMeta.pendingCount > 0
        ? lang === 'vi'
          ? `Đang lưu ${Math.max(1, syncMeta.pendingCount)} thay đổi…`
          : `Saving ${Math.max(1, syncMeta.pendingCount)} change(s)…`
        : syncState === 'loading'
          ? lang === 'vi'
            ? 'Đang tải SQL…'
            : 'Loading SQL…'
          : syncState === 'error'
            ? lang === 'vi'
              ? `Lỗi đồng bộ SQL${syncMeta.lastError ? ` (${syncMeta.lastError})` : ''}`
              : `SQL sync error${syncMeta.lastError ? ` (${syncMeta.lastError})` : ''}`
            : lang === 'vi'
              ? `PostgreSQL đã đồng bộ${syncedTime ? ` · ${syncedTime}` : ''}`
              : `PostgreSQL synced${syncedTime ? ` · ${syncedTime}` : ''}`
      : lang === 'vi'
        ? 'Chế độ khách (tạm RAM)'
        : 'Guest mode (memory only)'
  const accountInitial = authUser ? (authUser.displayName || authUser.email || '?').trim().charAt(0).toUpperCase() : ''

  return (
    <div
      className="shell"
      data-focus={focusMode && (screen === 'play' || screen === 'training') ? 'true' : undefined}
      data-collapsed={sidebarCollapsed ? 'true' : undefined}
    >
      <div className="mobile-topbar">
        <button
          type="button"
          className="btn btn-ghost btn-icon"
          aria-label={menuOpen ? t(lang, 'closeMenu') : t(lang, 'openMenu')}
          onClick={() => setMenuOpen((o) => !o)}
        >
          {menuOpen ? <IconX size={20} /> : <IconMenu size={20} />}
        </button>
        <div style={{ display: 'inline-flex', alignItems: 'center', gap: '0.5rem', fontWeight: 700 }}>
          <span className="brand-icon" style={{ width: '1.75rem', height: '1.75rem' }}>
            <IconBrandKnight size={16} />
          </span>
          <span>Gambit Journal</span>
        </div>
        <button
          type="button"
          className="btn btn-ghost btn-icon"
          aria-label={t(lang, 'commandSearch')}
          onClick={() => setCmdOpen(true)}
        >
          <IconSearch size={18} />
        </button>
      </div>

      <div className="sidebar-backdrop" data-open={menuOpen} onClick={() => setMenuOpen(false)} />

      <aside className="sidebar" data-open={menuOpen} aria-label="Primary navigation">
        <div className="sidebar-header-row">
          <button type="button" className="sidebar-brand" onClick={() => openScreen('dashboard')} title="Gambit Journal">
            <span className="brand-icon">
              <IconBrandKnight size={18} />
            </span>
            <span className="brand-text">Gambit Journal</span>
          </button>
          <button
            type="button"
            className="btn btn-ghost btn-icon sidebar-collapse-btn"
            aria-label={sidebarCollapsed ? t(lang, 'openMenu') : t(lang, 'closeMenu')}
            title={sidebarCollapsed ? (lang === 'vi' ? 'Mở rộng menu' : 'Expand sidebar') : (lang === 'vi' ? 'Thu gọn menu' : 'Collapse sidebar')}
            onClick={() => {
              setSidebarCollapsed((prev) => {
                const next = !prev
                try {
                  appStorage.setItem('gambit-sidebar-collapsed:v1', String(next))
                } catch {
                  // Ignore.
                }
                return next
              })
            }}
          >
            <IconPanelLeft size={15} />
          </button>
        </div>

        <button
          type="button"
          className="pill-toggle sidebar-search"
          title={t(lang, 'commandSearch')}
          aria-label={t(lang, 'commandSearch')}
          onClick={() => setCmdOpen(true)}
        >
          <IconSearch size={14} />
          <span>{t(lang, 'commandSearch')}</span>
        </button>

        <nav className="sidebar-nav">
          <button
            type="button"
            className="nav-item"
            title={t(lang, 'navDashboard')}
            aria-current={screen === 'dashboard' ? 'page' : undefined}
            onClick={() => openScreen('dashboard')}
          >
            <IconDashboard size={17} />
            <span>{t(lang, 'navDashboard')}</span>
          </button>

          <span className="nav-group-label nav-section-label">{t(lang, 'navGroupPlay')}</span>
          {playNav.map(({ id, label, icon: Icon }) => (
            <button
              key={id}
              type="button"
              className="nav-item"
              title={label}
              aria-current={screen === id ? 'page' : undefined}
              onClick={() => openScreen(id)}
            >
              <Icon size={17} />
              <span>{label}</span>
            </button>
          ))}

          <span className="nav-group-label nav-section-label">{lang === 'vi' ? 'Học & Luyện tập' : 'Learn & Practice'}</span>
          {learnNav.map(({ id, label, icon: Icon }) => (
            <button
              key={id}
              type="button"
              className="nav-item"
              title={label}
              aria-current={screen === id ? 'page' : undefined}
              onClick={() => openScreen(id)}
            >
              <Icon size={17} />
              <span>{label}</span>
            </button>
          ))}

          <span className="nav-group-label nav-section-label">{lang === 'vi' ? 'Kho cá nhân' : 'Personal Library'}</span>
          {libraryNav.map(({ id, label, icon: Icon }) => (
            <button
              key={id}
              type="button"
              className="nav-item"
              title={label}
              aria-current={screen === id ? 'page' : undefined}
              onClick={() => openScreen(id)}
            >
              <Icon size={17} />
              <span>{label}</span>
            </button>
          ))}

          <button
            type="button"
            className="nav-item"
            title={t(lang, 'navSettings')}
            aria-current={screen === 'settings' ? 'page' : undefined}
            onClick={() => openScreen('settings')}
          >
            <IconSettings size={17} />
            <span>{t(lang, 'navSettings')}</span>
          </button>
        </nav>

        <div className="sidebar-footer">
          {authUser ? (
            <div className="sidebar-account-card">
              <div className="sidebar-account-info" title={`${authUser.displayName} (${authUser.email})`}>
                <span className="sidebar-avatar" aria-hidden="true">
                  {accountInitial}
                </span>
                <div className="sidebar-footer-text sidebar-account-meta">
                  <span className="sidebar-account-name">{authUser.displayName}</span>
                  <span className="sidebar-account-email">{authUser.email}</span>
                </div>
              </div>
              <button
                type="button"
                className="btn btn-ghost btn-icon sidebar-logout-btn"
                title={lang === 'vi' ? 'Đăng xuất' : 'Sign out'}
                aria-label={lang === 'vi' ? 'Đăng xuất' : 'Sign out'}
                onClick={() => {
                  void (async () => {
                    await flushPendingProgress()
                    setProgressSyncEnabled(false)
                    await logoutAccount()
                    clearAppStorage()
                    setAuthUser(null)
                    setSettings(loadSettings())
                    setDataVersion((v) => v + 1)
                  })()
                }}
              >
                <IconLogOut size={15} />
              </button>
            </div>
          ) : (
            <button
              type="button"
              className="btn btn-secondary btn-sm sidebar-account-btn"
              title={lang === 'vi' ? 'Đăng nhập / Đăng ký' : 'Sign in / Register'}
              aria-label={lang === 'vi' ? 'Đăng nhập / Đăng ký' : 'Sign in / Register'}
              onClick={() => setAuthOpen(true)}
            >
              <IconUser size={15} />
              <span className="sidebar-footer-text">{lang === 'vi' ? 'Đăng nhập / Đăng ký' : 'Sign in / Register'}</span>
            </button>
          )}
          <div className="sidebar-toggles">
            <button
              type="button"
              className="pill-toggle"
              title={settings.theme === 'dark' ? t(lang, 'themeLight') : t(lang, 'themeDark')}
              aria-label={settings.theme === 'dark' ? t(lang, 'themeLight') : t(lang, 'themeDark')}
              onClick={() => setSettings((s) => ({ ...s, theme: s.theme === 'dark' ? 'light' : 'dark' }))}
            >
              {settings.theme === 'dark' ? <IconSun size={14} /> : <IconMoon size={14} />}
              <span className="sidebar-footer-text">{settings.theme === 'dark' ? t(lang, 'themeLight') : t(lang, 'themeDark')}</span>
            </button>
            <button
              type="button"
              className="pill-toggle"
              title={lang === 'vi' ? 'Switch to English' : 'Chuyển sang Tiếng Việt'}
              aria-label={lang === 'vi' ? 'Switch to English' : 'Chuyển sang Tiếng Việt'}
              onClick={() => setSettings((s) => ({ ...s, language: s.language === 'vi' ? 'en' : 'vi' }))}
            >
              {lang === 'vi' ? 'EN' : 'VI'}
            </button>
          </div>
          <div
            className="sidebar-sync-row"
            title={
              lang === 'vi'
                ? `${syncLabel} — Tự động đồng bộ tiến độ, câu đố, SRS & Sổ tay. Lịch sử ván lưu cục bộ (IndexedDB), sao lưu thủ công ở Cài đặt.`
                : `${syncLabel} — Auto-syncs progress, puzzles, SRS & notes. Games stay local (IndexedDB) with manual cloud backup in Settings.`
            }
          >
            <span className="sidebar-sync-dot" data-state={syncDotState} aria-hidden="true" />
            <span className="sidebar-footer-text sidebar-sync-label">{syncLabel}</span>
            {authUser && syncState === 'error' && (
              <button
                type="button"
                className="btn btn-ghost btn-sm sidebar-footer-text"
                style={{ minHeight: 'auto', padding: '0.1rem 0.3rem', fontSize: '0.68rem' }}
                onClick={() => void retryProgressSync()}
              >
                {lang === 'vi' ? 'Thử lại' : 'Retry'}
              </button>
            )}
          </div>
        </div>
      </aside>

      <main className="main-area">
        {screen === 'dashboard' && (
          <Dashboard
            key={`dash-${dataVersion}`}
            games={games}
            language={lang}
            onResumeGame={(entry) => openGame(entry, 'play')}
            onReviewGame={(entry) => openGame(entry, 'review')}
            onQuickStart={(cfg) => createConfiguredGame({ mode: cfg.mode, botElo: cfg.elo, depth: cfg.depth })}
            onOpenTraining={() => openScreen('training')}
            onOpenHistory={() => openScreen('history')}
            onOpenStudy={() => openScreen('study')}
          />
        )}

        {screen === 'play' && (
          <PlayView
            game={game}
            livePosition={livePosition}
            position={position}
            notation={notation}
            outcome={outcome}
            loading={loading}
            loadError={loadError}
            saveState={saveState}
            replayPly={replayPly}
            clockRunning={clockRunning}
            botTurn={runtime.botTurn}
            botError={runtime.botError}
            hintBusy={runtime.hintBusy}
            coachEval={runtime.coachEval}
            guidedPending={guidedPending}
            guidedTurns={guidedTurns}
            onGuidedRetry={handleGuidedRetry}
            onGuidedHint={handleGuidedHint}
            onGuidedReveal={handleGuidedReveal}
            onGuidedAccept={handleGuidedAccept}
            onGuidedSkipEval={handleGuidedSkipEval}
            onGuidedSandboxStep={handleGuidedSandboxStep}
            onGuidedManualEvalLast={handleGuidedManualEvalLast}
            onGuidedAddToSrs={handleGuidedAddToSrs}
            evePaused={evePaused}
            eveDelayMs={eveDelayMs}
            onToggleEvePaused={() => setEvePaused((p) => !p)}
            onChangeEveDelay={setEveDelayMs}
            now={runtime.now}
            settings={settings}
            setupOpen={setupOpen}
            focusMode={focusMode}
            onToggleFocus={() => setFocusMode((f) => !f)}
            onChangeBoardSize={(boardSize) => setSettings((s) => ({ ...s, boardSize }))}
            onToggleSetup={(open) => setSetupOpen((prev) => open ?? !prev)}
            onCreateGame={(cfg) => createConfiguredGame(cfg)}
            onMove={handleMove}
            onToggleClock={toggleClock}
            onGoToPly={goToPly}
            onResign={() => {
              guidedRequestIdRef.current += 1
              guidedEngineRef.current?.cancel()
              guidedRestoredKeyRef.current = null
              if (guidedPending) {
                saveGuidedPending(guidedPending.gameId, null)
                setGuidedPending(null)
              }
              const current = activeGame.current
              if (current.id !== game.id) return
              const next = resign({
                ...current,
                ...(current.playVariant === 'guided' ? { guidedTurns, guidedPending: null } : {}),
              })
              if (next !== current) updateGame(next, true)
            }}
            onAgreeDraw={() => updateGame(agreeDraw(game), true)}
            onUndo={handleUndo}
            onResetPractice={() => updateGame(undoMoves(game, game.moves.length))}
            onRematch={handleRematch}
            onRetryBot={runtime.retryBot}
            onRetrySave={() => persist(game)}
            onRequestHint={runtime.requestHint}
            onOpenReview={() => openScreen('review')}
            onToggleSound={() => setSettings((s) => ({ ...s, soundEnabled: !s.soundEnabled }))}
          />
        )}

        {screen === 'review' && (
          <Review
            key={`${game.id}-${analysisFen ?? ''}`}
            game={game}
            settings={settings}
            user={authUser}
            onOpenAuth={() => setAuthOpen(true)}
            initialFen={analysisFen}
            onPlayFromFen={handlePlayFromFen}
            onBack={() => openScreen('play')}
          />
        )}

        {screen === 'editor' && (
          <PositionEditor
            settings={settings}
            onPlayFromFen={handlePlayFromFen}
            onAnalyzeFen={handleAnalyzeFen}
          />
        )}

        {screen === 'training' && (
          <Training
            key={`train-${dataVersion}`}
            settings={settings}
            user={authUser}
            hydrating={authHydrating}
            onOpenAuth={() => setAuthOpen(true)}
            focusMode={focusMode}
            initialTheme={trainingTheme}
            onClearInitialTheme={() => setTrainingTheme(undefined)}
            onToggleFocus={() => setFocusMode((f) => !f)}
            onAnalyzeFen={handleAnalyzeFen}
          />
        )}

        {screen === 'study' && (
          <StudyHub
            key={`study-${dataVersion}`}
            settings={settings}
            onPlayFromFen={handlePlayFromFen}
            onAnalyzeFen={handleAnalyzeFen}
          />
        )}

        {screen === 'repertoire' && <Repertoire key={`rep-${dataVersion}`} settings={settings} games={games} user={authUser} />}

        {screen === 'notebook' && (
          <Notebook
            key={`notebook-${dataVersion}`}
            settings={settings}
            user={authUser}
            hydrating={authHydrating}
            onPlayFromFen={handlePlayFromFen}
            onAnalyzeFen={handleAnalyzeFen}
          />
        )}

        {screen === 'history' && (
          <GameHistory
            games={games}
            language={lang}
            onOpenGame={(entry) => openGame(entry, 'play')}
            onReviewGame={(entry) => openGame(entry, 'review')}
            onDeleteGame={handleDeleteGame}
            onImportGame={(entry) => {
              persist(entry)
              openGame(entry, 'review')
            }}
            onUpdateGameMeta={(entry) => persist(entry)}
          />
        )}

        {screen === 'stats' && (
          <StatsView
            key={`stats-${dataVersion}`}
            games={games}
            language={lang}
            onPracticeTheme={(theme) => {
              setTrainingTheme(theme)
              openScreen('training')
            }}
          />
        )}

        {screen === 'settings' && (
          <Settings
            settings={settings}
            user={authUser}
            onOpenAuth={() => setAuthOpen(true)}
            onChange={setSettings}
            onUpdateGames={reloadGameList}
          />
        )}
      </main>

      <AuthModal
        open={authOpen}
        lang={lang}
        onClose={() => setAuthOpen(false)}
        onAuthenticated={(user) => {
          setAuthHydrating(true)
          setAuthUser(user)
          setProgressSyncEnabled(true, user.id)
          void hydrateProgressFromServer((p) => pinPersonalPuzzle(p as unknown as PackPuzzle, { skipRemoteSync: true }))
            .then(() => {
              setSettings(loadSettings())
              setSidebarCollapsed(appStorage.getItem('gambit-sidebar-collapsed:v1') === 'true')
              setDataVersion((v) => v + 1)
            })
            .finally(() => {
              setAuthHydrating(false)
            })
        }}
      />

      <CommandPalette
        open={cmdOpen}
        language={lang}
        items={cmdItems}
        onClose={() => setCmdOpen(false)}
      />
    </div>
  )
}
