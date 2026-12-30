import { Chess } from 'chess.js'
import { useEffect, useMemo, useState } from 'react'
import { Board } from './Board'
import type { MoveInput, Square } from './chess'
import { t } from './i18n'
import { IconHint, IconPlus, IconTrash } from './Icons'
import { upsertMistake } from './mistakes'
import {
  builtinPackPuzzles,
  clearCustomPuzzles,
  loadOfflinePuzzlePack,
  parseLichessCsv,
  parsePuzzleJson,
  pickAdaptivePuzzle,
  saveCustomPuzzles,
} from './puzzlePack'
import type { PackPuzzle } from './puzzlePack'
import type { AppSettings } from './settings'
import {
  dailyGoal,
  getTrainingPlan,
  getTrainingStreak,
  loadAttempts,
  loadPuzzleRating,
  loadRushHighScores,
  saveAttempt,
  saveRushHighScore,
  updatePuzzleRating,
} from './trainingData'
import type { RushMode } from './trainingData'

function isCorrectMove(pos: Chess, puzzle: PackPuzzle, move: MoveInput, step: number): boolean {
  const expected = puzzle.line[step]
  if (!expected) return false
  const clone = new Chess(pos.fen())
  try {
    clone.move(move)
  } catch {
    return false
  }
  if (puzzle.goal === 'mate' && step === puzzle.line.length - 1 && clone.isCheckmate()) return true
  return move.from === expected.from && move.to === expected.to && move.promotion === expected.promotion
}

