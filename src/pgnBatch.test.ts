import { describe, expect, it } from 'vitest'
import { importGamePgn } from './chess'
import { gameFingerprint, previewBulkPgnImport, splitBulkPgn } from './pgnBatch'

describe('pgnBatch (GJ-ENH-12)', () => {
  it('splits multi-game PGNs, detects valid/invalid/duplicates accurately, and preserves headers', () => {
    const g1 = '[Event "G1"]\n[Result "1-0"]\n\n1. e4 e5 2. Nf3 Nc6 1-0'
    const g2 = '[Event "G2"]\n[Result "0-1"]\n\n1. f3 e5 2. g4 Qh4# 0-1'
    const g3 = '[Event "G3"]\n[Result "1/2-1/2"]\n\n1. d4 d5 1/2-1/2'
    const bad = '[Event "Bad"]\n[Result "1-0"]\n\n1. e4 e5 2. Qh9 1-0'
    const dupOfG1 = '[Event "G1 Renamed"]\n[Result "1-0"]\n\n1. e4 e5 2. Nf3 Nc6 1-0'

    const existing = [importGamePgn(g1, 'vi', 'w')]
    const bulk = [g2, g3, bad, dupOfG1].join('\n\n')
    expect(splitBulkPgn(bulk)).toHaveLength(4)

    const preview = previewBulkPgnImport(bulk, existing, 'vi', 'w')
    expect(preview.total).toBe(4)
    expect(preview.valid).toHaveLength(2)
    expect(preview.duplicateCount).toBe(1)
    expect(preview.invalid).toHaveLength(1)
    expect(preview.valid[0].pgnHeaders?.Event).toBe('G2')
    expect(preview.valid[1].pgnHeaders?.Event).toBe('G3')

    // Fingerprint ignores Event header renaming while preserving moves/result
    expect(gameFingerprint(existing[0])).toBe(gameFingerprint(importGamePgn(dupOfG1, 'vi')))
  })
})
