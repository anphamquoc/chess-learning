import { randomUUID } from 'node:crypto'
import {
  SESSION_COOKIE_NAME,
  SESSION_TTL_SECONDS,
  buildSessionCookie,
  createPgAuthStore,
  createSessionToken,
  getDatabaseUrl,
  getHeader,
  hashPassword,
  hashSessionToken,
  isSecureRequest,
  parseCookie,
  verifyPassword,
} from './_auth.js'

const MAX_BODY_BYTES = 4_096
const RATE_LIMIT_WINDOW_MS = 60_000
const RATE_LIMIT_MAX_REQUESTS = 20
const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/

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

export function createAuthHandler({
  env = process.env,
  store,
  nowFn = () => Date.now(),
} = {}) {
  const attempts = []

  function checkRateLimit() {
    const now = nowFn()
    while (attempts.length > 0 && now - attempts[0] > RATE_LIMIT_WINDOW_MS) {
      attempts.shift()
    }
    if (attempts.length >= RATE_LIMIT_MAX_REQUESTS) return false
    attempts.push(now)
    return true
  }

  return async function auth(request) {
    const hasDb = Boolean(store || getDatabaseUrl(env))
    if (!hasDb) {
      return json({ error: 'auth_not_configured' }, 503)
    }

    const authStore = store ?? createPgAuthStore(env)
    const url = new URL(request.url)
    const action = url.searchParams.get('action') ?? 'me'
    const secure = isSecureRequest(request)

    try {
      if (request.method === 'GET' && action === 'me') {
        const rawCookie = parseCookie(getHeader(request, 'cookie'), SESSION_COOKIE_NAME)
        if (!rawCookie) return json({ authenticated: false, user: null })
        const user = await authStore.getSessionUser(hashSessionToken(rawCookie))
        if (!user) return json({ authenticated: false, user: null })
        return json({ authenticated: true, user })
      }

      if (request.method !== 'POST') {
        return json({ error: 'method_not_allowed' }, 405, { allow: 'GET, POST' })
      }

      if (action === 'logout') {
        const rawCookie = parseCookie(getHeader(request, 'cookie'), SESSION_COOKIE_NAME)
        if (rawCookie) {
          await authStore.deleteSession(hashSessionToken(rawCookie))
        }
        return json(
          { ok: true },
          200,
          { 'set-cookie': buildSessionCookie('', { secure, maxAgeSeconds: 0 }) },
        )
      }

      if (action !== 'register' && action !== 'login') {
        return json({ error: 'unsupported_action' }, 400)
      }

      if (!checkRateLimit()) {
        return json({ error: 'rate_limited' }, 429)
      }

      const parsed = await readJsonBody(request)
      if (parsed.error) return json({ error: parsed.error }, parsed.status)
      const { email: rawEmail, password: rawPassword, displayName: rawName } = parsed.data

      const email = typeof rawEmail === 'string' ? rawEmail.trim().toLowerCase() : ''
      const password = typeof rawPassword === 'string' ? rawPassword : ''
      if (!EMAIL_RE.test(email) || email.length > 254) {
        return json({ error: 'invalid_email' }, 400)
      }

      if (action === 'register') {
        if (env.AUTH_REGISTRATION_OPEN === 'false') {
          return json({ error: 'registration_closed' }, 403)
        }
        if (password.length < 8 || password.length > 128) {
          return json({ error: 'invalid_password' }, 400)
        }
        const displayName = typeof rawName === 'string' ? rawName.trim() : email.split('@')[0]
        if (!displayName || displayName.length > 60) {
          return json({ error: 'invalid_display_name' }, 400)
        }
        const existing = await authStore.findUserByEmail(email)
        if (existing) {
          return json({ error: 'email_already_registered' }, 409)
        }
        const user = await authStore.createUser({
          id: randomUUID(),
          email,
          displayName,
          passwordHash: hashPassword(password),
        })
        const token = createSessionToken()
        const expiresAt = new Date(nowFn() + SESSION_TTL_SECONDS * 1000)
        await authStore.createSession({
          tokenHash: hashSessionToken(token),
          userId: user.id,
          expiresAt,
        })
        return json(
          { user },
          201,
          { 'set-cookie': buildSessionCookie(token, { secure, maxAgeSeconds: SESSION_TTL_SECONDS }) },
        )
      }

      // action === 'login'
      if (!password || password.length > 128) {
        return json({ error: 'invalid_credentials' }, 401)
      }
      const existing = await authStore.findUserByEmail(email)
      if (!existing || !verifyPassword(password, existing.passwordHash)) {
        return json({ error: 'invalid_credentials' }, 401)
      }
      const token = createSessionToken()
      const expiresAt = new Date(nowFn() + SESSION_TTL_SECONDS * 1000)
      await authStore.createSession({
        tokenHash: hashSessionToken(token),
        userId: existing.id,
        expiresAt,
      })
      return json(
        {
          user: {
            id: existing.id,
            email: existing.email,
            displayName: existing.displayName,
          },
        },
        200,
        { 'set-cookie': buildSessionCookie(token, { secure, maxAgeSeconds: SESSION_TTL_SECONDS }) },
      )
    } catch {
      return json({ error: 'auth_unavailable' }, 502)
    }
  }
}

export default { fetch: createAuthHandler() }
