import { createHash, randomBytes, scryptSync, timingSafeEqual } from 'node:crypto'

export const SESSION_COOKIE_NAME = 'gambit_session'
export const SESSION_TTL_SECONDS = 30 * 24 * 60 * 60 // 30 days
const LEGACY_BEARER_RE = /^[!-~]{32,512}$/

const SCHEMA_SQL = `
CREATE TABLE IF NOT EXISTS users (
  id TEXT PRIMARY KEY,
  email TEXT NOT NULL UNIQUE,
  display_name TEXT NOT NULL,
  password_hash TEXT NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS sessions (
  id TEXT PRIMARY KEY,
  user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  expires_at TIMESTAMPTZ NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_sessions_user_id ON sessions(user_id);
CREATE INDEX IF NOT EXISTS idx_sessions_expires_at ON sessions(expires_at);

CREATE TABLE IF NOT EXISTS user_game_snapshots (
  user_id TEXT PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE,
  revision BIGINT NOT NULL DEFAULT 0,
  games_json TEXT NOT NULL DEFAULT '[]',
  deleted BOOLEAN NOT NULL DEFAULT FALSE,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS user_puzzle_attempts (
  user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  attempt_id TEXT NOT NULL,
  puzzle_id TEXT NOT NULL,
  content_version TEXT NOT NULL DEFAULT '1',
  session_id TEXT NOT NULL DEFAULT 'default',
  mode TEXT NOT NULL DEFAULT 'rated',
  outcome TEXT,
  moves_json TEXT NOT NULL DEFAULT '[]',
  wrong_move_count INT NOT NULL DEFAULT 0,
  hint_count INT NOT NULL DEFAULT 0,
  solution_revealed BOOLEAN NOT NULL DEFAULT FALSE,
  independent_first_correct BOOLEAN,
  active_duration_ms INT,
  rating_policy_version TEXT NOT NULL DEFAULT 'v2-independent-first',
  rating_delta INT NOT NULL DEFAULT 0,
  rated_eligible BOOLEAN NOT NULL DEFAULT FALSE,
  started_at TIMESTAMPTZ NOT NULL,
  finished_at TIMESTAMPTZ,
  PRIMARY KEY (user_id, attempt_id)
);

CREATE INDEX IF NOT EXISTS idx_user_puzzle_attempts_puzzle ON user_puzzle_attempts(user_id, puzzle_id);

CREATE TABLE IF NOT EXISTS user_puzzle_progress (
  user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  puzzle_id TEXT NOT NULL,
  latest_outcome TEXT,
  ever_solved_independently BOOLEAN NOT NULL DEFAULT FALSE,
  attempts INT NOT NULL DEFAULT 0,
  independent_solves INT NOT NULL DEFAULT 0,
  assisted_solves INT NOT NULL DEFAULT 0,
  failed_attempts INT NOT NULL DEFAULT 0,
  first_solved_at TIMESTAMPTZ,
  last_solved_at TIMESTAMPTZ,
  last_attempt_at TIMESTAMPTZ,
  mastery_state TEXT NOT NULL DEFAULT 'NEW',
  is_favorite BOOLEAN NOT NULL DEFAULT FALSE,
  revision INT NOT NULL DEFAULT 0,
  PRIMARY KEY (user_id, puzzle_id)
);

CREATE TABLE IF NOT EXISTS user_rating_ledger (
  user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  attempt_id TEXT NOT NULL,
  puzzle_id TEXT NOT NULL,
  mode TEXT NOT NULL,
  rating_policy_version TEXT NOT NULL,
  rating_before INT NOT NULL,
  rating_after INT NOT NULL,
  delta INT NOT NULL,
  at TIMESTAMPTZ NOT NULL,
  PRIMARY KEY (user_id, attempt_id)
);

CREATE TABLE IF NOT EXISTS user_srs_mistakes (
  user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  mistake_id TEXT NOT NULL,
  fen TEXT NOT NULL,
  best_move TEXT NOT NULL,
  played_move TEXT,
  loss_cp INT,
  source TEXT NOT NULL,
  source_game_id TEXT,
  source_ply INT,
  puzzle_id TEXT,
  objective TEXT,
  scheduler_version TEXT,
  label TEXT,
  interval_days DOUBLE PRECISION NOT NULL DEFAULT 0,
  ease DOUBLE PRECISION NOT NULL DEFAULT 2.5,
  repetitions INT NOT NULL DEFAULT 0,
  due_at BIGINT NOT NULL DEFAULT 0,
  mastered BOOLEAN NOT NULL DEFAULT FALSE,
  created_at BIGINT NOT NULL DEFAULT 0,
  last_reviewed_at BIGINT,
  PRIMARY KEY (user_id, mistake_id)
);

CREATE INDEX IF NOT EXISTS idx_user_srs_mistakes_due ON user_srs_mistakes(user_id, due_at);

CREATE TABLE IF NOT EXISTS user_personal_puzzles (
  user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  puzzle_id TEXT NOT NULL,
  payload_json TEXT NOT NULL,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  PRIMARY KEY (user_id, puzzle_id)
);

CREATE TABLE IF NOT EXISTS user_state_kv (
  user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  state_key TEXT NOT NULL,
  value_json TEXT NOT NULL,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  PRIMARY KEY (user_id, state_key)
);
`

