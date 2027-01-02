import { describe, expect, it } from 'vitest'
import { importGamePgn } from './chess'
import {
  buildPersonalOpeningTree,
  canonicalPositionKey,
  detectOpening,
  getOpeningBookVersion,
  getOpeningContinuations,
  subscribeOpeningBook,
} from './openings'

describe('opening explorer', () => {
  it('detects the most specific matching ECO opening', () => {
    expect(detectOpening(['e4', 'c5'])?.eco).toBe('B20')
    expect(detectOpening(['e4', 'e5', 'Nf3', 'Nc6', 'Bc4', 'Bc5', 'c3'])?.eco).toBe('C54')
    expect(detectOpening(['d4', 'd5', 'Bf4'])?.name).toBe('London System')
    expect(detectOpening([])).toBeNull()
  })

  it('returns book continuations for a prefix', () => {
    const next = getOpeningContinuations(['e4', 'e5', 'Nf3', 'Nc6']).map((c) => c.san)
    expect(next).toContain('Bc4')
    expect(next).toContain('Bb5')
    expect(next).toContain('d4')
  })

  it('normalizes clocks and uncapturable en passant but preserves legal captures and castling rights', () => {
    const noCapture = '4k3/8/8/3p4/8/8/8/4K3 w - d6 0 2'
    expect(canonicalPositionKey(noCapture)).toBe(canonicalPositionKey('4k3/8/8/3p4/8/8/8/4K3 w - - 17 42'))
    const capturable = '4k3/8/8/3pP3/8/8/8/4K3 w - d6 0 2'
    expect(canonicalPositionKey(capturable)).not.toBe(canonicalPositionKey('4k3/8/8/3pP3/8/8/8/4K3 w - - 0 2'))
    expect(canonicalPositionKey('r3k2r/8/8/8/8/8/8/R3K2R w KQkq - 0 1')).not.toBe(canonicalPositionKey('r3k2r/8/8/8/8/8/8/R3K2R w - - 0 1'))
  })

  it('counts a repeated position and continuation only once per game', () => {
    const repeated = importGamePgn('[Result "1/2-1/2"]\n\n1. Nf3 Nf6 2. Ng1 Ng8 3. Nf3 Nf6 1/2-1/2', 'en', 'w')
    const tree = buildPersonalOpeningTree([repeated])
    const root = tree.nodes.get(tree.rootKey)!
    expect(root.games).toBe(1)
    expect(root.continuations.find((move) => move.san === 'Nf3')?.games).toBe(1)
  })

  it('merges transpositions into one canonical node while excluding neutral, ongoing, and practice games (GJ-ENH-05)', () => {
    const line1 = importGamePgn('[Result "1-0"]\n\n1. d4 d5 2. Nf3 Nf6 1-0', 'vi', 'w')
    const line2 = importGamePgn('[Result "0-1"]\n\n1. Nf3 Nf6 2. d4 d5 0-1', 'vi', 'w')
    const neutral = importGamePgn('[Result "1-0"]\n\n1. d4 d5 1-0', 'vi')
    const practice = { ...importGamePgn('[Result "1-0"]\n\n1. d4 d5 1-0', 'vi', 'w'), isPractice: true }

    const tree = buildPersonalOpeningTree([line1, line2, neutral, practice], { color: 'w' })
    expect(tree.includedGames).toBe(2)
    expect(tree.excludedGames).toBe(2)

    // Both move orders reach the exact same canonical position after 2 moves
    const key = canonicalPositionKey('rnbqkb1r/ppp1pppp/5n2/3p4/3P4/5N2/PPP1PPPP/RNBQKB1R w KQkq - 2 3')
    const node = tree.nodes.get(key)
    expect(node?.games).toBe(2)
    expect(node?.wins).toBe(1)
    expect(node?.losses).toBe(1)
    expect(node?.winRate).toBe(50)
    expect(node?.lowSample).toBe(true)

    // Different castling rights must stay distinct
    const diffCastling = canonicalPositionKey('rnbqkb1r/ppp1pppp/5n2/3p4/3P4/5N2/PPP1PPPP/RNBQKB1R w - - 2 3')
    expect(diffCastling).not.toBe(key)
  })

  it('exposes opening book version and supports subscribe/unsubscribe (GJ24-02)', () => {
    expect(typeof getOpeningBookVersion()).toBe('number')
    const unsub = subscribeOpeningBook(() => {})
    expect(typeof unsub).toBe('function')
    unsub()
  })
})
