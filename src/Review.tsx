import { Chess } from 'chess.js'
import { useEffect, useMemo, useRef, useState } from 'react'
import type { AuthUser } from './authClient'
import { Board } from './Board'
import type { BoardArrow, SquareBadge } from './Board'
import { Coach } from './Coach'
import { buildMoveTableRows, buildPosition, fromUci, getGameStartMeta, getMoveAttribution, getPersonalPlayerColor, toUci } from './chess'
import type { Color, GameRecord, MoveInput, Square } from './chess'
import { createEngine, localizeEngineError } from './engine'
import type { EngineLine, EngineResult } from './engine'
import { sanitizeFenCastling, validateFenWithReason } from './fenValidation'
import { t } from './i18n'
import {
  IconCheck,
  IconChevronLeft,
  IconChevronRight,
  IconCopy,
  IconFlip,
  IconPlay,
  IconRefresh,
  IconSparkles,
  IconUndo,
  IconX,
} from './Icons'
import { loadMistakes, upsertMistake } from './mistakes'
import { saveNote } from './notebook'
import { pinPersonalPuzzle } from './puzzleStore'
import { detectOpening, getOpeningBookVersion, isFullOpeningBookLoaded, loadFullOpeningBook, subscribeOpeningBook } from './openings'
import {
  MIN_PERFORMANCE_SAMPLE,
  REVIEW_METHOD_VERSION,
  buildGuidedRetryHint,
  classifyGamePhase,
  computeMoveLossCp,
  computePhaseAccuracy,
  estimatePerformanceRating,
  evaluateReviewedMove,
  explainReviewedMove,
  exportAnnotatedReviewPgn,
  extractCriticalMoments,
  formatEngineScore,
  formatUciPvToSan,
  moveClassMeta,
  whiteCpFromScore,
} from './reviewInsights'
import type { CriticalSideFilter, GamePhase, MoveClass } from './reviewInsights'
import { loadReview, rememberReview, rememberReviewRetry } from './reviewStats'
import type { SavedReview } from './reviewStats'
import type { AppSettings } from './settings'

function whiteWinPct(cp: number | null): number {
  if (cp === null) return 50
  const clamped = Math.max(-1000, Math.min(1000, cp))
  return 50 + 50 * Math.tanh(clamped / 400)
}

function accuracyFromAcpl(acpl: number): number {
  return Math.max(0, Math.min(100, Math.round(100 * Math.exp(-0.004 * acpl))))
}