export function Training({ settings }: { settings: AppSettings }) {
  const lang = settings.language
  const [pool, setPool] = useState<PackPuzzle[]>(builtinPackPuzzles)
  const [tab, setTab] = useState<'rated' | RushMode>('rated')
  const [eloBucket, setEloBucket] = useState('auto')
  const [themeFilter, setThemeFilter] = useState('all')
  const [rating, setRating] = useState<number>(() => loadPuzzleRating())
  const [seenIds, setSeenIds] = useState<Set<string>>(() => new Set())
  const [active, setActive] = useState<PackPuzzle>(() => builtinPackPuzzles()[0])
  const [step, setStep] = useState(0)
  const [status, setStatus] = useState('')
  const [tried, setTried] = useState(false)
  const [showHint, setShowHint] = useState(false)
  const [seconds, setSeconds] = useState(0)
  const [solved, setSolved] = useState(false)
  const [attemptVersion, setAttemptVersion] = useState(0)

  // Rush / Survival state
  const [rushActive, setRushActive] = useState(false)
  const [rushScore, setRushScore] = useState(0)
  const [rushStrikes, setRushStrikes] = useState(0)
  const [rushTime, setRushTime] = useState(180)
  const [rushIdx, setRushIdx] = useState(0)
  const [rushHigh, setRushHigh] = useState(() => loadRushHighScores())

  // Import state
  const [showImport, setShowImport] = useState(false)
  const [importText, setImportText] = useState('')
  const [importMsg, setImportMsg] = useState('')
  const [importErr, setImportErr] = useState('')

  useEffect(() => {
    let mounted = true
    void loadOfflinePuzzlePack().then((loaded) => {
      if (!mounted) return
      setPool(loaded)
      const picked = pickAdaptivePuzzle(loaded, loadPuzzleRating(), new Set(), 'auto', 'all')
      if (picked) {
        setActive(picked)
        setStep(0)
        setSolved(false)
        setTried(false)
        setStatus('')
      }
    })
    return () => {
      mounted = false
    }
  }, [])

  const attempts = useMemo(() => {
    void attemptVersion
    try {
      return loadAttempts()
    } catch {
      return []
    }
  }, [attemptVersion])

  const plan = useMemo(() => getTrainingPlan(attempts), [attempts])
  const streak = useMemo(() => getTrainingStreak(attempts), [attempts])
  const themes = useMemo(() => ['all', ...Array.from(new Set(pool.map((p) => p.theme)))].slice(0, 12), [pool])

  useEffect(() => {
    if (tab !== 'rated' || solved) return
    const timer = window.setInterval(() => setSeconds((s) => s + 1), 1000)
    return () => window.clearInterval(timer)
  }, [solved, tab])

  useEffect(() => {
    if (!rushActive || tab === 'survival' || tab === 'rated') return
    const timer = window.setInterval(() => {
      setRushTime((left) => {
        if (left <= 1) {
          setRushActive(false)
          return 0
        }
        return left - 1
      })
    }, 1000)
    return () => window.clearInterval(timer)
  }, [rushActive, tab])

  useEffect(() => {
    if (!rushActive && tab !== 'rated' && rushScore > 0) {
      setRushHigh(saveRushHighScore(tab, rushScore))
    }
  }, [rushActive, rushScore, tab])

  const currentPos = useMemo(() => {
    const c = new Chess(active.fen)
    for (let i = 0; i < step; i += 1) {
      try {
        c.move(active.line[i])
      } catch {
        break
      }
    }
    return c
  }, [active, step])

  const rushSorted = useMemo(() => [...pool].sort((a, b) => a.rating - b.rating), [pool])
  const rushPuzzle = rushSorted[rushIdx % Math.max(1, rushSorted.length)] ?? active

  function loadNext(nextBucket = eloBucket, nextTheme = themeFilter) {
    const nextSeen = new Set(seenIds)
    nextSeen.add(active.id)
    const picked = pickAdaptivePuzzle(pool, rating, nextSeen, nextBucket, nextTheme)
    if (picked) {
      setSeenIds(nextSeen)
      setActive(picked)
      setStep(0)
      setSolved(false)
      setTried(false)
      setShowHint(false)
      setStatus('')
      setSeconds(0)
    }
  }

  function handleMove(mv: MoveInput) {
    if (solved) return
    if (isCorrectMove(currentPos, active, mv, step)) {
      const nextStep = step + 2
      if (nextStep >= active.line.length) {
        if (!tried) {
          setRating(updatePuzzleRating(true, active.rating))
          try {
            saveAttempt({ id: Math.random().toString(36).slice(2), puzzleId: active.id, solved: true, at: Date.now() })
            setAttemptVersion((v) => v + 1)
          } catch {
            // Ignore storage quota errors.
          }
        }
        setStep(Math.min(step + 1, active.line.length))
        setSolved(true)
        setShowHint(false)
        setStatus(t(lang, 'puzzleSolved'))
      } else {
        setStep(nextStep)
        setStatus(t(lang, 'drillCorrect'))
      }
    } else {
      if (!tried) {
        setRating(updatePuzzleRating(false, active.rating))
        upsertMistake({ fen: active.fen, bestMove: active.line[0], source: 'puzzle', label: active.title })
      }
      setTried(true)
      setStatus(t(lang, 'puzzleMissed'))
    }
  }

  function reveal() {
    if (!tried) {
      setRating(updatePuzzleRating(false, active.rating))
      upsertMistake({ fen: active.fen, bestMove: active.line[0], source: 'puzzle', label: active.title })
    }
    setTried(true)
    setSolved(true)
    setStep(active.line.length)
    setStatus(`${active.line[0].from}→${active.line[0].to}`)
  }

  function startRush(mode: RushMode) {
    setTab(mode)
    setRushScore(0)
    setRushStrikes(0)
    setRushIdx(0)
    setRushTime(mode === 'rush3' ? 180 : 300)
    setRushActive(true)
  }

  function handleRushMove(mv: MoveInput) {
    if (!rushActive) return
    const pos = new Chess(rushPuzzle.fen)
    if (isCorrectMove(pos, rushPuzzle, mv, 0)) {
      setRushScore((s) => s + 1)
    } else {
      const nextStrikes = rushStrikes + 1
      setRushStrikes(nextStrikes)
      if (nextStrikes >= 3) {
        setRushActive(false)
        return
      }
    }
    setRushIdx((i) => i + 1)
  }

  async function handleImport() {
    try {
      const trimmed = importText.trim()
      const items = trimmed.startsWith('[') ? parsePuzzleJson(trimmed, 500) : parseLichessCsv(trimmed, 500)
      if (!items.length) throw new Error('No valid puzzles found.')
      saveCustomPuzzles(items)
      const reloaded = await loadOfflinePuzzlePack()
      setPool(reloaded)
      setImportMsg(`${t(lang, 'importedPuzzlesMsg')} (+${items.length})`)
      setImportErr('')
      setImportText('')
      setShowImport(false)
    } catch (err) {
      setImportMsg('')
      setImportErr(err instanceof Error ? err.message : 'Import failed.')
    }
  }

  const hintSquares: Square[] = showHint && !solved && active.line[step] ? [active.line[step].from] : []

  return (
    <div className="page-container">
      <div className="page-header">
        <div className="page-title-group">
          <h1 className="page-title">{t(lang, 'trainingTitle')}</h1>
          <p className="page-subtitle">{t(lang, 'trainingSubtitle')}</p>
        </div>
        <div className="header-actions">
          <span className="opening-pill">
            {t(lang, 'puzzleCountLabel')}: <strong>{pool.length}</strong>
          </span>
          <span className="opening-pill">
            {t(lang, 'statPuzzleRating')}: <strong>{rating}</strong>
          </span>
          <span className="opening-pill">
            {t(lang, 'statStreak')}: <strong>{streak}d</strong>
          </span>
          <button type="button" className="btn btn-secondary btn-sm" onClick={() => setShowImport((v) => !v)}>
            <IconPlus size={14} />
            {t(lang, 'importPuzzlePack')}
          </button>
        </div>
      </div>

      {showImport && (
        <section className="panel">
          <div className="panel-body">
            <textarea
              className="textarea mono"
              rows={5}
              placeholder="PuzzleId,FEN,Moves,Rating,... or JSON array"
              value={importText}
              onChange={(e) => setImportText(e.target.value)}
            />
            {importErr && <p className="status-alert">{importErr}</p>}
            <div className="header-actions">
              <button type="button" className="btn btn-primary btn-sm" disabled={!importText.trim()} onClick={() => void handleImport()}>
                {t(lang, 'importPgnBtn')}
              </button>
              <button
                type="button"
                className="btn btn-danger btn-sm"
                onClick={() => {
                  clearCustomPuzzles()
                  void loadOfflinePuzzlePack().then(setPool)
                }}
              >
                <IconTrash size={14} />
                {t(lang, 'clearCustomPuzzles')}
              </button>
            </div>
          </div>
        </section>
      )}
      {importMsg && <p className="status-ok">{importMsg}</p>}

      <div className="tab-bar" role="tablist">
        <button type="button" role="tab" className="tab-btn" aria-selected={tab === 'rated'} onClick={() => { setTab('rated'); setRushActive(false) }}>
          {t(lang, 'tabRated')}
        </button>
        <button type="button" role="tab" className="tab-btn" aria-selected={tab === 'rush3'} onClick={() => startRush('rush3')}>
          {t(lang, 'tabRush3')}
        </button>
        <button type="button" role="tab" className="tab-btn" aria-selected={tab === 'rush5'} onClick={() => startRush('rush5')}>
          {t(lang, 'tabRush5')}
        </button>
        <button type="button" role="tab" className="tab-btn" aria-selected={tab === 'survival'} onClick={() => startRush('survival')}>
          {t(lang, 'tabSurvival')}
        </button>
      </div>

      {tab !== 'rated' ? (
        <div className="play-layout">
          <div className="board-column">
            <Board
              key={`${tab}-${rushIdx}`}
              position={new Chess(rushPuzzle.fen)}
              orientation={new Chess(rushPuzzle.fen).turn()}
              autoQueen={settings.autoQueen}
              showCoordinates={settings.showCoordinates}
              interactive={rushActive}
              onMove={handleRushMove}
            />
          </div>
          <section className="panel">
            <div className="panel-head">
              <h2>{tab === 'rush3' ? t(lang, 'tabRush3') : tab === 'rush5' ? t(lang, 'tabRush5') : t(lang, 'tabSurvival')}</h2>
              <span className="subtle-text mono">{t(lang, 'rushBest')}: {rushHigh[tab]}</span>
            </div>
            <div className="panel-body">
              <div className="vision-prompt">
                <span className="vision-target">{rushScore}</span>
                {tab !== 'survival' && (
                  <span className="mono">{Math.floor(rushTime / 60)}:{String(rushTime % 60).padStart(2, '0')}</span>
                )}
                <span className="rush-strikes">
                  {t(lang, 'rushStrikes')}: {rushStrikes}/3
                </span>
              </div>
              {!rushActive && (
                <button type="button" className="btn btn-primary" onClick={() => startRush(tab)}>
                  {t(lang, 'rushStart')}
                </button>
              )}
              <p className="muted-text">
                ~{rushPuzzle.rating} · {rushPuzzle.theme}
              </p>
            </div>
          </section>
        </div>
      ) : (
        <>
          <div className="filter-bar">
            <div className="chip-row" role="group" aria-label="Elo filter">
              {(
                [
                  ['auto', t(lang, 'eloAll')],
                  ['lt1000', '<1000'],
                  ['1000-1400', '1000–1400'],
                  ['1400-1800', '1400–1800'],
                  ['gt1800', '1800+'],
                ] as const
              ).map(([id, label]) => (
                <button
                  key={id}
                  type="button"
                  className="chip"
                  aria-pressed={eloBucket === id}
                  onClick={() => {
                    setEloBucket(id)
                    loadNext(id, themeFilter)
                  }}
                >
                  {label}
                </button>
              ))}
            </div>
          </div>

          <div className="chip-row" role="group" aria-label="Theme filter">
            {themes.map((theme) => (
              <button
                key={theme}
                type="button"
                className="chip"
                aria-pressed={themeFilter === theme}
                onClick={() => {
                  setThemeFilter(theme)
                  loadNext(eloBucket, theme)
                }}
              >
                {theme === 'all' ? t(lang, 'allThemes') : theme}
              </button>
            ))}
          </div>

          <div className="play-layout">
            <div className="board-column">
              <Board
                key={`${active.id}-${step}`}
                position={currentPos}
                orientation={new Chess(active.fen).turn()}
                highlightedSquares={hintSquares}
                autoQueen={settings.autoQueen}
                showCoordinates={settings.showCoordinates}
                interactive={!solved}
                onMove={handleMove}
              />
            </div>
            <section className="panel">
              <div className="panel-head">
                <h2>{active.title}</h2>
                <div className="header-actions">
                  <span className="subtle-text mono">~{active.rating}</span>
                  <span className="subtle-text mono">{seconds}s</span>
                  <span className="badge badge-draw">{active.theme}</span>
                </div>
              </div>
              <div className="panel-body">
                <p className="muted-text">{active.prompt ?? `${active.theme} · ${active.line.length > 1 ? 'Multi-move' : '1 move'}`}</p>
                {status && <p className={solved ? 'status-ok' : 'status-alert'} role="status">{status}</p>}
                <div className="progress-track">
                  <div className="progress-fill" style={{ width: `${Math.min(100, (plan.solvedToday / dailyGoal) * 100)}%` }} />
                </div>
                <span className="subtle-text mono">
                  {plan.solvedToday}/{dailyGoal} {t(lang, 'solvedToday')}
                </span>
              </div>
              <div className="action-strip">
                {solved ? (
                  <button type="button" className="btn btn-primary" onClick={() => loadNext()}>
                    {t(lang, 'nextPuzzle')}
                  </button>
                ) : (
                  <>
                    <button type="button" className="btn btn-secondary btn-sm" onClick={() => setShowHint(true)}>
                      <IconHint size={15} />
                      {t(lang, 'hint')}
                    </button>
                    <button type="button" className="btn btn-ghost btn-sm" onClick={reveal}>
                      {t(lang, 'showSolution')}
                    </button>
                    <button type="button" className="btn btn-ghost btn-sm" style={{ marginInlineStart: 'auto' }} onClick={() => loadNext()}>
                      {t(lang, 'skipPuzzle')}
                    </button>
                  </>
                )}
              </div>
            </section>
          </div>
        </>
      )}
    </div>
  )
}
