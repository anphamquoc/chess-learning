import { Chess } from 'chess.js'
import { useEffect, useMemo, useState } from 'react'
import type { AuthUser } from './authClient'
import { Board } from './Board'
import { createGame, fromUci, toUci } from './chess'
import type { Color, GameRecord, MoveInput } from './chess'
import { t } from './i18n'
import { IconCheck, IconCopy, IconFlip, IconPlay, IconPlus, IconSearch, IconTrash, IconUndo } from './Icons'
import {
  buildPersonalOpeningTree,
  canonicalPositionKey,
  computeOpeningStats,
  detectOpening,
  getOpeningBook,
  getOpeningBookVersion,
  getOpeningContinuations,
  loadFullOpeningBook,
  subscribeOpeningBook,
} from './openings'
import type { OpeningEntry } from './openings'
import type { AppSettings } from './settings'
import { appStorage } from './remoteStorage'
import { applyRepertoireMove } from './repertoireDrill'

type LineSrs = {
  intervalDays: number
  ease: number
  repetitions: number
  dueAt: number
}

type Line = {
  id: string
  name: string
  moves: MoveInput[]
  updatedAt: number
  notes?: string
  alternatives?: Record<string, string[]>
  srs?: LineSrs
}

type RepTab = 'explore' | 'repertoire' | 'trainer'

const keyPrefix = 'gambit-repertoire:v1:'
const maxNameLength = 80
const maxPlies = 120
const DAY_MS = 86_400_000

function isLegal(position: Chess, move: MoveInput) {
  return position
    .moves({ square: move.from, verbose: true })
    .some((candidate) => candidate.to === move.to && candidate.promotion === move.promotion)
}

function positionFromLine(moves: readonly MoveInput[], validate = false) {
  const position = new Chess()
  for (const move of moves) {
    if (validate && (position.isGameOver() || !isLegal(position, move))) throw new Error('Invalid line.')
    position.move(move)
  }
  return position
}

function readLine(key: string, saved: string): Line | null {
  const line = JSON.parse(saved) as Partial<{
    id: string
    name: string
    moves: unknown[]
    updatedAt: number
    notes?: string
    alternatives?: Record<string, string[]>
    srs?: LineSrs
  }> | null
  if (!line || typeof line.id !== 'string' || key !== keyPrefix + line.id) return null
  if (typeof line.name !== 'string' || !line.name.trim() || line.name.length > maxNameLength) return null
  if (typeof line.updatedAt !== 'number' || !Number.isFinite(line.updatedAt)) return null
  if (!Array.isArray(line.moves) || !line.moves.length || line.moves.length > maxPlies) return null
  const moves: MoveInput[] = []
  for (const value of line.moves) {
    const move = typeof value === 'string' ? fromUci(value) : null
    if (!move) return null
    moves.push(move)
  }
  positionFromLine(moves, true)
  return {
    id: line.id,
    name: line.name.trim(),
    moves,
    updatedAt: line.updatedAt,
    ...(typeof line.notes === 'string' && { notes: line.notes }),
    ...(line.alternatives && typeof line.alternatives === 'object' && { alternatives: line.alternatives }),
    ...(line.srs && typeof line.srs.dueAt === 'number' && { srs: line.srs }),
  }
}

function readSavedLines() {
  const lines: Line[] = []
  try {
    for (let index = 0; index < appStorage.length; index += 1) {
      const key = appStorage.key(index)
      if (!key?.startsWith(keyPrefix)) continue
      const saved = appStorage.getItem(key)
      if (!saved) continue
      try {
        const line = readLine(key, saved)
        if (line) lines.push(line)
      } catch {
        // Ignore corrupt entries.
      }
    }
    return { lines: lines.sort((a, b) => b.updatedAt - a.updatedAt), error: false }
  } catch {
    return { lines: [], error: true }
  }
}

