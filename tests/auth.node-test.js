import assert from 'node:assert/strict'
import test from 'node:test'
import { createAuthHandler } from '../api/auth.js'
import { createCoachHandler } from '../api/coach.js'
import { createDatasetsHandler } from '../api/datasets.js'
import { createSyncHandler } from '../api/sync.js'

function createMemoryAuthStore() {
  const usersByEmail = new Map()
  const usersById = new Map()
  const sessions = new Map()
  return {
    async findUserByEmail(email) {
      return usersByEmail.get(email) ?? null
    },
    async createUser({ id, email, displayName, passwordHash }) {
      const user = { id, email, displayName, passwordHash }
      usersByEmail.set(email, user)
      usersById.set(id, user)
      return { id, email, displayName }
    },
    async createSession({ tokenHash, userId, expiresAt }) {
      sessions.set(tokenHash, { userId, expiresAt })
    },
    async getSessionUser(tokenHash) {
      const s = sessions.get(tokenHash)
      if (!s || s.expiresAt.getTime() <= Date.now()) return null
      const u = usersById.get(s.userId)
      return u ? { id: u.id, email: u.email, displayName: u.displayName } : null
    },
    async deleteSession(tokenHash) {
      sessions.delete(tokenHash)
    },
  }
}

function createMemoryPgSyncStore() {
  const snaps = new Map()
  return {
    async getSnapshot(userId) {
      return snaps.get(userId) ?? { revision: 0, games: [], deleted: false }
    },
    async compareAndSetSnapshot(userId, expectedRevision, games, deleted) {
      const cur = snaps.get(userId) ?? { revision: 0, games: [], deleted: false }
      if (cur.revision !== expectedRevision) return { accepted: false, revision: cur.revision }
      const next = { revision: expectedRevision + 1, games, deleted }
      snaps.set(userId, next)
      return { accepted: true, revision: next.revision }
    },
  }
}

function cookiePairFromSetCookie(header) {
  assert.ok(header, 'expected Set-Cookie header')
  assert.match(header, /HttpOnly/i)
  assert.match(header, /SameSite=Lax/i)
  return header.split(';')[0]
}

test('auth returns 503 when DATABASE_URL and store are absent', async () => {
  const handler = createAuthHandler({ env: {} })
  const res = await handler(new Request('https://app.example/api/auth?action=me'))
  assert.equal(res.status, 503)
  assert.deepEqual(await res.json(), { error: 'auth_not_configured' })
})

test('register, me, login, wrong password, duplicate email, closed signup, and logout', async () => {
  const store = createMemoryAuthStore()
  const auth = createAuthHandler({ env: {}, store })

  // Weak password rejected
  const weak = await auth(new Request('https://app.example/api/auth?action=register', {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ email: 'a@example.com', password: '123', displayName: 'Minh' }),
  }))
  assert.equal(weak.status, 400)

  // Register success
  const reg = await auth(new Request('https://app.example/api/auth?action=register', {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ email: 'Minh@Example.com', password: 'strong-password-123', displayName: 'Minh' }),
  }))
  assert.equal(reg.status, 201)
  const regCookie = cookiePairFromSetCookie(reg.headers.get('set-cookie'))
  const regBody = await reg.json()
  assert.equal(regBody.user.email, 'minh@example.com')

  // Duplicate email rejected
  const dup = await auth(new Request('https://app.example/api/auth?action=register', {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ email: 'minh@example.com', password: 'strong-password-123', displayName: 'Minh 2' }),
  }))
  assert.equal(dup.status, 409)

  // me with cookie returns user; without cookie returns unauthenticated
  const meOk = await auth(new Request('https://app.example/api/auth?action=me', {
    headers: { cookie: regCookie },
  }))
  assert.equal(meOk.status, 200)
  assert.equal((await meOk.json()).authenticated, true)

  const meAnon = await auth(new Request('https://app.example/api/auth?action=me'))
  assert.equal((await meAnon.json()).authenticated, false)

  // Wrong password and unknown email return generic 401
  const badPw = await auth(new Request('https://app.example/api/auth?action=login', {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ email: 'minh@example.com', password: 'wrong-password-123' }),
  }))
  assert.equal(badPw.status, 401)
  assert.deepEqual(await badPw.json(), { error: 'invalid_credentials' })

  const unknown = await auth(new Request('https://app.example/api/auth?action=login', {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ email: 'ghost@example.com', password: 'strong-password-123' }),
  }))
  assert.equal(unknown.status, 401)
  assert.deepEqual(await unknown.json(), { error: 'invalid_credentials' })

  // Valid login
  const login = await auth(new Request('https://app.example/api/auth?action=login', {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ email: 'minh@example.com', password: 'strong-password-123' }),
  }))
  assert.equal(login.status, 200)
  const loginCookie = cookiePairFromSetCookie(login.headers.get('set-cookie'))

  // Logout invalidates session
  const logout = await auth(new Request('https://app.example/api/auth?action=logout', {
    method: 'POST',
    headers: { cookie: loginCookie },
  }))
  assert.equal(logout.status, 200)
  assert.match(logout.headers.get('set-cookie'), /Max-Age=0/)
  const afterLogout = await auth(new Request('https://app.example/api/auth?action=me', {
    headers: { cookie: loginCookie },
  }))
  assert.equal((await afterLogout.json()).authenticated, false)

  // Closed registration returns 403
  const closedAuth = createAuthHandler({ env: { AUTH_REGISTRATION_OPEN: 'false' }, store })
  const blocked = await closedAuth(new Request('https://app.example/api/auth?action=register', {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ email: 'new@example.com', password: 'strong-password-123', displayName: 'New' }),
  }))
  assert.equal(blocked.status, 403)
})