const poolCache = new Map()
const schemaReady = new WeakMap()

export function getDatabaseUrl(env = process.env) {
  return env.DATABASE_URL || env.POSTGRES_URL || env.POSTGRES_PRISMA_URL || ''
}

export async function getPgPool(env = process.env) {
  const connectionString = getDatabaseUrl(env)
  if (!connectionString) return null
  if (poolCache.has(connectionString)) return poolCache.get(connectionString)

  const pgModule = await import('pg')
  const Pool = pgModule.Pool ?? pgModule.default?.Pool
  const isLocal = /localhost|127\.0\.0\.1|\[::1\]/i.test(connectionString)
  const disableSsl = /sslmode=disable/i.test(connectionString)
  const pool = new Pool({
    connectionString,
    max: 5,
    idleTimeoutMillis: 10_000,
    connectionTimeoutMillis: 8_000,
    ...(isLocal || disableSsl ? {} : { ssl: { rejectUnauthorized: false } }),
  })
  poolCache.set(connectionString, pool)
  return pool
}

export async function ensureAuthSchema(pool) {
  if (!pool) return
  if (schemaReady.get(pool)) return schemaReady.get(pool)
  const promise = pool.query(SCHEMA_SQL).catch((err) => {
    schemaReady.delete(pool)
    throw err
  })
  schemaReady.set(pool, promise)
  return promise
}

export function hashPassword(password) {
  const salt = randomBytes(16)
  const derived = scryptSync(String(password), salt, 64)
  return `scrypt$${salt.toString('hex')}$${derived.toString('hex')}`
}

export function verifyPassword(password, storedHash) {
  if (typeof storedHash !== 'string') return false
  const parts = storedHash.split('$')
  if (parts.length !== 3 || parts[0] !== 'scrypt') return false
  const [, saltHex, hashHex] = parts
  if (!/^[a-f0-9]{32}$/.test(saltHex) || !/^[a-f0-9]{128}$/.test(hashHex)) return false
  const derived = scryptSync(String(password), Buffer.from(saltHex, 'hex'), 64)
  const expected = Buffer.from(hashHex, 'hex')
  if (derived.byteLength !== expected.byteLength) return false
  return timingSafeEqual(derived, expected)
}

export function createSessionToken() {
  return randomBytes(32).toString('base64url')
}

export function hashSessionToken(rawToken) {
  return createHash('sha256').update(String(rawToken)).digest('hex')
}

export function getHeader(request, name) {
  const headers = request?.headers
  if (!headers) return ''
  if (typeof headers.get === 'function') {
    return headers.get(name) ?? ''
  }
  const value = headers[name.toLowerCase()]
  return Array.isArray(value) ? (value[0] ?? '') : (value ?? '')
}

export function parseCookie(cookieHeader, name) {
  if (typeof cookieHeader !== 'string' || !cookieHeader) return ''
  for (const part of cookieHeader.split(';')) {
    const eq = part.indexOf('=')
    if (eq <= 0) continue
    const key = part.slice(0, eq).trim()
    if (key === name) {
      return decodeURIComponent(part.slice(eq + 1).trim())
    }
  }
  return ''
}

