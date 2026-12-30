import { existsSync, readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { getDatabaseUrl } from '../api/_auth.js'

function loadEnvFile(filePath) {
  if (!existsSync(filePath)) return
  const content = readFileSync(filePath, 'utf8')
  for (const rawLine of content.split(/\r?\n/)) {
    const line = rawLine.trim()
    if (!line || line.startsWith('#')) continue
    const normalized = line.startsWith('export ') ? line.slice(7).trim() : line
    const eq = normalized.indexOf('=')
    if (eq <= 0) continue
    const key = normalized.slice(0, eq).trim()
    if (!/^[A-Za-z_][A-Za-z0-9_]*$/.test(key)) continue
    if (process.env[key]) continue
    let value = normalized.slice(eq + 1).trim()
    if (
      (value.startsWith('"') && value.endsWith('"') && value.length >= 2) ||
      (value.startsWith("'") && value.endsWith("'") && value.length >= 2)
    ) {
      value = value.slice(1, -1)
    }
    if (value) process.env[key] = value
  }
}

async function createPool(connectionString) {
  const pgModule = await import('pg')
  const Pool = pgModule.Pool ?? pgModule.default?.Pool
  const isLocal = /localhost|127\.0\.0\.1|\[::1\]/i.test(connectionString)
  const disableSsl = /sslmode=disable/i.test(connectionString)
  return new Pool({
    connectionString,
    max: 1,
    connectionTimeoutMillis: 8_000,
    ...(isLocal || disableSsl ? {} : { ssl: { rejectUnauthorized: false } }),
  })
}

async function ensureLocalDatabaseExists(connectionString) {
  let parsed
  try {
    parsed = new URL(connectionString)
  } catch {
    return false
  }
  if (!['localhost', '127.0.0.1', '[::1]', '::1'].includes(parsed.hostname.toLowerCase())) {
    return false
  }
  const dbName = decodeURIComponent(parsed.pathname.replace(/^\/+/, ''))
  if (!/^[A-Za-z0-9_-]{1,63}$/.test(dbName) || dbName === 'postgres') {
    return false
  }

  parsed.pathname = '/postgres'
  const adminPool = await createPool(parsed.toString())
  try {
    try {
      await adminPool.query(`CREATE DATABASE "${dbName}"`)
    } catch (err) {
      if (err?.code !== '42P04') throw err
    }
    console.log(`Created local database "${dbName}".`)
    return true
  } finally {
    await adminPool.end()
  }
}

async function main() {
  const root = fileURLToPath(new URL('..', import.meta.url))
  loadEnvFile(resolve(root, '.env.local'))
  loadEnvFile(resolve(root, '.env'))

  const connectionString = getDatabaseUrl(process.env)
  if (!connectionString) {
    console.error('Missing DATABASE_URL. Please set DATABASE_URL in .env.local before running npm run db:migrate.')
    process.exit(1)
  }

  const schemaSql = readFileSync(new URL('../db/schema.sql', import.meta.url), 'utf8')
  let pool = await createPool(connectionString)
  try {
    try {
      await pool.query(schemaSql)
    } catch (err) {
      if (err?.code !== '3D000') throw err
      await pool.end()
      pool = null
      const created = await ensureLocalDatabaseExists(connectionString)
      if (!created) throw err
      pool = await createPool(connectionString)
      await pool.query(schemaSql)
    }
    const { rows } = await pool.query(
      "SELECT table_name FROM information_schema.tables WHERE table_schema = 'public' ORDER BY table_name",
    )
    const tableNames = rows.map((row) => row.table_name)
    console.log(`Database migration complete (${tableNames.length} tables): ${tableNames.join(', ')}`)
  } catch (err) {
    const message = err instanceof Error ? err.message : String(err)
    console.error(`Database migration failed: ${message}`)
    process.exitCode = 1
  } finally {
    if (pool) await pool.end()
  }
}

await main()
