import { Chess, type Square } from 'chess.js'
import { useEffect, useMemo, useRef, useState } from 'react'
import { Board } from './Board'
import { PieceSvg } from './ChessPieces'
import { fromUci, toUci } from './chess'
import type { MoveInput } from './chess'
import { endgameExercises, loadCompletedEndgames, markEndgameCompleted } from './endgames'
import type { EndgameCategory } from './endgames'
import { createEngine } from './engine'
import { t } from './i18n'
import { IconCheck, IconHint, IconPlus, IconRefresh, IconTrash } from './Icons'
import { chessLessons, loadCompletedLessons, markLessonCompleted } from './lessons'
import type { LessonLevel } from './lessons'
import { deleteMistake, loadMistakes, reviewMistake, seedStarterMistakes, toggleMistakeMastered } from './mistakes'
import type { MistakeItem, SrsRating } from './mistakes'
import type { AppSettings } from './settings'

type StudyTab = 'mistakes' | 'lessons' | 'endgames' | 'vision'
type VisionMode = 'coords' | 'color' | 'knight' | 'hanging'

const VISION_BEST_KEY = 'gambit-vision-best:v1'
const files = 'abcdefgh'

function randomSquare(): Square {
  return `${files[Math.floor(Math.random() * 8)]}${1 + Math.floor(Math.random() * 8)}` as Square
}

function isLightSquare(square: Square): boolean {
  const f = files.indexOf(square[0])
  const r = Number(square[1]) - 1
  return (f + r) % 2 === 1
}

function isKnightJump(a: Square, b: Square): boolean {
  const df = Math.abs(files.indexOf(a[0]) - files.indexOf(b[0]))
  const dr = Math.abs(Number(a[1]) - Number(b[1]))
  return (df === 1 && dr === 2) || (df === 2 && dr === 1)
}

function randomKnightPair(): { start: Square; target: Square } {
  const start = randomSquare()
  let target = randomSquare()
  let guard = 0
  while ((target === start || isKnightJump(start, target)) && guard < 20) {
    target = randomSquare()
    guard += 1
  }
  return { start, target }
}

const hangingPositions: ReadonlyArray<{ fen: string; target: Square }> = [
  { fen: '6k1/8/8/3q4/8/8/3R4/6K1 w - - 0 1', target: 'd5' },
  { fen: '4k3/1r6/8/8/4N3/8/8/4K3 w - - 0 1', target: 'b7' },
  { fen: '6k1/8/5b2/8/8/2B5/8/6K1 w - - 0 1', target: 'f6' },
  { fen: '6k1/2n5/8/8/8/8/2Q5/6K1 w - - 0 1', target: 'c7' },
  { fen: '6k1/8/8/6q1/8/8/8/4R1K1 w - - 0 1', target: 'g5' },
  { fen: '6k1/5r2/8/3n4/8/8/4R3/6K1 w - - 0 1', target: 'd5' },
]

