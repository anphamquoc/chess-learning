export function parseCsvRow(rawLine: string): string[]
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
        fen: string
        setupMove: string
        solverColor: 'w' | 'b'
        line: string[]
        rating: number
        theme: string
        themes: string[]
        openingTags?: string[]
        goal: 'mate' | 'move'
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
  byRatingBand: Record<string, number>
  topThemes: Record<string, number>
}>
