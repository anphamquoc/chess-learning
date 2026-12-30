import assert from 'node:assert/strict'
import test from 'node:test'
import { createAuthHandler } from '../api/auth.js'
import { createProgressHandler } from '../api/progress.js'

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

function createMemoryProgressStore() {
  const byUser = new Map()
  const ensure = (userId) => {
    if (!byUser.has(userId)) {
      byUser.set(userId, {
        attempts: new Map(),
        progress: {},
        ratingLedger: {},
        mistakes: new Map(),
        personalPuzzles: new Map(),
        kv: {},
      })
    }
    return byUser.get(userId)
  }
  return {
    async loadAll(userId) {
      const u = ensure(userId)
      return {
        attempts: Array.from(u.attempts.values()),
        progress: { ...u.progress },
        ratingLedger: { ...u.ratingLedger },
        mistakes: Array.from(u.mistakes.values()),
        personalPuzzles: Array.from(u.personalPuzzles.values()),
        kv: { ...u.kv },
      }
    },
    async applyDelta(userId, delta) {
      const u = ensure(userId)
      for (const a of delta.attempts ?? []) {
        if (!u.attempts.has(a.attemptId)) u.attempts.set(a.attemptId, a)
      }
      for (const [k, v] of Object.entries(delta.ratingLedger ?? {})) {
        if (!Object.hasOwn(u.ratingLedger, k)) u.ratingLedger[k] = v
      }
      for (const [pid, p] of Object.entries(delta.progress ?? {})) {
        const cur = u.progress[pid]
        if (!cur || (p.revision ?? 0) >= (cur.revision ?? 0)) {
          u.progress[pid] = p
        }
      }
      for (const m of delta.mistakes ?? []) {
        u.mistakes.set(m.id, m)
      }
      for (const id of delta.deleteMistakeIds ?? []) {
        u.mistakes.delete(id)
      }
      for (const p of delta.personalPuzzles ?? []) {
        u.personalPuzzles.set(p.id, p)
      }
      for (const [k, v] of Object.entries(delta.setKv ?? {})) {
        u.kv[k] = v
      }
      for (const k of delta.deleteKv ?? []) {
        delete u.kv[k]
      }
    },
  }
}

test('progress API returns 503 when unconfigured and 401 when unauthenticated', async () => {
  const unconf = createProgressHandler({ env: {} })
  assert.equal((await unconf(new Request('https://app.example/api/progress'))).status, 503)

  const authStore = createMemoryAuthStore()
  const progressStore = createMemoryProgressStore()
  const progress = createProgressHandler({ env: {}, authStore, progressStore })
  assert.equal((await progress(new Request('https://app.example/api/progress'))).status, 401)
})

test('progress API persists and returns all 6 buckets per user with idempotency and revision guard', async () => {
  const authStore = createMemoryAuthStore()
  const progressStore = createMemoryProgressStore()
  const auth = createAuthHandler({ env: {}, store: authStore })
  const progress = createProgressHandler({ env: {}, authStore, progressStore })

  const reg = await auth(new Request('https://app.example/api/auth?action=register', {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ email: 'u1@example.com', password: 'strong-password-123', displayName: 'U1' }),
  }))
  const cookie = reg.headers.get('set-cookie').split(';')[0]

  const post1 = await progress(new Request('https://app.example/api/progress', {
    method: 'POST',
    headers: { 'content-type': 'application/json', cookie },
    body: JSON.stringify({
      attempts: [{ attemptId: 'a1', puzzleId: 'p1', outcome: 'SOLVED', ratingDelta: 8 }],
      ratingLedger: { a1: { attemptId: 'a1', puzzleId: 'p1', delta: 8, ratingBefore: 1200, ratingAfter: 1208 } },
      progress: { p1: { puzzleId: 'p1', everSolvedIndependently: true, revision: 2 } },
      mistakes: [{ id: 'm1', fen: '6k1/5ppp/8/8/8/8/8/R5K1 w - - 0 1', bestMove: 'a1a8', source: 'puzzle' }],
      personalPuzzles: [{ id: 'pers-1', title: 'My puzzle' }],
      setKv: { 'gambit-puzzle-rating:v1': '1208', 'gambit-lessons:v1': '["l1"]' },
    }),
  }))
  assert.equal(post1.status, 200)

  // Stale revision (1 < 2) and duplicate attemptId must NOT overwrite
  await progress(new Request('https://app.example/api/progress', {
    method: 'POST',
    headers: { 'content-type': 'application/json', cookie },
    body: JSON.stringify({
      attempts: [{ attemptId: 'a1', puzzleId: 'p1', outcome: 'FAILED', ratingDelta: -99 }],
      progress: { p1: { puzzleId: 'p1', everSolvedIndependently: false, revision: 1 } },
      deleteMistakeIds: ['m1'],
      deleteKv: ['gambit-lessons:v1'],
    }),
  }))

  const got = await (await progress(new Request('https://app.example/api/progress', { headers: { cookie } }))).json()
  assert.equal(got.attempts.length, 1)
  assert.equal(got.attempts[0].outcome, 'SOLVED')
  assert.equal(got.ratingLedger.a1.delta, 8)
  assert.equal(got.progress.p1.everSolvedIndependently, true)
  assert.equal(got.mistakes.length, 0)
  assert.equal(got.personalPuzzles.length, 1)
  assert.equal(got.kv['gambit-puzzle-rating:v1'], '1208')
  assert.equal(got.kv['gambit-lessons:v1'], undefined)
})
