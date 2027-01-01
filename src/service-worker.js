const scope = new URL(self.registration.scope)
const shellPath = new URL('index.html', scope).href
const enginePath = new URL('engine/', scope).pathname
const shellFiles = JSON.parse('__GAMBIT_SHELL_FILES__').map((file) => new URL(file, scope).href)
const installedFiles = new Set(shellFiles)
const cachePrefix = `gambit-journal:${scope.pathname}:`
const shellPrefix = `${cachePrefix}shell-`
const shellCache = `${shellPrefix}__GAMBIT_SHELL_VERSION__`
const engineCache = `${cachePrefix}engine-v1`

self.addEventListener('install', (event) => {
  const requests = shellFiles.map((url) => new Request(url, { cache: 'reload' }))
  event.waitUntil(
    caches
      .open(shellCache)
      .then((cache) => cache.addAll(requests))
      .then(() => self.skipWaiting()),
  )
})

self.addEventListener('activate', (event) => {
  event.waitUntil((async () => {
    const names = await caches.keys()
    const outdated = names.filter((name) => name.startsWith(shellPrefix) && name !== shellCache)
    await Promise.all(outdated.map((name) => caches.delete(name)))
    await self.clients.claim()
  })())
})

async function serveShell(url, fallback) {
  const cached = await caches.match(url, { cacheName: shellCache })
  return cached ?? fetch(fallback)
}

async function serveNavigate(url, request) {
  try {
    const response = await fetch(request, { cache: 'no-store' })
    if (response.ok) {
      try {
        const cache = await caches.open(shellCache)
        await cache.put(url, response.clone())
      } catch {
        // Ignore quota errors; return fresh response online.
      }
      return response
    }
  } catch {
    // Offline or network error: fall back to cached shell.
  }
  const cached = await caches.match(url, { cacheName: shellCache })
  return cached ?? fetch(request)
}

async function serveEngine(request, extension) {
  const cached = await caches.match(request, { cacheName: engineCache })
  if (cached) return cached

  const response = await fetch(request)
  const type = response.headers.get('content-type') ?? ''
  const expectedType = extension === 'wasm' ? /^application\/wasm\b/ : /^(?:text|application)\/(?:javascript|ecmascript)\b/
  if (response.ok && expectedType.test(type)) {
    try {
      const cache = await caches.open(engineCache)
      await cache.put(request, response.clone())
    } catch {
      // An exhausted or restricted cache should not stop online play.
    }
  }
  return response
}

self.addEventListener('fetch', (event) => {
  const { request } = event
  const url = new URL(request.url)
  if (request.method !== 'GET' || url.origin !== scope.origin) return

  if (request.mode === 'navigate' && (url.pathname === scope.pathname || url.pathname === new URL(shellPath).pathname)) {
    event.respondWith(serveNavigate(shellPath, request))
  } else if (installedFiles.has(url.href)) {
    event.respondWith(serveShell(url.href, request))
  } else if (url.pathname.startsWith(enginePath)) {
    const extension = /\.(wasm|js)$/.exec(url.pathname)?.[1]
    if (extension) event.respondWith(serveEngine(request, extension))
  }
})
