import { buildPosition, fromUci } from './chess'
import type { GameRecord, MoveInput } from './chess'
import type { GameClock } from './clock'

type Bag = Record<string, unknown>
const maxGames = 500
const maxMoves = 1000
export const maxBackupBytes = 10_000_000

function object(value: unknown): Bag | null {
  return value && typeof value === 'object' && !Array.isArray(value) ? (value as Bag) : null
}

function date(value: unknown): string {
  if (typeof value !== 'string' || value.length > 32 || Number.isNaN(Date.parse(value)))
    throw new Error('Invalid game timestamp.')
  return new Date(value).toISOString()
}

function clockValue(value: unknown): GameClock {
  const raw = object(value)
  const remaining = object(raw?.remaining)
  const time = (amount: unknown) => {
    if (typeof amount !== 'number' || !Number.isSafeInteger(amount) || amount < 0)
      throw new Error('Invalid clock value.')
    return amount
  }
  return {
    remaining: { w: time(remaining?.w), b: time(remaining?.b) },
    incrementMs: time(raw?.incrementMs),
    startedAt: raw?.startedAt === null ? null : time(raw?.startedAt),
  }
}

function moveValue(value: unknown): MoveInput {
  const raw = object(value)
  if (
    !raw ||
    typeof raw.from !== 'string' ||
    typeof raw.to !== 'string' ||
    (raw.promotion !== undefined && typeof raw.promotion !== 'string')
  )
    throw new Error('Invalid move in backup.')
  if (raw.from.length !== 2 || raw.to.length !== 2) throw new Error('Invalid square in backup.')
  const move = fromUci(raw.from + raw.to + (raw.promotion ?? ''))
  if (!move) throw new Error('Invalid move in backup.')
  return move
}

function color(value: unknown) {
  if (value !== 'w' && value !== 'b') throw new Error('Invalid side in backup.')
  return value
}

