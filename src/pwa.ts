/// <reference types="vite/client" />

import { engineAssetPath } from './engine'

export async function registerOfflineApp(): Promise<void> {
  if (!import.meta.env.PROD || !('serviceWorker' in navigator)) return

  const base = new URL(import.meta.env.BASE_URL, window.location.href)
  try {
    const reg = await navigator.serviceWorker.register(new URL('service-worker.js', base), { updateViaCache: 'none' })
    void reg.update()
  } catch (error) {
    console.warn('Gambit Journal could not enable offline launch.', error)
  }
}

export async function downloadOfflineEngine(signal?: AbortSignal): Promise<void> {
  if (!import.meta.env.PROD || !('serviceWorker' in navigator) || !('caches' in window)) {
    throw new Error('Offline engine downloads require the production app over HTTPS or localhost.')
  }
  const base = new URL(import.meta.env.BASE_URL, window.location.href)
  const cache = await caches.open(`gambit-journal:${base.pathname}:engine-v1`)
  const assets = [
    {
      url: new URL(`${engineAssetPath}.js`, base),
      type: /^(?:text|application)\/(?:javascript|ecmascript)\b/,
    },
    { url: new URL(`${engineAssetPath}.wasm`, base), type: /^application\/wasm\b/ },
  ]
  const contents = await Promise.all(
    assets.map(async ({ url, type }) => {
      const response = await fetch(url, { signal })
      if (!response.ok || !type.test(response.headers.get('content-type') ?? ''))
        throw new Error('The server could not provide the Stockfish download.')
      return { url, response }
    }),
  )
  await Promise.all(contents.map(({ url, response }) => cache.put(url, response)))
}