export function Review({
  game,
  settings,
  user = null,
  onOpenAuth,
  initialFen,
  onPlayFromFen,
  onBack,
}: {
  game: GameRecord
  settings: AppSettings
  user?: AuthUser | null
  onOpenAuth?: () => void
  initialFen?: string
  onPlayFromFen: (
    fen: string,
    options?: {
      isPractice?: boolean
      practiceGoal?: 'win' | 'draw' | 'best'
      sourceGameId?: string
      sourcePly?: number
      orientation?: Color
    },
  ) => void
  onBack: () => void
}) {
  const lang = settings.language
  const userColor = getPersonalPlayerColor(game)
  const gameDisplayLabel = useMemo(() => {
    if (game.pgnHeaders?.White && game.pgnHeaders?.Black && game.pgnHeaders.White !== '?' && game.pgnHeaders.Black !== '?') {
      return `${game.pgnHeaders.White} vs ${game.pgnHeaders.Black}`
    }
    if (game.mode === 'bot') return `Bot ~${game.botElo ?? 1400}`
    return lang === 'vi' ? 'Ván local' : 'Local game'
  }, [game.botElo, game.mode, game.pgnHeaders?.Black, game.pgnHeaders?.White, lang])
  const [mode, setMode] = useState<'review' | 'sandbox'>(initialFen ? 'sandbox' : 'review')
  const [ply, setPly] = useState(0)
  const [orientation, setOrientation] = useState<Color>(userColor ?? 'w')
  const [depth, setDepth] = useState(Math.min(14, Math.max(8, settings.defaultEngineDepth)))
  const [multiPv, setMultiPv] = useState(3)
  const [results, setResults] = useState<Record<number, SavedReview>>({})
  const [busyPly, setBusyPly] = useState<number | null>(null)
  const [fullProgress, setFullProgress] = useState<{ current: number; total: number } | null>(null)
  const [error, setError] = useState('')
  const [retryMessage, setRetryMessage] = useState('')
  const [retryTone, setRetryTone] = useState<'ok' | 'alert' | 'neutral'>('neutral')
  const [retrying, setRetrying] = useState(false)
  const [retryHintLevel, setRetryHintLevel] = useState<0 | 1 | 2 | 3>(0)
  const [retryBusy, setRetryBusy] = useState(false)
  const [retryAttempts, setRetryAttempts] = useState(0)
  const [showLine, setShowLine] = useState(true)
  const [phaseFilter, setPhaseFilter] = useState<GamePhase | null>(null)
  const [momentTab, setMomentTab] = useState<'highlights' | 'key' | 'all'>('highlights')
  const [sideFilter, setSideFilter] = useState<CriticalSideFilter>(userColor ? 'user' : 'both')
  const [srsVersion, setSrsVersion] = useState(0)
  const [bookVersion, setBookVersion] = useState(getOpeningBookVersion)

  useEffect(() => {
    const unsub = subscribeOpeningBook(() => setBookVersion(getOpeningBookVersion()))
    if (!isFullOpeningBookLoaded()) void loadFullOpeningBook()
    return unsub
  }, [])

  // Free analysis sandbox state
  const startSandboxFen = sanitizeFenCastling(initialFen ?? buildPosition(game, game.moves.length).fen())
  const [sandboxBaseFen, setSandboxBaseFen] = useState(startSandboxFen)
  const [sandboxMoves, setSandboxMoves] = useState<MoveInput[]>([])
  const [sandboxFenInput, setSandboxFenInput] = useState(startSandboxFen)
  const [sandboxFenError, setSandboxFenError] = useState('')
  const [sandboxFenCopied, setSandboxFenCopied] = useState(false)
  const [sandboxResult, setSandboxResult] = useState<EngineResult | null>(null)
  const [sandboxBusy, setSandboxBusy] = useState(false)
  const [liveAnalysis, setLiveAnalysis] = useState(false)
  const [pgnCopied, setPgnCopied] = useState(false)
  const [savedPersonalMsg, setSavedPersonalMsg] = useState('')
  const [threatArrow, setThreatArrow] = useState<BoardArrow | null>(null)
  const [branches, setBranches] = useState<Array<{ id: string; name: string; moves: MoveInput[] }>>([])

  const engine = useRef<ReturnType<typeof createEngine> | null>(null)
  const generation = useRef(0)
  const threatGeneration = useRef(0)

  const livePosition = useMemo(() => buildPosition(game), [game])
  const startMeta = useMemo(() => getGameStartMeta(game), [game])
  const notation = useMemo(() => livePosition.history(), [livePosition])
  const moveRows = useMemo(() => buildMoveTableRows(notation.length, startMeta), [notation.length, startMeta])
  const ecoReady = useMemo(() => {
    void bookVersion
    return isFullOpeningBookLoaded()
  }, [bookVersion])
  const reviewOpening = useMemo(() => {
    if (!ecoReady) return null
    return detectOpening(notation)
  }, [ecoReady, notation])
  const position = useMemo(() => buildPosition(game, ply), [game, ply])
  const played = game.moves[ply]
  const signature = `${position.fen()} ${played ? toUci(played) : ''}`

  const sandboxPos = useMemo(() => {
    try {
      const c = new Chess(sanitizeFenCastling(sandboxBaseFen))
      for (const m of sandboxMoves) c.move(m)
      return c
    } catch {
      return new Chess()
    }
  }, [sandboxBaseFen, sandboxMoves])

  const allRecords = useMemo(() => {
    const map: Record<number, SavedReview> = {}
    const total = game.moves.length
    for (let i = 0; i <= total; i += 1) {
      const pos = buildPosition(game, i)
      const mv = game.moves[i]
      const sig = `${pos.fen()} ${mv ? toUci(mv) : ''}`
      const saved = results[i] ?? loadReview(game.id, i, sig)
      if (saved) map[i] = saved
    }
    return map
  }, [game, results])

  const activeResult = mode === 'sandbox' ? sandboxResult : allRecords[ply]?.before
  const activeTurn: Color = mode === 'sandbox' ? sandboxPos.turn() : position.turn()
  const record = allRecords[ply]
  const beforeScore = record?.before.score
  const afterScore = record?.after?.score
  const currentEval = useMemo(
    () =>
      evaluateReviewedMove({
        fenBefore: position.fen(),
        playedUci: played ? toUci(played) : undefined,
        before: record?.before,
        after: record?.after,
        isBook: Boolean(reviewOpening && ply < reviewOpening.moves.length),
      }),
    [played, ply, position, record?.after, record?.before, reviewOpening],
  )
  const loss = currentEval.lossCp
  const currentWhiteCp = whiteCpFromScore(activeResult?.score, activeTurn)
  const barPct = whiteWinPct(currentWhiteCp)

  const summary = useMemo(() => {
    let wLoss = 0
    let wCount = 0
    let bLoss = 0
    let bCount = 0
    let wNonBookLoss = 0
    let wNonBookCount = 0
    let bNonBookLoss = 0
    let bNonBookCount = 0
    const allLosses: Array<{ ply: number; lossCp: number; fenBefore?: string }> = []
    const phasePlies: Record<GamePhase, number[]> = { opening: [], middlegame: [], endgame: [] }
    const keyMoments: Array<{ ply: number; san: string; cls: MoveClass }> = []
    const counts: Partial<Record<MoveClass, number>> = {}
    for (let i = 0; i < game.moves.length; i += 1) {
      const rec = allRecords[i]
      if (!rec) continue
      const posBefore = buildPosition(game, i)
      const fenBefore = posBefore.fen()
      const isBook = Boolean(reviewOpening && i < reviewOpening.moves.length)
      const isForced = posBefore.moves().length <= 1
      const ev = evaluateReviewedMove({
        fenBefore,
        playedUci: game.moves[i] ? toUci(game.moves[i]) : undefined,
        before: rec.before,
        after: rec.after,
        isBook,
      })
      if (ev.lossCp === null || !ev.cls) continue
      const l = ev.lossCp
      const cls = ev.cls
      counts[cls] = (counts[cls] ?? 0) + 1
      allLosses.push({ ply: i, lossCp: l, fenBefore })
      phasePlies[classifyGamePhase(i, fenBefore)].push(i)
      if (cls === 'inaccuracy' || cls === 'mistake' || cls === 'blunder') {
        keyMoments.push({ ply: i, san: notation[i] ?? toUci(game.moves[i]), cls })
      }
      if (getMoveAttribution(startMeta, i).color === 'w') {
        wLoss += l
        wCount += 1
        if (!ev.isBookEffective && !isForced) {
          wNonBookLoss += l
          wNonBookCount += 1
        }
      } else {
        bLoss += l
        bCount += 1
        if (!ev.isBookEffective && !isForced) {
          bNonBookLoss += l
          bNonBookCount += 1
        }
      }
    }
    const whiteAcc = wCount > 0 ? accuracyFromAcpl(wLoss / wCount) : null
    const blackAcc = bCount > 0 ? accuracyFromAcpl(bLoss / bCount) : null
    const whiteNonBookAcc = wNonBookCount > 0 ? accuracyFromAcpl(wNonBookLoss / wNonBookCount) : null
    const blackNonBookAcc = bNonBookCount > 0 ? accuracyFromAcpl(bNonBookLoss / bNonBookCount) : null
    return {
      whiteAcc,
      blackAcc,
      whiteElo: whiteNonBookAcc !== null ? estimatePerformanceRating({ accuracyPct: whiteNonBookAcc, nonBookCount: wNonBookCount }) : null,
      blackElo: blackNonBookAcc !== null ? estimatePerformanceRating({ accuracyPct: blackNonBookAcc, nonBookCount: bNonBookCount }) : null,
      wNonBookCount,
      bNonBookCount,
      phases: computePhaseAccuracy(allLosses, game.moves.length),
      phasePlies,
      keyMoments,
      counts,
      total: wCount + bCount,
    }
  }, [allRecords, game, notation, reviewOpening, startMeta])

  const graphPoints = useMemo(() => {
    const pts: Array<{ ply: number; cp: number }> = []
    for (let i = 0; i < game.moves.length; i += 1) {
      const rec = allRecords[i]
      if (!rec) continue
      const cp = whiteCpFromScore(rec.before.score, getMoveAttribution(startMeta, i).color)
      if (cp !== null) pts.push({ ply: i, cp })
    }
    return pts
  }, [allRecords, game.moves.length, startMeta])

  useEffect(
    () => () => {
      generation.current += 1
      engine.current?.dispose()
    },
    [],
  )

  useEffect(() => {
    if (mode !== 'sandbox' || !liveAnalysis) return
    const timer = window.setTimeout(() => {
      void (async () => {
        const request = ++generation.current
        setSandboxBusy(true)
        try {
          const worker = (engine.current ??= createEngine())
          const res = await worker.search({
            fen: sandboxBaseFen,
            moves: sandboxMoves.map(toUci),
            depth,
            multiPv,
          })
          if (request === generation.current) setSandboxResult(res)
        } catch {
          // Ignore cancel on rapid moves.
        } finally {
          if (request === generation.current) setSandboxBusy(false)
        }
      })()
    }, 350)
    return () => window.clearTimeout(timer)
  }, [depth, liveAnalysis, mode, multiPv, sandboxBaseFen, sandboxMoves])

  function cancelWork() {
    generation.current += 1
    engine.current?.cancel()
    setBusyPly(null)
    setSandboxBusy(false)
    setFullProgress(null)
  }

  const srsAddedKeys = useMemo(() => {
    void srsVersion
    const set = new Set<string>()
    for (const m of loadMistakes()) {
      set.add(`${m.fen}|${m.bestMove}`)
    }
    return set
  }, [srsVersion])

  const criticalMomentsAll = useMemo(
    () =>
      extractCriticalMoments({
        game,
        notation,
        records: allRecords,
        openingLength: reviewOpening?.moves.length ?? 0,
        userColor,
        sideFilter,
      }),
    [allRecords, game, notation, reviewOpening?.moves.length, sideFilter, userColor],
  )
  const criticalHighlights = useMemo(() => criticalMomentsAll.slice(0, 5), [criticalMomentsAll])

  function navigate(target: number) {
    const next = Math.max(0, Math.min(target, game.moves.length))
    if (fullProgress === null) cancelWork()
    setError('')
    setRetrying(false)
    setRetryHintLevel(0)
    setRetryBusy(false)
    setRetryAttempts(0)
    setRetryMessage('')
    setRetryTone('neutral')
    setThreatArrow(null)
    setShowLine(true)
    setPly(next)
  }

  async function analyzeSingle() {
    const request = ++generation.current
    setBusyPly(ply)
    setError('')
    try {
      const worker = (engine.current ??= createEngine())
      const fen = buildPosition(game, 0).fen()
      const moves = game.moves.slice(0, ply).map(toUci)
      const before = await worker.search({ fen, moves, depth, multiPv })
      if (request !== generation.current) return
      const after = played ? await worker.search({ fen, moves: [...moves, toUci(played)], depth }) : null
      if (request === generation.current) {
        if (!rememberReview(game.id, ply, signature, { before, after })) setError(t(lang, 'saveError'))
        const ev = evaluateReviewedMove({
          fenBefore: position.fen(),
          playedUci: played ? toUci(played) : undefined,
          before,
          after,
          isBook: Boolean(reviewOpening && ply < reviewOpening.moves.length),
        })
        const moveColor: Color = getMoveAttribution(startMeta, ply).color
        const autoAddAllowed = game.imported ? (userColor !== null && moveColor === userColor) : (game.mode !== 'bot' || moveColor === (game.playerColor ?? 'w'))
        if (autoAddAllowed && ev.shouldAddMistake && ev.lossCp !== null && ev.cls && before.bestMove) {
          upsertMistake({
            fen: position.fen(),
            bestMove: before.bestMove,
            playedMove: played ? toUci(played) : undefined,
            lossCp: ev.lossCp,
            source: 'review',
            sourceGameId: game.id,
            sourceGameLabel: gameDisplayLabel,
            sourcePly: ply,
            label: `${notation[ply] ?? ''} (${ev.cls})`,
          })
          setSrsVersion((v) => v + 1)
        }
        setResults((previous) => ({ ...previous, [ply]: { before, after } }))
      }
    } catch (problem) {
      if (problem instanceof DOMException && problem.name === 'AbortError') return
      if (request === generation.current) setError(localizeEngineError(problem, lang))
    } finally {
      if (request === generation.current) setBusyPly(null)
    }
  }

  async function analyzeSandbox() {
    const request = ++generation.current
    setSandboxBusy(true)
    setError('')
    try {
      const worker = (engine.current ??= createEngine())
      const res = await worker.search({
        fen: sandboxBaseFen,
        moves: sandboxMoves.map(toUci),
        depth,
        multiPv,
      })
      if (request === generation.current) setSandboxResult(res)
    } catch (problem) {
      if (problem instanceof DOMException && problem.name === 'AbortError') return
      if (request === generation.current) setError(localizeEngineError(problem, lang))
    } finally {
      if (request === generation.current) setSandboxBusy(false)
    }
  }

  async function analyzeFullGame() {
    if (game.moves.length === 0) return
    const request = ++generation.current
    const total = game.moves.length
    const fullGameDepth = Math.min(10, Math.max(6, depth))
    setError('')
    setFullProgress({ current: 0, total })
    try {
      const worker = (engine.current ??= createEngine())
      const startFen = buildPosition(game, 0).fen()
      const uciMoves = game.moves.map(toUci)
      const evals: EngineResult[] = []
      for (let i = 0; i <= total; i += 1) {
        if (request !== generation.current) return
        setFullProgress({ current: Math.min(i + 1, total), total })
        evals.push(await worker.search({ fen: startFen, moves: uciMoves.slice(0, i), depth: fullGameDepth }))
      }
      const batch: Record<number, SavedReview> = {}
      for (let i = 0; i < total; i += 1) {
        const before = evals[i]
        const after = evals[i + 1]
        const pos = buildPosition(game, i)
        rememberReview(game.id, i, `${pos.fen()} ${uciMoves[i]}`, { before, after })
        const ev = evaluateReviewedMove({
          fenBefore: pos.fen(),
          playedUci: uciMoves[i],
          before,
          after,
          isBook: Boolean(reviewOpening && i < reviewOpening.moves.length),
        })
        const moveColor: Color = getMoveAttribution(startMeta, i).color
        const autoAddAllowed = game.imported ? (userColor !== null && moveColor === userColor) : (game.mode !== 'bot' || moveColor === (game.playerColor ?? 'w'))
        if (autoAddAllowed && ev.shouldAddMistake && ev.lossCp !== null && ev.cls && before.bestMove) {
          upsertMistake({
            fen: pos.fen(),
            bestMove: before.bestMove,
            playedMove: uciMoves[i],
            lossCp: ev.lossCp,
            source: 'review',
            sourceGameId: game.id,
            sourceGameLabel: gameDisplayLabel,
            sourcePly: i,
            label: `${notation[i] ?? uciMoves[i]} (${ev.cls})`,
          })
        }
        batch[i] = { before, after }
      }
      if (request === generation.current) {
        setResults((prev) => ({ ...prev, ...batch }))
        setSrsVersion((v) => v + 1)
      }
    } catch (problem) {
      if (problem instanceof DOMException && problem.name === 'AbortError') return
      if (request === generation.current) setError(localizeEngineError(problem, lang))
    } finally {
      if (request === generation.current) setFullProgress(null)
    }
  }

  async function tryMove(move: MoveInput) {
    if (!record?.before.bestMove || retryBusy) return
    const candidateUci = toUci(move)
    const assisted = retryHintLevel > 0
    if (candidateUci === record.before.bestMove) {
      setRetryAttempts((count) => count + 1)
      rememberReviewRetry(game.id, ply, true, assisted)
      setRetryTone('ok')
      setRetryMessage(
        assisted
          ? lang === 'vi'
            ? 'Đúng (có gợi ý)!'
            : 'Correct (with hint)!'
          : t(lang, 'retrySolved'),
      )
      setRetrying(false)
      setShowLine(true)
      return
    }

    // Evaluate alternate legal candidate with local Stockfish (accept near-best ≤ 35 cp or checkmate)
    const request = ++generation.current
    const fenBefore = position.fen()
    setRetryBusy(true)
    setRetryTone('neutral')
    setRetryMessage(lang === 'vi' ? 'Đang kiểm tra nước đi thay thế…' : 'Checking candidate move…')
    try {
      const checkPos = new Chess(fenBefore)
      const applied = checkPos.move(move)
      if (!applied) return
      if (checkPos.isCheckmate()) {
        setRetryAttempts((count) => count + 1)
        rememberReviewRetry(game.id, ply, true, assisted)
        setRetryTone('ok')
        setRetryMessage(lang === 'vi' ? 'Chiếu hết! Chấp nhận nước tương đương.' : 'Checkmate! Equivalent best accepted.')
        setRetrying(false)
        setShowLine(true)
        return
      }
      const worker = (engine.current ??= createEngine())
      const evalDepth = Math.min(10, Math.max(6, record.before.depth ?? depth))
      const after = await worker.search({ fen: checkPos.fen(), depth: evalDepth })
      if (request !== generation.current) return
      const candLoss = computeMoveLossCp(record.before.score, after.score)
      if (candLoss === null) {
        setRetryTone('neutral')
        setRetryMessage(lang === 'vi' ? 'Chưa đánh giá được nước đi — không chấm sai.' : 'Could not evaluate the move — not marked wrong.')
        return
      }
      setRetryAttempts((count) => count + 1)
      if (candLoss !== null && candLoss <= 35) {
        rememberReviewRetry(game.id, ply, true, assisted)
        setRetryTone('ok')
        setRetryMessage(
          lang === 'vi'
            ? `Chấp nhận nước tương đương (−${candLoss} cp${assisted ? ', có gợi ý' : ''}).`
            : `Near-best move accepted (−${candLoss} cp${assisted ? ', with hint' : ''}).`,
        )
        setRetrying(false)
        setShowLine(true)
      } else {
        rememberReviewRetry(game.id, ply, false, assisted)
        setRetryTone('alert')
        setRetryMessage(
          lang === 'vi'
            ? `Chưa tối ưu (~−${candLoss} cp). Hãy thử lại hoặc bấm Gợi ý.`
            : `Not best (~−${candLoss} cp). Try again or use Hint.`,
        )
      }
    } catch (err) {
      if (err instanceof DOMException && err.name === 'AbortError') return
      if (request === generation.current) {
        // Never mark a move wrong when engine fails or times out
        setRetryTone('neutral')
        setRetryMessage(
          lang === 'vi'
            ? 'Chưa đánh giá được nước đi do engine lỗi hoặc quá giờ — không chấm sai.'
            : 'Could not evaluate move (engine error/timeout) — not marked wrong.',
        )
      }
    } finally {
      if (request === generation.current) setRetryBusy(false)
    }
  }

  function applySandboxFen() {
    const checked = validateFenWithReason(sandboxFenInput, lang)
    if (!checked.ok || !checked.fen) {
      setSandboxFenError(checked.error ?? t(lang, 'invalidFen'))
      return
    }
    threatGeneration.current += 1
    setSandboxBaseFen(checked.fen)
    setSandboxMoves([])
    setSandboxFenInput(checked.fen)
    setSandboxResult(null)
    setSandboxFenError('')
    setError('')
    setThreatArrow(null)
  }

  async function copySandboxFen() {
    try {
      await navigator.clipboard.writeText(sandboxPos.fen())
      setSandboxFenCopied(true)
      window.setTimeout(() => setSandboxFenCopied(false), 1500)
    } catch {
      // Ignore clipboard restrictions.
    }
  }

  async function showThreats() {
    if (threatArrow) {
      threatGeneration.current += 1
      setThreatArrow(null)
      return
    }
    const cur = mode === 'sandbox' ? sandboxPos : position
    if (cur.isCheck()) return
    const reqId = ++threatGeneration.current
    const parts = cur.fen().split(' ')
    parts[1] = parts[1] === 'w' ? 'b' : 'w'
    parts[3] = '-'
    const flippedFen = parts.join(' ')
    try {
      const worker = (engine.current ??= createEngine())
      const res = await worker.search({ fen: flippedFen, depth: 8 })
      if (reqId !== threatGeneration.current) return
      const mv = res.bestMove ? fromUci(res.bestMove) : null
      if (mv) setThreatArrow({ from: mv.from, to: mv.to, color: '#f85149' })
    } catch {
      // Ignore illegal null-move FEN or cancel.
    }
  }

  const retryHintInfo = useMemo(() => {
    if (!retrying || retryHintLevel === 0 || !record?.before.bestMove) return null
    return buildGuidedRetryHint({
      fenBefore: position.fen(),
      bestUci: record.before.bestMove,
      pv: record.before.pv,
      beforeScore: record.before.score,
      level: retryHintLevel,
      lang,
    })
  }, [lang, position, record?.before.bestMove, record?.before.pv, record?.before.score, retryHintLevel, retrying])

  const bestMoveInput = activeResult?.bestMove ? fromUci(activeResult.bestMove) : null
  const arrows: BoardArrow[] = [
    ...(bestMoveInput && (mode === 'sandbox' || (showLine && !retrying) || retryHintInfo?.showArrow)
      ? [{ from: bestMoveInput.from, to: bestMoveInput.to, color: '#3fb97c' }]
      : []),
    ...(threatArrow ? [threatArrow] : []),
  ]
  const retryHighlightedSquares: Square[] =
    retryHintInfo?.highlightFrom ? [retryHintInfo.highlightFrom as Square] : []

  const currentCls: MoveClass | null = mode === 'review' ? currentEval.cls : null

  const squareBadges: Partial<Record<Square, SquareBadge>> = useMemo(() => {
    if (mode !== 'review' || !played || !currentCls) return {}
    const meta = moveClassMeta[currentCls]
    return {
      [played.to]: {
        symbol: meta.symbol,
        color: meta.color,
        title: lang === 'vi' ? meta.labelVi : meta.labelEn,
      },
    }
  }, [currentCls, lang, mode, played])

  const coachExplanation = useMemo(() => {
    if (mode !== 'review' || !currentCls || !played) return ''
    return explainReviewedMove({
      fenBefore: position.fen(),
      playedUci: toUci(played),
      bestUci: record?.before.bestMove,
      lossCp: loss,
      cls: currentCls,
      lang,
    })
  }, [currentCls, lang, loss, mode, played, position, record?.before.bestMove])

  const classLabel = (cls: MoveClass) =>
    lang === 'vi' ? moveClassMeta[cls].labelVi : moveClassMeta[cls].labelEn

  const scoreLabel = activeResult ? formatEngineScore(activeResult.score, activeTurn) : '—'
  const whiteAdv = currentWhiteCp === null || currentWhiteCp >= 0
  const pvLines: EngineLine[] = activeResult?.lines?.length
    ? activeResult.lines
    : activeResult?.pv?.length
    ? [{ multipv: 1, score: activeResult.score, depth: activeResult.depth, pv: activeResult.pv }]
    : []
  const sandboxStatusLabel = sandboxPos.isCheckmate()
    ? lang === 'vi'
      ? 'Chiếu hết.'
      : 'Checkmate.'
    : sandboxPos.isStalemate()
      ? lang === 'vi'
        ? 'Hòa cờ (hết nước đi).'
        : 'Draw (stalemate).'
      : sandboxPos.isInsufficientMaterial()
        ? lang === 'vi'
          ? 'Hòa cờ (không đủ lực lượng).'
          : 'Draw (insufficient material).'
        : sandboxPos.isThreefoldRepetition()
          ? lang === 'vi'
            ? 'Hòa cờ (lặp lại thế cờ 3 lần).'
            : 'Draw (threefold repetition).'
          : sandboxPos.isDraw()
            ? lang === 'vi'
              ? 'Hòa cờ.'
              : 'Draw.'
            : ''

  if (retrying && mode === 'review' && record?.before.bestMove) {
    return (
      <div className="page-container">
        <h1 className="page-title">{lang === 'vi' ? 'Thử lại thế cờ' : 'Retry position'}</h1>
        <p>{lang === 'vi' ? 'Mục tiêu: Tìm nước tốt nhất' : 'Goal: Find the best move'} · {position.turn() === 'w' ? t(lang, 'white') : t(lang, 'black')} · {lang === 'vi' ? `Số lần thử: ${retryAttempts}` : `Attempts: ${retryAttempts}`}</p>
        <div className="review-layout">
          <div className="board-column">
            <Board position={position} orientation={orientation} arrows={retryHintInfo?.showArrow && bestMoveInput ? [{ from: bestMoveInput.from, to: bestMoveInput.to, color: '#3fb97c' }] : []} highlightedSquares={retryHighlightedSquares} squareBadges={{}} autoQueen={settings.autoQueen} showCoordinates={settings.showCoordinates} language={lang} interactive={!retryBusy} onMove={tryMove} />
          </div>
          <section className="panel" aria-label={lang === 'vi' ? 'Thử lại' : 'Retry'}>
            <div className="panel-body">
              <div className="header-actions">
                {retryHintLevel < 3 && <button type="button" className="btn btn-secondary btn-sm" disabled={retryBusy} onClick={() => setRetryHintLevel((lvl) => Math.min(3, lvl + 1) as 1 | 2 | 3)}>{lang === 'vi' ? `Gợi ý (${retryHintLevel}/3)` : `Hint (${retryHintLevel}/3)`}</button>}
                <button type="button" className="btn btn-ghost btn-sm" disabled={retryBusy} onClick={() => { rememberReviewRetry(game.id, ply, false, true); setRetrying(false); setRetryHintLevel(0); setShowLine(true); setRetryMessage(lang === 'vi' ? 'Đã hiện đáp án (tính là có hỗ trợ).' : 'Answer revealed (marked assisted).') }}>{t(lang, 'showEngineLine')}</button>
                <button type="button" className="btn btn-ghost btn-sm" onClick={() => { cancelWork(); setRetryBusy(false); setRetrying(false); setRetryHintLevel(0); setShowLine(true); setRetryMessage('') }}>{lang === 'vi' ? 'Thoát thử lại' : 'Exit retry'}</button>
              </div>
              {retryHintInfo && <p className="subtle-text" role="status">{retryHintInfo.text}</p>}
              {retryMessage && <p className={retryTone === 'alert' ? 'status-alert' : 'status-ok'} role="status">{retryMessage}</p>}
            </div>
          </section>
        </div>
      </div>
    )
  }

  return (
    <div className="page-container">
      <div className="page-header">
        <div className="page-title-group">
          <h1 className="page-title">{t(lang, 'reviewTitle')}</h1>
          <div className="header-actions">
            <div className="tab-bar" role="tablist">
              <button
                type="button"
                role="tab"
                className="tab-btn"
                aria-selected={mode === 'review'}
                onClick={() => {
                  threatGeneration.current += 1
                  setThreatArrow(null)
                  setMode('review')
                }}
              >
                {t(lang, 'gameReviewMode')}
              </button>
              <button
                type="button"
                role="tab"
                className="tab-btn"
                aria-selected={mode === 'sandbox'}
                onClick={() => {
                  threatGeneration.current += 1
                  setThreatArrow(null)
                  setMode('sandbox')
                }}
              >
                {t(lang, 'freeAnalysis')}
              </button>
            </div>
            {mode === 'review' && (
              reviewOpening ? (
                <span className="opening-pill">
                  <strong>{reviewOpening.eco}</strong> {reviewOpening.name}
                </span>
              ) : !ecoReady && !game.startingFen && notation.length > 0 ? (
                <span className="opening-pill subtle-text">
                  {lang === 'vi' ? 'Đang xác định khai cuộc…' : 'Identifying opening…'}
                </span>
              ) : null
            )}
          </div>
        </div>
        <div className="header-actions">
          {mode === 'review' && game.moves.length > 0 && fullProgress === null && (
            <button
              type="button"
              className="btn btn-primary btn-sm"
              disabled={busyPly !== null}
              onClick={() => void analyzeFullGame()}
            >
              <IconSparkles size={15} />
              {`${t(lang, 'analyzeFullGame')} (D${Math.min(10, Math.max(6, depth))} · PV1)`}
            </button>
          )}
          {fullProgress !== null && (
            <button type="button" className="btn btn-danger btn-sm" onClick={cancelWork}>
              <IconX size={15} />
              {t(lang, 'stopAnalysis')} ({fullProgress.current}/{fullProgress.total})
            </button>
          )}
          <button type="button" className="btn btn-secondary btn-sm" onClick={onBack}>
            {t(lang, 'backToPlay')}
          </button>
        </div>
      </div>

      <div className="review-layout">
        <div className="eval-bar" aria-label={`${t(lang, 'evalWhite')}: ${scoreLabel}`}>
          <div className="eval-bar-white" style={{ height: `${barPct}%` }} />
          <span className={`eval-bar-score ${whiteAdv ? 'eval-bar-score--bottom' : 'eval-bar-score--top'}`}>
            {scoreLabel}
          </span>
        </div>

        <div className="board-column">
          <Board
            position={mode === 'sandbox' ? sandboxPos : position}
            orientation={orientation}
            arrows={arrows}
            highlightedSquares={retryHighlightedSquares}
            squareBadges={squareBadges}
            autoQueen={settings.autoQueen}
            showCoordinates={settings.showCoordinates}
            language={lang}
            interactive={mode === 'sandbox' ? !sandboxPos.isGameOver() : retrying && !retryBusy}
            onMove={(move) => {
              if (mode === 'sandbox') {
                threatGeneration.current += 1
                setThreatArrow(null)
                setSandboxMoves((prev) => [...prev, move])
                setSandboxResult(null)
              } else {
                tryMove(move)
              }
            }}
          />
          {mode === 'review' && graphPoints.length > 1 && (
            <div className="eval-graph-wrap">
              <svg className="eval-graph-svg" viewBox="0 0 600 100" preserveAspectRatio="none">
                <line x1="0" y1="50" x2="600" y2="50" stroke="var(--border-strong)" strokeWidth="1" strokeDasharray="3 3" />
                <polyline
                  fill="none"
                  stroke="var(--accent)"
                  strokeWidth="2"
                  points={graphPoints
                    .map((pt) => {
                      const x = (pt.ply / Math.max(1, game.moves.length - 1)) * 600
                      const clamped = Math.max(-1000, Math.min(1000, pt.cp))
                      return `${x},${50 - (clamped / 1000) * 44}`
                    })
                    .join(' ')}
                />
                {graphPoints.map((pt) => {
                  const x = (pt.ply / Math.max(1, game.moves.length - 1)) * 600
                  const clamped = Math.max(-1000, Math.min(1000, pt.cp))
                  const y = 50 - (clamped / 1000) * 44
                  const rec = allRecords[pt.ply]
                  const ev = rec
                    ? evaluateReviewedMove({
                        fenBefore: buildPosition(game, pt.ply).fen(),
                        playedUci: game.moves[pt.ply] ? toUci(game.moves[pt.ply]) : undefined,
                        before: rec.before,
                        after: rec.after,
                        isBook: Boolean(reviewOpening && pt.ply < reviewOpening.moves.length),
                      })
                    : null
                  const fill = ev?.cls ? moveClassMeta[ev.cls].color : 'var(--accent)'
                  return (
                    <circle
                      key={pt.ply}
                      cx={x}
                      cy={y}
                      r={pt.ply === ply ? 5.5 : 3.2}
                      fill={fill}
                      stroke="var(--bg-canvas)"
                      strokeWidth="1.2"
                      style={{ cursor: 'pointer' }}
                      onClick={() => navigate(pt.ply)}
                    />
                  )
                })}
              </svg>
              <span className="subtle-text">{t(lang, 'evalGraphHint')}</span>
            </div>
          )}
        </div>

        <section className="panel" aria-label="Engine analysis">
          <div className="toolbar-row">
            {mode === 'review' ? (
              <>
                <button
                  type="button"
                  className="btn btn-secondary btn-sm"
                  disabled={ply === 0}
                  aria-label={t(lang, 'prevMove')}
                  title={t(lang, 'prevMove')}
                  onClick={() => navigate(ply - 1)}
                >
                  <IconChevronLeft size={15} />
                </button>
                <button
                  type="button"
                  className="btn btn-secondary btn-sm"
                  disabled={ply === game.moves.length}
                  aria-label={t(lang, 'nextMove')}
                  title={t(lang, 'nextMove')}
                  onClick={() => navigate(ply + 1)}
                >
                  <IconChevronRight size={15} />
                </button>
              </>
            ) : (
              <>
                <button
                  type="button"
                  className="btn btn-secondary btn-sm"
                  disabled={!sandboxMoves.length}
                  aria-label={t(lang, 'undoMove')}
                  title={t(lang, 'undoMove')}
                  onClick={() => {
                    threatGeneration.current += 1
                    setThreatArrow(null)
                    setSandboxMoves((prev) => prev.slice(0, -1))
                    setSandboxResult(null)
                  }}
                >
                  <IconUndo size={14} />
                </button>
                <button
                  type="button"
                  className="btn btn-secondary btn-sm"
                  aria-label={t(lang, 'resetPosition')}
                  title={t(lang, 'resetPosition')}
                  onClick={() => {
                    threatGeneration.current += 1
                    setThreatArrow(null)
                    setSandboxMoves([])
                    setSandboxResult(null)
                  }}
                >
                  <IconRefresh size={14} />
                </button>
              </>
            )}
            <button
              type="button"
              className="btn btn-secondary btn-sm"
              aria-label={t(lang, 'flipBoard')}
              title={t(lang, 'flipBoard')}
              onClick={() => setOrientation((o) => (o === 'w' ? 'b' : 'w'))}
            >
              <IconFlip size={14} />
            </button>
            <button
              type="button"
              className="btn btn-secondary btn-sm"
              aria-pressed={Boolean(threatArrow)}
              onClick={() => void showThreats()}
            >
              {threatArrow ? t(lang, 'hidingThreats') : t(lang, 'showThreats')}
            </button>
            {mode === 'sandbox' && (
              <button
                type="button"
                className="btn btn-secondary btn-sm"
                aria-pressed={liveAnalysis}
                onClick={() => setLiveAnalysis((on) => !on)}
              >
                {lang === 'vi' ? 'Trực tiếp' : 'Live'}
              </button>
            )}
            <select
              className="select"
              style={{ width: 'auto', minHeight: '2rem', paddingBlock: '0.2rem', fontSize: '0.75rem' }}
              value={multiPv}
              onChange={(e) => setMultiPv(Number(e.target.value))}
              aria-label={t(lang, 'multiPvLabel')}
            >
              <option value={1}>PV 1</option>
              <option value={2}>PV 2</option>
              <option value={3}>PV 3</option>
            </select>
            <select
              className="select"
              style={{ width: 'auto', minHeight: '2rem', paddingBlock: '0.2rem', fontSize: '0.75rem' }}
              value={depth}
              onChange={(e) => setDepth(Number(e.target.value))}
              aria-label={t(lang, 'depthLabel')}
            >
              {[8, 10, 12, 14].map((d) => (
                <option key={d} value={d}>D{d}</option>
              ))}
            </select>
            <button
              type="button"
              className="btn btn-primary btn-sm"
              style={{ marginInlineStart: 'auto' }}
              disabled={mode === 'review' ? busyPly !== null || fullProgress !== null : sandboxBusy}
              onClick={() => void (mode === 'review' ? analyzeSingle() : analyzeSandbox())}
            >
              {(mode === 'review' ? busyPly !== null : sandboxBusy) ? t(lang, 'analyzing') : t(lang, 'analyzePosition')}
            </button>
          </div>

          <div className="panel-body">
            <p className="subtle-text" style={{ fontSize: '0.72rem', margin: 0 }}>
              {t(lang, 'engineScopeHint')}
            </p>
            {error && (
              <div className="status-alert" role="alert" style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: '0.5rem', flexWrap: 'wrap' }}>
                <span>{error}</span>
                <button
                  type="button"
                  className="btn btn-secondary btn-sm"
                  disabled={mode === 'review' ? busyPly !== null || fullProgress !== null : sandboxBusy}
                  onClick={() => void (mode === 'review' ? analyzeSingle() : analyzeSandbox())}
                >
                  {lang === 'vi' ? 'Thử lại' : 'Retry'}
                </button>
              </div>
            )}

            {mode === 'sandbox' && (
              <>
                <label className="field">
                  {t(lang, 'inputFenLabel')}
                  <div style={{ display: 'flex', gap: '0.4rem' }}>
                    <input
                      className="input mono"
                      style={{ fontSize: '0.75rem' }}
                      value={sandboxFenInput}
                      onChange={(e) => {
                        setSandboxFenInput(e.target.value)
                        if (sandboxFenError) setSandboxFenError('')
                      }}
                      placeholder="FEN…"
                    />
                    <button type="button" className="btn btn-secondary btn-sm" onClick={applySandboxFen}>
                      {t(lang, 'loadFen')}
                    </button>
                    <button
                      type="button"
                      className="btn btn-secondary btn-sm"
                      disabled={!sandboxMoves.length}
                      onClick={() => {
                        const id = Math.random().toString(36).slice(2, 8)
                        const label = sandboxPos.history().slice(0, 4).join(' ') || `Var ${branches.length + 1}`
                        setBranches((prev) => [...prev, { id, name: label, moves: [...sandboxMoves] }])
                      }}
                    >
                      {t(lang, 'saveBranch')}
                    </button>
                  </div>
                </label>
                {sandboxFenError && (
                  <p className="status-alert" role="alert" style={{ margin: 0 }}>
                    {sandboxFenError}
                  </p>
                )}
                <div className="field">
                  <span>{t(lang, 'currentFenLabel')}</span>
                  <div style={{ display: 'flex', gap: '0.4rem', alignItems: 'center' }}>
                    <code
                      className="subtle-text mono"
                      data-testid="sandbox-current-fen"
                      style={{ wordBreak: 'break-all', fontSize: '0.72rem', flex: 1 }}
                    >
                      {sandboxPos.fen()}
                    </code>
                    <button
                      type="button"
                      className="btn btn-ghost btn-sm"
                      onClick={() => void copySandboxFen()}
                      aria-label={t(lang, 'copyCurrentFen')}
                      title={t(lang, 'copyCurrentFen')}
                    >
                      {sandboxFenCopied ? <IconCheck size={14} /> : <IconCopy size={14} />}
                      {sandboxFenCopied ? t(lang, 'copied') : t(lang, 'copyCurrentFen')}
                    </button>
                  </div>
                </div>
                {sandboxStatusLabel && (
                  <p className="status-ok" role="status" style={{ margin: 0 }}>
                    {sandboxStatusLabel}
                  </p>
                )}
                {branches.length > 0 && (
                  <div className="field">
                    <span>{t(lang, 'branchesLabel')}</span>
                    <div className="chip-row">
                      {branches.map((br) => (
                        <button
                          key={br.id}
                          type="button"
                          className="chip mono"
                          onClick={() => {
                            threatGeneration.current += 1
                            setThreatArrow(null)
                            setSandboxMoves(br.moves)
                            setSandboxResult(null)
                          }}
                        >
                          {br.name}
                        </button>
                      ))}
                    </div>
                  </div>
                )}
              </>
            )}

            {pvLines.length > 0 && (
              <div className="multipv-list">
                {pvLines.map((line) => {
                  const baseFen = mode === 'sandbox' ? sandboxPos.fen() : position.fen()
                  const sanLine = formatUciPvToSan(baseFen, line.pv ?? [], 8)
                  const firstUci = line.pv?.[0]
                  const firstMove = mode === 'sandbox' && firstUci ? fromUci(firstUci) : null
                  return (
                    <button
                      type="button"
                      className="multipv-row"
                      key={line.multipv}
                      title={(line.pv ?? []).join(' ')}
                      style={{
                        width: '100%',
                        textAlign: 'left',
                        cursor: firstMove ? 'pointer' : 'default',
                        border: 'none',
                        background: 'transparent',
                      }}
                      disabled={!firstMove}
                      onClick={() => {
                        if (firstMove) {
                          threatGeneration.current += 1
                          setThreatArrow(null)
                          setSandboxMoves((prev) => [...prev, firstMove])
                          setSandboxResult(null)
                        }
                      }}
                    >
                      <strong style={{ color: 'var(--accent)' }}>
                        {formatEngineScore(line.score, activeTurn)}
                      </strong>
                      <span>{sanLine}</span>
                    </button>
                  )
                })}
                {activeResult && (
                  <div className="subtle-text mono" style={{ fontSize: '0.68rem', paddingTop: '0.2rem' }}>
                    {t(lang, 'viewingResultLabel')}: Stockfish.js 19.0.2 · D{activeResult.depth ?? depth} · PV{pvLines.length}
                    {((activeResult.depth ?? depth) !== depth || pvLines.length !== multiPv) && (
                      <span>
                        {' '}
                        ({lang === 'vi' ? 'đang chọn' : 'selected'}: D{depth} · PV{multiPv})
                      </span>
                    )}
                  </div>
                )}
              </div>
            )}

            {mode === 'review' && summary.total > 0 && (
              <>
                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: '0.5rem', flexWrap: 'wrap' }}>
                  <div className="subtle-text" style={{ fontSize: '0.75rem' }}>
                    {lang === 'vi'
                      ? `Đã phân tích ${summary.total}/${game.moves.length} nước đi`
                      : `Analyzed ${summary.total}/${game.moves.length} moves`}
                  </div>
                  <button
                    type="button"
                    className="btn btn-ghost btn-sm"
                    onClick={() => {
                      const pgn = exportAnnotatedReviewPgn(
                        game,
                        allRecords,
                        reviewOpening ? `${reviewOpening.eco} ${reviewOpening.name}` : undefined,
                      )
                      void navigator.clipboard?.writeText(pgn).then(() => {
                        setPgnCopied(true)
                        window.setTimeout(() => setPgnCopied(false), 1800)
                      })
                    }}
                  >
                    {pgnCopied
                      ? t(lang, 'copied')
                      : lang === 'vi'
                        ? 'Xuất PGN phân tích'
                        : 'Export annotated PGN'}
                  </button>
                </div>
                <div className="accuracy-pair">
                  <div
                    className="accuracy-box"
                    title={
                      summary.whiteElo !== null
                        ? `${REVIEW_METHOD_VERSION} · ${summary.wNonBookCount} non-book moves`
                        : lang === 'vi'
                          ? `Cần tối thiểu ${MIN_PERFORMANCE_SAMPLE} nước ngoài lý thuyết để ước lượng rating (hiện có ${summary.wNonBookCount})`
                          : `Requires at least ${MIN_PERFORMANCE_SAMPLE} non-book moves for rating estimate (${summary.wNonBookCount} analyzed)`
                    }
                  >
                    <div>
                      <div className="subtle-text">{t(lang, 'white')}</div>
                      {summary.whiteElo !== null ? (
                        <div className="subtle-text mono">~{summary.whiteElo}</div>
                      ) : (
                        <div className="subtle-text" style={{ fontSize: '0.7rem' }}>
                          {lang === 'vi' ? 'Chưa đủ mẫu' : 'Low sample'}
                        </div>
                      )}
                    </div>
                    <strong>{summary.whiteAcc !== null ? `${summary.whiteAcc}%` : '—'}</strong>
                  </div>
                  <div
                    className="accuracy-box"
                    title={
                      summary.blackElo !== null
                        ? `${REVIEW_METHOD_VERSION} · ${summary.bNonBookCount} non-book moves`
                        : lang === 'vi'
                          ? `Cần tối thiểu ${MIN_PERFORMANCE_SAMPLE} nước ngoài lý thuyết để ước lượng rating (hiện có ${summary.bNonBookCount})`
                          : `Requires at least ${MIN_PERFORMANCE_SAMPLE} non-book moves for rating estimate (${summary.bNonBookCount} analyzed)`
                    }
                  >
                    <div>
                      <div className="subtle-text">{t(lang, 'black')}</div>
                      {summary.blackElo !== null ? (
                        <div className="subtle-text mono">~{summary.blackElo}</div>
                      ) : (
                        <div className="subtle-text" style={{ fontSize: '0.7rem' }}>
                          {lang === 'vi' ? 'Chưa đủ mẫu' : 'Low sample'}
                        </div>
                      )}
                    </div>
                    <strong>{summary.blackAcc !== null ? `${summary.blackAcc}%` : '—'}</strong>
                  </div>
                </div>
                <div className="phase-grid">
                  {([
                    ['opening', t(lang, 'phaseOpening')],
                    ['middlegame', t(lang, 'phaseMiddle')],
                    ['endgame', t(lang, 'phaseEndgame')],
                  ] as Array<[GamePhase, string]>).map(([phase, label]) => {
                    const score = summary.phases[phase]
                    const count = summary.phases.counts[phase]
                    const activePhase = phaseFilter === phase
                    return (
                      <button
                        key={phase}
                        type="button"
                        className="phase-box"
                        disabled={count === 0}
                        aria-pressed={activePhase}
                        style={{
                          cursor: count > 0 ? 'pointer' : 'default',
                          borderColor: activePhase ? 'var(--accent)' : undefined,
                          background: activePhase ? 'var(--accent-soft)' : undefined,
                        }}
                        title={
                          lang === 'vi'
                            ? `${label}: ${count} nước đã phân tích (tàn cuộc: lực lượng ≤ 24 hoặc không Hậu ≤ 26)`
                            : `${label}: ${count} analyzed moves (endgame: material ≤ 24 or no queens ≤ 26)`
                        }
                        onClick={() => {
                          if (activePhase) {
                            setPhaseFilter(null)
                          } else {
                            setPhaseFilter(phase)
                            const firstPly = summary.phasePlies[phase][0]
                            if (firstPly !== undefined) navigate(firstPly)
                          }
                        }}
                      >
                        <span>{label}</span>
                        <strong>{score !== null ? `${score}%` : '—'}</strong>
                      </button>
                    )
                  })}
                </div>
                <div className="cls-pills">
                  {(['book', 'best', 'good', 'inaccuracy', 'mistake', 'blunder'] as const).map((cls) =>
                    (summary.counts[cls] ?? 0) > 0 ? (
                      <span key={cls} className="cls-pill">
                        <span className="cls-dot" style={{ background: moveClassMeta[cls].color }} />
                        {classLabel(cls)}: <strong className="mono">{summary.counts[cls]}</strong>
                      </span>
                    ) : null,
                  )}
                </div>
                {summary.keyMoments.length > 0 && (
                  <div className="field">
                    <span>{t(lang, 'keyMoments')}</span>
                    <div className="chip-row">
                      {summary.keyMoments.slice(0, 8).map((km) => {
                        const attr = getMoveAttribution(startMeta, km.ply)
                        return (
                          <button
                            key={km.ply}
                            type="button"
                            className="chip mono"
                            onClick={() => navigate(km.ply)}
                          >
                            {attr.moveNumber}.{attr.color === 'b' ? '..' : ''}{km.san} {moveClassMeta[km.cls].symbol}
                          </button>
                        )
                      })}
                    </div>
                  </div>
                )}
              </>
            )}

            {mode === 'review' && coachExplanation && (
              <div className="coach-card">
                <strong style={{ color: currentCls ? moveClassMeta[currentCls].color : 'var(--accent)' }}>
                  {currentCls ? `${moveClassMeta[currentCls].symbol} ${classLabel(currentCls)}` : ''}
                </strong>
                {' — '}
                {coachExplanation}
              </div>
            )}

            {mode === 'review' && record && (
              <>
                <dl className="kv-list">
                  <div className="kv-row">
                    <dt>{t(lang, 'playedMove')}</dt>
                    <dd className="mono">{notation[ply] ?? (played ? toUci(played) : '—')}</dd>
                  </div>
                  {loss !== null && currentCls && (
                    <div className="kv-row">
                      <dt>{t(lang, 'estimatedLoss')}</dt>
                      <dd style={{ color: moveClassMeta[currentCls].color }}>
                        {classLabel(currentCls)} ({loss} {t(lang, 'centipawns')})
                      </dd>
                    </div>
                  )}
                </dl>
                {record.before.bestMove && (
                  <div className="header-actions" style={{ flexWrap: 'wrap' }}>
                    {!retrying ? (
                      <button
                        type="button"
                        className="btn btn-secondary btn-sm"
                        onClick={() => {
                          setShowLine(false)
                          setRetrying(true)
                          setRetryHintLevel(0)
                          setRetryAttempts(0)
                          setRetryTone('neutral')
                          setRetryMessage(t(lang, 'retryPrompt'))
                        }}
                      >
                        {t(lang, 'tryPosition')}
                      </button>
                    ) : (
                      <>
                        {retryHintLevel < 3 && (
                          <button
                            type="button"
                            className="btn btn-secondary btn-sm"
                            onClick={() => setRetryHintLevel((lvl) => Math.min(3, lvl + 1) as 1 | 2 | 3)}
                          >
                            {lang === 'vi' ? `Gợi ý (${retryHintLevel}/3)` : `Hint (${retryHintLevel}/3)`}
                          </button>
                        )}
                        <button
                          type="button"
                          className="btn btn-ghost btn-sm"
                          onClick={() => {
                            rememberReviewRetry(game.id, ply, false, true)
                            setRetrying(false)
                            setRetryHintLevel(0)
                            setShowLine(true)
                            setRetryMessage(lang === 'vi' ? 'Đã hiện đáp án (tính là có hỗ trợ).' : 'Answer revealed (marked assisted).')
                            setRetryTone('neutral')
                          }}
                        >
                          {t(lang, 'showEngineLine')}
                        </button>
                        <button
                          type="button"
                          className="btn btn-ghost btn-sm"
                          onClick={() => {
                            setRetrying(false)
                            setRetryHintLevel(0)
                            setShowLine(true)
                            setRetryMessage('')
                          }}
                        >
                          {lang === 'vi' ? 'Thoát thử lại' : 'Exit retry'}
                        </button>
                      </>
                    )}
                    {record.before.bestMove && loss !== null && loss >= 100 && !currentEval.isCheckmate && (
                      <button
                        type="button"
                        className="btn btn-secondary btn-sm"
                        onClick={() => {
                          const mv = fromUci(record.before.bestMove!)
                          if (!mv) return
                          const pid = `pers-${game.id}-${ply}`
                          void pinPersonalPuzzle({
                            id: pid,
                            title:
                              lang === 'vi'
                                ? `Sai lầm ván đấu #${getMoveAttribution(startMeta, ply).moveNumber}`
                                : `Game mistake #${getMoveAttribution(startMeta, ply).moveNumber}`,
                            theme: 'Personal mistake',
                            themes: ['Personal mistake'],
                            source: 'personal',
                            fen: position.fen(),
                            line: [mv],
                            rating: 1200,
                            goal: 'move',
                            provisional: true,
                            provenance: { sourceGameId: game.id, sourcePly: ply, license: 'private' },
                          }).then(() => {
                            upsertMistake({
                              fen: position.fen(),
                              bestMove: record.before.bestMove!,
                              playedMove: played ? toUci(played) : undefined,
                              lossCp: loss,
                              source: 'review',
                              sourceGameId: game.id,
                              sourceGameLabel: gameDisplayLabel,
                              sourcePly: ply,
                              puzzleId: pid,
                              label: `${notation[ply] ?? ''} (${currentCls ?? 'mistake'})`,
                            })
                            setSrsVersion((v) => v + 1)
                            setSavedPersonalMsg(lang === 'vi' ? 'Đã lưu vào SRS (Ván của tôi).' : 'Saved to SRS (My Games).')
                          })
                        }}
                      >
                        {srsAddedKeys.has(`${position.fen()}|${record.before.bestMove}`)
                          ? lang === 'vi' ? 'Đã có trong SRS' : 'In SRS'
                          : lang === 'vi' ? 'Thêm vào SRS' : 'Add to SRS'}
                      </button>
                    )}
                  </div>
                )}
                {retryHintInfo && (
                  <p className="subtle-text" role="status" style={{ fontSize: '0.78rem', margin: 0 }}>
                    {retryHintInfo.text}
                  </p>
                )}
                {savedPersonalMsg && <p className="status-ok" role="status">{savedPersonalMsg}</p>}
                {retryMessage && (
                  <p className={retryTone === 'alert' ? 'status-alert' : 'status-ok'} role="status">
                    {retryMessage}
                  </p>
                )}
                {record.before.bestMove && (
                  <Coach
                    key={ply}
                    language={lang}
                    user={user}
                    onOpenAuth={onOpenAuth}
                    fen={position.fen()}
                    bestMove={record.before.bestMove}
                    playedMove={played && toUci(played)}
                    beforeScore={beforeScore}
                    afterScore={afterScore}
                  />
                )}
              </>
            )}

            <div className="header-actions" style={{ flexWrap: 'wrap' }}>
              <button
                type="button"
                className="btn btn-secondary btn-sm"
                onClick={() =>
                  onPlayFromFen(mode === 'sandbox' ? sandboxPos.fen() : position.fen(), {
                    isPractice: true,
                    practiceGoal: 'best',
                    sourceGameId: mode === 'review' ? game.id : undefined,
                    sourcePly: mode === 'review' ? ply : undefined,
                    orientation: mode === 'sandbox' ? sandboxPos.turn() : position.turn(),
                  })
                }
              >
                <IconPlay size={14} />
                {lang === 'vi' ? 'Luyện từ thế này' : 'Practice from here'}
              </button>
              <button
                type="button"
                className="btn btn-ghost btn-sm"
                onClick={() => {
                  const curFen = mode === 'sandbox' ? sandboxPos.fen() : position.fen()
                  const attr = getMoveAttribution(startMeta, ply)
                  saveNote({
                    id: `bm-${Date.now().toString(36)}`,
                    title:
                      mode === 'review' && notation[ply]
                        ? `${gameDisplayLabel} · ${attr.moveNumber}.${attr.color === 'b' ? '..' : ''}${notation[ply]}`
                        : lang === 'vi'
                          ? 'Thế cờ đã lưu'
                          : 'Saved position',
                    body: lang === 'vi' ? `Bookmark từ màn Phân tích (${gameDisplayLabel}).` : `Bookmarked from Review (${gameDisplayLabel}).`,
                    fen: curFen,
                    tags: ['bookmark'],
                    favorite: false,
                    updatedAt: Date.now(),
                  })
                  setSavedPersonalMsg(lang === 'vi' ? 'Đã lưu bookmark thế cờ vào Sổ tay.' : 'Position bookmarked to Notebook.')
                }}
              >
                {lang === 'vi' ? 'Bookmark thế cờ' : 'Bookmark FEN'}
              </button>
              <button
                type="button"
                className="btn btn-ghost btn-sm"
                onClick={() => onPlayFromFen(mode === 'sandbox' ? sandboxPos.fen() : position.fen())}
              >
                {t(lang, 'playFromHere')}
              </button>
            </div>
          </div>

          {mode === 'review' && game.moves.length > 0 && (
            <div style={{ borderTop: '1px solid var(--border)' }}>
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: '0.4rem', flexWrap: 'wrap', padding: '0.5rem 0.75rem' }}>
                <div className="tab-bar" role="tablist" aria-label={lang === 'vi' ? 'Chế độ xem nước đi' : 'Move review view'}>
                  <button type="button" role="tab" className="tab-btn" aria-selected={momentTab === 'highlights'} onClick={() => setMomentTab('highlights')}>
                    {lang === 'vi' ? `Điểm nhấn (${criticalHighlights.length})` : `Highlights (${criticalHighlights.length})`}
                  </button>
                  <button type="button" role="tab" className="tab-btn" aria-selected={momentTab === 'key'} onClick={() => setMomentTab('key')}>
                    {lang === 'vi' ? `Quan trọng (${criticalMomentsAll.length})` : `Key (${criticalMomentsAll.length})`}
                  </button>
                  <button type="button" role="tab" className="tab-btn" aria-selected={momentTab === 'all'} onClick={() => setMomentTab('all')}>
                    {lang === 'vi' ? 'Tất cả' : 'All'}
                  </button>
                </div>
                {momentTab !== 'all' && (
                  <div className="chip-row" role="group" aria-label={lang === 'vi' ? 'Lọc bên đi' : 'Side filter'}>
                    {(userColor
                      ? ([
                          ['user', lang === 'vi' ? 'Bên tôi' : 'My side'],
                          ['both', lang === 'vi' ? 'Cả hai' : 'Both'],
                        ] as const)
                      : ([
                          ['both', lang === 'vi' ? 'Cả hai' : 'Both'],
                          ['w', t(lang, 'white')],
                          ['b', t(lang, 'black')],
                        ] as const)
                    ).map(([f, label]) => (
                      <button
                        key={f}
                        type="button"
                        className="chip"
                        aria-pressed={sideFilter === f}
                        onClick={() => setSideFilter(f)}
                      >
                        {label}
                      </button>
                    ))}
                  </div>
                )}
              </div>

              {momentTab !== 'all' ? (
                <div className="move-scroll" style={{ maxHeight: '260px', padding: '0 0.75rem 0.75rem', display: 'flex', flexDirection: 'column', gap: '0.5rem' }}>
                  {(momentTab === 'highlights' ? criticalHighlights : criticalMomentsAll).length === 0 ? (
                    <p className="muted-text" style={{ fontSize: '0.8rem', margin: '0.25rem 0' }}>
                      {summary.total === 0
                        ? lang === 'vi'
                          ? 'Chưa phân tích nước đi. Hãy bấm "Phân tích cả ván" để tìm các bước ngoặt.'
                          : 'No moves analyzed yet. Click "Analyze full game" to find critical moments.'
                        : lang === 'vi'
                          ? 'Không tìm thấy bước ngoặt nào theo bộ lọc này.'
                          : 'No critical moments found for this filter.'}
                    </p>
                  ) : (
                    (momentTab === 'highlights' ? criticalHighlights : criticalMomentsAll).map((m) => {
                      const alreadyInSrs = Boolean(m.bestUci && srsAddedKeys.has(`${m.fenBefore}|${m.bestUci}`))
                      return (
                        <div key={m.ply} className="coach-card" style={{ display: 'flex', flexDirection: 'column', gap: '0.3rem', padding: '0.55rem 0.7rem' }}>
                          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: '0.4rem', flexWrap: 'wrap' }}>
                            <strong className="mono" style={{ color: moveClassMeta[m.cls].color, fontSize: '0.84rem' }}>
                              {m.moveNumber}.{m.color === 'b' ? '..' : ''}{m.san} {moveClassMeta[m.cls].symbol} {classLabel(m.cls)}
                            </strong>
                            <span className="subtle-text mono" style={{ fontSize: '0.7rem' }}>
                              {m.evalBeforeLabel} → {m.evalAfterLabel} · {m.phase} · D{m.engineDepth ?? '?'}
                            </span>
                          </div>
                          <span style={{ fontSize: '0.78rem' }}>{lang === 'vi' ? m.reasonVi : m.reasonEn}</span>
                          <div className="header-actions" style={{ flexWrap: 'wrap' }}>
                            <button type="button" className="btn btn-ghost btn-sm" onClick={() => navigate(m.ply)}>
                              {lang === 'vi' ? 'Xem' : 'Jump'}
                            </button>
                            {m.bestUci && (
                              <button
                                type="button"
                                className="btn btn-secondary btn-sm"
                                onClick={() => {
                                  navigate(m.ply)
                                  setShowLine(false)
                                  setRetrying(true)
                                  setRetryHintLevel(0)
                                  setRetryAttempts(0)
                                  setRetryMessage(t(lang, 'retryPrompt'))
                                }}
                              >
                                {lang === 'vi' ? 'Thử lại' : 'Retry'}
                              </button>
                            )}
                            <button
                              type="button"
                              className="btn btn-ghost btn-sm"
                              onClick={() =>
                                onPlayFromFen(m.fenBefore, {
                                  isPractice: true,
                                  practiceGoal: m.suggestedGoal,
                                  sourceGameId: game.id,
                                  sourcePly: m.ply,
                                  orientation: m.color,
                                })
                              }
                            >
                              {lang === 'vi' ? 'Luyện thế' : 'Practice'}
                            </button>
                            {m.bestUci && (
                              <button
                                type="button"
                                className="btn btn-ghost btn-sm"
                                disabled={alreadyInSrs}
                                onClick={() => {
                                  upsertMistake({
                                    fen: m.fenBefore,
                                    bestMove: m.bestUci!,
                                    playedMove: m.playedUci,
                                    lossCp: m.lossCp,
                                    source: 'review',
                                    sourceGameId: game.id,
                                    sourceGameLabel: gameDisplayLabel,
                                    sourcePly: m.ply,
                                    mistakeKind: m.kind,
                                    label: `${m.san} (${m.cls})`,
                                  })
                                  setSrsVersion((v) => v + 1)
                                }}
                              >
                                {alreadyInSrs ? (lang === 'vi' ? 'Đã ở SRS' : 'In SRS') : (lang === 'vi' ? '+ SRS' : '+ SRS')}
                              </button>
                            )}
                          </div>
                        </div>
                      )
                    })
                  )}
                </div>
              ) : (
            <div className="move-scroll" style={{ maxHeight: '200px' }}>
              <table className="moves-table" aria-label={t(lang, 'movesHeading')}>
                <tbody>
                  {moveRows.map((row) => {
                    if (
                      phaseFilter &&
                      (row.whitePly === null || !summary.phasePlies[phaseFilter].includes(row.whitePly)) &&
                      (row.blackPly === null || !summary.phasePlies[phaseFilter].includes(row.blackPly))
                    ) {
                      return null
                    }
                    return (
                    <tr key={row.moveNumber}>
                      <th scope="row">{row.moveNumber}.</th>
                      {[row.whitePly, row.blackPly].map((idx, col) => {
                        const rec = idx !== null ? allRecords[idx] : undefined
                        const cls =
                          idx !== null && rec && game.moves[idx]
                            ? evaluateReviewedMove({
                                fenBefore: buildPosition(game, idx).fen(),
                                playedUci: toUci(game.moves[idx]),
                                before: rec.before,
                                after: rec.after,
                                isBook: Boolean(reviewOpening && idx < reviewOpening.moves.length),
                              }).cls
                            : null
                        return (
                          <td key={col}>
                            {idx !== null && notation[idx] && (
                              <button
                                type="button"
                                className="move-btn"
                                aria-current={ply === idx ? 'step' : undefined}
                                onClick={() => navigate(idx)}
                              >
                                <span>{notation[idx]}</span>
                                {cls && <span className="cls-dot" style={{ background: moveClassMeta[cls].color }} />}
                              </button>
                            )}
                          </td>
                        )
                      })}
                    </tr>
                    )
                  })}
                </tbody>
              </table>
            </div>
              )}
            </div>
          )}
        </section>
      </div>
    </div>
  )
}