export function isSecureRequest(request) {
  const proto = getHeader(request, 'x-forwarded-proto')
  if (proto) return proto.split(',')[0].trim().toLowerCase() === 'https'
  const url = typeof request?.url === 'string' ? request.url : ''
  if (url.startsWith('https://')) return true
  const origin = getHeader(request, 'origin')
  if (origin.startsWith('https://')) return true
  return false
}

export function buildSessionCookie(rawToken, { secure = true, maxAgeSeconds = SESSION_TTL_SECONDS } = {}) {
  const parts = [
    `${SESSION_COOKIE_NAME}=${encodeURIComponent(rawToken)}`,
    'Path=/',
    'HttpOnly',
    'SameSite=Lax',
    `Max-Age=${Math.max(0, Math.floor(maxAgeSeconds))}`,
  ]
  if (secure) parts.push('Secure')
  return parts.join('; ')
}

export function matchesLegacyBearer(header, token) {
  const match = /^Bearer ([!-~]{1,512})$/i.exec(header ?? '')
  if (!match || !LEGACY_BEARER_RE.test(token ?? '')) return false
  const digest = (value) => createHash('sha256').update(value).digest()
  return timingSafeEqual(digest(match[1]), digest(token))
}

export function createPgAuthStore(env = process.env) {
  return {
    async findUserByEmail(email) {
      const pool = await getPgPool(env)
      if (!pool) return null
      await ensureAuthSchema(pool)
      const res = await pool.query(
        'SELECT id, email, display_name, password_hash FROM users WHERE email = $1 LIMIT 1',
        [email],
      )
      const row = res.rows[0]
      if (!row) return null
      return {
        id: row.id,
        email: row.email,
        displayName: row.display_name,
        passwordHash: row.password_hash,
      }
    },
    async createUser({ id, email, displayName, passwordHash }) {
      const pool = await getPgPool(env)
      if (!pool) throw new Error('auth_not_configured')
      await ensureAuthSchema(pool)
      const res = await pool.query(
        `INSERT INTO users (id, email, display_name, password_hash)
         VALUES ($1, $2, $3, $4)
         RETURNING id, email, display_name`,
        [id, email, displayName, passwordHash],
      )
      const row = res.rows[0]
      return { id: row.id, email: row.email, displayName: row.display_name }
    },
    async createSession({ tokenHash, userId, expiresAt }) {
      const pool = await getPgPool(env)
      if (!pool) throw new Error('auth_not_configured')
      await ensureAuthSchema(pool)
      await pool.query(
        'INSERT INTO sessions (id, user_id, expires_at) VALUES ($1, $2, $3)',
        [tokenHash, userId, expiresAt.toISOString()],
      )
    },
    async getSessionUser(tokenHash) {
      const pool = await getPgPool(env)
      if (!pool) return null
      await ensureAuthSchema(pool)
      const res = await pool.query(
        `SELECT u.id, u.email, u.display_name, s.expires_at
         FROM sessions s
         JOIN users u ON u.id = s.user_id
         WHERE s.id = $1 AND s.expires_at > NOW()
         LIMIT 1`,
        [tokenHash],
      )
      const row = res.rows[0]
      if (!row) return null
      return { id: row.id, email: row.email, displayName: row.display_name }
    },
    async deleteSession(tokenHash) {
      const pool = await getPgPool(env)
      if (!pool) return
      await ensureAuthSchema(pool)
      await pool.query('DELETE FROM sessions WHERE id = $1', [tokenHash])
    },
  }
}

export function isAuthConfigured({ env = process.env, store } = {}) {
  return Boolean(store || getDatabaseUrl(env) || LEGACY_BEARER_RE.test(env.GAMBIT_ACCESS_TOKEN ?? ''))
}

