import assert from 'node:assert/strict'
import { existsSync, readFileSync, readdirSync, statSync } from 'node:fs'
import { join } from 'node:path'
import test from 'node:test'

const ROOT = process.cwd()

function stripComments(source) {
  return source
    .replace(/\/\*[\s\S]*?\*\//g, '')
    .replace(/(^|[^:])\/\/.*$/gm, '$1')
}

test('vercel.json guarantees npm run build and proper WASM/JS MIME headers', () => {
  const vercelPath = join(ROOT, 'vercel.json')
  assert.ok(existsSync(vercelPath), 'vercel.json must exist')
  const config = JSON.parse(readFileSync(vercelPath, 'utf8'))
  assert.equal(config.buildCommand, 'npm run build')
  assert.equal(config.outputDirectory, 'dist')
  assert.ok(Array.isArray(config.headers), 'vercel.json must define headers')
  const wasmRule = config.headers.find((h) => String(h.source).includes('wasm'))
  assert.ok(wasmRule, 'vercel.json must include a header rule for .wasm files')
  const ct = wasmRule.headers.find((h) => h.key.toLowerCase() === 'content-type')
  assert.equal(ct?.value, 'application/wasm')
})

test('built dist bundle includes Stockfish 19.0.2 JS and valid WASM binary', (t) => {
  const engineDir = join(ROOT, 'dist', 'engine', 'stockfish-19.0.2')
  if (!existsSync(join(ROOT, 'dist'))) {
    t.skip('dist/ has not been built yet')
    return
  }
  const jsPath = join(engineDir, 'stockfish-19-lite-single.js')
  const wasmPath = join(engineDir, 'stockfish-19-lite-single.wasm')
  assert.ok(existsSync(jsPath), 'stockfish-19-lite-single.js must exist in dist/engine/')
  assert.ok(existsSync(wasmPath), 'stockfish-19-lite-single.wasm must exist in dist/engine/')
  assert.ok(statSync(jsPath).size > 10_000, 'Stockfish JS file appears truncated')
  assert.ok(statSync(wasmPath).size > 1_000_000, 'Stockfish WASM file appears truncated')
  const magic = readFileSync(wasmPath).subarray(0, 4)
  assert.deepEqual([...magic], [0x00, 0x61, 0x73, 0x6d], 'Stockfish WASM must start with \\0asm magic bytes')
})

test('built client bundle leaks zero secret env variable names or credentials', (t) => {
  const assetsDir = join(ROOT, 'dist', 'assets')
  if (!existsSync(assetsDir)) {
    t.skip('dist/assets/ has not been built yet')
    return
  }
  const leakPattern = /DATABASE_URL|R2_SECRET_ACCESS_KEY|OPENAI_API_KEY|GAMBIT_ACCESS_TOKEN|POSTGRES_URL/
  for (const file of readdirSync(assetsDir)) {
    if (!file.endsWith('.js')) continue
    const content = readFileSync(join(assetsDir, file), 'utf8')
    assert.ok(!leakPattern.test(content), `Potential secret identifier leaked in dist/assets/${file}`)
  }
})

test('src/ contains zero direct localStorage or sessionStorage accesses', () => {
  const srcDir = join(ROOT, 'src')
  const forbidden = /\b(localStorage|sessionStorage)\./
  for (const file of readdirSync(srcDir)) {
    if (!file.endsWith('.ts') && !file.endsWith('.tsx')) continue
    const stripped = stripComments(readFileSync(join(srcDir, file), 'utf8'))
    assert.ok(!forbidden.test(stripped), `Forbidden browser storage call found in src/${file}`)
  }
})
