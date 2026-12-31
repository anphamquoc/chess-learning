export type EngineScore = { kind: 'cp' | 'mate'; value: number }

export type EngineLine = {
  multipv: number
  score?: EngineScore
  depth?: number
  pv?: string[]
}

export type EngineRequest = {
  fen: string
  depth?: number
  moves?: readonly string[]
  multiPv?: number
  skillLevel?: number
}

export type EngineResult = {
  bestMove: string | null
  /** Score is relative to the side to move in the searched position. */
  score?: EngineScore
  depth?: number
  pv?: string[]
  lines?: EngineLine[]
  engine: string
  analyzedAt?: number
}

export const engineVersion = 'Stockfish.js 19.0.2 lite single-thread'
export const engineAssetPath = 'engine/stockfish-19.0.2/stockfish-19-lite-single'

export type EngineErrorCode =
  | 'worker_load_failed'
  | 'wasm_unsupported'
  | 'timeout'
  | 'cancelled'
  | 'invalid_position'
  | 'invalid_move'
  | 'protocol_error'

export class EngineError extends Error {
  readonly code: EngineErrorCode

  constructor(code: EngineErrorCode, message: string) {
    super(message)
    this.name = 'EngineError'
    this.code = code
  }
}

export function localizeEngineError(err: unknown, lang: 'vi' | 'en'): string {
  const code: EngineErrorCode | null =
    err instanceof EngineError
      ? err.code
      : (() => {
          const msg = err instanceof Error ? err.message : String(err ?? '')
          const name = err instanceof Error ? err.name : ''
          if (name === 'AbortError' || /cancelled/i.test(msg)) return 'cancelled'
          if (/webassembly|wasm/i.test(msg)) return 'wasm_unsupported'
          if (/timed out/i.test(msg)) return 'timeout'
          if (/could not load|worker/i.test(msg)) return 'worker_load_failed'
          if (/invalid move/i.test(msg)) return 'invalid_move'
          if (/read a message|protocol/i.test(msg)) return 'protocol_error'
          if (/invalid.*position|invalid/i.test(msg)) return 'invalid_position'
          return null
        })()

  if (code === 'worker_load_failed') {
    return lang === 'vi'
      ? 'Không thể tải engine Stockfish (worker/WASM bị chặn hoặc chưa sẵn sàng). Hãy kiểm tra kết nối và bấm Thử lại.'
      : 'Could not load the Stockfish engine (worker/WASM blocked or unavailable). Check your connection and press Retry.'
  }
  if (code === 'wasm_unsupported') {
    return lang === 'vi'
      ? 'Trình duyệt hiện tại không hỗ trợ WebAssembly để chạy Stockfish.'
      : 'This browser does not support WebAssembly required by Stockfish.'
  }
  if (code === 'timeout') {
    return lang === 'vi'
      ? 'Stockfish phân tích quá thời gian cho phép. Hãy thử giảm độ sâu (Depth) và bấm Thử lại.'
      : 'Stockfish search timed out. Try a lower depth and retry.'
  }
  if (code === 'protocol_error' || code === 'invalid_move') {
    return lang === 'vi'
      ? 'Engine Stockfish gặp lỗi phản hồi bất thường. Bấm Thử lại để khởi động lại worker.'
      : 'Stockfish returned an unexpected response. Press Retry to restart the worker.'
  }
  if (code === 'invalid_position') {
    return lang === 'vi' ? 'Thế cờ không hợp lệ để phân tích.' : 'Invalid chess position for analysis.'
  }
  if (code === 'cancelled') {
    return lang === 'vi' ? 'Đã hủy phân tích.' : 'Analysis cancelled.'
  }
  return lang === 'vi'
    ? 'Không thể phân tích thế cờ lúc này. Bấm Thử lại.'
    : 'Analysis is currently unavailable. Press Retry.'
}

type EngineWorker = {
  onmessage: ((event: MessageEvent) => void) | null
  onerror: ((event: ErrorEvent) => void) | null
  onmessageerror: ((event: MessageEvent) => void) | null
  postMessage(command: string): void
  terminate(): void
}

type EngineOptions = {
  makeWorker?: () => EngineWorker
  timeoutMs?: number
}

type Analysis = Pick<EngineResult, 'score' | 'depth' | 'pv'>

