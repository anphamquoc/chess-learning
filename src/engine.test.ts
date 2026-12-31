import { afterEach, describe, expect, it, vi } from 'vitest'
import { createEngine, EngineError, engineVersion, localizeEngineError } from './engine'

const startingFen = 'rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1'

function fakeWorker() {
  return {
    onmessage: null as ((event: MessageEvent) => void) | null,
    onerror: null as ((event: ErrorEvent) => void) | null,
    onmessageerror: null as ((event: MessageEvent) => void) | null,
    postMessage: vi.fn<(message: string) => void>(),
    terminate: vi.fn(),
    receive(line: string) {
      this.onmessage?.(new MessageEvent('message', { data: line }))
    },
  }
}

afterEach(() => {
  vi.useRealTimers()
})

describe('Stockfish worker', () => {
  it('waits for readiness and returns the deepest exact score and principal variation', async () => {
    const worker = fakeWorker()
    const engine = createEngine({ makeWorker: () => worker })
    const request = engine.search({ fen: startingFen, depth: 5, moves: ['e2e4'] })

    expect(worker.postMessage.mock.calls).toEqual([['uci']])
    worker.receive('uciok')
    expect(worker.postMessage.mock.calls).toEqual([['uci'], ['isready']])
    worker.receive('readyok')
    expect(worker.postMessage.mock.calls.slice(-2)).toEqual([
      [`position fen ${startingFen} moves e2e4`],
      ['go depth 5'],
    ])
    worker.receive('info depth 4 score cp -10 pv e7e5')
    worker.receive('info depth 5 score mate -2 pv e7e5 g1f3')
    worker.receive('info depth 6 score cp 100 upperbound pv d7d5')
    worker.receive('info string depth 9 score cp 1000')
    worker.receive('bestmove e7e5 ponder g1f3')

    await expect(request).resolves.toMatchObject({
      bestMove: 'e7e5',
      score: { kind: 'mate', value: -2 },
      depth: 5,
      pv: ['e7e5', 'g1f3'],
      engine: engineVersion,
    })
    engine.dispose()
  })

  it('reuses a ready worker and recognizes terminal positions', async () => {
    const worker = fakeWorker()
    const makeWorker = vi.fn(() => worker)
    const engine = createEngine({ makeWorker })
    const first = engine.search({ fen: startingFen })
    worker.receive('uciok\nreadyok\nbestmove d2d4')
    await expect(first).resolves.toMatchObject({ bestMove: 'd2d4' })

    const second = engine.search({ fen: startingFen, moves: ['d2d4'] })
    worker.receive('bestmove (none)')
    await expect(second).resolves.toMatchObject({ bestMove: null })
    expect(makeWorker).toHaveBeenCalledTimes(1)
    engine.dispose()
  })

  it('cancels an earlier search and ignores messages from its discarded worker', async () => {
    const oldWorker = fakeWorker()
    const newWorker = fakeWorker()
    const makeWorker = vi.fn().mockReturnValueOnce(oldWorker).mockReturnValueOnce(newWorker)
    const engine = createEngine({ makeWorker })
    const first = engine.search({ fen: startingFen })
    const rejection = expect(first).rejects.toMatchObject({ name: 'AbortError' })
    oldWorker.receive('uciok\nreadyok')
    const lateMessage = oldWorker.onmessage

    const second = engine.search({ fen: startingFen })
    newWorker.receive('uciok\nreadyok')
    lateMessage?.(new MessageEvent('message', { data: 'bestmove a2a4' }))
    newWorker.receive('bestmove e2e4')

    await rejection
    await expect(second).resolves.toMatchObject({ bestMove: 'e2e4' })
    expect(oldWorker.terminate).toHaveBeenCalledOnce()
    engine.dispose()
  })

  it('terminates an unresponsive worker and can start again', async () => {
    vi.useFakeTimers()
    const firstWorker = fakeWorker()
    const secondWorker = fakeWorker()
    const makeWorker = vi.fn().mockReturnValueOnce(firstWorker).mockReturnValueOnce(secondWorker)
    const engine = createEngine({ makeWorker, timeoutMs: 500 })
    const first = engine.search({ fen: startingFen })
    const rejection = expect(first).rejects.toThrow('timed out')
    await vi.advanceTimersByTimeAsync(500)
    await rejection
    expect(firstWorker.terminate).toHaveBeenCalledOnce()

    const result = engine.search({ fen: startingFen })
    secondWorker.receive('uciok\nreadyok\nbestmove e2e4')
    await expect(result).resolves.toMatchObject({ bestMove: 'e2e4' })
    engine.dispose()
    await expect(engine.search({ fen: startingFen })).rejects.toThrow('disposed')
  })

  it('rejects an injected UCI command without starting a worker', async () => {
    const makeWorker = vi.fn(() => fakeWorker())
    const engine = createEngine({ makeWorker })
    await expect(engine.search({ fen: `${startingFen}\ngo infinite` })).rejects.toThrow('Invalid')
    await expect(engine.search({ fen: startingFen, moves: ['e2e4\nquit'] })).rejects.toThrow('Invalid')
    expect(makeWorker).not.toHaveBeenCalled()
  })

  it('caches full-strength analysis by position and depth and bypasses cache for weakened bots', async () => {
    const worker = fakeWorker()
    const makeWorker = vi.fn(() => worker)
    const engine = createEngine({ makeWorker })

    const first = engine.search({ fen: startingFen, depth: 10 })
    worker.receive('uciok\nreadyok\ninfo depth 10 score cp 25 pv e2e4\nbestmove e2e4')
    await expect(first).resolves.toMatchObject({ bestMove: 'e2e4', depth: 10 })
    const callsAfterFirst = worker.postMessage.mock.calls.length

    // Lower depth hits cache without messaging worker again
    const cached = await engine.search({ fen: startingFen, depth: 8 })
    expect(cached.bestMove).toBe('e2e4')
    expect(cached.depth).toBe(10)
    expect(worker.postMessage.mock.calls.length).toBe(callsAfterFirst)

    // Weakened skillLevel bypasses cache
    const botSearch = engine.search({ fen: startingFen, depth: 8, skillLevel: 5 })
    worker.receive('info depth 8 score cp 10 pv d2d4\nbestmove d2d4')
    await expect(botSearch).resolves.toMatchObject({ bestMove: 'd2d4', depth: 8 })
    expect(worker.postMessage.mock.calls.length).toBeGreaterThan(callsAfterFirst)

    engine.dispose()
  })

  it('emits structured EngineError codes and localizes errors in VI and EN', async () => {
    const worker = fakeWorker()
    const engine = createEngine({ makeWorker: () => worker })
    const p = engine.search({ fen: startingFen, depth: 4 })
    worker.onerror?.(new ErrorEvent('error', { message: 'Could not load the Stockfish worker.' }))
    await expect(p).rejects.toSatisfy((err: unknown) => err instanceof EngineError && err.code === 'worker_load_failed')

    expect(localizeEngineError(new EngineError('worker_load_failed', 'boom'), 'vi')).toContain('worker/WASM')
    expect(localizeEngineError(new EngineError('timeout', 'boom'), 'en')).toContain('timed out')
    expect(localizeEngineError(new EngineError('protocol_error', 'boom'), 'vi')).toContain('khởi động lại')
    expect(localizeEngineError('Could not load the Stockfish worker.', 'vi')).toContain('Thử lại')
    engine.dispose()
  })
})
