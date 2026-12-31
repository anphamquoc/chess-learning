import { createRequire } from 'node:module'
import { access, copyFile, mkdir, readFile, writeFile } from 'node:fs/promises'
import { dirname, join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'

const require = createRequire(import.meta.url)
const version = '19.0.2'
const fileStem = 'stockfish-19-lite-single'

export async function copyEngineAssets(
  targetDir = fileURLToPath(new URL(`../public/engine/stockfish-${version}/`, import.meta.url)),
) {
  const packageManifest = require.resolve('stockfish/package.json')
  const packageRoot = dirname(packageManifest)
  const installed = JSON.parse(await readFile(packageManifest, 'utf8'))

  if (installed.version !== version) {
    throw new Error(`Expected stockfish ${version}, found ${installed.version}.`)
  }

  const files = [
    [join(packageRoot, 'bin', `${fileStem}.js`), `${fileStem}.js`],
    [join(packageRoot, 'bin', `${fileStem}.wasm`), `${fileStem}.wasm`],
    [join(packageRoot, 'Copying.txt'), 'Copying.txt'],
  ]

  await Promise.all(files.map(([path]) => access(path)))
  await mkdir(targetDir, { recursive: true })
  await Promise.all(files.map(([path, name]) => copyFile(path, join(targetDir, name))))
  await writeFile(
    join(targetDir, 'SOURCE.txt'),
    [
      `Stockfish.js ${version}, lite single-threaded WebAssembly build.`,
      'Copyright the Stockfish developers and contributors to the Stockfish.js port.',
      'Redistributed without changes under GNU GPL version 3. See Copying.txt.',
      '',
      'Corresponding source and build scripts:',
      `https://github.com/nmrugg/stockfish.js/tree/v${version}`,
      '',
      'Tagged release and published engine files:',
      `https://github.com/nmrugg/stockfish.js/releases/tag/v${version}`,
      '',
    ].join('\n'),
  )
}

const isEntrypoint = process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)
if (isEntrypoint) {
  await copyEngineAssets()
}