export function Repertoire({
  settings,
  games,
  user = null,
}: {
  settings: AppSettings
  games: GameRecord[]
  user?: AuthUser | null
}) {
  const lang = settings.language
  const [tab, setTab] = useState<RepTab>('explore')
  const [saved, setSaved] = useState(readSavedLines)
  const [lineId, setLineId] = useState<string | null>(null)
  const [moves, setMoves] = useState<MoveInput[]>([])
  const [name, setName] = useState('')
  const [lineNotes, setLineNotes] = useState('')
  const [lineAlts, setLineAlts] = useState<Record<string, string[]>>({})
  const [orientation, setOrientation] = useState<Color>('w')
  const [message, setMessage] = useState('')
  const [saveError, setSaveError] = useState('')
  const [copied, setCopied] = useState(false)
  const [search, setSearch] = useState('')
  const [ecoVol, setEcoVol] = useState<'all' | 'A' | 'B' | 'C' | 'D' | 'E'>('all')
  const [visibleLimit, setVisibleLimit] = useState(60)
  const [bookVersion, setBookVersion] = useState(getOpeningBookVersion)
  const [treeColor, setTreeColor] = useState<'all' | Color>('all')
  const [treeSource, setTreeSource] = useState<'all' | 'bot' | 'local' | 'imported'>('all')
  const [treeDays, setTreeDays] = useState<7 | 30 | 90 | 'all'>('all')

  useEffect(() => {
    const unsub = subscribeOpeningBook(() => setBookVersion(getOpeningBookVersion()))
    void loadFullOpeningBook()
    return unsub
  }, [])

  // Trainer state
  const [drillLine, setDrillLine] = useState<Line | null>(null)
  const [drillSide, setDrillSide] = useState<Color>('w')
  const [drillPly, setDrillPly] = useState(0)
  const [drillAlternativeFen, setDrillAlternativeFen] = useState<string | null>(null)
  const [drillStatus, setDrillStatus] = useState('')

  const position = useMemo(() => positionFromLine(moves), [moves])
  const notation = position.history()
  const allBook = useMemo(() => {
    void bookVersion
    return getOpeningBook()
  }, [bookVersion])
  const detected = useMemo(() => {
    void bookVersion
    return detectOpening(notation)
  }, [bookVersion, notation])
  const continuations = useMemo(() => {
    void bookVersion
    return getOpeningContinuations(notation)
  }, [bookVersion, notation])
  const openingStats = useMemo(() => computeOpeningStats(games), [games])
  const personalTree = useMemo(
    () => buildPersonalOpeningTree(games, { color: treeColor, source: treeSource, days: treeDays }),
    [games, treeColor, treeDays, treeSource],
  )
  const currentTreeNode = personalTree.nodes.get(canonicalPositionKey(position.fen())) ?? null
  const repCoverage = useMemo(() => {
    const now = Date.now()
    let remembered = 0
    let due = 0
    let unseen = 0
    for (const l of saved.lines) {
      if (!l.srs) unseen += 1
      else if (l.srs.dueAt <= now) due += 1
      else remembered += 1
    }
    return { remembered, due, unseen }
  }, [saved.lines])

  const volumeCounts = useMemo(() => {
    const counts: Record<'all' | 'A' | 'B' | 'C' | 'D' | 'E', number> = {
      all: allBook.length,
      A: 0,
      B: 0,
      C: 0,
      D: 0,
      E: 0,
    }
    for (const entry of allBook) {
      const vol = entry.eco[0] as 'A' | 'B' | 'C' | 'D' | 'E'
      if (vol in counts) counts[vol] += 1
    }
    return counts
  }, [allBook])

  const matchingBook = useMemo(() => {
    const q = search.trim().toLowerCase()
    return allBook.filter((entry) => {
      if (ecoVol !== 'all' && !entry.eco.startsWith(ecoVol)) return false
      if (!q) return true
      return entry.name.toLowerCase().includes(q) || entry.eco.toLowerCase().includes(q)
    })
  }, [allBook, ecoVol, search])

  const filteredBook = useMemo(() => matchingBook.slice(0, visibleLimit), [matchingBook, visibleLimit])

  const popularFamilies = [
    'Sicilian',
    'Italian',
    'Ruy Lopez',
    'French',
    'Caro-Kann',
    "Queen's Gambit",
    "King's Indian",
    'English',
    'London',
    'Scandinavian',
    'Scotch',
    'Slav',
    'Nimzo-Indian',
    'Vienna',
  ] as const

  useEffect(() => {
    function refresh(event: StorageEvent) {
      if (!event.key || event.key.startsWith(keyPrefix)) setSaved(readSavedLines())
    }
    window.addEventListener('storage', refresh)
    return () => window.removeEventListener('storage', refresh)
  }, [])

  function edit(next: MoveInput[]) {
    setMoves(next)
    setMessage('')
    setSaveError('')
  }

  function play(move: MoveInput) {
    if (!position.isGameOver() && moves.length < maxPlies && isLegal(position, move)) {
      edit([...moves, move])
    }
  }

  function playSan(san: string) {
    const c = positionFromLine(moves)
    try {
      const m = c.move(san)
      edit([...moves, { from: m.from, to: m.to, ...(m.promotion && { promotion: m.promotion as MoveInput['promotion'] }) }])
    } catch {
      // Ignore illegal book move.
    }
  }

  function loadBookEntry(entry: OpeningEntry) {
    const c = new Chess()
    const next: MoveInput[] = []
    for (const san of entry.moves) {
      const m = c.move(san)
      next.push({ from: m.from, to: m.to, ...(m.promotion && { promotion: m.promotion as MoveInput['promotion'] }) })
    }
    setLineId(null)
    setName(`${entry.eco} ${entry.name}`)
    edit(next)
  }

  function open(line: Line) {
    setLineId(line.id)
    setName(line.name)
    setLineNotes(line.notes ?? '')
    setLineAlts(line.alternatives ?? {})
    edit(line.moves)
    setTab('repertoire')
  }

  function reset() {
    setLineId(null)
    setName('')
    setLineNotes('')
    setLineAlts({})
    edit([])
  }

  function remove(id: string) {
    try {
      appStorage.removeItem(keyPrefix + id)
      if (lineId === id) reset()
      if (drillLine?.id === id) {
        setDrillLine(null)
        setDrillAlternativeFen(null)
        setDrillPly(0)
        setDrillStatus('')
      }
      setSaved(readSavedLines())
    } catch {
      setSaveError(t(lang, 'saveError'))
    }
  }

  async function copyPgn() {
    try {
      await navigator.clipboard.writeText(position.pgn())
      setCopied(true)
      window.setTimeout(() => setCopied(false), 1500)
    } catch {
      // Ignore.
    }
  }

  function save() {
    const trimmed = name.trim() || (detected ? `${detected.eco} ${detected.name}` : '')
    if (!trimmed || trimmed.length > maxNameLength || moves.length === 0) return
    const id = lineId ?? createGame().id
    const existingLine = saved.lines.find((l) => l.id === id)
    const line: Line = {
      id,
      name: trimmed,
      moves,
      updatedAt: Date.now(),
      ...(lineNotes.trim() && { notes: lineNotes.trim() }),
      ...(Object.keys(lineAlts).length > 0 && { alternatives: lineAlts }),
      ...(existingLine?.srs && { srs: existingLine.srs }),
    }
    try {
      appStorage.setItem(keyPrefix + id, JSON.stringify({ ...line, moves: line.moves.map(toUci) }))
      setLineId(id)
      setName(trimmed)
      setSaveError('')
      setMessage(
        user
          ? lang === 'vi'
            ? 'Đã lưu biến khai cuộc & đồng bộ PostgreSQL'
            : 'Opening line saved & synced to PostgreSQL'
          : lang === 'vi'
            ? 'Chế độ khách · Chỉ lưu tạm trong phiên (đăng nhập để đồng bộ SQL)'
            : 'Guest mode · Session memory only — sign in to sync',
      )
      setSaved(readSavedLines())
    } catch {
      setSaveError(t(lang, 'saveError'))
    }
  }

  // Repertoire trainer helpers
  const drillPos = useMemo(
    () => drillAlternativeFen ? new Chess(drillAlternativeFen) : (drillLine ? positionFromLine(drillLine.moves.slice(0, drillPly)) : new Chess()),
    [drillLine, drillPly, drillAlternativeFen],
  )

  function startDrill(line: Line, side: Color) {
    setDrillLine(line)
    setDrillAlternativeFen(null)
    setDrillSide(side)
    setDrillPly(side === 'b' && line.moves.length > 0 ? 1 : 0)
    setDrillStatus('')
    setOrientation(side)
  }

  function handleDrillMove(move: MoveInput) {
    if (!drillLine || drillPly >= drillLine.moves.length) return
    const expected = drillLine.moves[drillPly]
    const posKey = canonicalPositionKey(drillPos.fen())
    const acceptedAlts = drillLine.alternatives?.[posKey] ?? []
    const result = applyRepertoireMove(drillPos, move, expected, acceptedAlts)
    if (result.kind === 'alternative' && result.fen) {
      setDrillAlternativeFen(result.fen)
      setDrillPly(drillLine.moves.length)
      setDrillStatus(lang === 'vi' ? 'Đúng nước thay thế. Biến chính kết thúc tại đây.' : 'Alternative accepted. The main line ends here.')
    } else if (result.kind === 'main') {
      let nextPly = drillPly + 1
      if (nextPly < drillLine.moves.length) nextPly += 1
      setDrillPly(Math.min(nextPly, drillLine.moves.length))
      setDrillStatus(nextPly >= drillLine.moves.length ? t(lang, 'drillDone') : t(lang, 'drillCorrect'))
    } else {
      setDrillStatus(t(lang, 'drillWrong'))
    }
  }

  function gradeDrillLine(rating: 'again' | 'hard' | 'good' | 'easy') {
    if (!drillLine) return
    const prev: LineSrs = drillLine.srs ?? { intervalDays: 0, ease: 2.5, repetitions: 0, dueAt: Date.now() }
    let { intervalDays, ease, repetitions } = prev
    if (rating === 'again') {
      repetitions = 0
      intervalDays = 0.25
      ease = Math.max(1.3, ease - 0.2)
    } else if (rating === 'hard') {
      repetitions = Math.max(1, repetitions)
      intervalDays = Math.max(1, Math.round((intervalDays || 1) * 1.2))
      ease = Math.max(1.3, ease - 0.15)
    } else if (rating === 'good') {
      repetitions += 1
      intervalDays = repetitions === 1 ? 1 : repetitions === 2 ? 3 : Math.round(intervalDays * ease)
    } else {
      repetitions += 1
      ease = Math.min(3.0, ease + 0.15)
      intervalDays = repetitions === 1 ? 4 : Math.round(Math.max(2, intervalDays) * ease * 1.3)
    }
    const nextSrs: LineSrs = { intervalDays, ease, repetitions, dueAt: Date.now() + Math.round(intervalDays * DAY_MS) }
    const updated: Line = { ...drillLine, srs: nextSrs, updatedAt: Date.now() }
    appStorage.setItem(keyPrefix + updated.id, JSON.stringify({ ...updated, moves: updated.moves.map(toUci) }))
    setDrillLine(updated)
    setSaved(readSavedLines())
    setDrillStatus(
      lang === 'vi'
        ? `Đã hẹn ôn lại sau ${intervalDays < 1 ? '6 giờ' : `${intervalDays} ngày`}.`
        : `Next drill scheduled in ${intervalDays < 1 ? '6h' : `${intervalDays}d`}.`,
    )
  }

  return (
    <div className="page-container">
      <div className="page-header">
        <div className="page-title-group">
          <h1 className="page-title">{t(lang, 'repertoireTitle')}</h1>
          <p className="page-subtitle">{t(lang, 'repertoireSubtitle')}</p>
        </div>
        <div className="tab-bar" role="tablist">
          <button type="button" role="tab" className="tab-btn" aria-selected={tab === 'explore'} onClick={() => setTab('explore')}>
            {t(lang, 'tabExplore')}
          </button>
          <button type="button" role="tab" className="tab-btn" aria-selected={tab === 'repertoire'} onClick={() => setTab('repertoire')}>
            {t(lang, 'tabRepertoire')}
          </button>
          <button type="button" role="tab" className="tab-btn" aria-selected={tab === 'trainer'} onClick={() => setTab('trainer')}>
            {t(lang, 'tabTrainer')}
          </button>
        </div>
      </div>

      {tab === 'trainer' ? (
        <div className="play-layout">
          <div className="board-column">
            <Board
              position={drillPos}
              orientation={drillSide}
              autoQueen={settings.autoQueen}
              showCoordinates={settings.showCoordinates}
              language={lang}
              interactive={Boolean(drillLine && drillPly < drillLine.moves.length && drillPos.turn() === drillSide)}
              onMove={handleDrillMove}
            />
          </div>
          <div style={{ display: 'flex', flexDirection: 'column', gap: '1rem' }}>
            <section className="panel">
              <div className="panel-head">
                <h2>{t(lang, 'tabTrainer')}</h2>
              </div>
              <div className="panel-body">
                <div className="field">
                  <span>{t(lang, 'drillSide')}</span>
                  <div className="theme-swatches">
                    <button
                      type="button"
                      className="btn btn-secondary btn-sm"
                      aria-pressed={drillSide === 'w'}
                      onClick={() => {
                        setDrillSide('w')
                        setDrillStatus('')
                      }}
                    >
                      {t(lang, 'white')}
                    </button>
                    <button
                      type="button"
                      className="btn btn-secondary btn-sm"
                      aria-pressed={drillSide === 'b'}
                      onClick={() => {
                        setDrillSide('b')
                        setDrillStatus('')
                      }}
                    >
                      {t(lang, 'black')}
                    </button>
                  </div>
                </div>
                <div className="subtle-text" style={{ fontSize: '0.75rem' }}>
                  {lang === 'vi'
                    ? `Độ phủ: ${repCoverage.remembered} đã nhớ · ${repCoverage.due} đến hạn · ${repCoverage.unseen} chưa luyện`
                    : `Coverage: ${repCoverage.remembered} remembered · ${repCoverage.due} due · ${repCoverage.unseen} unpracticed`}
                </div>
                {drillLine && (
                  <div className="field" style={{ gap: '0.3rem' }}>
                    <span className="subtle-text" style={{ fontSize: '0.72rem' }}>
                      {drillPly >= drillLine.moves.length
                        ? lang === 'vi'
                          ? 'Hoàn thành biến — chọn lịch ôn tiếp theo:'
                          : 'Line completed — choose next review interval:'
                        : lang === 'vi'
                          ? 'Tự đánh giá lịch ôn (chưa hoàn thành biến):'
                          : 'Self-rate schedule (line not finished yet):'}
                    </span>
                    <div className="srs-grid">
                      {(['again', 'hard', 'good', 'easy'] as const).map((r) => (
                        <button key={r} type="button" className="btn btn-secondary btn-sm" onClick={() => gradeDrillLine(r)}>
                          {t(lang, r === 'again' ? 'srsAgain' : r === 'hard' ? 'srsHard' : r === 'good' ? 'srsGood' : 'srsEasy')}
                        </button>
                      ))}
                    </div>
                  </div>
                )}
                {drillStatus && (
                  <p className={drillStatus === t(lang, 'drillWrong') ? 'status-alert' : 'status-ok'} role="status">
                    {drillStatus}
                  </p>
                )}
                {saved.lines.length === 0 ? (
                  <p className="muted-text">{t(lang, 'noSavedLines')}</p>
                ) : (
                  <ul className="list-stack">
                    {saved.lines.map((line) => (
                      <li key={line.id}>
                        <button
                          type="button"
                          className="list-item-btn"
                          aria-current={drillLine?.id === line.id}
                          onClick={() => startDrill(line, drillSide)}
                        >
                          <strong>{line.name}</strong>
                          <span>
                            {line.moves.length} {t(lang, 'pliesUnit')}
                            {line.srs ? (line.srs.dueAt <= Date.now() ? (lang === 'vi' ? ' · đến hạn' : ' · due') : ` · ${line.srs.intervalDays}d`) : ''}
                          </span>
                        </button>
                      </li>
                    ))}
                  </ul>
                )}
              </div>
            </section>
          </div>
        </div>
      ) : (
        <div className="play-layout">
          <div className="board-column">
            <Board
              position={position}
              orientation={orientation}
              autoQueen={settings.autoQueen}
              showCoordinates={settings.showCoordinates}
              language={lang}
              interactive={!position.isGameOver() && moves.length < maxPlies}
              onMove={play}
            />
          </div>

          <div style={{ display: 'flex', flexDirection: 'column', gap: '1rem' }}>
            <section className="panel">
              <div className="toolbar-row">
                <button
                  type="button"
                  className="btn btn-secondary btn-sm"
                  aria-label={t(lang, 'flipBoard')}
                  title={t(lang, 'flipBoard')}
                  onClick={() => setOrientation((o) => (o === 'w' ? 'b' : 'w'))}
                >
                  <IconFlip size={14} />
                </button>
                <button
                  type="button"
                  className="btn btn-secondary btn-sm"
                  aria-label={t(lang, 'undoMove')}
                  title={t(lang, 'undoMove')}
                  disabled={!moves.length}
                  onClick={() => edit(moves.slice(0, -1))}
                >
                  <IconUndo size={14} />
                </button>
                <button type="button" className="btn btn-secondary btn-sm" disabled={!moves.length && !name} onClick={reset}>
                  <IconPlus size={14} />
                  {t(lang, 'newLine')}
                </button>
                {moves.length > 0 && (
                  <button
                    type="button"
                    className="btn btn-ghost btn-sm"
                    aria-label={t(lang, 'copyPgn')}
                    title={t(lang, 'copyPgn')}
                    onClick={() => void copyPgn()}
                  >
                    {copied ? <IconCheck size={14} /> : <IconCopy size={14} />}
                  </button>
                )}
              </div>

              <div className="panel-body">
                {detected && (
                  <div>
                    <span className="opening-pill">
                      <strong>{detected.eco}</strong> {detected.name}
                    </span>
                    <p className="muted-text" style={{ marginTop: '0.4rem' }}>
                      {lang === 'vi' ? detected.summaryVi : detected.summaryEn}
                    </p>
                    <p className="subtle-text" style={{ marginTop: '0.25rem' }}>
                      <strong>{t(lang, 'strategyPlan')}:</strong> {lang === 'vi' ? detected.planVi : detected.planEn}
                    </p>
                  </div>
                )}

                {tab === 'explore' && (
                  <>
                    {continuations.length > 0 && (
                      <div className="field">
                        <span
                          title={
                            lang === 'vi'
                              ? 'Số biến thể khai cuộc có tên trong cơ sở dữ liệu ECO (không phải tần suất ván đấu).'
                              : 'Number of named ECO opening lines in this database (not observed game frequency).'
                          }
                        >
                          {t(lang, 'continuations')} ({lang === 'vi' ? 'số biến ECO' : 'ECO lines'})
                        </span>
                        <div className="chip-row">
                          {continuations.map((c) => (
                            <button
                              key={c.san}
                              type="button"
                              className="chip mono"
                              title={
                                lang === 'vi'
                                  ? `${c.entries.length} biến ECO bắt đầu bằng ${c.san}`
                                  : `${c.entries.length} ECO lines after ${c.san}`
                              }
                              onClick={() => playSan(c.san)}
                            >
                              {c.san} ({c.entries.length})
                            </button>
                          ))}
                        </div>
                      </div>
                    )}
                    <button
                      type="button"
                      className="btn btn-secondary btn-sm"
                      disabled={!moves.length}
                      onClick={() => {
                        save()
                        setTab('repertoire')
                      }}
                    >
                      <IconPlay size={14} />
                      {t(lang, 'saveToRepertoire')}
                    </button>
                  </>
                )}

                {tab === 'repertoire' && (
                  <>
                    {notation.length ? (
                      <p className="mono subtle-text">
                        {Array.from({ length: Math.ceil(notation.length / 2) }, (_, i) =>
                          `${i + 1}. ${notation.slice(i * 2, i * 2 + 2).join(' ')}`,
                        ).join('  ')}
                      </p>
                    ) : (
                      <p className="muted-text">{t(lang, 'emptyLine')}</p>
                    )}
                    <form
                      onSubmit={(event) => {
                        event.preventDefault()
                        save()
                      }}
                      style={{ display: 'flex', flexDirection: 'column', gap: '0.5rem' }}
                    >
                      <input
                        className="input"
                        placeholder={t(lang, 'lineName')}
                        value={name}
                        required
                        maxLength={maxNameLength}
                        onChange={(e) => setName(e.target.value)}
                      />
                      <button className="btn btn-primary btn-sm" type="submit" disabled={!name.trim() || !moves.length}>
                        {t(lang, 'saveLine')}
                      </button>
                    </form>
                    {message && <p className="status-ok">{message}</p>}
                    {saveError && <p className="status-alert">{saveError}</p>}
                  </>
                )}
              </div>
            </section>

            {tab === 'explore' ? (
              <>
              <section className="panel" aria-labelledby="personal-explorer-heading">
                <div className="panel-head">
                  <h2 id="personal-explorer-heading">
                    {lang === 'vi' ? 'Cây khai cuộc từ ván cá nhân' : 'Personal Opening Tree'}
                  </h2>
                  <span className="subtle-text mono">
                    {personalTree.includedGames} {lang === 'vi' ? 'ván' : 'games'}
                  </span>
                </div>
                <div className="panel-body">
                  <div className="training-toolbar">
                    <select
                      className="select"
                      style={{ width: 'auto', minHeight: '2rem', fontSize: '0.75rem' }}
                      aria-label={lang === 'vi' ? 'Màu ván cá nhân' : 'Personal tree color'}
                      value={treeColor}
                      onChange={(e) => setTreeColor(e.target.value as 'all' | Color)}
                    >
                      <option value="all">{lang === 'vi' ? 'Màu: Cả hai' : 'Color: Both'}</option>
                      <option value="w">{t(lang, 'white')}</option>
                      <option value="b">{t(lang, 'black')}</option>
                    </select>
                    <select
                      className="select"
                      style={{ width: 'auto', minHeight: '2rem', fontSize: '0.75rem' }}
                      aria-label={lang === 'vi' ? 'Nguồn ván cá nhân' : 'Personal tree source'}
                      value={treeSource}
                      onChange={(e) => setTreeSource(e.target.value as 'all' | 'bot' | 'local' | 'imported')}
                    >
                      <option value="all">{lang === 'vi' ? 'Nguồn: Tất cả' : 'Source: All'}</option>
                      <option value="bot">Bot</option>
                      <option value="local">Local</option>
                      <option value="imported">Import</option>
                    </select>
                    <select
                      className="select"
                      style={{ width: 'auto', minHeight: '2rem', fontSize: '0.75rem' }}
                      aria-label={lang === 'vi' ? 'Thời gian ván cá nhân' : 'Personal tree period'}
                      value={treeDays}
                      onChange={(e) => setTreeDays(e.target.value === 'all' ? 'all' : (Number(e.target.value) as 7 | 30 | 90))}
                    >
                      <option value="all">{lang === 'vi' ? 'Mọi thời gian' : 'All time'}</option>
                      <option value={7}>{lang === 'vi' ? '7 ngày' : '7d'}</option>
                      <option value={30}>{lang === 'vi' ? '30 ngày' : '30d'}</option>
                      <option value={90}>{lang === 'vi' ? '90 ngày' : '90d'}</option>
                    </select>
                  </div>
                  {personalTree.includedGames === 0 ? (
                    <p className="muted-text" style={{ fontSize: '0.8rem', margin: 0 }}>
                      {lang === 'vi'
                        ? 'Chưa có ván hoàn thành xác định màu của bạn (loại trừ ván trung lập, đang chơi & luyện tập).'
                        : 'No completed personal games match these filters (neutral, ongoing & practice games excluded).'}
                    </p>
                  ) : currentTreeNode && currentTreeNode.continuations.length > 0 ? (
                    <>
                      <div className="subtle-text mono" style={{ fontSize: '0.72rem' }}>
                        {lang === 'vi'
                          ? `Thế cờ hiện tại: ${currentTreeNode.games} ván · ${currentTreeNode.wins}T/${currentTreeNode.draws}H/${currentTreeNode.losses}B (${currentTreeNode.winRate}%)${currentTreeNode.lowSample ? ' · mẫu nhỏ' : ''}`
                          : `Current position: ${currentTreeNode.games} games · ${currentTreeNode.wins}W/${currentTreeNode.draws}D/${currentTreeNode.losses}L (${currentTreeNode.winRate}%)${currentTreeNode.lowSample ? ' · low sample' : ''}`}
                      </div>
                      <ul className="list-stack" style={{ maxHeight: '200px', overflowY: 'auto' }}>
                        {currentTreeNode.continuations.map((c) => (
                          <li key={c.uci} className="kv-row" style={{ gap: '0.5rem' }}>
                            <button type="button" className="btn btn-ghost btn-sm mono" onClick={() => playSan(c.san)}>
                              {c.san}
                            </button>
                            <span className="subtle-text mono" style={{ fontSize: '0.74rem' }}>
                              n={c.games} · {c.wins}T/{c.draws}H/{c.losses}B ({c.winRate}%){c.lowSample ? ' *' : ''}
                            </span>
                          </li>
                        ))}
                      </ul>
                    </>
                  ) : (
                    <p className="muted-text" style={{ fontSize: '0.8rem', margin: 0 }}>
                      {lang === 'vi'
                        ? 'Chưa có nước tiếp theo từ thế cờ này trong lịch sử cá nhân.'
                        : 'No follow-up moves reached from this position in your personal games.'}
                    </p>
                  )}
                </div>
              </section>
              <section className="panel">
                <div className="panel-head">
                  <h2>{lang === 'vi' ? 'Kho khai cuộc ECO' : 'ECO Opening Library'}</h2>
                  <span className="subtle-text mono">
                    {filteredBook.length} / {matchingBook.length}
                  </span>
                </div>
                <div className="panel-body">
                  <div className="search-box">
                    <IconSearch size={15} />
                    <input
                      type="search"
                      className="input"
                      placeholder={t(lang, 'searchOpening')}
                      value={search}
                      onChange={(e) => {
                        setSearch(e.target.value)
                        setVisibleLimit(60)
                      }}
                    />
                  </div>
                  <div className="training-toolbar">
                    <select
                      className="select"
                      style={{ width: 'auto', minHeight: '2rem', paddingBlock: '0.2rem', fontSize: '0.78rem' }}
                      aria-label={lang === 'vi' ? 'Nhóm ECO' : 'ECO Volume'}
                      value={ecoVol}
                      onChange={(e) => {
                        setEcoVol(e.target.value as 'all' | 'A' | 'B' | 'C' | 'D' | 'E')
                        setVisibleLimit(60)
                      }}
                    >
                      <option value="all">{lang === 'vi' ? 'Nhóm: Tất cả' : 'Volume: All'} ({volumeCounts.all})</option>
                      <option value="A">{lang === 'vi' ? 'A · Cánh' : 'A · Flank'} ({volumeCounts.A})</option>
                      <option value="B">{lang === 'vi' ? 'B · Bán mở' : 'B · Semi-Open'} ({volumeCounts.B})</option>
                      <option value="C">{lang === 'vi' ? 'C · Mở' : 'C · Open'} ({volumeCounts.C})</option>
                      <option value="D">{lang === 'vi' ? 'D · Đóng' : 'D · Closed'} ({volumeCounts.D})</option>
                      <option value="E">{lang === 'vi' ? 'E · Ấn Độ' : 'E · Indian'} ({volumeCounts.E})</option>
                    </select>
                    <select
                      className="select"
                      style={{ width: 'auto', minHeight: '2rem', paddingBlock: '0.2rem', fontSize: '0.78rem' }}
                      aria-label={lang === 'vi' ? 'Họ khai cuộc phổ biến' : 'Popular families'}
                      value={popularFamilies.find((f) => f.toLowerCase() === search.toLowerCase()) ?? ''}
                      onChange={(e) => {
                        setSearch(e.target.value)
                        setVisibleLimit(60)
                      }}
                    >
                      <option value="">{lang === 'vi' ? 'Họ khai cuộc: Tất cả' : 'Family: All'}</option>
                      {popularFamilies.map((fam) => (
                        <option key={fam} value={fam}>{fam}</option>
                      ))}
                    </select>
                    {(ecoVol !== 'all' || search.trim() !== '') && (
                      <button
                        type="button"
                        className="btn btn-ghost btn-sm"
                        style={{ minHeight: 'auto', padding: '0.15rem 0.45rem' }}
                        onClick={() => {
                          setEcoVol('all')
                          setSearch('')
                          setVisibleLimit(60)
                        }}
                      >
                        {lang === 'vi' ? 'Xóa lọc' : 'Clear'}
                      </button>
                    )}
                  </div>
                  <ul className="list-stack" style={{ maxHeight: '300px', overflowY: 'auto' }}>
                    {filteredBook.map((entry) => (
                      <li key={entry.eco + entry.name}>
                        <button type="button" className="list-item-btn" onClick={() => loadBookEntry(entry)}>
                          <strong>
                            {entry.eco} · {entry.name}
                          </strong>
                          <span className="mono">{entry.moves.join(' ')}</span>
                        </button>
                      </li>
                    ))}
                  </ul>
                  {filteredBook.length < matchingBook.length && (
                    <button
                      type="button"
                      className="btn btn-secondary btn-sm"
                      onClick={() => setVisibleLimit((n) => n + 60)}
                    >
                      {lang === 'vi'
                        ? `Xem thêm (+${Math.min(60, matchingBook.length - filteredBook.length)})`
                        : `Load more (+${Math.min(60, matchingBook.length - filteredBook.length)})`}
                    </button>
                  )}
                  {openingStats.length > 0 && (
                    <div className="field">
                      <span>{t(lang, 'openingStats')}</span>
                      <ul className="list-stack">
                        {openingStats.slice(0, 5).map((row) => (
                          <li key={row.eco} className="kv-row">
                            <span>{row.eco} {row.name}</span>
                            <span className="mono">{row.wins}W/{row.draws}D/{row.losses}L</span>
                          </li>
                        ))}
                      </ul>
                    </div>
                  )}
                </div>
              </section>
              </>
            ) : (
              <section className="panel">
                <div className="panel-head">
                  <h2>{t(lang, 'savedLines')}</h2>
                </div>
                <div className="panel-body">
                  {!saved.lines.length ? (
                    <p className="muted-text">{t(lang, 'noSavedLines')}</p>
                  ) : (
                    <ul className="list-stack">
                      {saved.lines.map((line) => (
                        <li key={line.id} style={{ display: 'flex', gap: '0.4rem', alignItems: 'center' }}>
                          <button
                            type="button"
                            className="list-item-btn"
                            aria-current={line.id === lineId}
                            onClick={() => open(line)}
                          >
                            <strong>{line.name}</strong>
                            <span>{line.moves.length} {t(lang, 'pliesUnit')}</span>
                          </button>
                          <button type="button" className="btn btn-ghost btn-icon" onClick={() => remove(line.id)} aria-label={t(lang, 'deleteLine')}>
                            <IconTrash size={14} />
                          </button>
                        </li>
                      ))}
                    </ul>
                  )}
                </div>
              </section>
            )}
          </div>
        </div>
      )}
    </div>
  )
}
