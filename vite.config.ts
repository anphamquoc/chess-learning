import { createHash } from 'node:crypto'
import { readFileSync } from 'node:fs'
import { defineConfig, type Plugin } from 'vite'

const publicShellFiles = ['manifest.webmanifest', 'icons/gambit-192.png', 'icons/gambit-512.png']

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

export default defineConfig({ plugins: [offlineApp()] })
