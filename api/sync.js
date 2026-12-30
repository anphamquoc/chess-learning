import { authenticateRequest, createPgSyncStore, getDatabaseUrl, isAuthConfigured } from './_auth.js'

const snapshotKey = 'gambit-journal:games:v1'
const fields = ['revision', 'games', 'deleted']
const maxBodyBytes = 1_048_576
const supportedMethods = 'GET, PUT, DELETE'
const colors = ['w', 'b']
const gameFields = ['id', 'createdAt', 'updatedAt', 'moves', 'resignedBy', 'timedOutBy', 'clock', 'mode', 'engineDepth']

const compareAndSet = `
  local current = redis.call('HGET', KEYS[1], 'revision') or '0'
  if current ~= ARGV[1] then return {0, current} end
  redis.call('HSET', KEYS[1], 'revision', ARGV[2], 'games', ARGV[3], 'deleted', ARGV[4])
  return {1, ARGV[2]}
`

class RequestError extends Error {
  constructor(status, code) {
    super(code)
    this.status = status
  }
}

function json(body, status = 200, headers = {}) {
  return Response.json(body, { status, headers: { 'cache-control': 'no-store', ...headers } })
}

function redisCredentials(env) {
  const redisToken = env.UPSTASH_REDIS_REST_TOKEN
  if (!redisToken) return null

  try {
    const redisUrl = new URL(env.UPSTASH_REDIS_REST_URL)
    if (redisUrl.protocol === 'https:' && !redisUrl.username && !redisUrl.password && !redisUrl.search && !redisUrl.hash) {
      return { redisUrl, redisToken }
    }
  } catch {
    return null
  }
  return null
}

async function readBody(request) {
  if (!/^application\/json(?:\s*;|$)/i.test(request.headers.get('content-type') ?? '')) {
    throw new RequestError(415, 'json_required')
  }
  if (Number(request.headers.get('content-length')) > maxBodyBytes) {
    throw new RequestError(413, 'body_too_large')
  }
  if (!request.body) throw new RequestError(400, 'invalid_json')

  const reader = request.body.getReader()
  try {
    const chunks = []
    let bytes = 0
    while (true) {
      const { value, done } = await reader.read()
      if (done) break
      bytes += value.byteLength
      if (bytes > maxBodyBytes) {
        void reader.cancel().catch(() => {})
        throw new RequestError(413, 'body_too_large')
      }
      chunks.push(value)
    }
    const source = new TextDecoder('utf-8', { fatal: true }).decode(Buffer.concat(chunks, bytes))
    return JSON.parse(source)
  } catch (error) {
    if (error instanceof RequestError) throw error
    throw new RequestError(400, 'invalid_json')
  } finally {
    reader.releaseLock()
  }
}

function onlyFields(value, allowed) {
  return value !== null && typeof value === 'object' && !Array.isArray(value) &&
    Object.keys(value).every((field) => allowed.includes(field))
}

function nonnegativeInteger(value) {
  return Number.isSafeInteger(value) && value >= 0
}

function validTimestamp(value) {
  if (typeof value !== 'string' || value.length !== 24) return false
  const date = new Date(value)
  return !Number.isNaN(date.valueOf()) && date.toISOString() === value
}

function validMove(move) {
  return onlyFields(move, ['from', 'to', 'promotion']) && typeof move.from === 'string' && typeof move.to === 'string' &&
    /^[a-h][1-8]$/.test(move.from) && /^[a-h][1-8]$/.test(move.to) && move.from !== move.to &&
    (move.promotion === undefined || ['q', 'r', 'b', 'n'].includes(move.promotion))
}

function validClock(clock) {
  return onlyFields(clock, ['remaining', 'incrementMs', 'startedAt']) && onlyFields(clock.remaining, colors) &&
    colors.every((color) => nonnegativeInteger(clock.remaining[color])) && nonnegativeInteger(clock.incrementMs) &&
    (clock.startedAt === null || nonnegativeInteger(clock.startedAt))
}

function validGame(game) {
  return onlyFields(game, gameFields) && typeof game.id === 'string' && /^[\w-]{1,64}$/.test(game.id) &&
    validTimestamp(game.createdAt) && validTimestamp(game.updatedAt) && Array.isArray(game.moves) &&
    game.moves.length <= 1000 && game.moves.every(validMove) &&
    (game.resignedBy === undefined || colors.includes(game.resignedBy)) &&
    (game.timedOutBy === undefined || colors.includes(game.timedOutBy)) &&
    !(game.resignedBy && game.timedOutBy) && (!game.timedOutBy || game.clock) && (game.clock === undefined || validClock(game.clock)) &&
    (game.mode === undefined || ['local', 'bot'].includes(game.mode)) &&
    (game.engineDepth === undefined || (Number.isInteger(game.engineDepth) && game.engineDepth >= 1 && game.engineDepth <= 25))
}

