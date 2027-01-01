import { engineVersion } from './engine'
import type { EngineResult } from './engine'
import { appStorage } from './remoteStorage'
import { computeMoveLossCp } from './reviewInsights'

const prefix = 'gambit-review:v1:'
const windowDays = 30
const minimum = 3
const lossThreshold = 100

export type SavedReview = { before: EngineResult; after: EngineResult | null }
type Sample = {
  signature: string
  review: SavedReview
  loss: number | null
  recordedAt: number
  retried?: boolean
  solved?: boolean
  assisted?: boolean
}

function reviewKey(gameId: string, ply: number) {
  return `${prefix}${gameId}:${ply}`
}

function readSample(key: string): Sample | null {
  try {
    const value = JSON.parse(appStorage.getItem(key) ?? 'null') as Sample | null
    if (!value || typeof value.recordedAt !== 'number' || typeof value.review?.before?.engine !== 'string')
      return null
    return value
  } catch {
    return null
  }
}

export function loadReview(gameId: string, ply: number, signature: string): SavedReview | undefined {
  const saved = readSample(reviewKey(gameId, ply))
  return saved?.signature === signature && saved.review.before.engine === engineVersion
    ? saved.review
    : undefined
}

export function rememberReview(
  gameId: string,
  ply: number,
  signature: string,
  review: SavedReview,
  now = Date.now(),
) {
  const previous = readSample(reviewKey(gameId, ply))
  const loss = computeMoveLossCp(review.before.score, review.after?.score)
  const value: Sample = {
    ...(previous?.signature === signature && previous),
    signature,
    review,
    loss,
    recordedAt: now,
  }
  try {
    appStorage.setItem(reviewKey(gameId, ply), JSON.stringify(value))
    return true
  } catch {
    return false
  }
}

export function rememberReviewRetry(
  gameId: string,
  ply: number,
  solved: boolean,
  assisted = false,
) {
  const key = reviewKey(gameId, ply)
  const previous = readSample(key)
  if (!previous) return false
  try {
    appStorage.setItem(
      key,
      JSON.stringify({
        ...previous,
        retried: true,
        solved: previous.solved || (solved && !assisted),
        assisted: previous.assisted || assisted,
      }),
    )
    return true
  } catch {
    return false
  }
}

export function reviewSummary(now = Date.now()) {
  const samples: Sample[] = []
  const oldest = now - windowDays * 86_400_000
  try {
    for (let i = 0; i < appStorage.length; i += 1) {
      const key = appStorage.key(i)
      if (!key?.startsWith(prefix)) continue
      const sample = readSample(key)
      if (sample && sample.recordedAt >= oldest && sample.recordedAt <= now) samples.push(sample)
    }
  } catch {
    return null
  }
  const scored = samples.filter((sample) => sample.loss !== null && Number.isFinite(sample.loss))
  return {
    sampleCount: scored.length,
    largeLosses: scored.filter((sample) => sample.loss !== null && sample.loss >= lossThreshold).length,
    enoughEvidence: scored.length >= minimum,
    retried: samples.filter((sample) => sample.retried).length,
    solvedOnRetry: samples.filter((sample) => sample.solved).length,
    windowDays,
    minimum,
    threshold: lossThreshold,
  }
}