export async function authenticateRequest(request, { env = process.env, store } = {}) {
  const hasDbAuth = Boolean(store || getDatabaseUrl(env))
  const hasLegacyToken = LEGACY_BEARER_RE.test(env.GAMBIT_ACCESS_TOKEN ?? '')
  if (!hasDbAuth && !hasLegacyToken) {
    return { ok: false, configured: false }
  }

  // 1) Prefer PostgreSQL HttpOnly session cookie
  if (hasDbAuth) {
    const rawCookie = parseCookie(getHeader(request, 'cookie'), SESSION_COOKIE_NAME)
    if (rawCookie && rawCookie.length >= 20 && rawCookie.length <= 200) {
      const authStore = store ?? createPgAuthStore(env)
      const user = await authStore.getSessionUser(hashSessionToken(rawCookie))
      if (user) {
        return { ok: true, method: 'session', user }
      }
    }
  }

  // 2) Optional legacy Bearer fallback only when GAMBIT_ACCESS_TOKEN is explicitly configured
  if (hasLegacyToken && matchesLegacyBearer(getHeader(request, 'authorization'), env.GAMBIT_ACCESS_TOKEN)) {
    return {
      ok: true,
      method: 'legacy-bearer',
      user: { id: 'legacy', email: 'legacy@local', displayName: 'Owner' },
    }
  }

  return { ok: false, configured: true }
}

export function createPgSyncStore(env = process.env) {
  return {
    async getSnapshot(userId) {
      const pool = await getPgPool(env)
      if (!pool) throw new Error('storage_unavailable')
      await ensureAuthSchema(pool)
      const res = await pool.query(
        'SELECT revision, games_json, deleted FROM user_game_snapshots WHERE user_id = $1 LIMIT 1',
        [userId],
      )
      const row = res.rows[0]
      if (!row) return { revision: 0, games: [], deleted: false }
      return {
        revision: Number(row.revision),
        games: JSON.parse(row.games_json),
        deleted: Boolean(row.deleted),
      }
    },
    async compareAndSetSnapshot(userId, expectedRevision, games, deleted) {
      const pool = await getPgPool(env)
      if (!pool) throw new Error('storage_unavailable')
      await ensureAuthSchema(pool)
      const nextRevision = expectedRevision + 1
      const gamesJson = JSON.stringify(games)

      if (expectedRevision === 0) {
        const inserted = await pool.query(
          `INSERT INTO user_game_snapshots (user_id, revision, games_json, deleted, updated_at)
           VALUES ($1, $2, $3, $4, NOW())
           ON CONFLICT (user_id) DO NOTHING
           RETURNING revision`,
          [userId, nextRevision, gamesJson, deleted],
        )
        if (inserted.rows[0]) {
          return { accepted: true, revision: nextRevision }
        }
        const cur = await pool.query(
          'SELECT revision FROM user_game_snapshots WHERE user_id = $1 LIMIT 1',
          [userId],
        )
        return { accepted: false, revision: Number(cur.rows[0]?.revision ?? 0) }
      }

      const updated = await pool.query(
        `UPDATE user_game_snapshots
         SET revision = $1, games_json = $2, deleted = $3, updated_at = NOW()
         WHERE user_id = $4 AND revision = $5
         RETURNING revision`,
        [nextRevision, gamesJson, deleted, userId, expectedRevision],
      )
      if (updated.rows[0]) {
        return { accepted: true, revision: nextRevision }
      }
      const cur = await pool.query(
        'SELECT revision FROM user_game_snapshots WHERE user_id = $1 LIMIT 1',
        [userId],
      )
      return { accepted: false, revision: Number(cur.rows[0]?.revision ?? 0) }
    },
  }
}

