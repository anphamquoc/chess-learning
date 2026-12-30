import assert from 'node:assert/strict'
import { test } from 'node:test'
import { createSyncHandler } from '../api/sync.js'

const accessToken = 'private-test-token-with-at-least-32-characters'
const env = {
  GAMBIT_ACCESS_TOKEN: accessToken,
  UPSTASH_REDIS_REST_TOKEN: 'redis-test-token',
  UPSTASH_REDIS_REST_URL: 'https://redis.example.test',
}
const game = {
  id: 'example-game',
  createdAt: '2026-12-01T00:00:00.000Z',
  updatedAt: '2026-12-01T00:00:01.000Z',
  moves: [{ from: 'e2', to: 'e4' }],
}

function request(method, body, token = accessToken) {
  return new Request('https://gambit.example.test/api/sync', {
    method,
    headers: { authorization: `Bearer ${token}`, 'content-type': 'application/json' },
    body: body === undefined ? undefined : JSON.stringify(body),
  })
}

function fakeRedis() {
  let state = [null, null, null]
  const calls = []
  const fetchImpl = async (url, options) => {
    assert.equal(url.origin, env.UPSTASH_REDIS_REST_URL)
    assert.equal(options.headers.authorization, `Bearer ${env.UPSTASH_REDIS_REST_TOKEN}`)
    assert.equal(options.redirect, 'error')
    const command = JSON.parse(options.body)
    calls.push(command[0])
    if (command[0] === 'HMGET') return Response.json({ result: state })
    assert.equal(command[0], 'EVAL')
    assert.equal(command[2], '1')
    const [, , , , oldRevision, newRevision, games, deleted] = command
    const revision = state[0] ?? '0'
    if (revision !== oldRevision) return Response.json({ result: [0, revision] })
    state = [newRevision, games, deleted]
    return Response.json({ result: [1, newRevision] })
  }
  return { handler: createSyncHandler({ env, fetchImpl }), calls }
}

test('sync authorizes before storage and disables caching', async () => {
  const { handler, calls } = fakeRedis()
  const denied = await handler(request('GET', undefined, 'wrong-token'))
  assert.equal(denied.status, 401)
  assert.equal(denied.headers.get('cache-control'), 'no-store')
  assert.deepEqual(calls, [])
  const disabled = await createSyncHandler({ env: {} })(request('GET'))
  assert.equal(disabled.status, 503)
})

test('fresh store is empty and two writes with the same revision cannot both succeed', async () => {
  const { handler, calls } = fakeRedis()
  assert.deepEqual(await (await handler(request('GET'))).json(), { revision: 0, games: [], deleted: false })
  const results = await Promise.all([
    handler(request('PUT', { revision: 0, games: [game] })),
    handler(request('PUT', { revision: 0, games: [] })),
  ])
  assert.deepEqual(results.map((response) => response.status).sort(), [200, 409])
  assert.deepEqual(await results.find((response) => response.status === 409).json(), { error: 'revision_conflict', revision: 1 })
  const accepted = await results.find((response) => response.status === 200).json()
  assert.deepEqual(await (await handler(request('GET'))).json(), accepted)
  assert.deepEqual(calls, ['HMGET', 'EVAL', 'EVAL', 'HMGET'])
})

test('conditional deletion leaves a tombstone and rejects a stale upload', async () => {
  const { handler } = fakeRedis()
  assert.equal((await handler(request('PUT', { revision: 0, games: [game] }))).status, 200)
  assert.equal((await handler(request('DELETE', { revision: 0 }))).status, 409)
  const erased = await handler(request('DELETE', { revision: 1 }))
  assert.deepEqual(await erased.json(), { revision: 2, games: [], deleted: true })
  assert.equal((await handler(request('PUT', { revision: 1, games: [game] }))).status, 409)
  assert.deepEqual(await (await handler(request('GET'))).json(), { revision: 2, games: [], deleted: true })
})

test('malformed, oversized and duplicate records do not reach storage', async () => {
  const { handler, calls } = fakeRedis()
  const invalidSnapshots = [
    { revision: -1, games: [] },
    { revision: 0, games: [game, game] },
    { revision: 0, games: [{ ...game, createdAt: '2026-02-30T00:00:00.000Z' }] },
    { revision: 0, games: [{ ...game, moves: [{ from: 'e2', to: 'z4' }] }] },
    { revision: 0, games: [{ ...game, clock: { remaining: { w: -1, b: 1 }, startedAt: null, incrementMs: 0 } }] },
  ]
  for (const snapshot of invalidSnapshots) {
    assert.equal((await handler(request('PUT', snapshot))).status, 400)
  }
  const large = await handler(request('PUT', { revision: 0, games: [], extra: 'x'.repeat(1_048_576) }))
  assert.equal(large.status, 413)
  const malformed = await handler(new Request('https://gambit.example.test/api/sync', {
    method: 'PUT', headers: { authorization: `Bearer ${accessToken}`, 'content-type': 'application/json' }, body: '{',
  }))
  assert.equal(malformed.status, 400)
  assert.deepEqual(calls, [])
})

test('an upstream failure exposes no service error text', async () => {
  const handler = createSyncHandler({ env, fetchImpl: async () => Response.json({ error: 'private upstream details' }) })
  const response = await handler(request('GET'))
  assert.equal(response.status, 502)
  assert.deepEqual(await response.json(), { error: 'storage_unavailable' })
})
