import { Chess, type Square } from 'chess.js'
import { useEffect, useMemo, useRef, useState } from 'react'
import { Board } from './Board'
import { PieceSvg } from './ChessPieces'
import { fromUci, toUci } from './chess'
import type { MoveInput } from './chess'
import {
  endgameExercises,
  loadCompletedEndgames,
  loadSelfReportedEndgames,
  markEndgameCompleted,
  markEndgameSelfReported,
} from './endgames'
import type { EndgameCategory } from './endgames'
import { createEngine } from './engine'
import { localizeEndgameCategory, localizeLevel, t } from './i18n'
import { IconCheck, IconHint, IconPlus, IconRefresh, IconTrash } from './Icons'
import { chessLessons, loadCompletedLessons, markLessonCompleted } from './lessons'
import type { LessonLevel, LessonTopic } from './lessons'
import { masterGames } from './masterGames'
import {
  loadCompletedMiddlegame,
  markMiddlegameCompleted,
  middlegameConceptMeta,
  middlegameScenarios,
} from './middlegame'
import type { MiddlegameConcept } from './middlegame'
import { deleteMistake, loadMistakes, reviewMistake, seedStarterMistakes, toggleMistakeMastered } from './mistakes'
import type { MistakeItem, SrsRating } from './mistakes'
import {
  loadCompletedPractice,
  markPracticeCompleted,
  practiceCategoryMeta,
  practiceScenarios,
} from './practice'
import type { PracticeCategory } from './practice'
import type { AppSettings } from './settings'
import { multiMovePuzzles } from './trainingData'
import { appStorage } from './remoteStorage'

type StudyTab = 'mistakes' | 'lessons' | 'endgames' | 'practice' | 'middlegame' | 'calculation' | 'master' | 'vision'
type VisionMode = 'coords' | 'color' | 'knight' | 'hanging' | 'material' | 'blindfold'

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
  { fen: '6k1/8/8/2b5/8/8/2Q5/6K1 w - - 0 1', target: 'c5' },
  { fen: '4k3/6q1/8/8/3B4/8/8/6K1 w - - 0 1', target: 'g7' },
  { fen: '6k1/8/3r4/8/8/6B1/8/6K1 w - - 0 1', target: 'd6' },
  { fen: '4k3/8/8/5n2/8/8/5R2/6K1 w - - 0 1', target: 'f5' },
  { fen: '6k1/8/8/8/4r3/8/2N5/6K1 w - - 0 1', target: 'e4' },
  { fen: '6k1/1q6/8/8/8/5N2/8/1R4K1 w - - 0 1', target: 'b7' },
  { fen: '6k1/8/8/3Q4/8/8/3r4/6K1 b - - 0 1', target: 'd5' },
  { fen: '4k3/8/8/4n3/8/8/1R6/4K3 b - - 0 1', target: 'b2' },
  { fen: '6k1/8/2b5/8/8/5B2/8/6K1 b - - 0 1', target: 'f3' },
  { fen: '6k1/2q5/8/8/8/8/2N5/6K1 b - - 0 1', target: 'c2' },
  { fen: '4r1k1/8/8/8/6Q1/8/8/6K1 b - - 0 1', target: 'g4' },
  { fen: '6k1/4r3/8/8/3N4/8/5R2/6K1 b - - 0 1', target: 'd4' },
]

const LEGACY_LESSON_TOPICS: Record<string, LessonTopic> = {
  'opening-center': 'opening',
  'king-safety': 'opening',
  'tactic-fork': 'tactics',
  'tactic-back-rank': 'checkmate',
  'hanging-pieces': 'tactics',
  'basic-kq-mate': 'checkmate',
  'tactic-pin': 'tactics',
  'tactic-skewer': 'tactics',
  'smothered-mate': 'checkmate',
  'ladder-mate': 'checkmate',
  'promotion-tactics': 'endgame',
  'opening-traps-f7': 'opening',
  'adv-opposition': 'endgame',
  'adv-square-rule': 'endgame',
  'adv-lucena': 'endgame',
  'adv-philidor': 'endgame',
  'adv-rook-seventh': 'strategy',
  'adv-passed-conversion': 'endgame',
}

function topicOfLesson(id: string, explicit?: LessonTopic): LessonTopic {
  return explicit ?? LEGACY_LESSON_TOPICS[id] ?? 'tactics'
}

