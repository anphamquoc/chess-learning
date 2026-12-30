export const VALIDATOR_VERSION: string
export function canonicalPuzzleHash(solverFen: string, solutionUci: string[] | string, objective?: string): string
export function parseCsvRow(rawLine: string): string[]
export function stratifiedSamplePuzzles<T extends { rating: number; theme?: string }>(
  puzzles: T[],
  targetCount: number,
  seed?: number,
): T[]
export function processLichessRow(
  cols: string[],
  snapshotVersion?: string,
):
  | { ok: false; reason: string }
  | {
      ok: true
      sig: string
      puzzle: {
        id: string
        source: string
        sourceId: string
        snapshotVersion: string
        contentVersion: string
        schemaVersion: number
        setupFen: string
        setupMove: string
        setupMoveUci: string
        fen: string
        solverColor: 'w' | 'b'
        line: string[]
        rating: number
        theme: string
        themes: string[]
        openingTags?: string[]
        goal: 'mate' | 'move'
        canonicalHash: string
        validatorVersion: string
        validationStatus: 'verified'
        provenance: { sourceUrl: string; license: string }
        title: string
      }
    }
export function runEtlFromStream(
  readable: AsyncIterable<string> | Iterable<string>,
  options?: {
    limit?: number
    snapshotVersion?: string
    onValid?: (puzzle: unknown) => void
  },
): Promise<{
  totalRows: number
  validCount: number
  uniqueCount: number
  duplicateCount: number
  quarantinedCount: number
  rejectionReasons: Record<string, number>
  invalidSamples: Array<{ row: number; id: string; reason: string }>
  byRatingBand: Record<string, number>
  topThemes: Record<string, number>
}>
export function buildV5Release(
  puzzles: unknown[],
  outDir: string,
  options?: {
    releaseId?: string
    sourceSnapshot?: string
    source?: string
    license?: string
    shardSize?: number
    maxShardDecodedBytes?: number
    seed?: number
    writeLatest?: boolean
  },
): {
  manifest: {
    schemaVersion: number
    releaseId: string
    sourceSnapshot: string
    source: string
    license: string
    codec: string
    validatorVersion: string
    totalUnique: number
    totalCompressedBytes: number
    totalDecodedBytes: number
    shardCount: number
    shards: Array<{
      id: string
      objectKey: string
      ratingMinInclusive: number | null
      ratingMaxExclusive: number | null
      count: number
      compressedBytes: number
      decodedBytes: number
      sha256: string
      themeIds: string[]
    }>
    packs: Array<{
      id: string
      label: string
      shardIds: string[]
      uniqueCount: number
      compressedBytes: number
      decodedBytes: number
    }>
  }
  manifestKey: string
  manifestSha256: string
}
export function verifyV5Release(
  outDir: string,
  releaseId?: string,
): {
  ok: true
  releaseId: string
  manifestSha256: string
  shards: number
  verifiedCount: number
  totalCompressedBytes: number
  totalDecodedBytes: number
}
