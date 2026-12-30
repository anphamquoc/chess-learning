import assert from 'node:assert/strict'
import { test } from 'node:test'
import { createCoachHandler } from '../api/coach.js'

const env = { OPENAI_API_KEY: 'test-server-key', GAMBIT_ACCESS_TOKEN: 'a'.repeat(64) }
const fen = 'rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1'
const context = {
  fen,
  bestMove: 'e2e4',
  playedMove: 'd2d4',
  beforeScore: { kind: 'cp', value: 24 },
  afterScore: { kind: 'cp', value: -15 },
  prompt: 'What changed?',
}

function request(body = context, headers = {}) {
  return {
    method: 'POST',
    body,
    headers: {
      origin: 'https://gambit.example',
      host: 'gambit.example',
      'content-type': 'application/json',
      authorization: `Bearer ${env.GAMBIT_ACCESS_TOKEN}`,
      ...headers,
    },
  }
}

function response() {
  return {
    headers: new Map(),
    setHeader(name, value) {
      this.headers.set(name, value)
    },
    end(value) {
      this.body = JSON.parse(value)
    },
  }
}

const verified = async () => ({ bestSan: 'e4', playedSan: 'd4' })

test('proxies only structured coach context and extracts text from a completed Responses API result', async () => {
  const result = response()
  const handler = createCoachHandler({
    env,
    verifyPosition: verified,
    fetchResponse: async (url, options) => {
      assert.equal(url, 'https://api.openai.com/v1/responses')
      assert.equal(options.headers.Authorization, 'Bearer test-server-key')
      const payload = JSON.parse(options.body)
      assert.equal(payload.model, 'gpt-5.4-mini')
      assert.equal(payload.store, false)
      assert.equal(payload.tools, undefined)
      assert.equal(JSON.parse(payload.input).playedSan, 'd4')
      assert.equal(JSON.parse(payload.input).bestMove, 'e2e4')
      assert.equal(JSON.parse(payload.input).afterScore.value, -15)
      assert.ok(!options.body.includes(env.GAMBIT_ACCESS_TOKEN))
      return Response.json({
        status: 'completed',
        output: [
          { type: 'reasoning', summary: [] },
          { type: 'message', content: [{ type: 'output_text', text: 'Keep developing pieces.' }] },
        ],
      })
    },
  })

  await handler(request(), result)
  assert.equal(result.statusCode, 200)
  assert.equal(result.headers.get('Cache-Control'), 'no-store')
  assert.deepEqual(result.body, { text: 'Keep developing pieces.' })
})

test('declines non-POST requests, cross-origin requests and bad bearer tokens before any upstream work', async () => {
  const handler = createCoachHandler({
    env,
    verifyPosition: async () => assert.fail('position verification should not run'),
    fetchResponse: async () => assert.fail('upstream should not run'),
  })
  const bad = [
    [{ ...request(), method: 'GET' }, 405],
    [request(context, { origin: 'https://other.example' }), 403],
    [request(context, { 'sec-fetch-site': 'cross-site' }), 403],
    [request(context, { authorization: `Bearer ${'b'.repeat(64)}` }), 401],
    [request(context, { 'content-type': 'text/plain' }), 415],
  ]

  for (const [incoming, expected] of bad) {
    const outgoing = response()
    await handler(incoming, outgoing)
    assert.equal(outgoing.statusCode, expected)
  }
})

test('validates the body limits, move shape, after-score context and legal moves', async () => {
  const handler = createCoachHandler({
    env,
    verifyPosition: async () => null,
    fetchResponse: async () => assert.fail('upstream should not run'),
  })
  const bad = [
    [request({ ...context, prompt: 'x'.repeat(601) }), 400],
    [request({ ...context, tools: ['web_search'] }), 400],
    [request({ ...context, bestMove: 'go infinite' }), 400],
    [request({ ...context, afterScore: { kind: 'mate', value: 2000 } }), 400],
    [request({ ...context, playedMove: undefined }), 400],
    [request(context, { 'content-length': '4097' }), 413],
    [request({ ...context, bestMove: 'e2e5' }), 400],
  ]

  for (const [incoming, expected] of bad) {
    const outgoing = response()
    await handler(incoming, outgoing)
    assert.equal(outgoing.statusCode, expected)
  }
})

test('sanitizes upstream errors and reports absent server configuration', async () => {
  const disconnected = response()
  await createCoachHandler({ env: {} })(request(), disconnected)
  assert.equal(disconnected.statusCode, 503)

  const outgoing = response()
  const handler = createCoachHandler({
    env,
    verifyPosition: verified,
    fetchResponse: async () => Response.json({ error: 'internal details' }, { status: 400 }),
  })
  await handler(request(), outgoing)
  assert.equal(outgoing.statusCode, 502)
  assert.ok(!outgoing.body.error.includes('internal details'))
})

test('limits coach requests per running server instance', async () => {
  const handler = createCoachHandler({
    env,
    verifyPosition: verified,
    now: () => 0,
    fetchResponse: async () => new Response('', { status: 500 }),
  })
  for (let count = 0; count < 10; count += 1) await handler(request(), response())
  const limited = response()
  await handler(request(), limited)
  assert.equal(limited.statusCode, 429)
  assert.equal(limited.headers.get('Retry-After'), '60')
})
