import { Chess } from 'chess.js'
import { useEffect, useMemo, useState } from 'react'
import { Board } from './Board'
import { createGame, fromUci, toUci } from './chess'
import type { Color, GameRecord, MoveInput } from './chess'
import { t } from './i18n'
import { IconCheck, IconCopy, IconFlip, IconPlay, IconPlus, IconSearch, IconTrash, IconUndo } from './Icons'
import { computeOpeningStats, detectOpening, getOpeningBook, getOpeningContinuations } from './openings'
import type { OpeningEntry } from './openings'
import type { AppSettings } from './settings'

type Line = {
  id: string
  name: string
  moves: MoveInput[]
  updatedAt: number
}

type RepTab = 'explore' | 'repertoire' | 'trainer'

const keyPrefix = 'gambit-repertoire:v1:'
const maxNameLength = 80
const maxPlies = 120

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
  const line = JSON.parse(saved) as Partial<{ id: string; name: string; moves: unknown[]; updatedAt: number }> | null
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
  return { id: line.id, name: line.name.trim(), moves, updatedAt: line.updatedAt }
}

function readSavedLines() {
  const lines: Line[] = []
  try {
    for (let index = 0; index < localStorage.length; index += 1) {
      const key = localStorage.key(index)
      if (!key?.startsWith(keyPrefix)) continue
      const saved = localStorage.getItem(key)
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

export function Repertoire({ settings, games }: { settings: AppSettings; games: GameRecord[] }) {
  const lang = settings.language
  const [tab, setTab] = useState<RepTab>('explore')
  const [saved, setSaved] = useState(readSavedLines)
  const [lineId, setLineId] = useState<string | null>(null)
  const [moves, setMoves] = useState<MoveInput[]>([])
  const [name, setName] = useState('')
  const [orientation, setOrientation] = useState<Color>('w')
  const [message, setMessage] = useState('')
  const [saveError, setSaveError] = useState('')
  const [copied, setCopied] = useState(false)
  const [search, setSearch] = useState('')

  // Trainer state
  const [drillLine, setDrillLine] = useState<Line | null>(null)
  const [drillSide, setDrillSide] = useState<Color>('w')
  const [drillPly, setDrillPly] = useState(0)
  const [drillStatus, setDrillStatus] = useState('')

  const position = useMemo(() => positionFromLine(moves), [moves])
  const notation = position.history()
  const detected = useMemo(() => detectOpening(notation), [notation])
  const continuations = useMemo(() => getOpeningContinuations(notation), [notation])
  const openingStats = useMemo(() => computeOpeningStats(games), [games])
  const filteredBook = useMemo(() => {
    const q = search.trim().toLowerCase()
    const book = getOpeningBook()
    if (!q) return book.slice(0, 60)
    return book
      .filter((entry) => entry.name.toLowerCase().includes(q) || entry.eco.toLowerCase().includes(q))
      .slice(0, 60)
  }, [search])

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
    edit(line.moves)
    setTab('repertoire')
  }

  function reset() {
    setLineId(null)
    setName('')
    edit([])
  }

  function remove(id: string) {
    try {
      localStorage.removeItem(keyPrefix + id)
      if (lineId === id) reset()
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
    const line: Line = { id, name: trimmed, moves, updatedAt: Date.now() }
    try {
      localStorage.setItem(keyPrefix + id, JSON.stringify({ ...line, moves: line.moves.map(toUci) }))
      setLineId(id)
      setName(trimmed)
      setSaveError('')
      setMessage(t(lang, 'lineSaved'))
      setSaved(readSavedLines())
    } catch {
      setSaveError(t(lang, 'saveError'))
    }
  }

  // Repertoire trainer helpers
  const drillPos = useMemo(
    () => (drillLine ? positionFromLine(drillLine.moves.slice(0, drillPly)) : new Chess()),
    [drillLine, drillPly],
  )

  function startDrill(line: Line, side: Color) {
    setDrillLine(line)
    setDrillSide(side)
    setDrillPly(side === 'b' && line.moves.length > 0 ? 1 : 0)
    setDrillStatus('')
    setOrientation(side)
  }

  function handleDrillMove(move: MoveInput) {
    if (!drillLine || drillPly >= drillLine.moves.length) return
    const expected = drillLine.moves[drillPly]
    if (toUci(move) === toUci(expected)) {
      let nextPly = drillPly + 1
      if (nextPly < drillLine.moves.length) nextPly += 1
      setDrillPly(Math.min(nextPly, drillLine.moves.length))
      setDrillStatus(nextPly >= drillLine.moves.length ? t(lang, 'drillDone') : t(lang, 'drillCorrect'))
    } else {
      setDrillStatus(t(lang, 'drillWrong'))
    }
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
                    <button type="button" className="btn btn-secondary btn-sm" aria-pressed={drillSide === 'w'} onClick={() => setDrillSide('w')}>
                      {t(lang, 'white')}
                    </button>
                    <button type="button" className="btn btn-secondary btn-sm" aria-pressed={drillSide === 'b'} onClick={() => setDrillSide('b')}>
                      {t(lang, 'black')}
                    </button>
                  </div>
                </div>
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
              interactive={!position.isGameOver() && moves.length < maxPlies}
              onMove={play}
            />
          </div>

          <div style={{ display: 'flex', flexDirection: 'column', gap: '1rem' }}>
            <section className="panel">
              <div className="toolbar-row">
                <button type="button" className="btn btn-secondary btn-sm" onClick={() => setOrientation((o) => (o === 'w' ? 'b' : 'w'))}>
                  <IconFlip size={14} />
                </button>
                <button type="button" className="btn btn-secondary btn-sm" disabled={!moves.length} onClick={() => edit(moves.slice(0, -1))}>
                  <IconUndo size={14} />
                </button>
                <button type="button" className="btn btn-secondary btn-sm" disabled={!moves.length && !name} onClick={reset}>
                  <IconPlus size={14} />
                  {t(lang, 'newLine')}
                </button>
                {moves.length > 0 && (
                  <button type="button" className="btn btn-ghost btn-sm" onClick={() => void copyPgn()}>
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
                        <span>{t(lang, 'continuations')}</span>
                        <div className="chip-row">
                          {continuations.map((c) => (
                            <button key={c.san} type="button" className="chip mono" onClick={() => playSan(c.san)}>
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
              <section className="panel">
                <div className="panel-body">
                  <div className="search-box">
                    <IconSearch size={15} />
                    <input
                      type="search"
                      className="input"
                      placeholder={t(lang, 'searchOpening')}
                      value={search}
                      onChange={(e) => setSearch(e.target.value)}
                    />
                  </div>
                  <ul className="list-stack" style={{ maxHeight: '260px', overflowY: 'auto' }}>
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