export function StudyHub({
  settings,
  initialTab = 'mistakes',
  onPlayFromFen,
  onAnalyzeFen,
}: {
  settings: AppSettings
  initialTab?: StudyTab
  onPlayFromFen?: (fen: string) => void
  onAnalyzeFen?: (fen: string) => void
}) {
  const lang = settings.language
  const [tab, setTab] = useState<StudyTab>(initialTab)

  // ---------- Practice Center ----------
  const [donePractice, setDonePractice] = useState<Set<string>>(() => loadCompletedPractice())
  const [pracCat, setPracCat] = useState<'all' | PracticeCategory>('all')
  const [pracId, setPracId] = useState<string>(practiceScenarios[0].id)
  const visiblePractice = useMemo(
    () => (pracCat === 'all' ? practiceScenarios : practiceScenarios.filter((p) => p.category === pracCat)),
    [pracCat],
  )
  const activePrac = visiblePractice.find((p) => p.id === pracId) ?? visiblePractice[0] ?? practiceScenarios[0]
  const [pracFen, setPracFen] = useState(activePrac.fen)
  const [pracHint, setPracHint] = useState(false)
  const [pracThinking, setPracThinking] = useState(false)
  const [pracStatus, setPracStatus] = useState('')
  const pracEngine = useRef<ReturnType<typeof createEngine> | null>(null)
  const pracPos = useMemo(() => new Chess(pracFen), [pracFen])
  const pracSide = useMemo(() => new Chess(activePrac.fen).turn(), [activePrac.fen])

  useEffect(() => () => pracEngine.current?.dispose(), [])

  function loadPractice(id: string) {
    const found = practiceScenarios.find((p) => p.id === id)
    if (!found) return
    pracEngine.current?.cancel()
    setPracId(id)
    setPracFen(found.fen)
    setPracHint(false)
    setPracStatus('')
    setPracThinking(false)
  }

  async function handlePracticeMove(move: MoveInput) {
    const next = new Chess(pracFen)
    try {
      next.move(move)
    } catch {
      return
    }
    setPracFen(next.fen())
    setPracStatus('')
    if (next.isGameOver()) {
      const won = next.isCheckmate() && next.turn() !== pracSide
      const drawOk = (activePrac.goal === 'draw' || activePrac.goal === 'hold') && next.isDraw()
      if (won || drawOk) {
        setDonePractice(markPracticeCompleted(activePrac.id))
        setPracStatus(t(lang, 'endgameDone'))
      } else {
        setPracStatus(lang === 'vi' ? 'Chưa đạt mục tiêu — bấm Đặt lại để thử lại.' : 'Goal not met — reset to try again.')
      }
      return
    }
    setPracThinking(true)
    try {
      const worker = (pracEngine.current ??= createEngine())
      const res = await worker.search({ fen: next.fen(), depth: activePrac.botDepth })
      if (res.bestMove) {
        const mv = fromUci(res.bestMove)
        if (mv) {
          next.move(mv)
          setPracFen(next.fen())
        }
      }
    } catch {
      // Ignore cancel.
    } finally {
      setPracThinking(false)
    }
  }

  // ---------- Master Games & Guess-the-Move ----------
  const [masterId, setMasterId] = useState<string>(masterGames[0].id)
  const [masterPly, setMasterPly] = useState(0)
  const [masterFlip, setMasterFlip] = useState<'w' | 'b'>('w')
  const [guessMode, setGuessMode] = useState(false)
  const [guessStats, setGuessStats] = useState({ hits: 0, total: 0 })
  const [guessFeedback, setGuessFeedback] = useState('')
  const activeMaster = masterGames.find((g) => g.id === masterId) ?? masterGames[0]
  const masterPos = useMemo(() => {
    const c = new Chess()
    for (let i = 0; i < masterPly; i += 1) {
      c.move(activeMaster.movesSan[i])
    }
    return c
  }, [activeMaster, masterPly])

  // ---------- Material Balance & Blindfold Vision ----------
  const [matIdx, setMatIdx] = useState(0)
  const [matScore, setMatScore] = useState(0)
  const [matFeedback, setMatFeedback] = useState('')
  const matPos = useMemo(() => new Chess(hangingPositions[matIdx % hangingPositions.length].fen), [matIdx])
  const blindfoldDrills: ReadonlyArray<{ seq: string[]; questionVi: string; questionEn: string; answer: string; options: string[] }> = [
    { seq: ['e4', 'e5', 'Nf3', 'Nc6'], questionVi: 'Mã đen đang đứng ở ô nào?', questionEn: 'Which square is the Black knight on?', answer: 'c6', options: ['c6', 'f6', 'd7', 'b6'] },
    { seq: ['d4', 'd5', 'c4', 'e6', 'Nc3', 'Nf6'], questionVi: 'Tốt đen vừa đi ở nước 2 nằm ở đâu?', questionEn: 'Where is the pawn Black pushed on move 2?', answer: 'e6', options: ['e6', 'c6', 'd6', 'f6'] },
    {
      seq: ['e4', 'c5', 'Nf3', 'd6', 'd4', 'cxd4'],
      questionVi: 'Quân nào vừa ăn tốt trên ô d4?',
      questionEn: 'Which piece just captured on d4?',
      answer: 'c-pawn',
      options: ['c-pawn', 'e-pawn', 'Knight', 'Queen'],
    },
    { seq: ['e4', 'e5', 'Bc4', 'Bc5', 'Qh5'], questionVi: 'Hậu trắng đang nhắm vào ô nào?', questionEn: 'Which square is the White queen attacking?', answer: 'f7', options: ['f7', 'e5', 'h7', 'c5'] },
  ]
  const [bfIdx, setBfIdx] = useState(0)
  const [bfFeedback, setBfFeedback] = useState('')

  // ---------- Mistakes (SRS) ----------
  const [mistakes, setMistakes] = useState<MistakeItem[]>(() => loadMistakes())
  const [srsFilter, setSrsFilter] = useState<'all' | 'due' | 'mastered'>('all')
  const [srsDeck, setSrsDeck] = useState<'all' | 'personal' | 'catalog'>('all')
  const [activeMistakeId, setActiveMistakeId] = useState<string | null>(() => loadMistakes()[0]?.id ?? null)
  const [srsStatus, setSrsStatus] = useState('')
  const [srsFeedback, setSrsFeedback] = useState('')
  const [srsSolved, setSrsSolved] = useState(false)
  const [srsHint, setSrsHint] = useState(false)
  const [srsRevealed, setSrsRevealed] = useState(false)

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
    setSrsRevealed(false)
    setSrsStatus('')
    setSrsFeedback('')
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
    const updated = reviewMistake(activeMistake.id, rating)
    const next = loadMistakes()
    setMistakes(next)
    if (updated) {
      const intervalText = updated.intervalDays < 1
        ? lang === 'vi' ? 'trong ngày hôm nay (6 giờ)' : 'later today (6h)'
        : lang === 'vi' ? `${updated.intervalDays} ngày` : `${updated.intervalDays} day(s)`
      const basis = srsSolved
        ? lang === 'vi' ? 'đã xác thực nước đi' : 'move-verified'
        : lang === 'vi' ? 'tự đánh giá' : 'self-rated'
      setSrsFeedback(
        lang === 'vi'
          ? `Đã hẹn ôn lại sau ${intervalText} (${basis}).`
          : `Scheduled next review in ${intervalText} (${basis}).`,
      )
    }
    setActiveMistakeId(next.find((m) => m.id !== activeMistake.id)?.id ?? next[0]?.id ?? null)
    setSrsSolved(false)
    setSrsHint(false)
    setSrsRevealed(false)
    setSrsStatus('')
  }

  // ---------- Interactive Lessons ----------
  const [doneLessons, setDoneLessons] = useState<Set<string>>(() => loadCompletedLessons())
  const [levelFilter, setLevelFilter] = useState<'all' | LessonLevel>('all')
  const [topicFilter, setTopicFilter] = useState<'all' | LessonTopic>('all')
  const [lessonSearch, setLessonSearch] = useState('')
  const [lessonStatusFilter, setLessonStatusFilter] = useState<'all' | 'todo' | 'done'>('all')
  const [lessonId, setLessonId] = useState<string>(chessLessons[0].id)
  const [exIdx, setExIdx] = useState(0)
  const [lessonStatus, setLessonStatus] = useState('')

  const visibleLessons = useMemo(
    () =>
      chessLessons.filter((l) => {
        if (levelFilter !== 'all' && l.level !== levelFilter) return false
        if (topicFilter !== 'all' && topicOfLesson(l.id, l.topic) !== topicFilter) return false
        if (lessonStatusFilter === 'todo' && doneLessons.has(l.id)) return false
        if (lessonStatusFilter === 'done' && !doneLessons.has(l.id)) return false
        const q = lessonSearch.trim().toLowerCase()
        if (q && !l.titleVi.toLowerCase().includes(q) && !l.titleEn.toLowerCase().includes(q)) return false
        return true
      }),
    [doneLessons, lessonSearch, lessonStatusFilter, levelFilter, topicFilter],
  )
  const activeLesson = visibleLessons.find((l) => l.id === lessonId) ?? visibleLessons[0] ?? chessLessons[0]
  const activeEx = activeLesson.exercises[exIdx] ?? activeLesson.exercises[0]
  const lessonPos = useMemo(() => new Chess(activeEx.fen), [activeEx.fen])

  // ---------- Middlegame Strategy ----------
  const [doneMiddlegame, setDoneMiddlegame] = useState<Set<string>>(() => loadCompletedMiddlegame())
  const [mgConceptFilter, setMgConceptFilter] = useState<'all' | MiddlegameConcept>('all')
  const [mgId, setMgId] = useState<string>(middlegameScenarios[0].id)
  const [mgSelectedPlan, setMgSelectedPlan] = useState<string | null>(null)
  const [mgFeedback, setMgFeedback] = useState('')
  const [mgSolved, setMgSolved] = useState(false)

  const visibleMiddlegame = useMemo(
    () => (mgConceptFilter === 'all' ? middlegameScenarios : middlegameScenarios.filter((s) => s.concept === mgConceptFilter)),
    [mgConceptFilter],
  )
  const activeMg = visibleMiddlegame.find((s) => s.id === mgId) ?? visibleMiddlegame[0] ?? middlegameScenarios[0]
  const mgPos = useMemo(() => new Chess(activeMg.fen), [activeMg.fen])

  // ---------- Calculation Trainer ----------
  const [calcIdx, setCalcIdx] = useState(0)
  const [calcInput, setCalcInput] = useState('')
  const [calcFeedback, setCalcFeedback] = useState('')
  const [calcOk, setCalcOk] = useState(false)
  const [calcShowLine, setCalcShowLine] = useState(false)
  const activeCalc = multiMovePuzzles[calcIdx % multiMovePuzzles.length]
  const calcPos = useMemo(() => new Chess(activeCalc.fen), [activeCalc.fen])

  function checkCalculationLine() {
    const tokens = calcInput
      .replace(/\d+\.+/g, ' ')
      .trim()
      .split(/\s+/)
      .filter(Boolean)
    if (!tokens.length) return
    const board = new Chess(activeCalc.fen)
    for (let i = 0; i < activeCalc.line.length; i += 1) {
      const expected = activeCalc.line[i]
      const expectedMove = board.move(expected)
      if (!expectedMove) break
      const token = tokens[i]
      if (!token) {
        setCalcOk(false)
        setCalcFeedback(
          lang === 'vi'
            ? `Thiếu nước đi ở bước ${i + 1}. Cần đủ ${activeCalc.line.length} nước.`
            : `Missing move at ply ${i + 1}. Expected ${activeCalc.line.length} plies.`,
        )
        return
      }
      const normToken = token.replace(/[+#!?]/g, '')
      const normSan = expectedMove.san.replace(/[+#!?]/g, '')
      const normUci = toUci(expected)
      if (normToken !== normSan && normToken.toLowerCase() !== normUci) {
        setCalcOk(false)
        setCalcFeedback(
          lang === 'vi'
            ? `Lệch ở nước thứ ${i + 1}: bạn nhập "${token}", nhưng nhánh chuẩn là "${expectedMove.san}".`
            : `First deviation at ply ${i + 1}: you entered "${token}", expected "${expectedMove.san}".`,
        )
        return
      }
    }
    setCalcOk(true)
    setCalcFeedback(lang === 'vi' ? 'Chính xác toàn bộ nhánh tính toán!' : 'Exact full calculation line!')
  }

  function formatCalcSolution(): string {
    const b = new Chess(activeCalc.fen)
    const parts: string[] = []
    for (const mv of activeCalc.line) {
      const res = b.move(mv)
      if (res) parts.push(res.san)
    }
    return parts.join(' ')
  }

  // ---------- Endgames ----------
  const [completed, setCompleted] = useState<Set<string>>(() => loadCompletedEndgames())
  const [selfReported, setSelfReported] = useState<Set<string>>(() => loadSelfReportedEndgames())
  const [egCategory, setEgCategory] = useState<'all' | EndgameCategory>('all')
  const [egDiff, setEgDiff] = useState<'all' | 'basic' | 'intermediate' | 'advanced'>('all')
  const [egGoalFilter, setEgGoalFilter] = useState<'all' | 'win' | 'draw'>('all')
  const [egId, setEgId] = useState<string>(endgameExercises[0].id)
  const visibleEndgames = useMemo(
    () =>
      endgameExercises.filter((e) => {
        if (egCategory !== 'all' && e.category !== egCategory) return false
        if (egDiff !== 'all' && e.difficulty !== egDiff) return false
        if (egGoalFilter !== 'all' && e.goal !== egGoalFilter) return false
        return true
      }),
    [egCategory, egDiff, egGoalFilter],
  )
  const exercise = visibleEndgames.find((e) => e.id === egId) ?? visibleEndgames[0] ?? endgameExercises[0]
  const [egFen, setEgFen] = useState(exercise.fen)
  const [egHint, setEgHint] = useState(false)
  const [egStatus, setEgStatus] = useState('')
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
    setEgStatus('')
    setEgThinking(false)
  }

  function settleEndgameTerminal(pos: Chess) {
    if (!pos.isGameOver()) return false
    const humanWon = pos.isCheckmate() && pos.turn() !== humanSide
    const drawGoalMet = exercise.goal === 'draw' && pos.isDraw()
    if (humanWon || drawGoalMet) {
      setCompleted(markEndgameCompleted(exercise.id))
      setEgStatus(t(lang, 'endgameDone'))
    } else {
      setEgStatus(
        lang === 'vi'
          ? 'Chưa đạt mục tiêu — hãy bấm Đặt lại để thử lại.'
          : 'Objective not met — reset to try again.',
      )
    }
    return true
  }

  async function handleEndgameMove(move: MoveInput) {
    const next = new Chess(egFen)
    try {
      next.move(move)
    } catch {
      return
    }
    setEgFen(next.fen())
    setEgStatus('')
    if (settleEndgameTerminal(next)) return
    setEgThinking(true)
    try {
      const worker = (egEngine.current ??= createEngine())
      const res = await worker.search({ fen: next.fen(), depth: 8 })
      if (res.bestMove) {
        const mv = fromUci(res.bestMove)
        if (mv) {
          next.move(mv)
          setEgFen(next.fen())
          settleEndgameTerminal(next)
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
  const [visionOrientation, setVisionOrientation] = useState<'w' | 'b'>('w')
  const [visionActive, setVisionActive] = useState(false)
  const [visionTarget, setVisionTarget] = useState<Square>(randomSquare)
  const [visionScore, setVisionScore] = useState(0)
  const [visionTime, setVisionTime] = useState(30)
  const [visionBest, setVisionBest] = useState(() => {
    try {
      return Number(appStorage.getItem(VISION_BEST_KEY)) || 0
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
        appStorage.setItem(VISION_BEST_KEY, String(visionScore))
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

  const nowMs = Date.now()
  const dueCount = mistakes.filter((m) => !m.mastered && m.dueAt <= nowMs).length
  const personalCount = mistakes.filter((m) => m.source === 'review').length
  const visibleMistakes = mistakes.filter((m) => {
    if (srsDeck === 'personal' && m.source !== 'review') return false
    if (srsDeck === 'catalog' && m.source === 'review') return false
    if (srsFilter === 'due') return !m.mastered && m.dueAt <= nowMs
    if (srsFilter === 'mastered') return m.mastered
    return true
  })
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
          <button type="button" role="tab" className="tab-btn" aria-selected={tab === 'practice'} onClick={() => setTab('practice')}>
            {lang === 'vi' ? 'Thực hành' : 'Practice'} ({practiceScenarios.length})
          </button>
          <button type="button" role="tab" className="tab-btn" aria-selected={tab === 'middlegame'} onClick={() => setTab('middlegame')}>
            {lang === 'vi' ? 'Trung cuộc' : 'Middlegame'} ({middlegameScenarios.length})
          </button>
          <button type="button" role="tab" className="tab-btn" aria-selected={tab === 'calculation'} onClick={() => setTab('calculation')}>
            {lang === 'vi' ? 'Tính toán' : 'Calculation'}
          </button>
          <button type="button" role="tab" className="tab-btn" aria-selected={tab === 'master'} onClick={() => setTab('master')}>
            {lang === 'vi' ? 'Đại kiện tướng' : 'Masters'} ({masterGames.length})
          </button>
          <button type="button" role="tab" className="tab-btn" aria-selected={tab === 'vision'} onClick={() => setTab('vision')}>
            {t(lang, 'tabVision')}
          </button>
        </div>
      </div>

      <section className="panel" aria-label={lang === 'vi' ? 'Tổng quan ôn luyện hôm nay' : "Today's study overview"}>
        <div className="panel-body" style={{ display: 'flex', flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', flexWrap: 'wrap', gap: '0.75rem', paddingBlock: '0.75rem' }}>
          <div style={{ display: 'flex', gap: '1.25rem', flexWrap: 'wrap', fontSize: '0.82rem' }}>
            <span>
              <strong>SRS:</strong> <span className="mono">{dueCount}</span> {lang === 'vi' ? 'đến hạn' : 'due'}
            </span>
            <span>
              <strong>{t(lang, 'tabLessons')}:</strong> <span className="mono">{doneLessons.size}/{chessLessons.length}</span>
            </span>
            <span>
              <strong>{t(lang, 'tabEndgames')}:</strong> <span className="mono">{completed.size}/{endgameExercises.length}</span>
            </span>
            <span>
              <strong>{lang === 'vi' ? 'Trung cuộc' : 'Middlegame'}:</strong> <span className="mono">{doneMiddlegame.size}/{middlegameScenarios.length}</span>
            </span>
          </div>
          <button
            type="button"
            className="btn btn-secondary btn-sm"
            onClick={() => {
              if (dueCount > 0) setTab('mistakes')
              else {
                const next = chessLessons.find((l) => !doneLessons.has(l.id))
                if (next) {
                  setLessonId(next.id)
                  setExIdx(0)
                }
                setTab('lessons')
              }
            }}
          >
            {dueCount > 0
              ? lang === 'vi'
                ? 'Ôn SRS ngay'
                : 'Review due SRS'
              : lang === 'vi'
                ? 'Học bài tiếp theo'
                : 'Next lesson'}
          </button>
        </div>
      </section>

      {tab === 'mistakes' && (
        activeMistake ? (
          <div className="play-layout">
            <div className="board-column">
              <Board
                key={activeMistake.id}
                position={mistakePos}
                orientation={mistakePos.turn()}
                highlightedSquares={srsHint && srsBest ? [srsBest.from] : []}
                arrows={(srsSolved || srsRevealed) && srsBest ? [{ from: srsBest.from, to: srsBest.to, color: '#3fb97c' }] : []}
                autoQueen={settings.autoQueen}
                showCoordinates={settings.showCoordinates}
                language={lang}
                interactive={!srsSolved}
                onMove={handleMistakeMove}
              />
            </div>
            <div style={{ display: 'flex', flexDirection: 'column', gap: '1rem' }}>
              <section className="panel">
                <div className="panel-head">
                  <h2>{activeMistake.label ?? activeMistake.source}</h2>
                  <div className="header-actions">
                    {activeMistake.source === 'review' && (
                      <span className="badge badge-active" style={{ fontSize: '0.7rem' }}>
                        {lang === 'vi' ? 'Ván của tôi' : 'My Games'}
                      </span>
                    )}
                    <span className={srsSolved ? 'badge badge-active' : 'badge badge-draw'} style={{ fontSize: '0.7rem' }}>
                      {srsSolved
                        ? lang === 'vi' ? 'Đã xác thực nước đi' : 'Move-verified'
                        : srsRevealed
                          ? lang === 'vi' ? 'Đã xem đáp án' : 'Answer revealed'
                          : lang === 'vi' ? 'Chưa giải' : 'Unsolved'}
                    </span>
                    {(activeMistake.mistakeKind === 'mate_missed' ||
                      activeMistake.mistakeKind === 'allowed_mate' ||
                      activeMistake.lossCp !== undefined) && (
                      <span className="badge badge-loss">
                        {activeMistake.mistakeKind === 'mate_missed'
                          ? lang === 'vi'
                            ? 'Bỏ lỡ chiếu hết'
                            : 'Missed mate'
                          : activeMistake.mistakeKind === 'allowed_mate'
                            ? lang === 'vi'
                              ? 'Để lộ chiếu hết'
                              : 'Allowed mate'
                            : `-${activeMistake.lossCp} cp`}
                      </span>
                    )}
                  </div>
                </div>
                <div className="panel-body">
                  {srsStatus && <p className={srsSolved ? 'status-ok' : 'status-alert'} role="status">{srsStatus}</p>}
                  {srsHint && !srsSolved && !srsRevealed && srsBest && (
                    <p className="subtle-text" role="status" style={{ fontSize: '0.78rem' }}>
                      {lang === 'vi'
                        ? `Gợi ý: chú ý quân cờ tại ô ${srsBest.from}.`
                        : `Hint: look at the piece on ${srsBest.from}.`}
                    </p>
                  )}
                  {srsRevealed && !srsSolved && srsBest && (
                    <p className="subtle-text mono" role="status" style={{ fontSize: '0.78rem' }}>
                      {lang === 'vi'
                        ? `Đáp án: ${srsBest.from} → ${srsBest.to}${srsBest.promotion ?? ''}`
                        : `Answer: ${srsBest.from} → ${srsBest.to}${srsBest.promotion ?? ''}`}
                    </p>
                  )}
                  {srsFeedback && <p className="subtle-text" role="status" style={{ fontSize: '0.78rem' }}>{srsFeedback}</p>}
                  <div className="subtle-text mono" style={{ fontSize: '0.72rem' }}>
                    {lang === 'vi'
                      ? `Lịch hiện tại: ${activeMistake.mastered ? 'Đã thuộc' : activeMistake.intervalDays === 0 ? 'Đến hạn ngay' : `${activeMistake.intervalDays} ngày`} · lặp ${activeMistake.repetitions} · hệ số ${activeMistake.ease.toFixed(2)}`
                      : `Schedule: ${activeMistake.mastered ? 'Mastered' : activeMistake.intervalDays === 0 ? 'Due now' : `${activeMistake.intervalDays}d`} · reps ${activeMistake.repetitions} · ease ${activeMistake.ease.toFixed(2)}`}
                  </div>
                  {activeMistake.source === 'review' && (
                    <div className="subtle-text" style={{ fontSize: '0.72rem' }}>
                      {lang === 'vi'
                        ? `Nguồn: ${activeMistake.sourceGameLabel ?? 'Ván đã phân tích'}${activeMistake.detached ? ' (bản chụp độc lập)' : ''}${activeMistake.extraSourceGames?.length ? ` · +${activeMistake.extraSourceGames.length} ván khác` : ''}`
                        : `Source: ${activeMistake.sourceGameLabel ?? 'Analyzed game'}${activeMistake.detached ? ' (standalone snapshot)' : ''}${activeMistake.extraSourceGames?.length ? ` · +${activeMistake.extraSourceGames.length} more` : ''}`}
                    </div>
                  )}
                  <div className="header-actions">
                    <button type="button" className="btn btn-secondary btn-sm" onClick={() => setSrsHint(true)}>
                      <IconHint size={14} />
                      {t(lang, 'hint')}
                    </button>
                    {!srsSolved && !srsRevealed && (
                      <button
                        type="button"
                        className="btn btn-secondary btn-sm"
                        onClick={() => {
                          setSrsRevealed(true)
                          setSrsHint(true)
                        }}
                      >
                        {lang === 'vi' ? 'Xem đáp án' : 'Reveal answer'}
                      </button>
                    )}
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
                        setSrsSolved(false)
                        setSrsRevealed(false)
                        setSrsHint(false)
                      }}
                      aria-label={t(lang, 'deleteLine')}
                    >
                      <IconTrash size={14} />
                    </button>
                  </div>
                  <div className="field" style={{ gap: '0.3rem' }}>
                    <span className="subtle-text" style={{ fontSize: '0.73rem' }}>
                      {srsSolved
                        ? lang === 'vi'
                          ? 'Đã giải đúng — chọn lịch ôn tiếp theo:'
                          : 'Solved — choose next review interval:'
                        : lang === 'vi'
                          ? 'Tự đánh giá lịch ôn (không cộng vào tỷ lệ giải đúng xác thực):'
                          : 'Self-rate review schedule (does not count as verified solve accuracy):'}
                    </span>
                    <div className="srs-grid">
                      {(['again', 'hard', 'good', 'easy'] as const).map((r) => (
                        <button key={r} type="button" className="btn btn-secondary btn-sm" onClick={() => rateMistake(r)}>
                          {t(lang, r === 'again' ? 'srsAgain' : r === 'hard' ? 'srsHard' : r === 'good' ? 'srsGood' : 'srsEasy')}
                        </button>
                      ))}
                    </div>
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
                  <div className="chip-row" role="group" aria-label={lang === 'vi' ? 'Nhóm SRS' : 'SRS deck'}>
                    {([
                      ['all', `${lang === 'vi' ? 'Mọi nguồn' : 'All decks'} (${mistakes.length})`],
                      ['personal', `${lang === 'vi' ? 'Ván của tôi' : 'My Games'} (${personalCount})`],
                      ['catalog', `${lang === 'vi' ? 'Câu đố & Khác' : 'Catalog & Other'} (${mistakes.length - personalCount})`],
                    ] as const).map(([d, label]) => (
                      <button
                        key={d}
                        type="button"
                        className="chip"
                        aria-pressed={srsDeck === d}
                        onClick={() => setSrsDeck(d)}
                      >
                        {label}
                      </button>
                    ))}
                  </div>
                  <div className="chip-row" role="group" aria-label="SRS filter">
                    {([
                      ['all', lang === 'vi' ? 'Tất cả' : 'All'],
                      ['due', `${lang === 'vi' ? 'Đến hạn' : 'Due'} (${dueCount})`],
                      ['mastered', lang === 'vi' ? 'Thành thạo' : 'Mastered'],
                    ] as const).map(([f, label]) => (
                      <button
                        key={f}
                        type="button"
                        className="chip"
                        aria-pressed={srsFilter === f}
                        onClick={() => setSrsFilter(f)}
                      >
                        {label}
                      </button>
                    ))}
                  </div>
                  <ul className="list-stack" style={{ maxHeight: '260px', overflowY: 'auto' }}>
                    {visibleMistakes.map((item) => (
                      <li key={item.id}>
                        <button
                          type="button"
                          className="list-item-btn"
                          aria-current={item.id === activeMistake.id}
                          onClick={() => {
                            setActiveMistakeId(item.id)
                            setSrsSolved(false)
                            setSrsHint(false)
                            setSrsRevealed(false)
                            setSrsStatus('')
                          }}
                        >
                          <strong>
                            {item.label ??
                              (item.mistakeKind === 'mate_missed'
                                ? lang === 'vi'
                                  ? 'Bỏ lỡ chiếu hết'
                                  : 'Missed mate'
                                : item.mistakeKind === 'allowed_mate'
                                  ? lang === 'vi'
                                    ? 'Để lộ chiếu hết'
                                    : 'Allowed mate'
                                  : item.sourceGameLabel ??
                                    (lang === 'vi' ? 'Thế cờ cần ôn' : 'Position to review'))}
                          </strong>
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
          <div className="training-toolbar">
            <input
              type="search"
              className="input"
              style={{ maxWidth: '200px', minHeight: '2rem', fontSize: '0.82rem' }}
              placeholder={lang === 'vi' ? 'Tìm bài học…' : 'Search lessons…'}
              value={lessonSearch}
              onChange={(e) => setLessonSearch(e.target.value)}
            />
            <select
              className="select"
              style={{ width: 'auto', minHeight: '2rem', fontSize: '0.8rem', paddingBlock: '0.2rem' }}
              aria-label={lang === 'vi' ? 'Cấp độ' : 'Level'}
              value={levelFilter}
              onChange={(e) => {
                setLevelFilter(e.target.value as 'all' | LessonLevel)
                setExIdx(0)
                setLessonStatus('')
              }}
            >
              <option value="all">{lang === 'vi' ? 'Cấp độ: Tất cả' : 'Level: All'} ({chessLessons.length})</option>
              <option value="beginner">{t(lang, 'levelBeginner')}</option>
              <option value="intermediate">{t(lang, 'levelIntermediate')}</option>
              <option value="advanced">{t(lang, 'levelAdvanced')}</option>
            </select>
            <select
              className="select"
              style={{ width: 'auto', minHeight: '2rem', fontSize: '0.8rem', paddingBlock: '0.2rem' }}
              aria-label={lang === 'vi' ? 'Chủ đề' : 'Topic'}
              value={topicFilter}
              onChange={(e) => {
                setTopicFilter(e.target.value as 'all' | LessonTopic)
                setExIdx(0)
                setLessonStatus('')
              }}
            >
              <option value="all">{lang === 'vi' ? 'Chủ đề: Tất cả' : 'Topic: All'}</option>
              <option value="opening">{lang === 'vi' ? 'Khai cuộc' : 'Opening'}</option>
              <option value="tactics">{lang === 'vi' ? 'Chiến thuật' : 'Tactics'}</option>
              <option value="checkmate">{lang === 'vi' ? 'Chiếu hết' : 'Checkmate'}</option>
              <option value="strategy">{lang === 'vi' ? 'Chiến lược' : 'Strategy'}</option>
              <option value="endgame">{lang === 'vi' ? 'Tàn cuộc' : 'Endgame'}</option>
            </select>
            <select
              className="select"
              style={{ width: 'auto', minHeight: '2rem', fontSize: '0.8rem', paddingBlock: '0.2rem' }}
              aria-label={lang === 'vi' ? 'Trạng thái' : 'Status'}
              value={lessonStatusFilter}
              onChange={(e) => setLessonStatusFilter(e.target.value as 'all' | 'todo' | 'done')}
            >
              <option value="all">{lang === 'vi' ? 'Trạng thái: Tất cả' : 'Status: All'}</option>
              <option value="todo">{lang === 'vi' ? 'Chưa học' : 'To do'}</option>
              <option value="done">{lang === 'vi' ? 'Đã hoàn thành' : 'Completed'}</option>
            </select>
            <span className="training-toolbar-meta mono">{visibleLessons.length}/{chessLessons.length}</span>
          </div>
          <div className="play-layout">
            <div className="board-column">
              <Board
                key={`${activeLesson.id}-${exIdx}`}
                position={lessonPos}
                orientation={lessonPos.turn()}
                autoQueen={settings.autoQueen}
                showCoordinates={settings.showCoordinates}
                language={lang}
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
                  <span className="badge badge-draw">{localizeLevel(activeLesson.level, lang)}</span>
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
                  <div className="field" style={{ gap: '0.25rem', alignItems: 'flex-start' }}>
                    <button
                      type="button"
                      className={doneLessons.has(activeLesson.id) ? 'btn btn-primary btn-sm' : 'btn btn-secondary btn-sm'}
                      onClick={() => {
                        const idx = visibleLessons.findIndex((l) => l.id === activeLesson.id)
                        const next = visibleLessons[(idx + 1) % visibleLessons.length]
                        setLessonId(next.id)
                        setExIdx(0)
                        setLessonStatus('')
                      }}
                    >
                      {doneLessons.has(activeLesson.id)
                        ? t(lang, 'lessonNext')
                        : lang === 'vi'
                          ? 'Bỏ qua → Bài tiếp theo'
                          : 'Skip → Next lesson'}
                    </button>
                    {!doneLessons.has(activeLesson.id) && (
                      <span className="subtle-text" style={{ fontSize: '0.72rem' }}>
                        {lang === 'vi'
                          ? 'Chuyển bài không đánh dấu hoàn thành bài hiện tại.'
                          : 'Skipping will not mark this lesson complete.'}
                      </span>
                    )}
                  </div>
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
                          <span>{localizeLevel(lesson.level, lang)} · {lesson.exercises.length} {lang === 'vi' ? 'bài' : 'drills'}</span>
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
          <div className="filter-bar">
            <div className="chip-row" role="group" aria-label="Endgame category filter">
              {(['all', 'Checkmate', 'Pawn', 'Rook', 'Minor', 'Queen'] as const).map((cat) => {
                const count = cat === 'all' ? endgameExercises.length : endgameExercises.filter((e) => e.category === cat).length
                const label = cat === 'all' ? t(lang, 'allThemes') : localizeEndgameCategory(cat, lang)
                return (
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
                    {label} ({count})
                  </button>
                )
              })}
            </div>
            <div className="chip-row" role="group" aria-label={lang === 'vi' ? 'Độ khó & Mục tiêu' : 'Difficulty & Goal'}>
              {([
                ['all', lang === 'vi' ? 'Mọi độ khó' : 'All levels'],
                ['basic', t(lang, 'levelBeginner')],
                ['intermediate', t(lang, 'levelIntermediate')],
                ['advanced', t(lang, 'levelAdvanced')],
              ] as const).map(([val, label]) => (
                <button
                  key={val}
                  type="button"
                  className="chip"
                  aria-pressed={egDiff === val}
                  onClick={() => setEgDiff(val)}
                >
                  {label}
                </button>
              ))}
              {([
                ['all', lang === 'vi' ? 'Mọi mục tiêu' : 'All goals'],
                ['win', t(lang, 'endgameGoalWin')],
                ['draw', t(lang, 'endgameGoalDraw')],
              ] as const).map(([val, label]) => (
                <button
                  key={`g-${val}`}
                  type="button"
                  className="chip"
                  aria-pressed={egGoalFilter === val}
                  onClick={() => setEgGoalFilter(val)}
                >
                  {label}
                </button>
              ))}
            </div>
          </div>
          <div className="play-layout">
            <div className="board-column">
              <Board
                key={`${exercise.id}-${egFen}`}
                position={egPos}
                orientation={humanSide}
                autoQueen={settings.autoQueen}
                showCoordinates={settings.showCoordinates}
                language={lang}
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
                  {egStatus && (
                    <p className={completed.has(exercise.id) ? 'status-ok' : 'status-alert'} role="status">
                      {egStatus}
                    </p>
                  )}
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
                      className="btn btn-secondary btn-sm"
                      onClick={() => setSelfReported(markEndgameSelfReported(exercise.id))}
                    >
                      <IconCheck size={14} />
                      {lang === 'vi' ? 'Tự đánh dấu đã ôn' : 'Self-mark reviewed'}
                    </button>
                  </div>
                  <span className="subtle-text" style={{ fontSize: '0.73rem' }}>
                    {completed.has(exercise.id)
                      ? lang === 'vi'
                        ? '✓ Đã xác thực bằng nước đi (tính vào hồ sơ kỹ năng).'
                        : '✓ Verified by moves (counts toward skill profile).'
                      : selfReported.has(exercise.id)
                        ? lang === 'vi'
                          ? '○ Mới tự đánh dấu đã ôn — không tính vào điểm kỹ năng cho đến khi thắng/hòa bằng nước đi.'
                          : '○ Self-marked only — does not count toward skill score until verified by moves.'
                        : lang === 'vi'
                          ? 'Chỉ hoàn thành bằng nước đi thực tế mới được tính là đã xác thực.'
                          : 'Only move-verified completions count as proven skill.'}
                  </span>
                </div>
              </section>

              <section className="panel">
                <div className="panel-head">
                  <h2>{t(lang, 'tabEndgames')}</h2>
                  <span className="subtle-text mono">
                    {completed.size} {lang === 'vi' ? 'xác thực' : 'verified'} · {selfReported.size} {lang === 'vi' ? 'tự đánh dấu' : 'self'}
                  </span>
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
                            {completed.has(ex.id) ? '✓ ' : selfReported.has(ex.id) ? '○ ' : ''}
                            {lang === 'vi' ? ex.titleVi : ex.titleEn}
                          </strong>
                          <span>{localizeEndgameCategory(ex.category, lang)} · {localizeLevel(ex.difficulty, lang)}</span>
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

      {tab === 'middlegame' && (
        <>
          <div className="chip-row" role="group" aria-label={lang === 'vi' ? 'Chủ đề trung cuộc' : 'Middlegame concept'}>
            <button
              type="button"
              className="chip"
              aria-pressed={mgConceptFilter === 'all'}
              onClick={() => setMgConceptFilter('all')}
            >
              {t(lang, 'allThemes')} ({middlegameScenarios.length})
            </button>
            {(Object.keys(middlegameConceptMeta) as MiddlegameConcept[]).map((c) => {
              const cnt = middlegameScenarios.filter((s) => s.concept === c).length
              if (!cnt) return null
              return (
                <button
                  key={c}
                  type="button"
                  className="chip"
                  aria-pressed={mgConceptFilter === c}
                  onClick={() => setMgConceptFilter(c)}
                >
                  {lang === 'vi' ? middlegameConceptMeta[c].vi : middlegameConceptMeta[c].en} ({cnt})
                </button>
              )
            })}
          </div>
          <div className="play-layout">
            <div className="board-column">
              <Board
                key={activeMg.id}
                position={mgPos}
                orientation={mgPos.turn()}
                autoQueen={settings.autoQueen}
                showCoordinates={settings.showCoordinates}
                language={lang}
                interactive={!mgSolved}
                onMove={(mv) => {
                  const ok = activeMg.acceptableMoves.some(
                    (a) => a.from === mv.from && a.to === mv.to && a.promotion === mv.promotion,
                  )
                  if (ok) {
                    setMgSolved(true)
                    setDoneMiddlegame(markMiddlegameCompleted(activeMg.id))
                    setMgFeedback(lang === 'vi' ? activeMg.explanationVi : activeMg.explanationEn)
                  } else {
                    setMgFeedback(
                      lang === 'vi'
                        ? 'Chưa phải nước chiến lược phù hợp. Hãy xem lại kế hoạch đúng.'
                        : 'Not the target strategic move. Re-check the right plan.',
                    )
                  }
                }}
              />
            </div>
            <div style={{ display: 'flex', flexDirection: 'column', gap: '1rem' }}>
              <section className="panel">
                <div className="panel-head">
                  <h2>{lang === 'vi' ? activeMg.titleVi : activeMg.titleEn}</h2>
                  <span className="badge badge-draw">
                    {lang === 'vi' ? middlegameConceptMeta[activeMg.concept].vi : middlegameConceptMeta[activeMg.concept].en}
                  </span>
                </div>
                <div className="panel-body">
                  <div className="field">
                    <span>{lang === 'vi' ? 'Bước 1: Chọn kế hoạch đúng' : 'Step 1: Choose the best plan'}</span>
                    <div style={{ display: 'flex', flexDirection: 'column', gap: '0.4rem' }}>
                      {activeMg.plans.map((plan) => (
                        <button
                          key={plan.id}
                          type="button"
                          className="list-item-btn"
                          aria-pressed={mgSelectedPlan === plan.id}
                          onClick={() => {
                            setMgSelectedPlan(plan.id)
                            setMgFeedback(
                              plan.correct
                                ? lang === 'vi'
                                  ? 'Kế hoạch đúng! Giờ hãy đi nước cờ minh họa trên bàn cờ.'
                                  : 'Correct plan! Now play a matching move on the board.'
                                : lang === 'vi'
                                  ? 'Kế hoạch này chưa tối ưu — thử chọn phương án khác.'
                                  : 'Not the strongest plan — try another option.',
                            )
                          }}
                        >
                          <span>{lang === 'vi' ? plan.labelVi : plan.labelEn}</span>
                        </button>
                      ))}
                    </div>
                  </div>
                  {mgFeedback && <p className={mgSolved ? 'status-ok' : 'muted-text'}>{mgFeedback}</p>}
                </div>
              </section>
              <section className="panel">
                <div className="panel-head">
                  <h2>{lang === 'vi' ? 'Tình huống trung cuộc' : 'Middlegame Scenarios'}</h2>
                  <span className="subtle-text mono">{doneMiddlegame.size}/{middlegameScenarios.length}</span>
                </div>
                <div className="panel-body">
                  <ul className="list-stack" style={{ maxHeight: '260px', overflowY: 'auto' }}>
                    {visibleMiddlegame.map((sc) => (
                      <li key={sc.id}>
                        <button
                          type="button"
                          className="list-item-btn"
                          aria-current={sc.id === activeMg.id}
                          onClick={() => {
                            setMgId(sc.id)
                            setMgSelectedPlan(null)
                            setMgSolved(false)
                            setMgFeedback('')
                          }}
                        >
                          <strong>
                            {doneMiddlegame.has(sc.id) ? '✓ ' : ''}
                            {lang === 'vi' ? sc.titleVi : sc.titleEn}
                          </strong>
                          <span>{lang === 'vi' ? middlegameConceptMeta[sc.concept].vi : middlegameConceptMeta[sc.concept].en}</span>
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

      {tab === 'calculation' && (
        <div className="play-layout">
          <div className="board-column">
            <Board
              key={activeCalc.id}
              position={calcPos}
              orientation={calcPos.turn()}
              autoQueen={settings.autoQueen}
              showCoordinates={settings.showCoordinates}
              interactive={false}
              onMove={() => {}}
            />
          </div>
          <section className="panel">
            <div className="panel-head">
              <h2>{activeCalc.title}</h2>
              <span className="badge badge-draw">~{activeCalc.rating} · {activeCalc.line.length} ply</span>
            </div>
            <div className="panel-body">
              <p className="muted-text">
                {lang === 'vi'
                  ? 'Tính toán trong đầu (không kéo quân): nhập biến SAN hoặc UCI cách nhau bằng dấu cách.'
                  : 'Calculate mentally without moving pieces: enter SAN or UCI moves separated by spaces.'}
              </p>
              <input
                className="input mono"
                placeholder="e.g. Rb7 Kf8 Ra8#"
                value={calcInput}
                onChange={(e) => setCalcInput(e.target.value)}
              />
              <div className="header-actions">
                <button type="button" className="btn btn-primary btn-sm" onClick={checkCalculationLine}>
                  {lang === 'vi' ? 'Kiểm tra biến' : 'Check line'}
                </button>
                <button type="button" className="btn btn-secondary btn-sm" onClick={() => setCalcShowLine((v) => !v)}>
                  {lang === 'vi' ? 'Hiện đáp án' : 'Show solution'}
                </button>
                <button
                  type="button"
                  className="btn btn-ghost btn-sm"
                  onClick={() => {
                    setCalcIdx((i) => i + 1)
                    setCalcInput('')
                    setCalcFeedback('')
                    setCalcOk(false)
                    setCalcShowLine(false)
                  }}
                >
                  {t(lang, 'lessonNext')}
                </button>
              </div>
              {calcFeedback && <p className={calcOk ? 'status-ok' : 'status-alert'} role="status">{calcFeedback}</p>}
              {calcShowLine && (
                <p className="mono subtle-text">
                  <strong>{lang === 'vi' ? 'Biến chuẩn:' : 'Solution:'}</strong> {formatCalcSolution()}
                </p>
              )}
            </div>
          </section>
        </div>
      )}

      {tab === 'practice' && (
        <>
          <div className="training-toolbar">
            <select
              className="select"
              style={{ width: 'auto', minHeight: '2rem', fontSize: '0.8rem', paddingBlock: '0.2rem' }}
              aria-label={lang === 'vi' ? 'Nhóm thực hành' : 'Practice category'}
              value={pracCat}
              onChange={(e) => {
                const next = e.target.value as 'all' | PracticeCategory
                setPracCat(next)
                const first = next === 'all' ? practiceScenarios[0] : practiceScenarios.find((p) => p.category === next)
                if (first) loadPractice(first.id)
              }}
            >
              <option value="all">{lang === 'vi' ? 'Nhóm: Tất cả' : 'Category: All'} ({practiceScenarios.length})</option>
              {(Object.keys(practiceCategoryMeta) as PracticeCategory[]).map((cat) => (
                <option key={cat} value={cat}>
                  {lang === 'vi' ? practiceCategoryMeta[cat].vi : practiceCategoryMeta[cat].en}
                </option>
              ))}
            </select>
            <span className="training-toolbar-meta mono">{donePractice.size}/{practiceScenarios.length}</span>
          </div>
          <div className="play-layout">
            <div className="board-column">
              <Board
                key={`${activePrac.id}-${pracFen}`}
                position={pracPos}
                orientation={pracSide}
                autoQueen={settings.autoQueen}
                showCoordinates={settings.showCoordinates}
                language={lang}
                interactive={!pracPos.isGameOver() && !pracThinking && pracPos.turn() === pracSide}
                onMove={(m) => void handlePracticeMove(m)}
              />
            </div>
            <div style={{ display: 'flex', flexDirection: 'column', gap: '1rem' }}>
              <section className="panel">
                <div className="panel-head">
                  <h2>{lang === 'vi' ? activePrac.titleVi : activePrac.titleEn}</h2>
                  <span className="badge badge-active">
                    {lang === 'vi' ? practiceCategoryMeta[activePrac.category].vi : practiceCategoryMeta[activePrac.category].en}
                  </span>
                </div>
                <div className="panel-body">
                  <p className="muted-text">{lang === 'vi' ? activePrac.goalVi : activePrac.goalEn}</p>
                  {pracStatus && <p className={donePractice.has(activePrac.id) ? 'status-ok' : 'status-alert'} role="status">{pracStatus}</p>}
                  {pracThinking && <p className="subtle-text">{t(lang, 'stockfishThinking')}</p>}
                  {pracHint && <p className="subtle-text">{lang === 'vi' ? activePrac.hintVi : activePrac.hintEn}</p>}
                  <div className="header-actions" style={{ flexWrap: 'wrap' }}>
                    <button type="button" className="btn btn-secondary btn-sm" onClick={() => setPracHint(true)}>
                      <IconHint size={14} /> {t(lang, 'hint')}
                    </button>
                    <button type="button" className="btn btn-secondary btn-sm" onClick={() => loadPractice(activePrac.id)}>
                      <IconRefresh size={14} /> {t(lang, 'resetPosition')}
                    </button>
                    {onPlayFromFen && (
                      <button type="button" className="btn btn-ghost btn-sm" onClick={() => onPlayFromFen(pracPos.fen())}>
                        {t(lang, 'playFromHere')}
                      </button>
                    )}
                    {onAnalyzeFen && (
                      <button type="button" className="btn btn-ghost btn-sm" onClick={() => onAnalyzeFen(pracPos.fen())}>
                        {t(lang, 'reviewAction')}
                      </button>
                    )}
                  </div>
                </div>
              </section>
              <section className="panel">
                <div className="panel-head">
                  <h2>{lang === 'vi' ? 'Danh sách bài thực hành' : 'Practice Scenarios'}</h2>
                </div>
                <div className="panel-body">
                  <ul className="list-stack" style={{ maxHeight: '260px', overflowY: 'auto' }}>
                    {visiblePractice.map((sc) => (
                      <li key={sc.id}>
                        <button
                          type="button"
                          className="list-item-btn"
                          aria-current={sc.id === activePrac.id}
                          onClick={() => loadPractice(sc.id)}
                        >
                          <strong>
                            {donePractice.has(sc.id) ? '✓ ' : ''}
                            {lang === 'vi' ? sc.titleVi : sc.titleEn}
                          </strong>
                          <span>
                            {localizeLevel(sc.difficulty, lang)} ·{' '}
                            {sc.goal === 'win'
                              ? lang === 'vi'
                                ? 'Thắng'
                                : 'Win'
                              : sc.goal === 'mate'
                                ? lang === 'vi'
                                  ? 'Chiếu hết'
                                  : 'Mate'
                                : sc.goal === 'hold'
                                  ? lang === 'vi'
                                    ? 'Cầm hòa'
                                    : 'Hold draw'
                                  : lang === 'vi'
                                    ? 'Hòa'
                                    : 'Draw'}
                          </span>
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

      {tab === 'master' && (
        <div className="play-layout">
          <div className="board-column">
            <Board
              key={`${activeMaster.id}-${masterPly}`}
              position={masterPos}
              orientation={masterFlip}
              autoQueen={settings.autoQueen}
              showCoordinates={settings.showCoordinates}
              interactive={guessMode && masterPly < activeMaster.movesSan.length}
              onMove={(mv) => {
                const expectedSan = activeMaster.movesSan[masterPly]
                const clone = new Chess(masterPos.fen())
                let playedSan: string
                try {
                  playedSan = clone.move(mv)?.san ?? ''
                } catch {
                  return
                }
                const hit = playedSan.replace(/[+#]/g, '') === expectedSan.replace(/[+#]/g, '')
                setGuessStats((s) => ({ hits: s.hits + (hit ? 1 : 0), total: s.total + 1 }))
                setGuessFeedback(
                  hit
                    ? lang === 'vi'
                      ? `Chính xác! (${expectedSan})`
                      : `Exact master move! (${expectedSan})`
                    : lang === 'vi'
                      ? `Bạn đi ${playedSan}, đại kiện tướng đi ${expectedSan}.`
                      : `You played ${playedSan}; the master played ${expectedSan}.`,
                )
                setMasterPly((p) => Math.min(activeMaster.movesSan.length, p + 1))
              }}
            />
          </div>
          <div style={{ display: 'flex', flexDirection: 'column', gap: '1rem' }}>
            <section className="panel">
              <div className="panel-head">
                <h2>{lang === 'vi' ? activeMaster.titleVi : activeMaster.titleEn}</h2>
                <span className="badge badge-draw mono">{activeMaster.eco} · {activeMaster.year}</span>
              </div>
              <div className="panel-body">
                <p className="subtle-text">
                  <strong>{activeMaster.white}</strong> vs <strong>{activeMaster.black}</strong> ({activeMaster.event}) · {activeMaster.result}
                </p>
                <p className="muted-text">{lang === 'vi' ? activeMaster.summaryVi : activeMaster.summaryEn}</p>
                {activeMaster.keyNotes[masterPly - 1] && (
                  <p className="status-ok">
                    {lang === 'vi' ? activeMaster.keyNotes[masterPly - 1].vi : activeMaster.keyNotes[masterPly - 1].en}
                  </p>
                )}
                {guessFeedback && <p className="subtle-text" role="status">{guessFeedback}</p>}
                <div className="header-actions" style={{ flexWrap: 'wrap' }}>
                  <button type="button" className="btn btn-secondary btn-sm" onClick={() => setMasterPly(0)}>|&lt;</button>
                  <button type="button" className="btn btn-secondary btn-sm" disabled={masterPly === 0} onClick={() => setMasterPly((p) => Math.max(0, p - 1))}>&lt;</button>
                  <span className="mono subtle-text">{masterPly}/{activeMaster.movesSan.length}</span>
                  <button type="button" className="btn btn-secondary btn-sm" disabled={masterPly >= activeMaster.movesSan.length} onClick={() => setMasterPly((p) => Math.min(activeMaster.movesSan.length, p + 1))}>&gt;</button>
                  <button type="button" className="btn btn-secondary btn-sm" onClick={() => setMasterPly(activeMaster.movesSan.length)}>&gt;|</button>
                  <button type="button" className="btn btn-ghost btn-sm" onClick={() => setMasterFlip((f) => (f === 'w' ? 'b' : 'w'))}>
                    {t(lang, 'flipBoard')}
                  </button>
                  <button
                    type="button"
                    className="btn btn-secondary btn-sm"
                    aria-pressed={guessMode}
                    onClick={() => {
                      setGuessMode((g) => !g)
                      setGuessFeedback('')
                    }}
                  >
                    {lang === 'vi' ? 'Đoán nước đi' : 'Guess move'} {guessStats.total > 0 ? `(${guessStats.hits}/${guessStats.total})` : ''}
                  </button>
                </div>
                <div className="header-actions">
                  {onPlayFromFen && (
                    <button type="button" className="btn btn-ghost btn-sm" onClick={() => onPlayFromFen(masterPos.fen())}>
                      {t(lang, 'playFromHere')}
                    </button>
                  )}
                  {onAnalyzeFen && (
                    <button type="button" className="btn btn-ghost btn-sm" onClick={() => onAnalyzeFen(masterPos.fen())}>
                      {t(lang, 'reviewAction')}
                    </button>
                  )}
                </div>
              </div>
            </section>
            <section className="panel">
              <div className="panel-head">
                <h2>{lang === 'vi' ? 'Ván cờ kinh điển' : 'Classic Games'}</h2>
              </div>
              <div className="panel-body">
                <ul className="list-stack" style={{ maxHeight: '240px', overflowY: 'auto' }}>
                  {masterGames.map((g) => (
                    <li key={g.id}>
                      <button
                        type="button"
                        className="list-item-btn"
                        aria-current={g.id === activeMaster.id}
                        onClick={() => {
                          setMasterId(g.id)
                          setMasterPly(0)
                          setGuessFeedback('')
                        }}
                      >
                        <strong>{lang === 'vi' ? g.titleVi : g.titleEn}</strong>
                        <span>{g.white} vs {g.black} · {g.year}</span>
                      </button>
                    </li>
                  ))}
                </ul>
              </div>
            </section>
          </div>
        </div>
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
                ['material', 'visionSubMaterial'],
                ['blindfold', 'visionSubBlindfold'],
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
                {key === 'visionSubMaterial'
                  ? lang === 'vi'
                    ? 'Lực lượng'
                    : 'Material'
                  : key === 'visionSubBlindfold'
                    ? lang === 'vi'
                      ? 'Cờ mù'
                      : 'Blindfold'
                    : t(lang, key)}
              </button>
            ))}
            <button
              type="button"
              className="chip"
              onClick={() => setVisionOrientation((o) => (o === 'w' ? 'b' : 'w'))}
            >
              {lang === 'vi'
                ? `Góc nhìn: ${visionOrientation === 'w' ? 'Trắng' : 'Đen'}`
                : `View: ${visionOrientation === 'w' ? 'White' : 'Black'}`}
            </button>
          </div>

          <div className="play-layout">
            <div className="board-column">
              <div className="board-frame">
                <div className="chess-board" role="grid" aria-label="Vision trainer board">
                  {Array.from({ length: 8 }, (_, r) => {
                    const rank = visionOrientation === 'w' ? 8 - r : r + 1
                    return (
                    <div className="board-rank" role="row" key={r}>
                      {Array.from({ length: 8 }, (_, c) => {
                        const fileIdx = visionOrientation === 'w' ? c : 7 - c
                        const sq = `${files[fileIdx]}${rank}` as Square
                        const isDark = (fileIdx + rank) % 2 === 1
                        const isKnightTarget = visionMode === 'knight' && sq === knightPair.target
                        const isKnightHere = visionMode === 'knight' && sq === knightPos
                        const hangPiece = visionMode === 'hanging' || visionMode === 'material' ? (visionMode === 'hanging' ? hangBoard.get(sq) : matPos.get(sq)) : undefined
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
                    )
                  })}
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

              {visionMode === 'material' && (() => {
                const vals: Record<string, number> = { p: 1, n: 3, b: 3, r: 5, q: 9, k: 0 }
                let diff = 0
                for (const row of matPos.board()) {
                  for (const pc of row) {
                    if (!pc) continue
                    diff += pc.color === 'w' ? vals[pc.type] : -vals[pc.type]
                  }
                }
                const correctAns = diff > 0 ? 'w' : diff < 0 ? 'b' : 'eq'
                const answer = (choice: 'w' | 'eq' | 'b') => {
                  if (choice === correctAns) {
                    setMatScore((s) => s + 1)
                    setMatFeedback(lang === 'vi' ? 'Chính xác!' : 'Correct!')
                  } else {
                    setMatFeedback(lang === 'vi' ? `Chưa đúng (chênh lệch ${diff > 0 ? '+' : ''}${diff}).` : `Not quite (diff ${diff > 0 ? '+' : ''}${diff}).`)
                  }
                  setMatIdx((i) => i + 1)
                }
                return (
                  <>
                    <div className="panel-head">
                      <h2>{lang === 'vi' ? 'Cân bằng lực lượng' : 'Material Tally'}</h2>
                      <span className="subtle-text mono">{matScore} pts</span>
                    </div>
                    <div className="panel-body">
                      <p className="muted-text">
                        {lang === 'vi' ? 'Bên nào đang hơn lực lượng?' : 'Which side is ahead in material?'}
                      </p>
                      {matFeedback && <p className="subtle-text" role="status">{matFeedback}</p>}
                      <div className="header-actions">
                        <button type="button" className="btn btn-secondary btn-sm" onClick={() => answer('w')}>{t(lang, 'white')}</button>
                        <button type="button" className="btn btn-secondary btn-sm" onClick={() => answer('eq')}>{lang === 'vi' ? 'Bằng nhau' : 'Equal'}</button>
                        <button type="button" className="btn btn-secondary btn-sm" onClick={() => answer('b')}>{t(lang, 'black')}</button>
                      </div>
                    </div>
                  </>
                )
              })()}

              {visionMode === 'blindfold' && (() => {
                const drill = blindfoldDrills[bfIdx % blindfoldDrills.length]
                return (
                  <>
                    <div className="panel-head">
                      <h2>{lang === 'vi' ? 'Luyện cờ mù (Nhớ nước)' : 'Blindfold Sequence Recall'}</h2>
                    </div>
                    <div className="panel-body">
                      <p className="mono" style={{ fontSize: '0.95rem', fontWeight: 700 }}>{drill.seq.join(' · ')}</p>
                      <p className="muted-text">{lang === 'vi' ? drill.questionVi : drill.questionEn}</p>
                      {bfFeedback && <p className="subtle-text" role="status">{bfFeedback}</p>}
                      <div className="chip-row">
                        {drill.options.map((opt) => (
                          <button
                            key={opt}
                            type="button"
                            className="chip"
                            onClick={() => {
                              const ok = opt === drill.answer
                              setBfFeedback(ok ? (lang === 'vi' ? 'Chính xác!' : 'Correct!') : `${lang === 'vi' ? 'Đáp án đúng:' : 'Answer:'} ${drill.answer}`)
                              setBfIdx((i) => i + 1)
                            }}
                          >
                            {opt}
                          </button>
                        ))}
                      </div>
                    </div>
                  </>
                )
              })()}
            </section>
          </div>
        </>
      )}
    </div>
  )
}
