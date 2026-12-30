import { authenticateRequest, createPgProgressStore, getDatabaseUrl, getHeader, isAuthConfigured } from './_auth.js'

const MAX_BODY_BYTES = 2_097_152

function json(body, status = 200, headers = {}) {
  return Response.json(body, {
    status,
    headers: { 'cache-control': 'no-store', ...headers },
  })
}

async function readJsonBody(request) {
  if (!/^application\/json(?:\s*;|$)/i.test(getHeader(request, 'content-type'))) {
    return { error: 'json_required', status: 415 }
  }
  const raw = await request.text()
  if (Buffer.byteLength(raw, 'utf8') > MAX_BODY_BYTES) {
    return { error: 'body_too_large', status: 413 }
  }
  try {
    const data = JSON.parse(raw)
    if (!data || typeof data !== 'object' || Array.isArray(data)) {
      return { error: 'invalid_json', status: 400 }
    }
    return { data }
  } catch {
    return { error: 'invalid_json', status: 400 }
  }
}

function validDelta(data) {
  if (data.attempts !== undefined && (!Array.isArray(data.attempts) || data.attempts.length > 500)) return false
  if (data.mistakes !== undefined && (!Array.isArray(data.mistakes) || data.mistakes.length > 500)) return false
  if (data.deleteMistakeIds !== undefined && (!Array.isArray(data.deleteMistakeIds) || data.deleteMistakeIds.length > 500)) return false
  if (data.personalPuzzles !== undefined && (!Array.isArray(data.personalPuzzles) || data.personalPuzzles.length > 500)) return false
  if (data.deleteKv !== undefined && (!Array.isArray(data.deleteKv) || data.deleteKv.length > 500)) return false
  if (data.progress !== undefined && (typeof data.progress !== 'object' || data.progress === null || Array.isArray(data.progress))) return false
  if (data.ratingLedger !== undefined && (typeof data.ratingLedger !== 'object' || data.ratingLedger === null || Array.isArray(data.ratingLedger))) return false
  if (data.setKv !== undefined && (typeof data.setKv !== 'object' || data.setKv === null || Array.isArray(data.setKv))) return false
  return true
}

export function createProgressHandler({
  env = process.env,
  authStore,
  progressStore,
} = {}) {
  return async function progress(request) {
    if (!['GET', 'POST'].includes(request.method)) {
      return json({ error: 'method_not_allowed' }, 405, { allow: 'GET, POST' })
    }
    const hasPg = Boolean(progressStore || getDatabaseUrl(env))
    if (!hasPg || !isAuthConfigured({ env, store: authStore })) {
      return json({ error: 'progress_not_configured' }, 503)
    }

    const auth = await authenticateRequest(request, { env, store: authStore })
    if (!auth.ok) {
      return json({ error: 'unauthorized' }, 401)
    }

    const store = progressStore ?? createPgProgressStore(env)

    try {
      if (request.method === 'GET') {
        const data = await store.loadAll(auth.user.id)
        return json({ ...data, syncedAt: new Date().toISOString() })
      }

      const parsed = await readJsonBody(request)
      if (parsed.error) return json({ error: parsed.error }, parsed.status)
      if (!validDelta(parsed.data)) {
        return json({ error: 'invalid_progress_delta' }, 400)
      }

      await store.applyDelta(auth.user.id, parsed.data)
      return json({ ok: true, syncedAt: new Date().toISOString() })
    } catch {
      return json({ error: 'progress_unavailable' }, 502)
    }
  }
}

export default { fetch: createProgressHandler() }