test('PostgreSQL session cookie authorizes datasets, coach, and per-user sync WITHOUT GAMBIT_ACCESS_TOKEN', async () => {
  const authStore = createMemoryAuthStore()
  const pgSyncStore = createMemoryPgSyncStore()
  const auth = createAuthHandler({ env: {}, store: authStore })

  const reg = await auth(new Request('https://app.example/api/auth?action=register', {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ email: 'player@example.com', password: 'strong-password-123', displayName: 'Player' }),
  }))
  const cookie = cookiePairFromSetCookie(reg.headers.get('set-cookie'))

  // 1) Datasets API with session cookie
  const datasets = createDatasetsHandler({
    env: {
      R2_ACCOUNT_ID: '0123456789abcdef',
      R2_BUCKET: 'gambit-journal-data',
      R2_ACCESS_KEY_ID: 'k',
      R2_SECRET_ACCESS_KEY: 's',
    },
    authStore,
    manifestLoader: async () => ({
      schemaVersion: 1,
      releaseId: 'r1',
      codec: 'gzip-jsonl',
      shards: [{ id: 's1', objectKey: 'puzzles/r1/s1.jsonl.gz', count: 1, compressedBytes: 10, decodedBytes: 20, sha256: 'a'.repeat(64) }],
    }),
  })
  assert.equal((await datasets(new Request('https://app.example/api/datasets?action=manifest'))).status, 401)
  assert.equal((await datasets(new Request('https://app.example/api/datasets?action=manifest', { headers: { cookie } }))).status, 200)

  // 2) Coach API with session cookie (Node-style req/res)
  const coach = createCoachHandler({
    env: { OPENAI_API_KEY: 'test-key' },
    authStore,
    verifyPosition: async () => ({ bestSan: 'e4', playedSan: 'd4' }),
    fetchResponse: async () =>
      Response.json({ status: 'completed', output: [{ type: 'message', content: [{ type: 'output_text', text: 'Good idea.' }] }] }),
  })
  const nodeRes = { headers: new Map(), setHeader(k, v) { this.headers.set(k, v) }, end(v) { this.body = JSON.parse(v) } }
  await coach({
    method: 'POST',
    headers: {
      origin: 'https://app.example',
      host: 'app.example',
      'content-type': 'application/json',
      cookie,
    },
    body: { fen: 'rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1', bestMove: 'e2e4', prompt: 'Explain?' },
  }, nodeRes)
  assert.equal(nodeRes.statusCode, 200)
  assert.deepEqual(nodeRes.body, { text: 'Good idea.' })

  // 3) Sync API backed by PostgreSQL store scoped per user
  const sync = createSyncHandler({ env: {}, authStore, pgSyncStore })
  const game = { id: 'g1', createdAt: '2026-12-01T00:00:00.000Z', updatedAt: '2026-12-01T00:00:01.000Z', moves: [{ from: 'e2', to: 'e4' }] }
  const put1 = await sync(new Request('https://app.example/api/sync', {
    method: 'PUT',
    headers: { 'content-type': 'application/json', cookie },
    body: JSON.stringify({ revision: 0, games: [game] }),
  }))
  assert.equal(put1.status, 200)
  assert.equal((await put1.json()).revision, 1)

  const stale = await sync(new Request('https://app.example/api/sync', {
    method: 'PUT',
    headers: { 'content-type': 'application/json', cookie },
    body: JSON.stringify({ revision: 0, games: [] }),
  }))
  assert.equal(stale.status, 409)

  const got = await sync(new Request('https://app.example/api/sync', { headers: { cookie } }))
  assert.equal((await got.json()).games.length, 1)
})
