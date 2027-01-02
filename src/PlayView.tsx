import { Chess } from 'chess.js'
import { useEffect, useMemo, useState } from 'react'
import type { Chess as ChessType } from 'chess.js'
import { Board } from './Board'
import type { BoardArrow, SquareBadge } from './Board'
import { botProfiles, getBotById, handicapPresets, loadAdaptiveElo } from './bots'
import { PieceSvg } from './ChessPieces'
import { buildMoveTableRows, exportGamePgn, getGameStartMeta, getMaterialState } from './chess'
import type { Color, GameOutcome, GameRecord, MoveInput, PlayVariant, Square } from './chess'
import { formatClock, timeLeft } from './clock'
import { localizeEngineError } from './engine'
import { t, translateReason } from './i18n'
import {
  IconCheck,
  IconChevronLeft,
  IconChevronRight,
  IconCopy,
  IconFirst,
  IconFlag,
  IconFlip,
  IconHint,
  IconLast,
  IconPlus,
  IconRefresh,
  IconReview,
  IconUndo,
  IconVolume,
  IconVolumeOff,
} from './Icons'
import { detectOpening, getOpeningBook, getOpeningBookVersion, isFullOpeningBookLoaded, loadFullOpeningBook, subscribeOpeningBook } from './openings'
import type { AppSettings, BoardSize } from './settings'
import type { CoachEval } from './useGameRuntime'

export const timeControls = [
  { label: '1+0', minutes: 1, incrementSeconds: 0 },
  { label: '3+2', minutes: 3, incrementSeconds: 2 },
  { label: '5+2', minutes: 5, incrementSeconds: 2 },
  { label: '10+5', minutes: 10, incrementSeconds: 5 },
  { label: '15+10', minutes: 15, incrementSeconds: 10 },
] as const

export const botPresets = [
  { elo: 600, depth: 2, label: '~600 (D2)' },
  { elo: 1000, depth: 5, label: '~1000 (D5)' },
  { elo: 1400, depth: 8, label: '~1400 (D8)' },
  { elo: 1800, depth: 12, label: '~1800 (D12)' },
  { elo: 2200, depth: 15, label: '~2200 (D15)' },
] as const

interface PlayViewProps {
  game: GameRecord
  livePosition: ChessType
  position: ChessType
  notation: string[]
  outcome: GameOutcome | null
  loading: boolean
  loadError: boolean
  saveState?: 'saving' | 'saved' | 'error'
  replayPly: number | null
  clockRunning: boolean
  botTurn: boolean
  botError: string
  hintBusy: boolean
  coachEval: CoachEval
  evePaused: boolean
  eveDelayMs: number
  onToggleEvePaused: () => void
  onChangeEveDelay: (ms: number) => void
  now: number
  settings: AppSettings
  setupOpen: boolean
  onToggleSetup: (open?: boolean) => void
  focusMode: boolean
  onToggleFocus: () => void
  onChangeBoardSize: (size: BoardSize) => void
  onCreateGame: (config: {
    mode: 'local' | 'bot'
    playVariant?: PlayVariant
    botId?: string
    eveBotWhiteId?: string
    eveBotBlackId?: string
    handicapLabel?: string
    playerColor: Color | 'random'
    botElo: number
    depth: number
    timeControlIndex: number
    customMinutes?: number
    customIncrement?: number
    startingFen?: string
    initialMoves?: MoveInput[]
  }) => void
  onMove: (move: MoveInput) => void
  onToggleClock: () => void
  onGoToPly: (ply: number) => void
  onResign: () => void
  onAgreeDraw: () => void
  onUndo: () => void
  onResetPractice?: () => void
  onRematch: () => void
  onRetryBot: () => void
  onRetrySave: () => void
  onRequestHint: () => Promise<MoveInput | null>
  onOpenReview: () => void
  onToggleSound: () => void
}