export function StudyHub({ settings, initialTab = 'mistakes' }: { settings: AppSettings; initialTab?: StudyTab }) {
  const lang = settings.language
  const [tab, setTab] = useState<StudyTab>(initialTab)

  // ---------- Mistakes (SRS) ----------
  const [mistakes, setMistakes] = useState<MistakeItem[]>(() => loadMistakes())
  const [activeMistakeId, setActiveMistakeId] = useState<string | null>(() => loadMistakes()[0]?.id ?? null)
  const [srsStatus, setSrsStatus] = useState('')
  const [srsSolved, setSrsSolved] = useState(false)
  const [srsHint, setSrsHint] = useState(false)

  const activeMistake = mistakes.find((m) => m.id === activeMistakeId) ?? mistakes[0] ?? null
  const mistakePos = useMemo(() => {
    if (!activeMistake) return new Chess()
    try {
      return new Chess(activeMistake.fen)
    } catch {
      return new Chess()
    }
  }, [activeMistake])

  function handleSeedMistakes() {
    seedStarterMistakes(lang)
    const next = loadMistakes()
    setMistakes(next)
    setActiveMistakeId(next[0]?.id ?? null)
    setSrsSolved(false)
    setSrsHint(false)
    setSrsStatus('')
  }

  function handleMistakeMove(move: MoveInput) {
    if (!activeMistake) return
    if (toUci(move) === activeMistake.bestMove) {
      setSrsSolved(true)
      setSrsStatus(t(lang, 'retrySolved'))
    } else {
      setSrsStatus(t(lang, 'retryWrong'))
    }
  }

  function rateMistake(rating: SrsRating) {
    if (!activeMistake) return
    reviewMistake(activeMistake.id, rating)
    const next = loadMistakes()
    setMistakes(next)
    setActiveMistakeId(next.find((m) => m.id !== activeMistake.id)?.id ?? next[0]?.id ?? null)
    setSrsSolved(false)
    setSrsHint(false)
    setSrsStatus('')
  }

  // ---------- Interactive Lessons ----------
  const [doneLessons, setDoneLessons] = useState<Set<string>>(() => loadCompletedLessons())
  const [levelFilter, setLevelFilter] = useState<'all' | LessonLevel>('all')
  const [lessonId, setLessonId] = useState<string>(chessLessons[0].id)
  const [exIdx, setExIdx] = useState(0)
  const [lessonStatus, setLessonStatus] = useState('')

  const visibleLessons = useMemo(
    () => (levelFilter === 'all' ? chessLessons : chessLessons.filter((l) => l.level === levelFilter)),
    [levelFilter],
  )
  const activeLesson = visibleLessons.find((l) => l.id === lessonId) ?? visibleLessons[0] ?? chessLessons[0]
  const activeEx = activeLesson.exercises[exIdx] ?? activeLesson.exercises[0]
  const lessonPos = useMemo(() => new Chess(activeEx.fen), [activeEx.fen])

  // ---------- Endgames ----------
  const [completed, setCompleted] = useState<Set<string>>(() => loadCompletedEndgames())
  const [egCategory, setEgCategory] = useState<'all' | EndgameCategory>('all')
  const [egId, setEgId] = useState<string>(endgameExercises[0].id)
  const visibleEndgames = useMemo(
    () => (egCategory === 'all' ? endgameExercises : endgameExercises.filter((e) => e.category === egCategory)),
    [egCategory],
  )
  const exercise = visibleEndgames.find((e) => e.id === egId) ?? visibleEndgames[0] ?? endgameExercises[0]
  const [egFen, setEgFen] = useState(exercise.fen)
  const [egHint, setEgHint] = useState(false)
  const [egThinking, setEgThinking] = useState(false)
  const egEngine = useRef<ReturnType<typeof createEngine> | null>(null)
  const egPos = useMemo(() => new Chess(egFen), [egFen])
  const humanSide = useMemo(() => new Chess(exercise.fen).turn(), [exercise.fen])

  useEffect(() => () => egEngine.current?.dispose(), [])

  function loadEndgame(id: string) {
    const found = endgameExercises.find((e) => e.id === id)
    if (!found) return
    egEngine.current?.cancel()
    setEgId(id)
    setEgFen(found.fen)
    setEgHint(false)
    setEgThinking(false)
  }

  async function handleEndgameMove(move: MoveInput) {
    const next = new Chess(egFen)
    try {
      next.move(move)
    } catch {
      return
    }
    setEgFen(next.fen())
    if (next.isGameOver()) {
      setCompleted(markEndgameCompleted(exercise.id))
      return
    }
    setEgThinking(true)
    try {
      const worker = (egEngine.current ??= createEngine())
      const res = await worker.search({ fen: next.fen(), depth: 8 })
      if (res.bestMove) {
        const mv = fromUci(res.bestMove)
        if (mv) {
          next.move(mv)
          setEgFen(next.fen())
          if (next.isGameOver()) setCompleted(markEndgameCompleted(exercise.id))
        }
      }
    } catch {
      // Ignore cancel.
    } finally {
      setEgThinking(false)
    }
  }

  // ---------- Board Vision ----------
  const [visionMode, setVisionMode] = useState<VisionMode>('coords')
  const [visionActive, setVisionActive] = useState(false)
  const [visionTarget, setVisionTarget] = useState<Square>(randomSquare)
  const [visionScore, setVisionScore] = useState(0)
  const [visionTime, setVisionTime] = useState(30)
  const [visionBest, setVisionBest] = useState(() => {
    try {
      return Number(localStorage.getItem(VISION_BEST_KEY)) || 0
    } catch {
      return 0
    }
  })
  const [colorTarget, setColorTarget] = useState<Square>(randomSquare)
  const [colorFeedback, setColorFeedback] = useState('')
  const [knightPair, setKnightPair] = useState(() => randomKnightPair())
  const [knightPos, setKnightPos] = useState<Square>(() => knightPair.start)
  const [knightMoves, setKnightMoves] = useState(0)
  const [knightScore, setKnightScore] = useState(0)
  const [hangIdx, setHangIdx] = useState(0)
  const [hangScore, setHangScore] = useState(0)
  const [hangFeedback, setHangFeedback] = useState('')

  useEffect(() => {
    if (!visionActive) return
    const timer = window.setInterval(() => {
      setVisionTime((tLeft) => {
        if (tLeft <= 1) {
          setVisionActive(false)
          return 0
        }
        return tLeft - 1
      })
    }, 1000)
    return () => window.clearInterval(timer)
  }, [visionActive])

  useEffect(() => {
    if (!visionActive && visionScore > visionBest) {
      setVisionBest(visionScore)
      try {
        localStorage.setItem(VISION_BEST_KEY, String(visionScore))
      } catch {
        // Ignore.
      }
    }
  }, [visionActive, visionBest, visionScore])

  function clickVisionSquare(sq: Square) {
    if (visionMode === 'coords') {
      if (!visionActive) return
      if (sq === visionTarget) {
        setVisionScore((s) => s + 1)
        setVisionTarget(randomSquare())
      }
    } else if (visionMode === 'knight') {
      if (isKnightJump(knightPos, sq)) {
        const nextMoves = knightMoves + 1
        if (sq === knightPair.target) {
          setKnightScore((s) => s + 1)
          const pair = randomKnightPair()
          setKnightPair(pair)
          setKnightPos(pair.start)
          setKnightMoves(0)
        } else {
          setKnightPos(sq)
          setKnightMoves(nextMoves)
        }
      }
    } else if (visionMode === 'hanging') {
      const current = hangingPositions[hangIdx % hangingPositions.length]
      if (sq === current.target) {
        setHangScore((s) => s + 1)
        setHangFeedback(`✓ ${sq}`)
        setHangIdx((i) => i + 1)
      } else {
        setHangFeedback(`✗ ${sq}`)
      }
    }
  }

  const dueCount = mistakes.filter((m) => !m.mastered && m.dueAt <= Date.now()).length
  const srsBest = activeMistake ? fromUci(activeMistake.bestMove) : null
  const hangBoard = useMemo(
    () => new Chess(hangingPositions[hangIdx % hangingPositions.length].fen),
    [hangIdx],
  )

  return (
    <div className="page-container">
      <div className="page-header">
        <div className="page-title-group">
          <h1 className="page-title">{t(lang, 'studyTitle')}</h1>
          <p className="page-subtitle">{t(lang, 'studySubtitle')}</p>
        </div>
        <div className="tab-bar" role="tablist">
          <button type="button" role="tab" className="tab-btn" aria-selected={tab === 'mistakes'} onClick={() => setTab('mistakes')}>
            {t(lang, 'tabMistakes')} {dueCount > 0 ? `(${dueCount})` : ''}
          </button>
          <button type="button" role="tab" className="tab-btn" aria-selected={tab === 'lessons'} onClick={() => setTab('lessons')}>
            {t(lang, 'tabLessons')} ({chessLessons.length})
          </button>
          <button type="button" role="tab" className="tab-btn" aria-selected={tab === 'endgames'} onClick={() => setTab('endgames')}>
            {t(lang, 'tabEndgames')} ({endgameExercises.length})
          </button>
          <button type="button" role="tab" className="tab-btn" aria-selected={tab === 'vision'} onClick={() => setTab('vision')}>
            {t(lang, 'tabVision')}
          </button>
        </div>
      </div>

      {tab === 'mistakes' && (
        activeMistake ? (
          <div className="play-layout">
            <div className="board-column">
              <Board
                key={activeMistake.id}
                position={mistakePos}
                orientation={mistakePos.turn()}
                highlightedSquares={srsHint && srsBest ? [srsBest.from] : []}
                arrows={srsSolved && srsBest ? [{ from: srsBest.from, to: srsBest.to, color: '#3fb97c' }] : []}
                autoQueen={settings.autoQueen}
                showCoordinates={settings.showCoordinates}
                interactive={!srsSolved}
                onMove={handleMistakeMove}
              />
            </div>
            <div style={{ display: 'flex', flexDirection: 'column', gap: '1rem' }}>
              <section className="panel">
                <div className="panel-head">
                  <h2>{activeMistake.label ?? activeMistake.source}</h2>
                  {activeMistake.lossCp !== undefined && (
                    <span className="badge badge-loss">-{activeMistake.lossCp} cp</span>
                  )}
                </div>
                <div className="panel-body">
                  {srsStatus && <p className={srsSolved ? 'status-ok' : 'status-alert'} role="status">{srsStatus}</p>}
                  <div className="header-actions">
                    <button type="button" className="btn btn-secondary btn-sm" onClick={() => setSrsHint(true)}>
                      <IconHint size={14} />
                      {t(lang, 'hint')}
                    </button>
                    <button
                      type="button"
                      className="btn btn-ghost btn-sm"
                      onClick={() => {
                        toggleMistakeMastered(activeMistake.id)
                        setMistakes(loadMistakes())
                      }}
                    >
                      <IconCheck size={14} />
                      {t(lang, 'srsMastered')}
                    </button>
                    <button
                      type="button"
                      className="btn btn-ghost btn-icon"
                      onClick={() => {
                        deleteMistake(activeMistake.id)
                        const next = loadMistakes()
                        setMistakes(next)
                        setActiveMistakeId(next[0]?.id ?? null)
                      }}
                      aria-label={t(lang, 'deleteLine')}
                    >
                      <IconTrash size={14} />
                    </button>
                  </div>
                  <div className="srs-grid">
                    {(['again', 'hard', 'good', 'easy'] as const).map((r) => (
                      <button key={r} type="button" className="btn btn-secondary btn-sm" onClick={() => rateMistake(r)}>
                        {t(lang, r === 'again' ? 'srsAgain' : r === 'hard' ? 'srsHard' : r === 'good' ? 'srsGood' : 'srsEasy')}
                      </button>
                    ))}
                  </div>
                </div>
              </section>

              <section className="panel">
                <div className="panel-head">
                  <h2>{t(lang, 'tabMistakes')} ({mistakes.length})</h2>
                  <button type="button" className="btn btn-ghost btn-sm" onClick={handleSeedMistakes}>
                    <IconPlus size={14} />
                    {t(lang, 'seedMistakesBtn')}
                  </button>
                </div>
                <div className="panel-body">
                  <ul className="list-stack" style={{ maxHeight: '260px', overflowY: 'auto' }}>
                    {mistakes.map((item) => (
                      <li key={item.id}>
                        <button
                          type="button"
                          className="list-item-btn"
                          aria-current={item.id === activeMistake.id}
                          onClick={() => {
                            setActiveMistakeId(item.id)
                            setSrsSolved(false)
                            setSrsHint(false)
                            setSrsStatus('')
                          }}
                        >
                          <strong>{item.label ?? item.bestMove}</strong>
                          <span>{item.source} · {item.mastered ? t(lang, 'srsMastered') : `${item.intervalDays}d`}</span>
                        </button>
                      </li>
                    ))}
                  </ul>
                </div>
              </section>
            </div>
          </div>
        ) : (
          <div className="panel">
            <div className="panel-body">
              <p className="muted-text">{t(lang, 'noMistakesYet')}</p>
              <button type="button" className="btn btn-primary btn-sm" style={{ alignSelf: 'start' }} onClick={handleSeedMistakes}>
                <IconPlus size={15} />
                {t(lang, 'seedMistakesBtn')}
              </button>
            </div>
          </div>
        )
      )}

      {tab === 'lessons' && (
        <>
          <div className="chip-row" role="group" aria-label="Lesson level filter">
            {(
              [
                ['all', 'allThemes'],
                ['beginner', 'levelBeginner'],
                ['intermediate', 'levelIntermediate'],
                ['advanced', 'levelAdvanced'],
              ] as const
            ).map(([val, key]) => (
              <button
                key={val}
                type="button"
                className="chip"
                aria-pressed={levelFilter === val}
                onClick={() => {
                  setLevelFilter(val)
                  setExIdx(0)
                  setLessonStatus('')
                }}
              >
                {t(lang, key)}
              </button>
            ))}
          </div>
          <div className="play-layout">
            <div className="board-column">
              <Board
                key={`${activeLesson.id}-${exIdx}`}
                position={lessonPos}
                orientation={lessonPos.turn()}
                autoQueen={settings.autoQueen}
                showCoordinates={settings.showCoordinates}
                interactive
                onMove={(mv) => {
                  const sol = activeEx.solution
                  const pos = new Chess(activeEx.fen)
                  try {
                    pos.move(mv)
                  } catch {
                    return
                  }
                  const ok =
                    activeEx.goal === 'mate'
                      ? pos.isCheckmate()
                      : mv.from === sol.from && mv.to === sol.to && mv.promotion === sol.promotion
                  if (ok) {
                    if (exIdx + 1 < activeLesson.exercises.length) {
                      setExIdx((i) => i + 1)
                      setLessonStatus(t(lang, 'drillCorrect'))
                    } else {
                      setDoneLessons(markLessonCompleted(activeLesson.id))
                      setLessonStatus(t(lang, 'lessonCompleted'))
                    }
                  } else {
                    setLessonStatus(t(lang, 'puzzleMissed'))
                  }
                }}
              />
            </div>
            <div style={{ display: 'flex', flexDirection: 'column', gap: '1rem' }}>
              <section className="panel">
                <div className="panel-head">
                  <h2>{lang === 'vi' ? activeLesson.titleVi : activeLesson.titleEn}</h2>
                  <span className="badge badge-draw">{activeLesson.level}</span>
                </div>
                <div className="panel-body">
                  <p className="muted-text">{lang === 'vi' ? activeLesson.bodyVi : activeLesson.bodyEn}</p>
                  <div className="coach-card">
                    <strong>{exIdx + 1}/{activeLesson.exercises.length}:</strong>{' '}
                    {lang === 'vi' ? activeEx.promptVi : activeEx.promptEn}
                  </div>
                  {lessonStatus && (
                    <p className={lessonStatus === t(lang, 'puzzleMissed') ? 'status-alert' : 'status-ok'}>
                      {lessonStatus}
                    </p>
                  )}
                  <button
                    type="button"
                    className="btn btn-secondary btn-sm"
                    style={{ alignSelf: 'start' }}
                    onClick={() => {
                      const idx = visibleLessons.findIndex((l) => l.id === activeLesson.id)
                      const next = visibleLessons[(idx + 1) % visibleLessons.length]
                      setLessonId(next.id)
                      setExIdx(0)
                      setLessonStatus('')
                    }}
                  >
                    {t(lang, 'lessonNext')}
                  </button>
                </div>
              </section>
              <section className="panel">
                <div className="panel-head">
                  <h2>{t(lang, 'tabLessons')}</h2>
                  <span className="subtle-text mono">{doneLessons.size}/{chessLessons.length}</span>
                </div>
                <div className="panel-body">
                  <ul className="list-stack" style={{ maxHeight: '300px', overflowY: 'auto' }}>
                    {visibleLessons.map((lesson) => (
                      <li key={lesson.id}>
                        <button
                          type="button"
                          className="list-item-btn"
                          aria-current={lesson.id === activeLesson.id}
                          onClick={() => {
                            setLessonId(lesson.id)
                            setExIdx(0)
                            setLessonStatus('')
                          }}
                        >
                          <strong>
                            {doneLessons.has(lesson.id) ? '✓ ' : ''}
                            {lang === 'vi' ? lesson.titleVi : lesson.titleEn}
                          </strong>
                          <span>{lesson.level} · {lesson.exercises.length} bài</span>
                        </button>
                      </li>
                    ))}
                  </ul>
                </div>
              </section>
            </div>
          </div>
        </>
      )}

      {tab === 'endgames' && (
        <>
          <div className="chip-row" role="group" aria-label="Endgame category filter">
            {(['all', 'Checkmate', 'Pawn', 'Rook', 'Minor', 'Queen'] as const).map((cat) => (
              <button
                key={cat}
                type="button"
                className="chip"
                aria-pressed={egCategory === cat}
                onClick={() => {
                  setEgCategory(cat)
                  const first = cat === 'all' ? endgameExercises[0] : endgameExercises.find((e) => e.category === cat)
                  if (first) loadEndgame(first.id)
                }}
              >
                {cat === 'all' ? t(lang, 'allThemes') : cat}
              </button>
            ))}
          </div>
          <div className="play-layout">
            <div className="board-column">
              <Board
                key={`${exercise.id}-${egFen}`}
                position={egPos}
                orientation={humanSide}
                autoQueen={settings.autoQueen}
                showCoordinates={settings.showCoordinates}
                interactive={!egPos.isGameOver() && !egThinking && egPos.turn() === humanSide}
                onMove={(m) => void handleEndgameMove(m)}
              />
            </div>
            <div style={{ display: 'flex', flexDirection: 'column', gap: '1rem' }}>
              <section className="panel">
                <div className="panel-head">
                  <h2>{lang === 'vi' ? exercise.titleVi : exercise.titleEn}</h2>
                  <span className="badge badge-active">
                    {exercise.goal === 'win' ? t(lang, 'endgameGoalWin') : t(lang, 'endgameGoalDraw')}
                  </span>
                </div>
                <div className="panel-body">
                  {egPos.isGameOver() && <p className="status-ok">{t(lang, 'endgameDone')}</p>}
                  {egThinking && <p className="subtle-text">{t(lang, 'stockfishThinking')}</p>}
                  {egHint && <p className="muted-text">{lang === 'vi' ? exercise.hintVi : exercise.hintEn}</p>}
                  <div className="header-actions">
                    <button type="button" className="btn btn-secondary btn-sm" onClick={() => setEgHint(true)}>
                      <IconHint size={14} />
                      {t(lang, 'hint')}
                    </button>
                    <button type="button" className="btn btn-secondary btn-sm" onClick={() => loadEndgame(exercise.id)}>
                      <IconRefresh size={14} />
                      {t(lang, 'resetPosition')}
                    </button>
                    <button
                      type="button"
                      className="btn btn-primary btn-sm"
                      onClick={() => setCompleted(markEndgameCompleted(exercise.id))}
                    >
                      <IconCheck size={14} />
                      {t(lang, 'markDone')}
                    </button>
                  </div>
                </div>
              </section>

              <section className="panel">
                <div className="panel-head">
                  <h2>{t(lang, 'tabEndgames')}</h2>
                  <span className="subtle-text mono">{completed.size}/{endgameExercises.length}</span>
                </div>
                <div className="panel-body">
                  <ul className="list-stack" style={{ maxHeight: '300px', overflowY: 'auto' }}>
                    {visibleEndgames.map((ex) => (
                      <li key={ex.id}>
                        <button
                          type="button"
                          className="list-item-btn"
                          aria-current={ex.id === exercise.id}
                          onClick={() => loadEndgame(ex.id)}
                        >
                          <strong>
                            {completed.has(ex.id) ? '✓ ' : ''}
                            {lang === 'vi' ? ex.titleVi : ex.titleEn}
                          </strong>
                          <span>{ex.category} · {ex.difficulty}</span>
                        </button>
                      </li>
                    ))}
                  </ul>
                </div>
              </section>
            </div>
          </div>
        </>
      )}

      {tab === 'vision' && (
        <>
          <div className="chip-row" role="group" aria-label="Vision drill mode">
            {(
              [
                ['coords', 'visionSubCoord'],
                ['color', 'visionSubColor'],
                ['knight', 'visionSubKnight'],
                ['hanging', 'visionSubHanging'],
              ] as const
            ).map(([val, key]) => (
              <button
                key={val}
                type="button"
                className="chip"
                aria-pressed={visionMode === val}
                onClick={() => {
                  setVisionMode(val)
                  setVisionActive(false)
                }}
              >
                {t(lang, key)}
              </button>
            ))}
          </div>

          <div className="play-layout">
            <div className="board-column">
              <div className="board-frame">
                <div className="chess-board" role="grid" aria-label="Vision trainer board">
                  {Array.from({ length: 8 }, (_, r) => (
                    <div className="board-rank" role="row" key={r}>
                      {Array.from({ length: 8 }, (_, c) => {
                        const sq = `${files[c]}${8 - r}` as Square
                        const isDark = (r + c) % 2 === 1
                        const isKnightTarget = visionMode === 'knight' && sq === knightPair.target
                        const isKnightHere = visionMode === 'knight' && sq === knightPos
                        const hangPiece = visionMode === 'hanging' ? hangBoard.get(sq) : undefined
                        return (
                          <div key={sq} role="gridcell">
                            <button
                              type="button"
                              className={`board-square ${isDark ? 'board-square--dark' : 'board-square--light'}${
                                isKnightTarget ? ' board-square--hint' : ''
                              }`}
                              aria-label={sq}
                              onClick={() => clickVisionSquare(sq)}
                            >
                              {isKnightHere && <PieceSvg type="n" color="w" className="chess-piece" />}
                              {hangPiece && (
                                <PieceSvg type={hangPiece.type} color={hangPiece.color} className="chess-piece" />
                              )}
                            </button>
                          </div>
                        )
                      })}
                    </div>
                  ))}
                </div>
              </div>
            </div>

            <section className="panel">
              {visionMode === 'coords' && (
                <>
                  <div className="panel-head">
                    <h2>{t(lang, 'visionCoordTitle')}</h2>
                    <span className="subtle-text mono">{t(lang, 'visionBestScore')}: {visionBest}</span>
                  </div>
                  <div className="panel-body">
                    <div className="vision-prompt">
                      <span className="subtle-text">{t(lang, 'visionClickSquare')}</span>
                      <span className="vision-target">{visionActive ? visionTarget : '—'}</span>
                      <span className="subtle-text mono">{visionScore} pts · {visionTime}s</span>
                    </div>
                    <button
                      type="button"
                      className={visionActive ? 'btn btn-danger' : 'btn btn-primary'}
                      onClick={() => {
                        if (visionActive) setVisionActive(false)
                        else {
                          setVisionScore(0)
                          setVisionTime(30)
                          setVisionTarget(randomSquare())
                          setVisionActive(true)
                        }
                      }}
                    >
                      {visionActive ? t(lang, 'visionStop') : t(lang, 'visionStart')}
                    </button>
                  </div>
                </>
              )}

              {visionMode === 'color' && (
                <>
                  <div className="panel-head">
                    <h2>{t(lang, 'visionColorTitle')}</h2>
                  </div>
                  <div className="panel-body">
                    <div className="vision-prompt">
                      <span className="vision-target">{colorTarget}</span>
                      {colorFeedback && <span className="subtle-text">{colorFeedback}</span>}
                    </div>
                    <div className="theme-swatches">
                      <button
                        type="button"
                        className="btn btn-secondary"
                        onClick={() => {
                          setColorFeedback(isLightSquare(colorTarget) ? `✓ ${colorTarget}` : `✗ ${colorTarget}`)
                          setColorTarget(randomSquare())
                        }}
                      >
                        {t(lang, 'visionLight')}
                      </button>
                      <button
                        type="button"
                        className="btn btn-secondary"
                        onClick={() => {
                          setColorFeedback(!isLightSquare(colorTarget) ? `✓ ${colorTarget}` : `✗ ${colorTarget}`)
                          setColorTarget(randomSquare())
                        }}
                      >
                        {t(lang, 'visionDark')}
                      </button>
                    </div>
                  </div>
                </>
              )}

              {visionMode === 'knight' && (
                <>
                  <div className="panel-head">
                    <h2>{t(lang, 'visionSubKnight')}</h2>
                    <span className="subtle-text mono">{knightScore} pts</span>
                  </div>
                  <div className="panel-body">
                    <div className="vision-prompt">
                      <span className="subtle-text">{t(lang, 'knightReachTarget')}</span>
                      <span className="vision-target">{knightPair.target}</span>
                      <span className="subtle-text mono">{t(lang, 'knightMovesUsed')}: {knightMoves}</span>
                    </div>
                  </div>
                </>
              )}

              {visionMode === 'hanging' && (
                <>
                  <div className="panel-head">
                    <h2>{t(lang, 'visionSubHanging')}</h2>
                    <span className="subtle-text mono">{hangScore} pts</span>
                  </div>
                  <div className="panel-body">
                    <p className="muted-text">{t(lang, 'hangingPrompt')}</p>
                    {hangFeedback && <p className={hangFeedback.startsWith('✓') ? 'status-ok' : 'status-alert'}>{hangFeedback}</p>}
                  </div>
                </>
              )}
            </section>
          </div>
        </>
      )}
    </div>
  )
}
