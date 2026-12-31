import { beforeEach, describe, expect, it } from 'vitest'
import {
  AUTO_STREAM_PACK_ID,
  classifyShardError,
  ensureOnDemandShard,
  fetchRemoteShardBytes,
  getRecentShardDiagnostics,
  installPack,
  installSingleShard,
  pickNextOnDemandShard,
  resetSessionManifestCacheForTests,
  resetShardDiagnosticsForTests,
  sha256Hex,
} from './datasetManager'
import type { V5ReleaseManifest } from './datasetManager'
import {
  countCatalogUnique,
  loadInstalledPacks,
  loadPersonalPuzzles,
  removePackMembershipAndGc,
  resetMemoryPuzzleStoreForTests,
} from './puzzleStore'

async function gzipJsonl(rows: unknown[]): Promise<{ compressed: Uint8Array; decodedBytes: number; sha256: string }> {
  const jsonl = `${rows.map((r) => JSON.stringify(r)).join('\n')}\n`
  const encoded = new TextEncoder().encode(jsonl)
  const stream = new CompressionStream('gzip')
  const writer = stream.writable.getWriter()
  const writePromise = writer.write(encoded).then(() => writer.close())
  const reader = stream.readable.getReader()
  const chunks: Uint8Array[] = []
  let total = 0
  while (true) {
    const { value, done } = await reader.read()
    if (done) break
    chunks.push(value)
    total += value.byteLength
  }
  await writePromise
  const compressed = new Uint8Array(total)
  let offset = 0
  for (const c of chunks) {
    compressed.set(c, offset)
    offset += c.byteLength
  }
  const sha256 = await sha256Hex(compressed)
  return { compressed, decodedBytes: encoded.byteLength, sha256 }
}

beforeEach(() => {
  resetMemoryPuzzleStoreForTests()
  resetSessionManifestCacheForTests()
  resetShardDiagnosticsForTests()
})