function validGames(games) {
  return Array.isArray(games) && games.length <= 500 && games.every(validGame) &&
    new Set(games.map((game) => game.id)).size === games.length
}

function revisionNumber(value) {
  const parsed = typeof value === 'string' && /^\d+$/.test(value) ? Number(value) : NaN
  if (!nonnegativeInteger(parsed)) throw new Error('Invalid stored revision')
  return parsed
}

function decodeSnapshot(result) {
  if (!Array.isArray(result) || result.length !== 3) throw new Error('Invalid stored snapshot')
  if (result.every((field) => field === null)) return { revision: 0, games: [], deleted: false }

  const [revision, rawGames, tombstone] = result
  if (typeof rawGames !== 'string' || (tombstone !== '0' && tombstone !== '1')) {
    throw new Error('Invalid stored snapshot')
  }
  const games = JSON.parse(rawGames)
  const deleted = tombstone === '1'
  if (!validGames(games) || (deleted && games.length !== 0)) throw new Error('Invalid stored games')
  return { revision: revisionNumber(revision), games, deleted }
}

export function createSyncHandler({
  env = process.env,
  fetchImpl = globalThis.fetch,
  authStore,
  pgSyncStore,
} = {}) {
  return async function sync(request) {
    const { method } = request
    if (!['GET', 'PUT', 'DELETE'].includes(method)) {
      return json({ error: 'method_not_allowed' }, 405, { allow: supportedMethods })
    }
    const redisConfig = redisCredentials(env)
    const hasPg = Boolean(pgSyncStore || getDatabaseUrl(env))
    if ((!redisConfig && !hasPg) || !isAuthConfigured({ env, store: authStore })) {
      return json({ error: 'sync_not_configured' }, 503)
    }
    const auth = await authenticateRequest(request, { env, store: authStore })
    if (!auth.ok) {
      return json({ error: 'unauthorized' }, 401, { 'www-authenticate': 'Bearer' })
    }

    const usePg = auth.method === 'session' && hasPg

    async function redis(command) {
      const response = await fetchImpl(redisConfig.redisUrl, {
        method: 'POST',
        headers: { authorization: `Bearer ${redisConfig.redisToken}`, 'content-type': 'application/json' },
        body: JSON.stringify(command),
        redirect: 'error',
        signal: AbortSignal.timeout(8_000),
      })
      if (!response.ok) throw new Error('Storage unavailable')
      const payload = await response.json()
      if (!payload || !Object.hasOwn(payload, 'result') || Object.hasOwn(payload, 'error')) {
        throw new Error('Storage operation failed')
      }
      return payload.result
    }

    try {
      if (usePg) {
        const store = pgSyncStore ?? createPgSyncStore(env)
        if (method === 'GET') {
          const snap = await store.getSnapshot(auth.user.id)
          if (!validGames(snap.games) || (snap.deleted && snap.games.length !== 0)) {
            throw new Error('Invalid stored games')
          }
          return json(snap)
        }
        const body = await readBody(request)
        const deleted = method === 'DELETE'
        const validBody = onlyFields(body, deleted ? ['revision'] : ['revision', 'games']) &&
          nonnegativeInteger(body.revision) && body.revision < Number.MAX_SAFE_INTEGER &&
          (deleted || validGames(body.games))
        if (!validBody) return json({ error: 'invalid_snapshot' }, 400)

        const games = deleted ? [] : body.games
        const result = await store.compareAndSetSnapshot(auth.user.id, body.revision, games, deleted)
        if (!result.accepted) return json({ error: 'revision_conflict', revision: result.revision }, 409)
        return json({ revision: result.revision, games, deleted })
      }

      if (!redisConfig) return json({ error: 'sync_not_configured' }, 503)
      if (method === 'GET') return json(decodeSnapshot(await redis(['HMGET', snapshotKey, ...fields])))

      const body = await readBody(request)
      const deleted = method === 'DELETE'
      const validBody = onlyFields(body, deleted ? ['revision'] : ['revision', 'games']) &&
        nonnegativeInteger(body.revision) && body.revision < Number.MAX_SAFE_INTEGER &&
        (deleted || validGames(body.games))
      if (!validBody) return json({ error: 'invalid_snapshot' }, 400)

      const games = deleted ? [] : body.games
      const result = await redis([
        'EVAL', compareAndSet, '1', snapshotKey,
        String(body.revision), String(body.revision + 1), JSON.stringify(games), deleted ? '1' : '0',
      ])
      if (!Array.isArray(result) || (result[0] !== 0 && result[0] !== 1)) throw new Error('Invalid write result')
      const [accepted, rawRevision] = result
      const revision = revisionNumber(rawRevision)
      if (accepted === 0) return json({ error: 'revision_conflict', revision }, 409)
      return json({ revision, games, deleted })
    } catch (error) {
      if (error instanceof RequestError) return json({ error: error.message }, error.status)
      return json({ error: 'storage_unavailable' }, 502)
    }
  }
}

export default { fetch: createSyncHandler() }
