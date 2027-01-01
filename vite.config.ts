import { execSync } from 'node:child_process'
import { createHash } from 'node:crypto'
import { copyFileSync, existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import type { IncomingMessage, ServerResponse } from 'node:http'
import { createRequire } from 'node:module'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { defineConfig, loadEnv, type Plugin } from 'vite'

const require = createRequire(import.meta.url)
const engineVersion = '19.0.2'
const engineFileStem = 'stockfish-19-lite-single'

function ensureEngineAssetsIn(targetDir: string) {
  const packageManifest = require.resolve('stockfish/package.json')
  const packageRoot = dirname(packageManifest)
  const files: Array<[string, string]> = [
    [join(packageRoot, 'bin', `${engineFileStem}.js`), `${engineFileStem}.js`],
    [join(packageRoot, 'bin', `${engineFileStem}.wasm`), `${engineFileStem}.wasm`],
    [join(packageRoot, 'Copying.txt'), 'Copying.txt'],
  ]
  mkdirSync(targetDir, { recursive: true })
  for (const [src, name] of files) {
    copyFileSync(src, join(targetDir, name))
  }
  writeFileSync(
    join(targetDir, 'SOURCE.txt'),
    [
      `Stockfish.js ${engineVersion}, lite single-threaded WebAssembly build.`,
      'Copyright the Stockfish developers and contributors to the Stockfish.js port.',
      'Redistributed without changes under GNU GPL version 3. See Copying.txt.',
      '',
      'Corresponding source and build scripts:',
      `https://github.com/nmrugg/stockfish.js/tree/v${engineVersion}`,
      '',
      'Tagged release and published engine files:',
      `https://github.com/nmrugg/stockfish.js/releases/tag/v${engineVersion}`,
      '',
    ].join('\n'),
  )
}

function copyEnginePlugin(): Plugin {
  const publicEngineDir = fileURLToPath(new URL(`./public/engine/stockfish-${engineVersion}/`, import.meta.url))
  const distEngineDir = fileURLToPath(new URL(`./dist/engine/stockfish-${engineVersion}/`, import.meta.url))
  let isBuild = false
  return {
    name: 'gambit-copy-engine',
    configResolved(config) {
      isBuild = config.command === 'build'
    },
    buildStart() {
      ensureEngineAssetsIn(publicEngineDir)
    },
    closeBundle() {
      if (!isBuild) return
      const jsPath = join(distEngineDir, `${engineFileStem}.js`)
      const wasmPath = join(distEngineDir, `${engineFileStem}.wasm`)
      if (!existsSync(jsPath) || !existsSync(wasmPath)) {
        ensureEngineAssetsIn(distEngineDir)
      }
    },
  }
}

const publicShellFiles = ['manifest.webmanifest', 'icons/gambit-192.png', 'icons/gambit-512.png']
const devApiRoutes = new Set(['auth', 'progress', 'datasets', 'sync', 'coach'])
const maxDevBodyBytes = 4 * 1024 * 1024

function readRawBody(req: IncomingMessage, maxBytes: number): Promise<Buffer | null> {
  return new Promise((resolve, reject) => {
    const chunks: Buffer[] = []
    let total = 0
    let tooLarge = false
    req.on('data', (chunk: Buffer) => {
      total += chunk.byteLength
      if (total > maxBytes) {
        tooLarge = true
        chunks.length = 0
        return
      }
      chunks.push(chunk)
    })
    req.on('end', () => {
      if (tooLarge) {
        resolve(null)
        return
      }
      resolve(chunks.length > 0 ? Buffer.concat(chunks) : Buffer.alloc(0))
    })
    req.on('error', reject)
  })
}

function sendDevJson(res: ServerResponse, status: number, body: Record<string, unknown>) {
  res.statusCode = status
  res.setHeader('Content-Type', 'application/json; charset=utf-8')
  res.setHeader('Cache-Control', 'no-store')
  res.end(JSON.stringify(body))
}

function localApiDev(): Plugin {
  return {
    name: 'gambit-local-api-dev',
    apply: 'serve',
    configureServer(server) {
      const env = loadEnv(server.config.mode || 'development', process.cwd(), '')
      for (const [key, value] of Object.entries(env)) {
        if (!process.env[key] && value) {
          process.env[key] = value
        }
      }

      server.middlewares.use(async (req, res, next) => {
        const rawUrl = req.url ?? '/'
        const pathname = rawUrl.split('?', 1)[0]
        const match = /^\/api\/([a-z0-9_-]+)(?:\/|$)/i.exec(pathname)
        if (!match) {
          next()
          return
        }
        const route = match[1].toLowerCase()
        if (!devApiRoutes.has(route)) {
          next()
          return
        }

        try {
          const method = (req.method ?? 'GET').toUpperCase()
          const hasBody = method !== 'GET' && method !== 'HEAD'
          const bodyBuf = hasBody ? await readRawBody(req, maxDevBodyBytes) : Buffer.alloc(0)
          if (bodyBuf === null) {
            sendDevJson(res, 413, { error: 'body_too_large' })
            return
          }

          const mod = (await import(new URL(`./api/${route}.js`, import.meta.url).href)) as {
            default:
              | ((request: IncomingMessage & { body?: unknown }, response: ServerResponse) => Promise<void> | void)
              | { fetch: (request: Request) => Promise<Response> }
          }

          if (route === 'coach' && typeof mod.default === 'function') {
            const coachReq = req as IncomingMessage & { body?: unknown }
            const contentType = String(req.headers['content-type'] ?? '')
            if (bodyBuf.byteLength > 0 && /^application\/json(?:\s*;|$)/i.test(contentType)) {
              try {
                coachReq.body = JSON.parse(bodyBuf.toString('utf8'))
              } catch {
                // Leave body undefined so coach.js responds with its own 400 error.
              }
            }
            await mod.default(coachReq, res)
            return
          }

          if (typeof mod.default === 'object' && typeof mod.default?.fetch === 'function') {
            const host = req.headers.host || 'localhost:5173'
            const url = new URL(rawUrl, `http://${host}`)
            const headers = new Headers()
            for (const [key, value] of Object.entries(req.headers)) {
              if (value === undefined) continue
              if (Array.isArray(value)) {
                for (const item of value) headers.append(key, item)
              } else {
                headers.set(key, value)
              }
            }
            const webReq = new Request(url, {
              method,
              headers,
              body: hasBody && bodyBuf.byteLength > 0 ? bodyBuf : undefined,
            })
            const webRes = await mod.default.fetch(webReq)
            res.statusCode = webRes.status
            webRes.headers.forEach((value, key) => {
              if (key.toLowerCase() === 'set-cookie') return
              res.setHeader(key, value)
            })
            const getSetCookie = (webRes.headers as Headers & { getSetCookie?: () => string[] }).getSetCookie
            const cookies =
              typeof getSetCookie === 'function'
                ? getSetCookie.call(webRes.headers)
                : (() => {
                    const single = webRes.headers.get('set-cookie')
                    return single ? [single] : []
                  })()
            if (cookies.length > 0) {
              res.setHeader('Set-Cookie', cookies)
            }
            const out = Buffer.from(await webRes.arrayBuffer())
            res.end(out)
            return
          }

          next()
        } catch {
          if (!res.headersSent) {
            sendDevJson(res, 500, { error: 'dev_api_error' })
          } else {
            res.end()
          }
        }
      })
    },
  }
}

function offlineApp(): Plugin {
  return {
    name: 'gambit-offline-app',
    apply: 'build',
    generateBundle: {
      order: 'post',
      handler(_options, bundle) {
        const chunks = Object.keys(bundle).filter((file) => !file.endsWith('.map')).sort()
        const shellFiles = [...chunks, ...publicShellFiles]
        const worker = readFileSync(new URL('./src/service-worker.js', import.meta.url), 'utf8')
        const hash = createHash('sha256').update(worker).update(JSON.stringify(shellFiles))
        for (const file of chunks) {
          const output = bundle[file]
          hash.update(output.type === 'chunk' ? output.code : output.source)
        }
        for (const file of publicShellFiles) {
          hash.update(readFileSync(new URL(`./public/${file}`, import.meta.url)))
        }
        const revision = hash.digest('hex').slice(0, 16)
        const source = worker
          .replace("JSON.parse('__GAMBIT_SHELL_FILES__')", JSON.stringify(shellFiles))
          .replace('__GAMBIT_SHELL_VERSION__', revision)
        this.emitFile({ type: 'asset', fileName: 'service-worker.js', source })
      },
    },
  }
}

function resolveAppBuildId(): string {
  const envSha = process.env.VERCEL_GIT_COMMIT_SHA || process.env.GITHUB_SHA
  if (envSha && /^[0-9a-f]{7,40}$/i.test(envSha)) return envSha.slice(0, 7)
  try {
    return execSync('git rev-parse --short HEAD', { encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] }).trim() || 'dev'
  } catch {
    return 'dev'
  }
}

export default defineConfig({
  define: {
    __APP_BUILD_ID__: JSON.stringify(resolveAppBuildId()),
  },
  plugins: [copyEnginePlugin(), localApiDev(), offlineApp()],
})