type Task = {
  phase: 'uci' | 'ready' | 'search'
  position: string
  cacheKey?: string
  depth: number
  multiPv: number
  skillLevel: number
  analysis?: Analysis
  multiLines: Map<number, EngineLine>
  timer: ReturnType<typeof setTimeout>
  resolve: (result: EngineResult) => void
  reject: (error: Error) => void
}

const uciMove = /^[a-h][1-8][a-h][1-8][qrbn]?$/
const standardFen =
  /^(?:[prnbqkPRNBQK1-8]+\/){7}[prnbqkPRNBQK1-8]+ [wb] (?:-|[KQkq]{1,4}) (?:-|[a-h][36]) \d+ [1-9]\d*$/

function defaultWorker(): EngineWorker {
  return new Worker(new URL(`${engineAssetPath}.js`, document.baseURI))
}

function parseInfo(line: string): (Analysis & { multipv: number }) | undefined {
  const fields = line.split(/\s+/)
  if (fields[1] === 'string' || fields.includes('lowerbound') || fields.includes('upperbound')) return

  const scoreMatch = /\bscore (cp|mate) (-?\d+)\b/.exec(line)
  const depthMatch = /\bdepth (\d+)\b/.exec(line)
  if (!scoreMatch || !depthMatch) return

  const mpvMatch = /\bmultipv (\d+)\b/.exec(line)
  const multipv = mpvMatch ? Number(mpvMatch[1]) : 1
  const pvIndex = fields.indexOf('pv')
  const pv = pvIndex === -1 ? undefined : fields.slice(pvIndex + 1).filter((move) => uciMove.test(move))
  const kind = scoreMatch[1] === 'mate' ? 'mate' : 'cp'
  return { multipv, depth: Number(depthMatch[1]), score: { kind, value: Number(scoreMatch[2]) }, pv }
}