export function createPgProgressStore(env = process.env) {
  return {
    async loadAll(userId) {
      const pool = await getPgPool(env)
      if (!pool) throw new Error('storage_unavailable')
      await ensureAuthSchema(pool)

      const [attemptsRes, progressRes, ledgerRes, mistakesRes, personalRes, kvRes] = await Promise.all([
        pool.query('SELECT * FROM user_puzzle_attempts WHERE user_id = $1', [userId]),
        pool.query('SELECT * FROM user_puzzle_progress WHERE user_id = $1', [userId]),
        pool.query('SELECT * FROM user_rating_ledger WHERE user_id = $1 ORDER BY at ASC', [userId]),
        pool.query('SELECT * FROM user_srs_mistakes WHERE user_id = $1', [userId]),
        pool.query('SELECT puzzle_id, payload_json FROM user_personal_puzzles WHERE user_id = $1', [userId]),
        pool.query('SELECT state_key, value_json FROM user_state_kv WHERE user_id = $1', [userId]),
      ])

      const attempts = attemptsRes.rows.map((r) => ({
        attemptId: r.attempt_id,
        profileId: 'local',
        puzzleId: r.puzzle_id,
        contentVersion: r.content_version,
        sessionId: r.session_id,
        mode: r.mode,
        state: 'FINALIZED',
        outcome: r.outcome ?? undefined,
        startedAt: new Date(r.started_at).toISOString(),
        finishedAt: r.finished_at ? new Date(r.finished_at).toISOString() : undefined,
        movesUci: JSON.parse(r.moves_json || '[]'),
        wrongMoveCount: Number(r.wrong_move_count ?? 0),
        hintCount: Number(r.hint_count ?? 0),
        solutionRevealed: Boolean(r.solution_revealed),
        independentFirstCorrect: r.independent_first_correct === null ? undefined : Boolean(r.independent_first_correct),
        activeDurationMs: r.active_duration_ms === null ? undefined : Number(r.active_duration_ms),
        ratingPolicyVersion: r.rating_policy_version,
        ratingDelta: Number(r.rating_delta ?? 0),
        ratedEligible: Boolean(r.rated_eligible),
      }))

      const progress = {}
      for (const r of progressRes.rows) {
        progress[r.puzzle_id] = {
          profileId: 'local',
          puzzleId: r.puzzle_id,
          latestOutcome: r.latest_outcome ?? undefined,
          everSolvedIndependently: Boolean(r.ever_solved_independently),
          attempts: Number(r.attempts ?? 0),
          independentSolves: Number(r.independent_solves ?? 0),
          assistedSolves: Number(r.assisted_solves ?? 0),
          failedAttempts: Number(r.failed_attempts ?? 0),
          firstSolvedAt: r.first_solved_at ? new Date(r.first_solved_at).toISOString() : undefined,
          lastSolvedAt: r.last_solved_at ? new Date(r.last_solved_at).toISOString() : undefined,
          lastAttemptAt: r.last_attempt_at ? new Date(r.last_attempt_at).toISOString() : undefined,
          masteryState: r.mastery_state,
          isFavorite: Boolean(r.is_favorite),
          revision: Number(r.revision ?? 0),
        }
      }

      const ratingLedger = {}
      for (const r of ledgerRes.rows) {
        ratingLedger[r.attempt_id] = {
          attemptId: r.attempt_id,
          puzzleId: r.puzzle_id,
          mode: r.mode,
          ratingPolicyVersion: r.rating_policy_version,
          ratingBefore: Number(r.rating_before),
          ratingAfter: Number(r.rating_after),
          delta: Number(r.delta),
          at: new Date(r.at).toISOString(),
        }
      }

      const mistakes = mistakesRes.rows.map((r) => ({
        id: r.mistake_id,
        fen: r.fen,
        bestMove: r.best_move,
        playedMove: r.played_move ?? undefined,
        lossCp: r.loss_cp === null ? undefined : Number(r.loss_cp),
        source: r.source,
        sourceGameId: r.source_game_id ?? undefined,
        sourcePly: r.source_ply === null ? undefined : Number(r.source_ply),
        puzzleId: r.puzzle_id ?? undefined,
        objective: r.objective ?? undefined,
        schedulerVersion: r.scheduler_version ?? undefined,
        label: r.label ?? undefined,
        intervalDays: Number(r.interval_days ?? 0),
        ease: Number(r.ease ?? 2.5),
        repetitions: Number(r.repetitions ?? 0),
        dueAt: Number(r.due_at ?? 0),
        mastered: Boolean(r.mastered),
        createdAt: Number(r.created_at ?? 0),
        lastReviewedAt: r.last_reviewed_at === null ? undefined : Number(r.last_reviewed_at),
      }))

      const personalPuzzles = personalRes.rows.map((r) => JSON.parse(r.payload_json))
      const kv = {}
      for (const r of kvRes.rows) {
        kv[r.state_key] = r.value_json
      }

      return { attempts, progress, ratingLedger, mistakes, personalPuzzles, kv }
    },

    async applyDelta(userId, delta) {
      const pool = await getPgPool(env)
      if (!pool) throw new Error('storage_unavailable')
      await ensureAuthSchema(pool)
      const client = await pool.connect()
      try {
        await client.query('BEGIN')

        for (const a of delta.attempts ?? []) {
          if (!a || typeof a.attemptId !== 'string' || typeof a.puzzleId !== 'string') continue
          await client.query(
            `INSERT INTO user_puzzle_attempts (
              user_id, attempt_id, puzzle_id, content_version, session_id, mode, outcome,
              moves_json, wrong_move_count, hint_count, solution_revealed, independent_first_correct,
              active_duration_ms, rating_policy_version, rating_delta, rated_eligible, started_at, finished_at
            ) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,$16,$17,$18)
            ON CONFLICT (user_id, attempt_id) DO NOTHING`,
            [
              userId,
              a.attemptId,
              a.puzzleId,
              a.contentVersion ?? '1',
              a.sessionId ?? 'default',
              a.mode ?? 'rated',
              a.outcome ?? null,
              JSON.stringify(Array.isArray(a.movesUci) ? a.movesUci : []),
              Number(a.wrongMoveCount ?? 0),
              Number(a.hintCount ?? 0),
              Boolean(a.solutionRevealed),
              a.independentFirstCorrect === undefined ? null : Boolean(a.independentFirstCorrect),
              a.activeDurationMs === undefined ? null : Math.round(Number(a.activeDurationMs)),
              a.ratingPolicyVersion ?? 'v2-independent-first',
              Number(a.ratingDelta ?? 0),
              Boolean(a.ratedEligible),
              a.startedAt ?? new Date().toISOString(),
              a.finishedAt ?? null,
            ],
          )
        }

        for (const entry of Object.values(delta.ratingLedger ?? {})) {
          if (!entry || typeof entry.attemptId !== 'string') continue
          await client.query(
            `INSERT INTO user_rating_ledger (
              user_id, attempt_id, puzzle_id, mode, rating_policy_version,
              rating_before, rating_after, delta, at
            ) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9)
            ON CONFLICT (user_id, attempt_id) DO NOTHING`,
            [
              userId,
              entry.attemptId,
              entry.puzzleId,
              entry.mode ?? 'rated',
              entry.ratingPolicyVersion ?? 'v2-independent-first',
              Math.round(Number(entry.ratingBefore ?? 1200)),
              Math.round(Number(entry.ratingAfter ?? 1200)),
              Math.round(Number(entry.delta ?? 0)),
              entry.at ?? new Date().toISOString(),
            ],
          )
        }

        for (const [puzzleId, p] of Object.entries(delta.progress ?? {})) {
          if (!p || typeof puzzleId !== 'string') continue
          await client.query(
            `INSERT INTO user_puzzle_progress (
              user_id, puzzle_id, latest_outcome, ever_solved_independently, attempts,
              independent_solves, assisted_solves, failed_attempts, first_solved_at,
              last_solved_at, last_attempt_at, mastery_state, is_favorite, revision
            ) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14)
            ON CONFLICT (user_id, puzzle_id) DO UPDATE SET
              latest_outcome = EXCLUDED.latest_outcome,
              ever_solved_independently = user_puzzle_progress.ever_solved_independently OR EXCLUDED.ever_solved_independently,
              attempts = GREATEST(user_puzzle_progress.attempts, EXCLUDED.attempts),
              independent_solves = GREATEST(user_puzzle_progress.independent_solves, EXCLUDED.independent_solves),
              assisted_solves = GREATEST(user_puzzle_progress.assisted_solves, EXCLUDED.assisted_solves),
              failed_attempts = GREATEST(user_puzzle_progress.failed_attempts, EXCLUDED.failed_attempts),
              first_solved_at = COALESCE(user_puzzle_progress.first_solved_at, EXCLUDED.first_solved_at),
              last_solved_at = GREATEST(user_puzzle_progress.last_solved_at, EXCLUDED.last_solved_at),
              last_attempt_at = GREATEST(user_puzzle_progress.last_attempt_at, EXCLUDED.last_attempt_at),
              mastery_state = EXCLUDED.mastery_state,
              is_favorite = EXCLUDED.is_favorite,
              revision = EXCLUDED.revision
            WHERE user_puzzle_progress.revision <= EXCLUDED.revision`,
            [
              userId,
              puzzleId,
              p.latestOutcome ?? null,
              Boolean(p.everSolvedIndependently),
              Number(p.attempts ?? 0),
              Number(p.independentSolves ?? 0),
              Number(p.assistedSolves ?? 0),
              Number(p.failedAttempts ?? 0),
              p.firstSolvedAt ?? null,
              p.lastSolvedAt ?? null,
              p.lastAttemptAt ?? null,
              p.masteryState ?? 'NEW',
              Boolean(p.isFavorite),
              Number(p.revision ?? 0),
            ],
          )
        }

        for (const m of delta.mistakes ?? []) {
          if (!m || typeof m.id !== 'string' || typeof m.fen !== 'string' || typeof m.bestMove !== 'string') continue
          await client.query(
            `INSERT INTO user_srs_mistakes (
              user_id, mistake_id, fen, best_move, played_move, loss_cp, source,
              source_game_id, source_ply, puzzle_id, objective, scheduler_version,
              label, interval_days, ease, repetitions, due_at, mastered, created_at, last_reviewed_at
            ) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,$16,$17,$18,$19,$20)
            ON CONFLICT (user_id, mistake_id) DO UPDATE SET
              played_move = EXCLUDED.played_move,
              loss_cp = EXCLUDED.loss_cp,
              source_game_id = COALESCE(EXCLUDED.source_game_id, user_srs_mistakes.source_game_id),
              source_ply = COALESCE(EXCLUDED.source_ply, user_srs_mistakes.source_ply),
              puzzle_id = COALESCE(EXCLUDED.puzzle_id, user_srs_mistakes.puzzle_id),
              objective = COALESCE(EXCLUDED.objective, user_srs_mistakes.objective),
              label = COALESCE(EXCLUDED.label, user_srs_mistakes.label),
              interval_days = EXCLUDED.interval_days,
              ease = EXCLUDED.ease,
              repetitions = EXCLUDED.repetitions,
              due_at = EXCLUDED.due_at,
              mastered = EXCLUDED.mastered,
              last_reviewed_at = EXCLUDED.last_reviewed_at`,
            [
              userId,
              m.id,
              m.fen,
              m.bestMove,
              m.playedMove ?? null,
              m.lossCp === undefined ? null : Math.round(Number(m.lossCp)),
              m.source ?? 'puzzle',
              m.sourceGameId ?? null,
              m.sourcePly === undefined ? null : Math.round(Number(m.sourcePly)),
              m.puzzleId ?? null,
              m.objective ?? null,
              m.schedulerVersion ?? 'sm2-v1',
              m.label ?? null,
              Number(m.intervalDays ?? 0),
              Number(m.ease ?? 2.5),
              Math.round(Number(m.repetitions ?? 0)),
              Math.round(Number(m.dueAt ?? 0)),
              Boolean(m.mastered),
              Math.round(Number(m.createdAt ?? 0)),
              m.lastReviewedAt === undefined ? null : Math.round(Number(m.lastReviewedAt)),
            ],
          )
        }

        for (const id of delta.deleteMistakeIds ?? []) {
          if (typeof id !== 'string') continue
          await client.query('DELETE FROM user_srs_mistakes WHERE user_id = $1 AND mistake_id = $2', [userId, id])
        }

        for (const p of delta.personalPuzzles ?? []) {
          if (!p || typeof p.id !== 'string') continue
          await client.query(
            `INSERT INTO user_personal_puzzles (user_id, puzzle_id, payload_json, updated_at)
             VALUES ($1, $2, $3, NOW())
             ON CONFLICT (user_id, puzzle_id) DO UPDATE SET
               payload_json = EXCLUDED.payload_json,
               updated_at = NOW()`,
            [userId, p.id, JSON.stringify(p)],
          )
        }

        for (const [key, val] of Object.entries(delta.setKv ?? {})) {
          if (typeof key !== 'string' || typeof val !== 'string' || key.length > 160) continue
          await client.query(
            `INSERT INTO user_state_kv (user_id, state_key, value_json, updated_at)
             VALUES ($1, $2, $3, NOW())
             ON CONFLICT (user_id, state_key) DO UPDATE SET
               value_json = EXCLUDED.value_json,
               updated_at = NOW()`,
            [userId, key, val],
          )
        }

        for (const key of delta.deleteKv ?? []) {
          if (typeof key !== 'string') continue
          await client.query('DELETE FROM user_state_kv WHERE user_id = $1 AND state_key = $2', [userId, key])
        }

        await client.query('COMMIT')
      } catch (err) {
        await client.query('ROLLBACK').catch(() => {})
        throw err
      } finally {
        client.release()
      }
    },
  }
}