function normalizeGame(value: unknown): GameRecord {
  const raw = object(value)
  if (
    !raw ||
    typeof raw.id !== 'string' ||
    !/^[A-Za-z0-9_-]{1,64}$/.test(raw.id) ||
    !Array.isArray(raw.moves) ||
    raw.moves.length > maxMoves
  )
    throw new Error('Invalid game in backup.')
  const record: GameRecord = {
    id: raw.id,
    createdAt: date(raw.createdAt),
    updatedAt: date(raw.updatedAt),
    moves: raw.moves.map(moveValue),
  }
  if (raw.mode === 'local' || raw.mode === 'bot') record.mode = raw.mode
  if (
    raw.playVariant === 'standard' ||
    raw.playVariant === 'coach' ||
    raw.playVariant === 'guided' ||
    raw.playVariant === 'test' ||
    raw.playVariant === 'opening' ||
    raw.playVariant === 'adaptive' ||
    raw.playVariant === 'handicap' ||
    raw.playVariant === 'eve'
  )
    record.playVariant = raw.playVariant
  const guidedCfg = object(raw.guidedConfig)
  if (guidedCfg) {
    const freq = guidedCfg.feedbackFrequency
    const detail = guidedCfg.detailLevel
    if (
      (freq === 'every' || freq === 'mistakes' || freq === 'manual') &&
      (detail === 'basic' || detail === 'detailed' || detail === 'self')
    ) {
      record.guidedConfig = {
        feedbackFrequency: freq,
        detailLevel: detail,
        ...(typeof guidedCfg.showEvalAfterFeedback === 'boolean' && {
          showEvalAfterFeedback: guidedCfg.showEvalAfterFeedback,
        }),
        ...(typeof guidedCfg.autoAddMistakesToSrs === 'boolean' && {
          autoAddMistakesToSrs: guidedCfg.autoAddMistakesToSrs,
        }),
      }
    }
  }
  if (Array.isArray(raw.guidedTurns) && raw.guidedTurns.length <= maxMoves) {
    record.guidedTurns = raw.guidedTurns.filter((item) => object(item) !== null)
  }
  if (object(raw.guidedPending) !== null) {
    record.guidedPending = raw.guidedPending
  }
  if (typeof raw.botId === 'string' && raw.botId.length <= 32) record.botId = raw.botId
  if (typeof raw.eveBotWhiteId === 'string' && raw.eveBotWhiteId.length <= 32)
    record.eveBotWhiteId = raw.eveBotWhiteId
  if (typeof raw.eveBotBlackId === 'string' && raw.eveBotBlackId.length <= 32)
    record.eveBotBlackId = raw.eveBotBlackId
  if (typeof raw.handicapLabel === 'string' && raw.handicapLabel.length <= 60)
    record.handicapLabel = raw.handicapLabel
  if (
    typeof raw.engineDepth === 'number' &&
    Number.isInteger(raw.engineDepth) &&
    raw.engineDepth >= 1 &&
    raw.engineDepth <= 25
  )
    record.engineDepth = raw.engineDepth
  if (raw.playerColor === 'w' || raw.playerColor === 'b') record.playerColor = raw.playerColor
  if (
    typeof raw.botElo === 'number' &&
    Number.isInteger(raw.botElo) &&
    raw.botElo >= 200 &&
    raw.botElo <= 3200
  )
    record.botElo = raw.botElo
  if (typeof raw.timeControlLabel === 'string' && raw.timeControlLabel.length <= 40)
    record.timeControlLabel = raw.timeControlLabel
  if (typeof raw.startingFen === 'string' && raw.startingFen.length <= 120)
    record.startingFen = raw.startingFen
  if (raw.drawAgreed === true) record.drawAgreed = true
  if (raw.imported === true) record.imported = true
  if (raw.importedResult === '1-0' || raw.importedResult === '0-1' || raw.importedResult === '1/2-1/2') {
    record.importedResult = raw.importedResult
  }
  const pgnHeadersObj = object(raw.pgnHeaders)
  if (pgnHeadersObj) {
    const cleanHeaders: Record<string, string> = {}
    for (const [k, v] of Object.entries(pgnHeadersObj).slice(0, 32)) {
      if (k.length > 0 && k.length <= 40 && typeof v === 'string' && v.length <= 200) {
        cleanHeaders[k] = v
      }
    }
    if (Object.keys(cleanHeaders).length > 0) record.pgnHeaders = cleanHeaders
  }
  if (raw.favorite === true) record.favorite = true
  if (raw.hasPgnAnnotations === true) record.hasPgnAnnotations = true
  if (typeof raw.rawPgn === 'string' && raw.rawPgn.length > 0 && raw.rawPgn.length <= 200_000) {
    record.rawPgn = raw.rawPgn
  }
  if (raw.isPractice === true) record.isPractice = true
  if (raw.practiceGoal === 'win' || raw.practiceGoal === 'draw' || raw.practiceGoal === 'best') {
    record.practiceGoal = raw.practiceGoal
  }
  if (typeof raw.sourceGameId === 'string' && raw.sourceGameId.length <= 64) {
    record.sourceGameId = raw.sourceGameId
  }
  if (typeof raw.sourcePly === 'number' && Number.isInteger(raw.sourcePly) && raw.sourcePly >= 0 && raw.sourcePly <= maxMoves) {
    record.sourcePly = raw.sourcePly
  }
  if (Array.isArray(raw.collections)) {
    const clean = raw.collections.filter((item): item is string => typeof item === 'string' && item.length <= 40).slice(0, 12)
    if (clean.length) record.collections = clean
  }
  if (Array.isArray(raw.tags)) {
    const clean = raw.tags.filter((item): item is string => typeof item === 'string' && item.length <= 40).slice(0, 12)
    if (clean.length) record.tags = clean
  }
  if (typeof raw.notes === 'string' && raw.notes.length <= 2000) record.notes = raw.notes
  if (raw.clock !== undefined) record.clock = clockValue(raw.clock)
  if (raw.timedOutBy !== undefined) record.timedOutBy = color(raw.timedOutBy)
  if (raw.resignedBy !== undefined) record.resignedBy = color(raw.resignedBy)
  if (record.timedOutBy && (record.resignedBy || !record.clock))
    throw new Error('Invalid timed result in backup.')
  const position = buildPosition(record)
  if (record.clock && (record.resignedBy || record.timedOutBy || position.isGameOver()))
    record.clock.startedAt = null
  return record
}

export function validateGames(value: unknown, limit = maxGames): GameRecord[] {
  if (!Array.isArray(value) || value.length > limit)
    throw new Error(`A backup can contain up to ${limit} games.`)
  const records = value.map(normalizeGame)
  if (new Set(records.map((record) => record.id)).size !== records.length)
    throw new Error('Duplicate game IDs in backup.')
  return records
}

export function readBackup(text: string): GameRecord[] {
  if (new TextEncoder().encode(text).byteLength > maxBackupBytes) throw new Error('Backup exceeds 10 MB.')
  const parsed = object(JSON.parse(text))
  if (parsed?.version !== 1) throw new Error('Unsupported backup version.')
  return validateGames(parsed.games, 5000)
}