export function createEngine({ makeWorker = defaultWorker, timeoutMs = 20_000 }: EngineOptions = {}) {
  let worker: EngineWorker | undefined
  let pending: Task | undefined
  let disposed = false
  let activeMultiPv = 1
  let activeSkillLevel = 20
  const MAX_CACHE = 256
  const analysisCache = new Map<string, EngineResult>()

  function storeCache(key: string, result: EngineResult) {
    const existing = analysisCache.get(key)
    if (existing && (existing.depth ?? 0) > (result.depth ?? 0)) return
    if (analysisCache.has(key)) analysisCache.delete(key)
    analysisCache.set(key, result)
    if (analysisCache.size > MAX_CACHE) {
      const oldest = analysisCache.keys().next().value
      if (oldest !== undefined) analysisCache.delete(oldest)
    }
  }

  function removeTask() {
    const task = pending
    pending = undefined
    if (task) clearTimeout(task.timer)
    return task
  }

  function resetWorker() {
    const oldWorker = worker
    worker = undefined
    activeMultiPv = 1
    activeSkillLevel = 20
    if (!oldWorker) return
    oldWorker.onmessage = null
    oldWorker.onerror = null
    oldWorker.onmessageerror = null
    oldWorker.terminate()
  }

  function fail(error: Error) {
    const task = removeTask()
    resetWorker()
    task?.reject(error)
  }

  function post(command: string) {
    try {
      worker?.postMessage(command)
    } catch (error) {
      fail(error instanceof Error ? error : new Error('Could not send a command to Stockfish.'))
    }
  }

  function startSearch(task: Task) {
    task.phase = 'search'
    if (task.multiPv !== activeMultiPv) {
      post(`setoption name MultiPV value ${task.multiPv}`)
      activeMultiPv = task.multiPv
    }
    if (task.skillLevel !== activeSkillLevel) {
      post(`setoption name Skill Level value ${task.skillLevel}`)
      activeSkillLevel = task.skillLevel
    }
    post(task.position)
    if (pending === task) post(`go depth ${task.depth}`)
  }

  function receive(line: string, task: Task) {
    if (task.phase === 'uci' && line === 'uciok') {
      task.phase = 'ready'
      post('isready')
      return
    }
    if (task.phase === 'ready' && line === 'readyok') {
      startSearch(task)
      return
    }
    if (task.phase !== 'search') return

    if (line.startsWith('info ')) {
      const info = parseInfo(line)
      if (!info) return
      const prevLine = task.multiLines.get(info.multipv)
      if ((info.depth ?? 0) >= (prevLine?.depth ?? 0)) {
        task.multiLines.set(info.multipv, {
          multipv: info.multipv,
          depth: info.depth,
          score: info.score,
          pv: info.pv,
        })
      }
      if (info.multipv === 1 && (info.depth ?? 0) >= (task.analysis?.depth ?? 0)) {
        task.analysis = { depth: info.depth, score: info.score, pv: info.pv }
      }
    } else if (line.startsWith('bestmove ')) {
      const move = line.split(/\s+/, 3)[1]
      if (!uciMove.test(move) && move !== '(none)' && move !== '0000') {
        fail(new EngineError('invalid_move', 'Stockfish returned an invalid move.'))
        return
      }
      const lines =
        task.multiPv > 1
          ? Array.from(task.multiLines.values()).sort((a, b) => a.multipv - b.multipv)
          : undefined
      const result: EngineResult = {
        ...task.analysis,
        bestMove: uciMove.test(move) ? move : null,
        ...(lines && lines.length > 0 && { lines }),
        engine: engineVersion,
        analyzedAt: Date.now(),
      }
      if (task.cacheKey) storeCache(task.cacheKey, result)
      removeTask()?.resolve(result)
    }
  }

  function openWorker() {
    if (typeof WebAssembly === 'undefined') {
      throw new EngineError('wasm_unsupported', 'WebAssembly is not supported in this browser.')
    }
    const next = makeWorker()
    worker = next
    next.onmessage = (event) => {
      if (worker !== next || typeof event.data !== 'string') return
      for (const line of event.data.split(/\r?\n/)) {
        if (worker !== next || !pending) break
        receive(line.trim(), pending)
      }
    }
    next.onerror = (event) => {
      if (worker !== next) return
      event.preventDefault()
      fail(new EngineError('worker_load_failed', event.message || 'Could not load the Stockfish worker.'))
    }
    next.onmessageerror = () => {
      if (worker === next) fail(new EngineError('protocol_error', 'Could not read a message from Stockfish.'))
    }
    post('uci')
  }

  function cancel() {
    if (pending) fail(new DOMException('Stockfish search cancelled.', 'AbortError'))
  }

  function search({ fen, depth = 12, moves = [], multiPv = 1, skillLevel = 20 }: EngineRequest): Promise<EngineResult> {
    if (disposed) return Promise.reject(new Error('Stockfish has been disposed.'))
    if (fen.trim() !== fen || !standardFen.test(fen) || moves.some((move) => !uciMove.test(move))) {
      return Promise.reject(new Error('Invalid Stockfish position.'))
    }
    if (!Number.isInteger(depth) || depth < 1 || depth > 30) {
      return Promise.reject(new Error('Engine depth must be an integer from 1 to 30.'))
    }
    const clampedMultiPv = Math.max(1, Math.min(5, Math.floor(multiPv)))
    const clampedSkill = Math.max(0, Math.min(20, Math.floor(skillLevel)))
    const cacheKey = clampedSkill === 20 ? `${engineVersion}|${fen}|${moves.join(',')}|${clampedMultiPv}` : undefined

    if (cacheKey) {
      const cached = analysisCache.get(cacheKey)
      if (cached && (cached.depth ?? 0) >= depth) {
        return Promise.resolve(cached)
      }
    }

    cancel()
    const position = `position fen ${fen}${moves.length ? ` moves ${moves.join(' ')}` : ''}`

    return new Promise((resolve, reject) => {
      const task: Task = {
        phase: 'uci',
        position,
        cacheKey,
        depth,
        multiPv: clampedMultiPv,
        skillLevel: clampedSkill,
        multiLines: new Map(),
        resolve,
        reject,
        timer: setTimeout(() => fail(new EngineError('timeout', 'Stockfish search timed out.')), timeoutMs),
      }
      pending = task
      try {
        if (worker) startSearch(task)
        else openWorker()
      } catch (error) {
        fail(error instanceof Error ? error : new Error('Could not start Stockfish.'))
      }
    })
  }

  function dispose() {
    disposed = true
    cancel()
    resetWorker()
  }

  return { search, cancel, dispose }
}