export function PlayView({
  game,
  livePosition,
  position,
  notation,
  outcome,
  loading,
  loadError,
  saveState,
  replayPly,
  clockRunning,
  botTurn,
  botError,
  hintBusy,
  coachEval,
  evePaused,
  eveDelayMs,
  onToggleEvePaused,
  onChangeEveDelay,
  now,
  settings,
  setupOpen,
  focusMode,
  onToggleFocus,
  onChangeBoardSize,
  onToggleSetup,
  onCreateGame,
  onMove,
  onToggleClock,
  onGoToPly,
  onResign,
  onAgreeDraw,
  onUndo,
  onResetPractice,
  onRematch,
  onRetryBot,
  onRetrySave,
  onRequestHint,
  onOpenReview,
  onToggleSound,
}: PlayViewProps) {
  const lang = settings.language
  const humanColor: Color = game.playerColor ?? 'w'
  const [orientation, setOrientation] = useState<Color>(humanColor)
  const [hintMove, setHintMove] = useState<MoveInput | null>(null)
  const [copied, setCopied] = useState(false)

  // Setup form state
  const [setupMode, setSetupMode] = useState<'local' | PlayVariant>(game.mode === 'local' ? 'local' : game.playVariant ?? 'standard')
  const [sideChoice, setSideChoice] = useState<Color | 'random'>('w')
  const [selectedBotId, setSelectedBotId] = useState<string>(game.botId ?? 'hung')
  const [eveWhiteId, setEveWhiteId] = useState<string>(game.eveBotWhiteId ?? 'hung')
  const [eveBlackId, setEveBlackId] = useState<string>(game.eveBotBlackId ?? 'khanh')
  const [handicapId, setHandicapId] = useState<string>(handicapPresets[1].id)
  const [openingQuery, setOpeningQuery] = useState('')
  const [selectedOpeningMoves, setSelectedOpeningMoves] = useState<string[]>([])
  const [selectedOpeningLabel, setSelectedOpeningLabel] = useState('')
  const [tcIdx, setTcIdx] = useState(-1)
  const [customMin, setCustomMin] = useState(5)
  const [customInc, setCustomInc] = useState(3)
  const [startingFen, setStartingFen] = useState('')

  const matchingOpenings = useMemo(() => {
    const q = openingQuery.trim().toLowerCase()
    const book = getOpeningBook()
    if (!q) return book.slice(0, 30)
    return book
      .filter((e) => e.name.toLowerCase().includes(q) || e.eco.toLowerCase().includes(q))
      .slice(0, 30)
  }, [openingQuery])

  useEffect(() => {
    setOrientation(game.playerColor ?? 'w')
  }, [game.id, game.playerColor])

  useEffect(() => {
    setHintMove(null)
  }, [game.id, game.moves.length, replayPly])

  const isOver = outcome !== null
  const turn = livePosition.turn()
  const visiblePly = replayPly ?? notation.length
  const material = useMemo(() => getMaterialState(position), [position])
  const [bookVersion, setBookVersion] = useState(getOpeningBookVersion)

  useEffect(() => {
    const unsub = subscribeOpeningBook(() => setBookVersion(getOpeningBookVersion()))
    if (!isFullOpeningBookLoaded()) void loadFullOpeningBook()
    return unsub
  }, [])

  const opening = useMemo(() => {
    void bookVersion
    return game.startingFen ? null : detectOpening(notation)
  }, [bookVersion, game.startingFen, notation])

  useEffect(() => {
    function onKeyDown(event: KeyboardEvent) {
      const target = event.target as HTMLElement | null
      if (target && ['INPUT', 'TEXTAREA', 'SELECT'].includes(target.tagName)) return
      if (clockRunning) return
      if (event.key === 'ArrowLeft') {
        event.preventDefault()
        onGoToPly(visiblePly - 1)
      } else if (event.key === 'ArrowRight') {
        event.preventDefault()
        onGoToPly(visiblePly + 1)
      } else if (event.key === 'Home') {
        event.preventDefault()
        onGoToPly(0)
      } else if (event.key === 'End') {
        event.preventDefault()
        onGoToPly(notation.length)
      } else if (event.key.toLowerCase() === 'f') {
        setOrientation((o) => (o === 'w' ? 'b' : 'w'))
      }
    }
    window.addEventListener('keydown', onKeyDown)
    return () => window.removeEventListener('keydown', onKeyDown)
  }, [clockRunning, notation.length, onGoToPly, visiblePly])

  const hintSan = useMemo(() => {
    if (!hintMove || replayPly !== null) return null
    try {
      const clone = new Chess(position.fen())
      const played = clone.move(hintMove)
      return played?.san ?? null
    } catch {
      return null
    }
  }, [hintMove, position, replayPly])

  const arrows: BoardArrow[] = hintMove && replayPly === null
    ? [{ from: hintMove.from, to: hintMove.to, color: '#58a6ff' }]
    : []
  const highlightedSquares: Square[] = hintMove && replayPly === null ? [hintMove.from] : []

  const kingBadges = useMemo(() => {
    const badges: Partial<Record<Square, SquareBadge>> = {}
    if (!outcome) return badges
    const board = position.board()
    for (let r = 0; r < 8; r += 1) {
      for (let c = 0; c < 8; c += 1) {
        const piece = board[r][c]
        if (!piece || piece.type !== 'k') continue
        const sq = `${'abcdefgh'[c]}${8 - r}` as Square
        if (outcome.winner === null) {
          badges[sq] = { symbol: '½', color: '#9aa6b2', title: 'Draw' }
        } else if (outcome.winner === piece.color) {
          badges[sq] = { symbol: 'W', color: '#3fb97c', title: 'Winner' }
        } else {
          badges[sq] = { symbol: 'L', color: '#f85149', title: 'Defeat' }
        }
      }
    }
    return badges
  }, [outcome, position])

  const activeBot = getBotById(game.botId)

  const topColor: Color = orientation === 'w' ? 'b' : 'w'
  const bottomColor: Color = orientation

  function labelForColor(color: Color) {
    if (game.mode === 'bot') {
      if (color === humanColor) return t(lang, 'you')
      if (activeBot) return `${activeBot.name} (~${activeBot.elo})`
      return `Stockfish${game.botElo ? ` ~${game.botElo}` : ` (d${game.engineDepth ?? 8})`}`
    }
    return color === 'w' ? t(lang, 'player1') : t(lang, 'player2')
  }

  function statusLabel() {
    if (loading) return t(lang, 'loadingGames')
    if (replayPly !== null) return `${t(lang, 'replayLabel')} · ${t(lang, 'plyOf')} ${visiblePly}/${notation.length}`
    if (!isOver && botTurn && (!game.clock || clockRunning) && !botError) return t(lang, 'stockfishThinking')
    if (!outcome) return turn === 'w' ? t(lang, 'whiteToMove') : t(lang, 'blackToMove')
    const res =
      outcome.winner === 'w'
        ? t(lang, 'whiteWins')
        : outcome.winner === 'b'
        ? t(lang, 'blackWins')
        : t(lang, 'draw')
    return `${res} · ${translateReason(lang, outcome.reason)}`
  }

  async function handleCopyPgn() {
    try {
      await navigator.clipboard.writeText(exportGamePgn(game))
      setCopied(true)
      window.setTimeout(() => setCopied(false), 1800)
    } catch {
      // Ignore clipboard failures.
    }
  }

  async function handleHint() {
    const move = await onRequestHint()
    if (move) setHintMove(move)
  }

  function renderPlayerBar(color: Color) {
    const captured = color === 'w' ? material.capturedByWhite : material.capturedByBlack
    const adv = color === 'w' ? material.whiteAdvantage : -material.whiteAdvantage
    const remaining = game.clock ? timeLeft(game.clock, color, turn, now) : null
    const isLow = remaining !== null && remaining < 20_000 && !isOver

    return (
      <div className="player-bar">
        <div className="player-identity">
          <span className="side-dot" data-color={color} aria-hidden="true" />
          <span className="player-name">{labelForColor(color)}</span>
          {captured.length > 0 && (
            <span className="captured-strip" aria-hidden="true">
              {captured.map((piece, idx) => (
                <PieceSvg
                  key={`${piece}-${idx}`}
                  type={piece}
                  color={color === 'w' ? 'b' : 'w'}
                  className="captured-piece"
                />
              ))}
              {adv > 0 && <span className="material-adv">+{adv}</span>}
            </span>
          )}
        </div>
        {remaining !== null && (
          <div
            className="clock-pill"
            data-running={clockRunning && turn === color}
            data-low={isLow}
          >
            {formatClock(remaining)}
          </div>
        )}
      </div>
    )
  }

  return (
    <div className="page-container">
      <div className="page-header">
        <div className="page-title-group">
          <h1 className="page-title">{t(lang, 'playTitle')}</h1>
          <p className="page-subtitle">
            {game.isPractice && (
              <>
                <span className="badge badge-active" style={{ marginInlineEnd: '0.4rem' }}>
                  {lang === 'vi' ? 'Chế độ luyện tập' : 'Practice'}
                </span>
                {game.practiceGoal && (
                  <span>
                    {lang === 'vi'
                      ? `Mục tiêu: ${game.practiceGoal === 'win' ? 'Thắng' : game.practiceGoal === 'draw' ? 'Giữ hòa' : 'Tìm nước tốt nhất'} · `
                      : `Goal: ${game.practiceGoal === 'win' ? 'Win' : game.practiceGoal === 'draw' ? 'Hold draw' : 'Best move'} · `}
                  </span>
                )}
              </>
            )}
            {game.playVariant === 'test' && (
              <span className="badge badge-draw" style={{ marginInlineEnd: '0.4rem' }}>
                {lang === 'vi' ? 'Thi đấu (không gợi ý)' : 'Test mode (no help)'}
              </span>
            )}
            {game.mode === 'bot'
              ? `${t(lang, 'opponentBot')}${game.botElo ? ` ~${game.botElo}` : ''} · ${
                  humanColor === 'w' ? t(lang, 'sideWhite') : t(lang, 'sideBlack')
                }`
              : t(lang, 'opponentLocal')}
            {' · '}
            {game.timeControlLabel ?? (game.clock ? 'Fischer' : t(lang, 'untimed'))}
            {game.isPractice && (
              <span>
                {lang === 'vi' ? ' (không tính W/D/L chính thức)' : ' (excluded from official W/D/L)'}
              </span>
            )}
            {opening && (
              <>
                {' · '}
                <strong className="mono">{opening.eco}</strong> {opening.name}
              </>
            )}
          </p>
        </div>
        <div className="header-actions">
          {game.isPractice && game.moves.length > 0 && onResetPractice && (
            <button
              type="button"
              className="btn btn-secondary btn-sm"
              onClick={onResetPractice}
            >
              <IconRefresh size={14} />
              {lang === 'vi' ? 'Đặt lại thế cờ' : 'Reset position'}
            </button>
          )}
          <div className="tab-bar" role="group" aria-label={t(lang, 'boardSizeLabel')}>
            {(['compact', 'normal', 'large'] as const).map((sz) => (
              <button
                key={sz}
                type="button"
                className="tab-btn"
                aria-selected={settings.boardSize === sz}
                onClick={() => onChangeBoardSize(sz)}
              >
                {sz === 'compact' ? 'S' : sz === 'normal' ? 'M' : 'L'}
              </button>
            ))}
          </div>
          <button
            type="button"
            className="btn btn-secondary btn-sm"
            aria-pressed={focusMode}
            onClick={onToggleFocus}
          >
            {focusMode ? t(lang, 'exitFocus') : t(lang, 'focusMode')}
          </button>
          <button
            type="button"
            className="btn btn-primary btn-sm"
            disabled={loading}
            aria-expanded={setupOpen}
            onClick={() => onToggleSetup(!setupOpen)}
          >
            <IconPlus size={16} />
            {t(lang, 'newGame')}
          </button>
        </div>
      </div>

      {setupOpen && (
        <div
          className="modal-backdrop"
          onClick={() => onToggleSetup(false)}
          onKeyDown={(e) => {
            if (e.key === 'Escape') onToggleSetup(false)
          }}
        >
        <form
          className="panel modal-card"
          role="dialog"
          aria-modal="true"
          aria-label={t(lang, 'newGame')}
          onClick={(e) => e.stopPropagation()}
          onSubmit={(event) => {
            event.preventDefault()
            const chosen = getBotById(selectedBotId) ?? botProfiles[2]
            const isLocal = setupMode === 'local'
            const isEve = setupMode === 'eve'
            const isAdaptive = setupMode === 'adaptive'
            const isHandicap = setupMode === 'handicap'
            const isOpening = setupMode === 'opening'
            const handicap = handicapPresets.find((h) => h.id === handicapId) ?? handicapPresets[1]

            let initialMoves: MoveInput[] | undefined
            if (isOpening && selectedOpeningMoves.length > 0) {
              const temp = new Chess()
              initialMoves = []
              for (const san of selectedOpeningMoves) {
                const mv = temp.move(san)
                if (mv) initialMoves.push({ from: mv.from, to: mv.to, ...(mv.promotion && { promotion: mv.promotion as MoveInput['promotion'] }) })
              }
            }

            onCreateGame({
              mode: isLocal ? 'local' : 'bot',
              ...(!isLocal && { playVariant: setupMode }),
              ...(!isLocal && !isEve && !isAdaptive && { botId: chosen.id }),
              ...(isEve && { eveBotWhiteId: eveWhiteId, eveBotBlackId: eveBlackId }),
              ...(isHandicap && {
                startingFen: handicap.fen,
                handicapLabel: lang === 'vi' ? handicap.labelVi : handicap.labelEn,
              }),
              ...(isOpening && initialMoves && { initialMoves }),
              playerColor: isHandicap ? handicap.playerColor : sideChoice,
              botElo: isAdaptive ? loadAdaptiveElo() : chosen.elo,
              depth: chosen.depth,
              timeControlIndex: tcIdx,
              ...(tcIdx === -2 && { customMinutes: customMin, customIncrement: customInc }),
              ...(!isHandicap && startingFen.trim() && { startingFen: startingFen.trim() }),
            })
          }}
        >
          <div className="panel-body">
            <div className="chip-row" role="group" aria-label={t(lang, 'opponent')}>
              {(
                [
                  ['standard', 'modeStandard'],
                  ['coach', 'modeCoach'],
                  ['test', null],
                  ['opening', 'modeOpening'],
                  ['adaptive', 'modeAdaptive'],
                  ['handicap', 'modeHandicap'],
                  ['eve', 'modeEve'],
                  ['local', 'modeLocal'],
                ] as const
              ).map(([id, key]) => (
                <button
                  key={id}
                  type="button"
                  className="chip"
                  aria-pressed={setupMode === id}
                  onClick={() => setSetupMode(id)}
                >
                  {key ? t(lang, key) : lang === 'vi' ? 'Thi đấu (không hỗ trợ)' : 'Test (no help)'}
                </button>
              ))}
            </div>

            <div className="setup-grid">
              {setupMode !== 'local' && setupMode !== 'eve' && setupMode !== 'handicap' && (
                <label className="field">
                  {t(lang, 'playAs')}
                  <select
                    className="select"
                    value={sideChoice}
                    onChange={(e) => setSideChoice(e.target.value as Color | 'random')}
                  >
                    <option value="w">{t(lang, 'sideWhite')}</option>
                    <option value="b">{t(lang, 'sideBlack')}</option>
                    <option value="random">{t(lang, 'sideRandom')}</option>
                  </select>
                </label>
              )}

              {setupMode === 'eve' && (
                <>
                  <label className="field">
                    {t(lang, 'eveWhiteBot')}
                    <select className="select" value={eveWhiteId} onChange={(e) => setEveWhiteId(e.target.value)}>
                      {botProfiles.map((b) => (
                        <option key={b.id} value={b.id}>{b.name} (~{b.elo})</option>
                      ))}
                    </select>
                  </label>
                  <label className="field">
                    {t(lang, 'eveBlackBot')}
                    <select className="select" value={eveBlackId} onChange={(e) => setEveBlackId(e.target.value)}>
                      {botProfiles.map((b) => (
                        <option key={b.id} value={b.id}>{b.name} (~{b.elo})</option>
                      ))}
                    </select>
                  </label>
                </>
              )}

              {setupMode === 'handicap' && (
                <label className="field">
                  {t(lang, 'handicapPreset')}
                  <select className="select" value={handicapId} onChange={(e) => setHandicapId(e.target.value)}>
                    {handicapPresets.map((h) => (
                      <option key={h.id} value={h.id}>
                        {lang === 'vi' ? h.labelVi : h.labelEn}
                      </option>
                    ))}
                  </select>
                </label>
              )}

              <label className="field">
                {t(lang, 'timeControl')}
                <select
                  className="select"
                  value={tcIdx}
                  onChange={(e) => setTcIdx(Number(e.target.value))}
                >
                  <option value={-1}>{t(lang, 'untimed')}</option>
                  {timeControls.map((tc, idx) => (
                    <option key={tc.label} value={idx}>
                      {tc.label}
                    </option>
                  ))}
                  <option value={-2}>{t(lang, 'customTime')}</option>
                </select>
              </label>

              {tcIdx === -2 && (
                <>
                  <label className="field">
                    {t(lang, 'minutesShort')}
                    <input
                      type="number"
                      min={1}
                      max={180}
                      className="input mono"
                      value={customMin}
                      onChange={(e) => setCustomMin(Number(e.target.value))}
                    />
                  </label>
                  <label className="field">
                    {t(lang, 'incrementShort')}
                    <input
                      type="number"
                      min={0}
                      max={60}
                      className="input mono"
                      value={customInc}
                      onChange={(e) => setCustomInc(Number(e.target.value))}
                    />
                  </label>
                </>
              )}

              <label className="field">
                {t(lang, 'startingFenLabel')}
                <input
                  className="input mono"
                  style={{ fontSize: '0.75rem' }}
                  placeholder="FEN…"
                  value={startingFen}
                  onChange={(e) => setStartingFen(e.target.value)}
                />
              </label>

              <div className="header-actions">
                <button type="submit" className="btn btn-primary">
                  {t(lang, 'createGame')}
                </button>
                <button type="button" className="btn btn-secondary" onClick={() => onToggleSetup(false)}>
                  {t(lang, 'cancel')}
                </button>
              </div>
            </div>

            {setupMode === 'opening' && (
              <div className="field">
                <span>
                  {t(lang, 'openingSparringLabel')}{' '}
                  {selectedOpeningLabel && <strong className="opening-pill">{selectedOpeningLabel}</strong>}
                </span>
                <input
                  type="search"
                  className="input"
                  placeholder={t(lang, 'searchOpening')}
                  value={openingQuery}
                  onChange={(e) => setOpeningQuery(e.target.value)}
                />
                <div className="chip-row" style={{ maxHeight: '110px', overflowY: 'auto' }}>
                  {matchingOpenings.map((op) => (
                    <button
                      key={op.eco + op.name + op.moves.length}
                      type="button"
                      className="chip"
                      aria-pressed={selectedOpeningLabel === `${op.eco} ${op.name}`}
                      onClick={() => {
                        setSelectedOpeningMoves(op.moves)
                        setSelectedOpeningLabel(`${op.eco} ${op.name}`)
                      }}
                    >
                      <strong className="mono">{op.eco}</strong> {op.name}
                    </button>
                  ))}
                </div>
              </div>
            )}

            {setupMode === 'adaptive' && (
              <p className="subtle-text">
                {t(lang, 'modeAdaptive')}: <strong className="mono">~{loadAdaptiveElo()}</strong>
              </p>
            )}

            {setupMode !== 'local' && setupMode !== 'eve' && setupMode !== 'adaptive' && (
              <div className="field">
                <span>{t(lang, 'botProfileLabel')}</span>
                <div className="bot-grid">
                  {botProfiles.map((bot) => (
                    <button
                      key={bot.id}
                      type="button"
                      className="bot-card"
                      aria-pressed={selectedBotId === bot.id}
                      onClick={() => setSelectedBotId(bot.id)}
                    >
                      <div className="bot-card-head">
                        <strong style={{ fontSize: '0.875rem' }}>{bot.name}</strong>
                        <span className="bot-avatar" style={{ background: bot.color }} />
                      </div>
                      <span className="subtle-text mono">~{bot.elo}</span>
                      <span className="subtle-text">{lang === 'vi' ? bot.styleVi : bot.styleEn}</span>
                    </button>
                  ))}
                </div>
              </div>
            )}
          </div>
        </form>
        </div>
      )}

      <div className={game.playVariant === 'coach' ? 'play-layout play-layout--coach' : 'play-layout'}>
        {game.playVariant === 'coach' && (
          <div className="eval-bar" aria-label="Live coach evaluation">
            <div
              className="eval-bar-white"
              style={{
                height: `${
                  coachEval.whiteCp === null
                    ? 50
                    : 50 + 50 * Math.tanh(Math.max(-1000, Math.min(1000, coachEval.whiteCp)) / 400)
                }%`,
              }}
            />
            <span
              className={`eval-bar-score ${
                coachEval.whiteCp === null || coachEval.whiteCp >= 0
                  ? 'eval-bar-score--bottom'
                  : 'eval-bar-score--top'
              }`}
            >
              {coachEval.whiteCp === null
                ? '0.0'
                : `${coachEval.whiteCp > 0 ? '+' : ''}${(coachEval.whiteCp / 100).toFixed(1)}`}
            </span>
          </div>
        )}
        <div className="board-column">
          {renderPlayerBar(topColor)}
          <Board
            key={game.id}
            position={position}
            orientation={orientation}
            arrows={arrows}
            highlightedSquares={highlightedSquares}
            squareBadges={kingBadges}
            autoQueen={settings.autoQueen}
            showCoordinates={settings.showCoordinates}
            language={lang}
            interactive={
              !loading &&
              !isOver &&
              replayPly === null &&
              !botTurn &&
              (!game.clock || clockRunning)
            }
            onMove={onMove}
          />
          {renderPlayerBar(bottomColor)}
        </div>

        <aside className="panel" aria-label="Game controls">
          <div className="game-status-bar" role="status">
            {!loading && !isOver && replayPly === null && (
              <span className="side-dot" data-color={turn} aria-hidden="true" />
            )}
            <span>{statusLabel()}</span>
          </div>

          <div className="toolbar-row">
            <button
              type="button"
              className="btn btn-secondary btn-sm"
              onClick={() => setOrientation((o) => (o === 'w' ? 'b' : 'w'))}
              title={t(lang, 'flipBoard')}
            >
              <IconFlip size={15} />
              {t(lang, 'flipBoard')}
            </button>
            <button
              type="button"
              className="btn btn-secondary btn-sm"
              disabled={loading || game.moves.length === 0 || (botTurn && !isOver) || game.playVariant === 'test'}
              onClick={onUndo}
              title={
                game.playVariant === 'test'
                  ? lang === 'vi'
                    ? 'Chế độ thi đấu tắt Đi lại (hãy đầu hàng hoặc bắt đầu ván mới)'
                    : 'Undo is disabled in Test mode'
                  : game.mode === 'bot'
                    ? lang === 'vi'
                      ? 'Đi lại (rút cả nước bạn và phản hồi của bot)'
                      : 'Undo (reverts both your move and the bot reply)'
                    : t(lang, 'undoMove')
              }
            >
              <IconUndo size={15} />
              {t(lang, 'undoMove')}
            </button>
            <button
              type="button"
              className="btn btn-secondary btn-sm"
              disabled={loading || isOver || replayPly !== null || botTurn || hintBusy || game.playVariant === 'test'}
              onClick={() => void handleHint()}
              title={
                game.playVariant === 'test'
                  ? lang === 'vi'
                    ? 'Chế độ thi đấu không cho phép gợi ý engine'
                    : 'Hints are disabled in Test mode'
                  : t(lang, 'hint')
              }
            >
              <IconHint size={15} />
              {hintBusy ? t(lang, 'hintLoading') : t(lang, 'hint')}
            </button>
            <button
              type="button"
              className="btn btn-ghost btn-icon"
              aria-label={settings.soundEnabled ? t(lang, 'soundOff') : t(lang, 'soundOn')}
              title={settings.soundEnabled ? t(lang, 'soundOff') : t(lang, 'soundOn')}
              onClick={onToggleSound}
            >
              {settings.soundEnabled ? <IconVolume size={16} /> : <IconVolumeOff size={16} />}
            </button>
          </div>

          {game.playVariant === 'coach' && coachEval.blunderLoss !== undefined && !isOver && (
            <div className="panel-body" style={{ borderBottom: '1px solid var(--border)' }}>
              <div className="blunder-banner" role="alert">
                <strong>
                  {t(lang, 'coachBlunderTitle')} (-{coachEval.blunderLoss} cp)
                </strong>
                <div className="header-actions">
                  <button type="button" className="btn btn-danger btn-sm" onClick={onUndo}>
                    <IconUndo size={14} />
                    {t(lang, 'coachUndoFix')}
                  </button>
                </div>
              </div>
            </div>
          )}

          {game.playVariant === 'eve' && !isOver && (
            <div className="toolbar-row">
              <button type="button" className="btn btn-primary btn-sm" onClick={onToggleEvePaused}>
                {evePaused ? t(lang, 'eveResume') : t(lang, 'evePause')}
              </button>
              <select
                className="select"
                style={{ width: 'auto', minHeight: '2rem', fontSize: '0.75rem' }}
                value={eveDelayMs}
                onChange={(e) => onChangeEveDelay(Number(e.target.value))}
                aria-label="EvE speed"
              >
                <option value={500}>0.5s</option>
                <option value={1000}>1.0s</option>
                <option value={2000}>2.0s</option>
              </select>
            </div>
          )}

          {hintMove && replayPly === null && (
            <div className="panel-body" style={{ paddingBlock: '0.5rem', borderBottom: '1px solid var(--border)' }}>
              <span className="subtle-text">
                {t(lang, 'hintResult')}{' '}
                <strong className="mono">
                  {hintSan ? `${hintSan} (${hintMove.from} → ${hintMove.to}${hintMove.promotion ?? ''})` : `${hintMove.from} → ${hintMove.to}${hintMove.promotion ?? ''}`}
                </strong>
              </span>
            </div>
          )}

          {game.clock && !isOver && (
            <div className="action-strip">
              <button type="button" className="btn btn-primary btn-sm" onClick={onToggleClock}>
                {clockRunning ? t(lang, 'pauseClock') : t(lang, 'startClock')}
              </button>
            </div>
          )}

          {!isOver && botError && (
            <div className="panel-body">
              <p className="status-alert" role="alert">
                {localizeEngineError(botError, lang)}
              </p>
              <button
                type="button"
                className="btn btn-secondary btn-sm"
                onClick={() => {
                  if (game.clock && !clockRunning) onToggleClock()
                  else onRetryBot()
                }}
              >
                {t(lang, 'retryBot')}
              </button>
            </div>
          )}

          {isOver && (
            <div className="panel-body" style={{ borderBottom: '1px solid var(--border)', background: 'var(--bg-surface-2)' }}>
              <strong style={{ fontSize: '0.9rem' }}>{t(lang, 'gameOverTitle')}</strong>
              <p className="muted-text">{statusLabel()}</p>
              <div className="header-actions">
                {notation.length > 0 && (
                  <button type="button" className="btn btn-primary btn-sm" onClick={onOpenReview}>
                    <IconReview size={15} />
                    {t(lang, 'analyzeThisGame')}
                  </button>
                )}
                <button type="button" className="btn btn-secondary btn-sm" onClick={onRematch}>
                  <IconRefresh size={15} />
                  {t(lang, 'rematch')}
                </button>
              </div>
            </div>
          )}

          <div className="move-scroll">
            {notation.length === 0 ? (
              <p className="muted-text" style={{ padding: '0.75rem 0.5rem' }}>
                {isOver
                  ? t(lang, 'emptyMovesOver')
                  : game.clock && !clockRunning
                  ? t(lang, 'emptyMovesClock')
                  : t(lang, 'emptyMoves')}
              </p>
            ) : (
              <table className="moves-table" aria-label={t(lang, 'movesHeading')}>
                <tbody>
                  {buildMoveTableRows(notation.length, getGameStartMeta(game)).map((row) => (
                    <tr key={row.moveNumber}>
                      <th scope="row">{row.moveNumber}.</th>
                      {[row.whitePly, row.blackPly].map((index, col) => (
                        <td key={col}>
                          {index !== null && notation[index] && (
                            <button
                              type="button"
                              className="move-btn"
                              disabled={clockRunning}
                              aria-current={visiblePly === index + 1 ? 'step' : undefined}
                              onClick={() => onGoToPly(index + 1)}
                            >
                              <span>{notation[index]}</span>
                            </button>
                          )}
                        </td>
                      ))}
                    </tr>
                  ))}
                </tbody>
              </table>
            )}
          </div>

          <div className="replay-bar" role="group" aria-label="Replay controls">
            <button
              type="button"
              className="btn btn-secondary btn-sm"
              disabled={visiblePly === 0 || clockRunning}
              onClick={() => onGoToPly(0)}
              aria-label={t(lang, 'firstMove')}
            >
              <IconFirst size={15} />
            </button>
            <button
              type="button"
              className="btn btn-secondary btn-sm"
              disabled={visiblePly === 0 || clockRunning}
              onClick={() => onGoToPly(visiblePly - 1)}
              aria-label={t(lang, 'prevMove')}
            >
              <IconChevronLeft size={15} />
            </button>
            <button
              type="button"
              className="btn btn-secondary btn-sm"
              disabled={visiblePly === notation.length || clockRunning}
              onClick={() => onGoToPly(visiblePly + 1)}
              aria-label={t(lang, 'nextMove')}
            >
              <IconChevronRight size={15} />
            </button>
            <button
              type="button"
              className="btn btn-secondary btn-sm"
              disabled={visiblePly === notation.length || clockRunning}
              onClick={() => onGoToPly(notation.length)}
              aria-label={t(lang, 'lastMove')}
            >
              <IconLast size={15} />
            </button>
          </div>

          <div className="action-strip">
            {notation.length > 0 && (
              <>
                <button type="button" className="btn btn-secondary btn-sm" onClick={onOpenReview}>
                  <IconReview size={14} />
                  {t(lang, 'reviewAction')}
                </button>
                <button type="button" className="btn btn-secondary btn-sm" onClick={() => void handleCopyPgn()}>
                  {copied ? <IconCheck size={14} /> : <IconCopy size={14} />}
                  {copied ? t(lang, 'copied') : t(lang, 'copyPgn')}
                </button>
              </>
            )}
            {replayPly === null && !isOver && (
              <div className="header-actions" style={{ marginInlineStart: 'auto' }}>
                {game.mode !== 'bot' && (
                  <button
                    type="button"
                    className="btn btn-secondary btn-sm"
                    disabled={loading}
                    onClick={onAgreeDraw}
                  >
                    {t(lang, 'agreeDraw')}
                  </button>
                )}
                {game.playVariant !== 'eve' && (
                  <button
                    type="button"
                    className="btn btn-danger btn-sm"
                    disabled={loading}
                    onClick={onResign}
                  >
                    <IconFlag size={14} />
                    {t(lang, 'resign')}
                  </button>
                )}
              </div>
            )}
          </div>

          {(loadError || saveState === 'error' || saveState === 'saving' || saveState === 'saved') && (
            <div style={{ padding: '0.5rem 0.75rem', borderTop: '1px solid var(--border)' }}>
              {loadError && (
                <p className="status-alert" role="alert">
                  {t(lang, 'loadError')}
                </p>
              )}
              {saveState === 'error' && (
                <div className="header-actions">
                  <p className="status-alert" role="alert">
                    {t(lang, 'saveError')}
                  </p>
                  <button type="button" className="btn btn-secondary btn-sm" onClick={onRetrySave}>
                    {t(lang, 'retrySave')}
                  </button>
                </div>
              )}
              {saveState === 'saving' && <span className="subtle-text">{t(lang, 'savingLocally')}</span>}
              {saveState === 'saved' && (
                <span className="subtle-text">
                  {t(lang, 'savedOnDevice')}{' '}
                  <span style={{ fontSize: '0.72rem' }}>
                    {lang === 'vi'
                      ? '(ván đấu lưu ở IndexedDB · đồng bộ đám mây trong Cài đặt)'
                      : '(games stored in IndexedDB · cloud sync in Settings)'}
                  </span>
                </span>
              )}
            </div>
          )}
        </aside>
      </div>
    </div>
  )
}