describe('datasetManager (v5 Phase 4)', () => {
  it('installs valid gzip-jsonl shards, rejects corrupt checksums, and resumes at shard boundary', async () => {
    const row1 = {
      id: 'lichess:p1',
      title: 'Lichess #p1',
      theme: 'backRankMate',
      themes: ['backRankMate', 'mateIn1'],
      fen: '6k1/5ppp/8/8/8/8/R5PP/6K1 w - - 0 1',
      line: ['a2a8'],
      rating: 750,
      goal: 'mate',
    }
    const row2 = {
      id: 'lichess:p2',
      title: 'Lichess #p2',
      theme: 'fork',
      themes: ['fork'],
      fen: '4k3/3q4/8/8/4N3/8/8/6K1 w - - 0 1',
      line: ['e4f6'],
      rating: 1300,
      goal: 'move',
    }
    const s1 = await gzipJsonl([row1])
    const s2 = await gzipJsonl([row2])

    const manifest: V5ReleaseManifest = {
      schemaVersion: 1,
      releaseId: 'dm-r1',
      sourceSnapshot: '2026-12-30',
      source: 'lichess',
      license: 'CC0-1.0',
      codec: 'gzip-jsonl',
      totalUnique: 2,
      totalCompressedBytes: s1.compressed.byteLength + s2.compressed.byteLength,
      totalDecodedBytes: s1.decodedBytes + s2.decodedBytes,
      shardCount: 2,
      shards: [
        {
          id: 's1',
          objectKey: 'puzzles/dm-r1/s1.jsonl.gz',
          ratingMinInclusive: 0,
          ratingMaxExclusive: 1000,
          count: 1,
          compressedBytes: s1.compressed.byteLength,
          decodedBytes: s1.decodedBytes,
          sha256: s1.sha256,
          themeIds: ['backRankMate', 'mateIn1'],
        },
        {
          id: 's2',
          objectKey: 'puzzles/dm-r1/s2.jsonl.gz',
          ratingMinInclusive: 1200,
          ratingMaxExclusive: 1400,
          count: 1,
          compressedBytes: s2.compressed.byteLength,
          decodedBytes: s2.decodedBytes,
          sha256: s2.sha256,
          themeIds: ['fork'],
        },
      ],
      packs: [
        {
          id: 'full',
          label: 'Full Release',
          shardIds: ['s1', 's2'],
          uniqueCount: 2,
          compressedBytes: s1.compressed.byteLength + s2.compressed.byteLength,
          decodedBytes: s1.decodedBytes + s2.decodedBytes,
        },
      ],
    }

    const first = await installPack('full', manifest, {
      concurrency: 1,
      maxRetries: 0,
      fetchShard: async (shard) => {
        if (shard.id === 's1') return new Uint8Array(s1.compressed)
        const corrupt = new Uint8Array(s2.compressed)
        corrupt[corrupt.length - 1] ^= 0xff
        return corrupt
      },
    })
    expect(first.state).toBe('PARTIAL')
    expect(first.installedShardIds).toEqual(['s1'])
    expect(await countCatalogUnique()).toBe(1)

    const requested: string[] = []
    const resumed = await installPack('full', manifest, {
      concurrency: 1,
      maxRetries: 0,
      fetchShard: async (shard) => {
        requested.push(shard.id)
        return new Uint8Array(shard.id === 's1' ? s1.compressed : s2.compressed)
      },
    })
    expect(requested).toEqual(['s2'])
    expect(resumed.state).toBe('READY')
    expect(await countCatalogUnique()).toBe(2)
  })

  it('preserves shared puzzles on overlapping pack uninstall and pins protected puzzles on final removal', async () => {
    const row1 = {
      id: 'lichess:p1',
      title: 'Lichess #p1',
      theme: 'backRankMate',
      themes: ['backRankMate', 'mateIn1'],
      fen: '6k1/5ppp/8/8/8/8/R5PP/6K1 w - - 0 1',
      line: ['a2a8'],
      rating: 750,
      goal: 'mate',
    }
    const s1 = await gzipJsonl([row1])
    const manifest: V5ReleaseManifest = {
      schemaVersion: 1,
      releaseId: 'dm-overlap',
      sourceSnapshot: '2026-12-30',
      source: 'lichess',
      license: 'CC0-1.0',
      codec: 'gzip-jsonl',
      totalUnique: 1,
      totalCompressedBytes: s1.compressed.byteLength,
      totalDecodedBytes: s1.decodedBytes,
      shardCount: 1,
      shards: [
        {
          id: 's1',
          objectKey: 'puzzles/dm-overlap/s1.jsonl.gz',
          ratingMinInclusive: 0,
          ratingMaxExclusive: 800,
          count: 1,
          compressedBytes: s1.compressed.byteLength,
          decodedBytes: s1.decodedBytes,
          sha256: s1.sha256,
          themeIds: ['backRankMate', 'mateIn1'],
        },
      ],
      packs: [
        { id: 'starter', label: 'Starter', shardIds: ['s1'], uniqueCount: 1, compressedBytes: s1.compressed.byteLength, decodedBytes: s1.decodedBytes },
        { id: 'full', label: 'Full', shardIds: ['s1'], uniqueCount: 1, compressedBytes: s1.compressed.byteLength, decodedBytes: s1.decodedBytes },
      ],
    }

    const fetchGood = async () => new Uint8Array(s1.compressed)
    await installPack('starter', manifest, { fetchShard: fetchGood })
    await installPack('full', manifest, { fetchShard: fetchGood })
    expect(await countCatalogUnique()).toBe(1)

    const gc1 = await removePackMembershipAndGc('starter', new Set(['lichess:p1']))
    expect(gc1.remainingCatalogCount).toBe(1)
    expect(gc1.deletedCount).toBe(0)

    const gc2 = await removePackMembershipAndGc('full', new Set(['lichess:p1']))
    expect(gc2.remainingCatalogCount).toBe(0)
    expect(gc2.deletedCount).toBe(1)
    expect(gc2.pinnedCount).toBe(1)
    const personal = await loadPersonalPuzzles()
    expect(personal.some((p) => p.id === 'lichess:p1')).toBe(true)
  })

  it('picks uninstalled on-demand shards matching target rating, theme, and range filter', () => {
    const manifest: V5ReleaseManifest = {
      schemaVersion: 1,
      releaseId: 'dm-pick',
      sourceSnapshot: '2026-12-30',
      source: 'lichess',
      license: 'CC0-1.0',
      codec: 'gzip-jsonl',
      totalUnique: 3,
      totalCompressedBytes: 300,
      totalDecodedBytes: 900,
      shardCount: 3,
      shards: [
        {
          id: 's-low',
          objectKey: 'puzzles/dm-pick/s-low.jsonl.gz',
          ratingMinInclusive: 600,
          ratingMaxExclusive: 1000,
          count: 1,
          compressedBytes: 100,
          decodedBytes: 300,
          sha256: 'a'.repeat(64),
          themeIds: ['mateIn1'],
        },
        {
          id: 's-mid-fork',
          objectKey: 'puzzles/dm-pick/s-mid-fork.jsonl.gz',
          ratingMinInclusive: 1200,
          ratingMaxExclusive: 1600,
          count: 1,
          compressedBytes: 100,
          decodedBytes: 300,
          sha256: 'b'.repeat(64),
          themeIds: ['fork'],
        },
        {
          id: 's-mid-pin',
          objectKey: 'puzzles/dm-pick/s-mid-pin.jsonl.gz',
          ratingMinInclusive: 1200,
          ratingMaxExclusive: 1600,
          count: 1,
          compressedBytes: 100,
          decodedBytes: 300,
          sha256: 'c'.repeat(64),
          themeIds: ['pin'],
        },
      ],
      packs: [],
    }

    const pickedPin = pickNextOnDemandShard(manifest, new Set(), {
      targetRating: 1350,
      ratingFilter: { kind: 'adaptive' },
      themeIds: ['pin'],
    })
    expect(pickedPin?.id).toBe('s-mid-pin')

    const afterPin = pickNextOnDemandShard(manifest, new Set(['s-mid-pin']), {
      targetRating: 1350,
      ratingFilter: { kind: 'adaptive' },
    })
    expect(afterPin?.id).toBe('s-mid-fork')

    const outOfRange = pickNextOnDemandShard(manifest, new Set(['s-mid-pin', 's-mid-fork']), {
      targetRating: 1350,
      ratingFilter: { kind: 'range', min: 1200, max: 1600 },
    })
    expect(outOfRange).toBeNull()
  })

  it('auto-streams single shards into auto-stream pack, deduplicates concurrent fetches, and stops when exhausted', async () => {
    const row1 = {
      id: 'lichess:auto1',
      title: 'Lichess #auto1',
      theme: 'backRankMate',
      themes: ['backRankMate'],
      fen: '6k1/5ppp/8/8/8/8/R5PP/6K1 w - - 0 1',
      line: ['a2a8'],
      rating: 1250,
      goal: 'mate',
    }
    const row2 = {
      id: 'lichess:auto2',
      title: 'Lichess #auto2',
      theme: 'fork',
      themes: ['fork'],
      fen: '4k3/3q4/8/8/4N3/8/8/6K1 w - - 0 1',
      line: ['e4f6'],
      rating: 1320,
      goal: 'move',
    }
    const s1 = await gzipJsonl([row1])
    const s2 = await gzipJsonl([row2])
    const manifest: V5ReleaseManifest = {
      schemaVersion: 1,
      releaseId: 'dm-auto',
      sourceSnapshot: '2026-12-30',
      source: 'lichess',
      license: 'CC0-1.0',
      codec: 'gzip-jsonl',
      totalUnique: 2,
      totalCompressedBytes: s1.compressed.byteLength + s2.compressed.byteLength,
      totalDecodedBytes: s1.decodedBytes + s2.decodedBytes,
      shardCount: 2,
      shards: [
        {
          id: 'auto-s1',
          objectKey: 'puzzles/dm-auto/s1.jsonl.gz',
          ratingMinInclusive: 1200,
          ratingMaxExclusive: 1400,
          count: 1,
          compressedBytes: s1.compressed.byteLength,
          decodedBytes: s1.decodedBytes,
          sha256: s1.sha256,
          themeIds: ['backRankMate'],
        },
        {
          id: 'auto-s2',
          objectKey: 'puzzles/dm-auto/s2.jsonl.gz',
          ratingMinInclusive: 1200,
          ratingMaxExclusive: 1400,
          count: 1,
          compressedBytes: s2.compressed.byteLength,
          decodedBytes: s2.decodedBytes,
          sha256: s2.sha256,
          themeIds: ['fork'],
        },
      ],
      packs: [],
    }

    let fetchCount = 0
    const fetchSingle = async (shard: V5ReleaseManifest['shards'][number]) => {
      fetchCount += 1
      await new Promise((r) => setTimeout(r, 15))
      return new Uint8Array(shard.id === 'auto-s1' ? s1.compressed : s2.compressed)
    }

    const [a, b] = await Promise.all([
      installSingleShard(manifest.shards[0], manifest, { fetchShard: fetchSingle }),
      installSingleShard(manifest.shards[0], manifest, { fetchShard: fetchSingle }),
    ])
    expect(fetchCount).toBe(1)
    expect(a.shardId).toBe('auto-s1')
    expect(b.shardId).toBe('auto-s1')
    expect(await countCatalogUnique()).toBe(1)

    const second = await ensureOnDemandShard({
      targetRating: 1300,
      fetchManifest: async () => manifest,
      fetchShard: async (_m, shard) => fetchSingle(shard),
    })
    expect(second.status).toBe('installed')
    expect(second.shardId).toBe('auto-s2')
    expect(await countCatalogUnique()).toBe(2)

    const packs = await loadInstalledPacks()
    const autoPack = packs.find((p) => p.id === AUTO_STREAM_PACK_ID)
    expect(autoPack?.installedShardIds).toEqual(['auto-s1', 'auto-s2'])

    const done = await ensureOnDemandShard({
      targetRating: 1300,
      fetchManifest: async () => manifest,
      fetchShard: async (_m, shard) => fetchSingle(shard),
    })
    expect(done.status).toBe('exhausted')
  })

  it('classifies shard errors and falls back to same-origin API proxy on CORS/network failure', async () => {
    expect(classifyShardError(new TypeError('Failed to fetch')).category).toBe('cors_or_network')
    expect(classifyShardError(new Error('Shard download failed (403)')).category).toBe('http_4xx')
    expect(classifyShardError(new Error('Shard download failed (502)')).category).toBe('http_5xx')
    expect(classifyShardError(new Error('SHA-256 checksum mismatch for s1')).category).toBe('checksum_mismatch')

    const manifest: V5ReleaseManifest = {
      schemaVersion: 1,
      releaseId: 'dm-proxy',
      sourceSnapshot: '2026-12-30',
      source: 'lichess',
      license: 'CC0-1.0',
      codec: 'gzip-jsonl',
      totalUnique: 1,
      totalCompressedBytes: 3,
      totalDecodedBytes: 6,
      shardCount: 1,
      shards: [
        {
          id: 's1',
          objectKey: 'puzzles/dm-proxy/s1.jsonl.gz',
          ratingMinInclusive: 800,
          ratingMaxExclusive: 1000,
          count: 1,
          compressedBytes: 3,
          decodedBytes: 6,
          sha256: 'a'.repeat(64),
          themeIds: ['fork'],
        },
      ],
      packs: [],
    }

    const calls: string[] = []
    const fakeFetch: typeof globalThis.fetch = async (input) => {
      const url = String(input)
      calls.push(url)
      if (url === '/api/datasets') {
        return Response.json({ url: 'https://r2.example/presigned' })
      }
      if (url === 'https://r2.example/presigned') {
        throw new TypeError('Failed to fetch')
      }
      if (url.startsWith('/api/datasets?action=shard')) {
        return new Response(new Uint8Array([1, 2, 3]), { status: 200 })
      }
      return new Response('unexpected', { status: 500 })
    }

    const bytes = await fetchRemoteShardBytes(manifest, manifest.shards[0], {
      useSessionAuth: true,
      fetchImpl: fakeFetch,
    })
    expect(Array.from(bytes)).toEqual([1, 2, 3])
    expect(calls[1]).toBe('https://r2.example/presigned')
    expect(calls[2]).toContain('/api/datasets?action=shard&releaseId=dm-proxy&shardId=s1')
    const diags = getRecentShardDiagnostics()
    expect(diags[0].transport).toBe('api-proxy')
    expect(diags[1].errorCategory).toBe('cors_or_network')
  })
})
