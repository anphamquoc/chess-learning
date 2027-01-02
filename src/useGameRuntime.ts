import { useCallback, useEffect, useRef, useState } from 'react'
import type { Chess } from 'chess.js'
import { adaptiveBotConfig, getBotById, selectPersonalityMove } from './bots'
import type { BotProfile } from './bots'
import { buildPosition, fromUci, playMove, settleTimeout, toUci } from './chess'
import type { GameRecord, MoveInput } from './chess'
import { pauseClock } from './clock'
import { createEngine } from './engine'
import type { EngineScore } from './engine'

export interface CoachEval {
  score?: EngineScore
  whiteCp: number | null
  blunderLoss?: number
  bestMove?: MoveInput | null
}

function toWhiteCp(score: EngineScore | undefined, turn: 'w' | 'b'): number | null {
  if (!score) return null
  if (score.kind === 'mate') {
    const whiteMate = turn === 'w' ? score.value : -score.value
    return whiteMate >= 0 ? 1000 : -1000
  }
  return turn === 'w' ? score.value : -score.value
}

export function useGameRuntime(
  game: GameRecord,
  position: Chess,
  enabled: boolean,
  updateGame: (next: GameRecord, expected: GameRecord) => void,
  options: { evePaused?: boolean; eveDelayMs?: number; botPaused?: boolean } = {},
) {
  const { evePaused = false, eveDelayMs = 900, botPaused = false } = options
  const [now, setNow] = useState(Date.now)
  const [botError, setBotError] = useState<{ gameId: string; message: string } | null>(null)
  const [retry, setRetry] = useState(0)
  const [hintBusy, setHintBusy] = useState(false)
  const [coachEval, setCoachEval] = useState<CoachEval>({ whiteCp: null })
  const lastCoachCp = useRef<{ gameId: string; ply: number; whiteCp: number; bestMove: MoveInput | null } | null>(null)

  const engine = useRef<ReturnType<typeof createEngine> | null>(null)
  const hintEngine = useRef<ReturnType<typeof createEngine> | null>(null)
  const coachEngine = useRef<ReturnType<typeof createEngine> | null>(null)

  const clockRunning = game.clock?.startedAt != null
  const isEve = game.playVariant === 'eve'
  const isCoach = game.playVariant === 'coach'
  const humanColor = game.playerColor ?? 'w'
  const botTurn = isEve || (game.mode === 'bot' && position.turn() !== humanColor)
  const botReady = enabled && botTurn && !botPaused && (!game.clock || clockRunning) && (!isEve || !evePaused)

  useEffect(() => {
    if (!enabled || !clockRunning) return
    const tick = () => {
      const timestamp = Date.now()
      const settled = settleTimeout(game, timestamp, position)
      if (settled !== game) updateGame(settled, game)
      setNow(timestamp)
    }
    tick()
    const interval = window.setInterval(tick, 200)
    return () => window.clearInterval(interval)
  }, [clockRunning, enabled, game, position, updateGame])

  useEffect(
    () => () => {
      engine.current?.dispose()
      hintEngine.current?.dispose()
      coachEngine.current?.dispose()
    },
    [],
  )

  useEffect(() => {
    hintEngine.current?.cancel()
    setHintBusy(false)
  }, [game.id, game.moves.length])

  useEffect(() => {
    if (lastCoachCp.current?.gameId !== game.id) {
      lastCoachCp.current = null
      setCoachEval({ whiteCp: null })
    }
  }, [game.id])

  // Background Coach evaluation & blunder detection
  useEffect(() => {
    if (!enabled || !isCoach || position.isGameOver()) return
    let active = true
    const run = async () => {
      try {
        const worker = (coachEngine.current ??= createEngine())
        const res = await worker.search({
          fen: buildPosition(game, 0).fen(),
          moves: game.moves.map(toUci),
          depth: 8,
        })
        if (!active) return
        const turn = position.turn()
        const whiteCp = toWhiteCp(res.score, turn)
        const bestMove = res.bestMove ? fromUci(res.bestMove) : null
        let blunderLoss: number | undefined
        let bestBeforeMove: MoveInput | null = bestMove
        const prev = lastCoachCp.current
        const justPlayedHuman = turn !== humanColor && prev && prev.gameId === game.id && prev.ply === game.moves.length - 1
        if (justPlayedHuman && whiteCp !== null) {
          const drop = humanColor === 'w' ? prev.whiteCp - whiteCp : whiteCp - prev.whiteCp
          if (drop >= 180) {
            blunderLoss = Math.round(drop)
            bestBeforeMove = prev.bestMove
          }
        }
        if (whiteCp !== null) {
          lastCoachCp.current = { gameId: game.id, ply: game.moves.length, whiteCp, bestMove }
        }
        setCoachEval({ score: res.score, whiteCp, blunderLoss, bestMove: bestBeforeMove })
      } catch {
        // Ignore cancel / timeout on background eval.
      }
    }
    void run()
    return () => {
      active = false
      coachEngine.current?.cancel()
    }
  }, [enabled, game, humanColor, isCoach, position])

  // Bot & Engine-vs-Engine move loop
  useEffect(() => {
    if (!botReady) return
    let active = true
    let timerId: number | undefined
    setBotError(null)
    const search = async () => {
      try {
        const currentEngine = (engine.current ??= createEngine())
        let depth = game.engineDepth ?? 8
        let skillLevel = 20
        let profile: BotProfile | undefined
        if (isEve) {
          const activeBotId = position.turn() === 'w' ? game.eveBotWhiteId : game.eveBotBlackId
          profile = getBotById(activeBotId)
          depth = profile?.depth ?? 8
          skillLevel = profile?.skillLevel ?? 12
        } else if (game.playVariant === 'adaptive') {
          const cfg = adaptiveBotConfig(game.botElo ?? 1100)
          depth = cfg.depth
          skillLevel = cfg.skillLevel
        } else {
          profile = getBotById(game.botId)
          depth = profile?.depth ?? game.engineDepth ?? 8
          skillLevel = profile?.skillLevel ?? 20
        }

        const multiPv = profile && profile.personality !== 'max' ? 3 : 1
        const result = await currentEngine.search({
          fen: buildPosition(game, 0).fen(),
          moves: game.moves.map(toUci),
          depth,
          skillLevel,
          multiPv,
        })
        if (!active) return
        const move =
          selectPersonalityMove(position.fen(), result.lines ?? [], profile) ??
          (result.bestMove ? fromUci(result.bestMove) : null)
        const next = move && playMove(game, move)
        if (!next) throw new Error('Stockfish did not return a legal move.')
        updateGame(next, game)
      } catch (error) {
        if (!active) return
        const message = error instanceof Error ? error.message : 'Stockfish is unavailable.'
        setBotError({ gameId: game.id, message })
        if (game.clock?.startedAt != null) {
          const timestamp = Date.now()
          updateGame(
            {
              ...game,
              clock: pauseClock(game.clock, position.turn(), timestamp),
              updatedAt: new Date(timestamp).toISOString(),
            },
            game,
          )
        }
      }
    }
    if (isEve) {
      timerId = window.setTimeout(() => void search(), eveDelayMs)
    } else {
      void search()
    }
    return () => {
      active = false
      if (timerId !== undefined) window.clearTimeout(timerId)
      engine.current?.cancel()
    }
  }, [botReady, eveDelayMs, game, isEve, position, retry, updateGame])

  const requestHint = useCallback(async (): Promise<MoveInput | null> => {
    if (botTurn || position.isGameOver()) return null
    setHintBusy(true)
    try {
      const worker = (hintEngine.current ??= createEngine())
      const result = await worker.search({
        fen: buildPosition(game, 0).fen(),
        moves: game.moves.map(toUci),
        depth: 10,
      })
      return result.bestMove ? fromUci(result.bestMove) : null
    } catch {
      return null
    } finally {
      setHintBusy(false)
    }
  }, [botTurn, game, position])

  return {
    now,
    botTurn,
    hintBusy,
    coachEval,
    requestHint,
    botError: botTurn && botError?.gameId === game.id ? botError.message : '',
    retryBot: () => setRetry((value) => value + 1),
  }
}
