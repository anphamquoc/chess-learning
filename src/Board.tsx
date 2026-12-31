import { memo, useEffect, useMemo, useRef, useState } from 'react'
import type { CSSProperties, KeyboardEvent, MouseEvent, PointerEvent } from 'react'
import type { Chess, PieceSymbol, Square } from 'chess.js'
import { PieceSvg } from './ChessPieces'
import type { Color, MoveInput } from './chess'
import type { Language } from './settings'

const namesEn: Record<PieceSymbol, string> = {
  p: 'pawn',
  n: 'knight',
  b: 'bishop',
  r: 'rook',
  q: 'queen',
  k: 'king',
}
const namesVi: Record<PieceSymbol, string> = {
  p: 'tốt',
  n: 'mã',
  b: 'tượng',
  r: 'xe',
  q: 'hậu',
  k: 'vua',
}
const promotions = ['q', 'r', 'b', 'n'] as const
const files = 'abcdefgh'

function pieceName(type: PieceSymbol, color: Color, language: Language = 'en') {
  if (language === 'vi') {
    return `${namesVi[type]} ${color === 'w' ? 'trắng' : 'đen'}`
  }
  return `${color === 'w' ? 'white' : 'black'} ${namesEn[type]}`
}

export interface BoardArrow {
  from: Square
  to: Square
  color?: string
}

export interface SquareBadge {
  symbol: string
  color: string
  title?: string
}

interface BoardProps {
  position: Chess
  interactive: boolean
  onMove: (move: MoveInput) => void
  orientation?: Color
  arrows?: BoardArrow[]
  highlightedSquares?: Square[]
  squareBadges?: Partial<Record<Square, SquareBadge>>
  autoQueen?: boolean
  showCoordinates?: boolean
  language?: Language
}

interface Selection {
  fen: string
  square: Square
  target?: Square
}

interface DragState {
  square: Square
  piece: { type: PieceSymbol; color: Color }
  startX: number
  startY: number
  x: number
  y: number
  moved: boolean
}

function squareToCoords(square: Square, orientation: Color) {
  const fileIndex = files.indexOf(square[0])
  const rankNumber = Number(square[1])
  const col = orientation === 'w' ? fileIndex : 7 - fileIndex
  const row = orientation === 'w' ? 8 - rankNumber : rankNumber - 1
  return { col, row }
}

export const Board = memo(function Board({
  position,
  interactive,
  onMove,
  orientation = 'w',
  arrows = [],
  highlightedSquares = [],
  squareBadges = {},
  autoQueen = false,
  showCoordinates = true,
  language = 'en',
}: BoardProps) {
  const [selection, setSelection] = useState<Selection | null>(null)
  const [focusedSquare, setFocusedSquare] = useState<Square>('e2')
  const [customHighlights, setCustomHighlights] = useState<Set<Square>>(() => new Set())
  const [userArrows, setUserArrows] = useState<BoardArrow[]>([])
  const [drag, setDrag] = useState<DragState | null>(null)
  const rightStartRef = useRef<Square | null>(null)
  const boardRef = useRef<HTMLDivElement>(null)
  const squareButtons = useRef(new Map<Square, HTMLButtonElement>())
  const promotionDialog = useRef<HTMLDialogElement>(null)
  const suppressClickRef = useRef(false)

  const fen = position.fen()
  const activeSelection = interactive && selection?.fen === fen ? selection : null
  const selected = activeSelection?.square
  const promotionTarget = activeSelection?.target
  const legalMoves = selected ? position.moves({ square: selected, verbose: true }) : []
  const legalSquares = new Set(legalMoves.map((move) => move.to))
  const lastMove = position.history({ verbose: true }).at(-1)
  const inCheck = position.isCheck()
  const hintSquareSet = useMemo(() => new Set(highlightedSquares), [highlightedSquares])

  useEffect(() => {
    setCustomHighlights(new Set())
    setUserArrows([])
  }, [fen])

  useEffect(() => {
    const dialog = promotionDialog.current
    if (promotionTarget && dialog && !dialog.open) dialog.showModal()
    if (!promotionTarget && dialog?.open) dialog.close()
  }, [promotionTarget])

  const slideOffset = useMemo(() => {
    if (!lastMove) return null
    const from = squareToCoords(lastMove.from, orientation)
    const to = squareToCoords(lastMove.to, orientation)
    return {
      square: lastMove.to,
      dx: `${(from.col - to.col) * 100}%`,
      dy: `${(from.row - to.row) * 100}%`,
    }
  }, [lastMove, orientation])

  const boardGrid = useMemo(() => {
    const raw = position.board()
    return Array.from({ length: 8 }, (_, displayRow) => {
      const sourceRow = orientation === 'w' ? displayRow : 7 - displayRow
      const cols = Array.from({ length: 8 }, (_, displayCol) => {
        const sourceCol = orientation === 'w' ? displayCol : 7 - displayCol
        const square = `${files[sourceCol]}${8 - sourceRow}` as Square
        return { square, piece: raw[sourceRow][sourceCol], sourceRow, sourceCol, displayRow, displayCol }
      })
      return { key: 8 - sourceRow, cols }
    })
  }, [orientation, position])

  function attemptMove(from: Square, to: Square) {
    const moves = position.moves({ square: from, verbose: true })
    if (!moves.some((move) => move.to === to)) return false
    const isPromotion = moves.some((move) => move.to === to && move.promotion)
    if (isPromotion) {
      if (autoQueen) {
        onMove({ from, to, promotion: 'q' })
        setSelection(null)
      } else {
        setSelection({ fen, square: from, target: to })
      }
      return true
    }
    onMove({ from, to })
    setSelection(null)
    return true
  }

  function handleSquareClick(square: Square) {
    if (suppressClickRef.current) {
      suppressClickRef.current = false
      return
    }
    if (!interactive || promotionTarget) return
    if (customHighlights.size > 0) setCustomHighlights(new Set())
    if (userArrows.length > 0) setUserArrows([])

    if (selected === square) {
      setSelection(null)
      return
    }
    if (selected && legalSquares.has(square)) {
      attemptMove(selected, square)
      return
    }
    setSelection(position.get(square)?.color === position.turn() ? { fen, square } : null)
  }

  function handleContextMenu(event: MouseEvent) {
    event.preventDefault()
  }

  function squareFromPoint(clientX: number, clientY: number): Square | null {
    const board = boardRef.current
    if (!board) return null
    const rect = board.getBoundingClientRect()
    if (clientX < rect.left || clientX > rect.right || clientY < rect.top || clientY > rect.bottom) return null
    const col = Math.floor(((clientX - rect.left) / rect.width) * 8)
    const row = Math.floor(((clientY - rect.top) / rect.height) * 8)
    if (col < 0 || col > 7 || row < 0 || row > 7) return null
    const sourceCol = orientation === 'w' ? col : 7 - col
    const sourceRow = orientation === 'w' ? row : 7 - row
    return `${files[sourceCol]}${8 - sourceRow}` as Square
  }

  function handlePointerDown(event: PointerEvent<HTMLButtonElement>, square: Square) {
    if (event.button === 2) {
      rightStartRef.current = square
      return
    }
    if (event.button !== 0 || !interactive || promotionTarget) return
    const piece = position.get(square)
    if (!piece || piece.color !== position.turn()) return
    setDrag({
      square,
      piece: { type: piece.type, color: piece.color },
      startX: event.clientX,
      startY: event.clientY,
      x: event.clientX,
      y: event.clientY,
      moved: false,
    })
  }

  function handlePointerUp(event: PointerEvent<HTMLButtonElement>) {
    if (event.button !== 2 || !rightStartRef.current) return
    const from = rightStartRef.current
    rightStartRef.current = null
    const to = squareFromPoint(event.clientX, event.clientY)
    if (!to) return
    if (from === to) {
      setCustomHighlights((prev) => {
        const next = new Set(prev)
        if (next.has(from)) next.delete(from)
        else next.add(from)
        return next
      })
    } else {
      setUserArrows((prev) => {
        const idx = prev.findIndex((a) => a.from === from && a.to === to)
        if (idx >= 0) return prev.filter((_, i) => i !== idx)
        return [...prev, { from, to, color: '#f0883e' }]
      })
    }
  }

  useEffect(() => {
    if (!drag) return
    function onPointerMove(event: globalThis.PointerEvent) {
      setDrag((current) => {
        if (!current) return null
        const dist = Math.hypot(event.clientX - current.startX, event.clientY - current.startY)
        const moved = current.moved || dist > 6
        if (moved && !current.moved) setSelection({ fen, square: current.square })
        return { ...current, x: event.clientX, y: event.clientY, moved }
      })
    }
    function onPointerUpGlobal(event: globalThis.PointerEvent) {
      setDrag((current) => {
        if (!current) return null
        if (current.moved) {
          suppressClickRef.current = true
          const target = squareFromPoint(event.clientX, event.clientY)
          if (target && target !== current.square) attemptMove(current.square, target)
          window.setTimeout(() => {
            suppressClickRef.current = false
          }, 0)
        }
        return null
      })
    }
    window.addEventListener('pointermove', onPointerMove)
    window.addEventListener('pointerup', onPointerUpGlobal)
    window.addEventListener('pointercancel', onPointerUpGlobal)
    return () => {
      window.removeEventListener('pointermove', onPointerMove)
      window.removeEventListener('pointerup', onPointerUpGlobal)
      window.removeEventListener('pointercancel', onPointerUpGlobal)
    }
  })

  function handleKeys(event: KeyboardEvent<HTMLButtonElement>, displayCol: number, displayRow: number) {
    const offsets: Record<string, [number, number]> = {
      ArrowLeft: [-1, 0],
      ArrowRight: [1, 0],
      ArrowUp: [0, -1],
      ArrowDown: [0, 1],
    }
    if (event.key === 'Escape') {
      setSelection(null)
      return
    }
    if (event.key === 'Home' || event.key === 'End') {
      event.preventDefault()
      event.stopPropagation()
      const targetDisplayCol = event.key === 'Home' ? 0 : 7
      const sourceCol = orientation === 'w' ? targetDisplayCol : 7 - targetDisplayCol
      const sourceRow = orientation === 'w' ? displayRow : 7 - displayRow
      const square = `${files[sourceCol]}${8 - sourceRow}` as Square
      squareButtons.current.get(square)?.focus()
      return
    }
    const offset = offsets[event.key]
    if (!offset) return
    event.preventDefault()
    event.stopPropagation()
    const nextDisplayCol = Math.max(0, Math.min(7, displayCol + offset[0]))
    const nextDisplayRow = Math.max(0, Math.min(7, displayRow + offset[1]))
    const sourceCol = orientation === 'w' ? nextDisplayCol : 7 - nextDisplayCol
    const sourceRow = orientation === 'w' ? nextDisplayRow : 7 - nextDisplayRow
    const square = `${files[sourceCol]}${8 - sourceRow}` as Square
    squareButtons.current.get(square)?.focus()
  }

  function choosePromotion(piece: (typeof promotions)[number]) {
    if (selected && promotionTarget) onMove({ from: selected, to: promotionTarget, promotion: piece })
    setSelection(null)
  }

  const allArrows = [...arrows, ...userArrows]
  const liveAnnouncement = (() => {
    const selectedPiece = selected ? position.get(selected) : null
    if (position.isCheckmate()) {
      return language === 'vi' ? 'Chiếu hết.' : 'Checkmate.'
    }
    if (position.isStalemate()) {
      return language === 'vi' ? 'Hết nước đi, hòa cờ.' : 'Stalemate, draw.'
    }
    if (position.isDraw()) {
      return language === 'vi' ? 'Hòa cờ.' : 'Draw.'
    }
    if (selected && selectedPiece) {
      return language === 'vi'
        ? `Đang chọn ${pieceName(selectedPiece.type, selectedPiece.color, 'vi')} tại ${selected}.`
        : `Selected ${pieceName(selectedPiece.type, selectedPiece.color, 'en')} on ${selected}.`
    }
    if (inCheck) {
      return language === 'vi'
        ? `Chiếu! ${position.turn() === 'w' ? 'Vua trắng' : 'Vua đen'} đang bị chiếu.`
        : `Check! ${position.turn() === 'w' ? 'White king' : 'Black king'} is in check.`
    }
    return ''
  })()

  return (
    <div className="board-frame">
      <div className="sr-only" aria-live="polite" aria-atomic="true">
        {liveAnnouncement}
      </div>
      <div
        className="chess-board"
        ref={boardRef}
        role="grid"
        aria-label={language === 'vi' ? 'Bàn cờ vua' : 'Chessboard'}
        onContextMenu={handleContextMenu}
      >
        {boardGrid.map((rank) => (
          <div className="board-rank" role="row" key={rank.key}>
            {rank.cols.map(({ square, piece, sourceRow, sourceCol, displayRow, displayCol }) => {
              const isDark = (sourceRow + sourceCol) % 2 === 1
              const isSelected = selected === square
              const isLegal = legalSquares.has(square)
              const isLast = lastMove?.from === square || lastMove?.to === square
              const isChecked = inCheck && piece?.type === 'k' && piece.color === position.turn()
              const isHinted = hintSquareSet.has(square)
              const isCustomHighlighted = customHighlights.has(square)
              const isDraggingThis = drag?.moved && drag.square === square
              const badge = squareBadges[square]
              const isSliding = slideOffset?.square === square
              const pieceWrapStyle: CSSProperties | undefined = isSliding
                ? ({ '--slide-x': slideOffset.dx, '--slide-y': slideOffset.dy } as CSSProperties)
                : undefined

              const classes = [
                'board-square',
                isDark ? 'board-square--dark' : 'board-square--light',
                isSelected && 'board-square--selected',
                isLast && 'board-square--last',
                isChecked && 'board-square--checked',
                isHinted && 'board-square--hint',
                isCustomHighlighted && 'board-square--marked',
              ]
                .filter(Boolean)
                .join(' ')

              return (
                <div key={square} role="gridcell" aria-selected={isSelected}>
                  <button
                    type="button"
                    className={classes}
                    aria-label={
                      language === 'vi'
                        ? `Ô ${square}, ${piece ? pieceName(piece.type, piece.color, 'vi') : 'trống'}${isLegal ? ', nước đi hợp lệ' : ''}${isChecked ? ', đang bị chiếu' : ''}`
                        : `${square}, ${piece ? pieceName(piece.type, piece.color, 'en') : 'empty'}${isLegal ? ', legal destination' : ''}${isChecked ? ', in check' : ''}`
                    }
                    tabIndex={focusedSquare === square ? 0 : -1}
                    ref={(node) => {
                      if (node) squareButtons.current.set(square, node)
                      else squareButtons.current.delete(square)
                    }}
                    onFocus={() => setFocusedSquare(square)}
                    onKeyDown={(event) => handleKeys(event, displayCol, displayRow)}
                    onPointerDown={(event) => handlePointerDown(event, square)}
                    onPointerUp={handlePointerUp}
                    onContextMenu={handleContextMenu}
                    onClick={() => handleSquareClick(square)}
                  >
                    {showCoordinates && displayCol === 0 && (
                      <span className="board-coordinate board-coordinate--rank" aria-hidden="true">
                        {square[1]}
                      </span>
                    )}
                    {showCoordinates && displayRow === 7 && (
                      <span className="board-coordinate board-coordinate--file" aria-hidden="true">
                        {square[0]}
                      </span>
                    )}
                    {piece && (
                      <span
                        key={isSliding ? `${fen}-${square}` : undefined}
                        className={`piece-slot${isSliding ? ' piece-slot--slide' : ''}${isDraggingThis ? ' chess-piece--ghost' : ''}`}
                        style={pieceWrapStyle}
                      >
                        <PieceSvg type={piece.type} color={piece.color} className="chess-piece" />
                      </span>
                    )}
                    {badge && (
                      <span
                        className="square-badge"
                        style={{ backgroundColor: badge.color }}
                        title={badge.title}
                        aria-hidden="true"
                      >
                        {badge.symbol}
                      </span>
                    )}
                    {isLegal && (
                      <span
                        className={`board-target${piece ? ' board-target--capture' : ''}`}
                        aria-hidden="true"
                      />
                    )}
                  </button>
                </div>
              )
            })}
          </div>
        ))}

        {allArrows.length > 0 && (
          <svg className="board-arrows" viewBox="0 0 800 800" aria-hidden="true">
            <defs>
              {allArrows.map((arrow, index) => (
                <marker
                  key={`head-${index}`}
                  id={`board-arrow-head-${index}`}
                  markerWidth="4"
                  markerHeight="4"
                  refX="2.5"
                  refY="2"
                  orient="auto"
                >
                  <path d="M0,0 L4,2 L0,4 Z" fill={arrow.color ?? '#3fb97c'} />
                </marker>
              ))}
            </defs>
            {allArrows.map((arrow, index) => {
              const start = squareToCoords(arrow.from, orientation)
              const end = squareToCoords(arrow.to, orientation)
              const x1 = start.col * 100 + 50
              const y1 = start.row * 100 + 50
              const x2 = end.col * 100 + 50
              const y2 = end.row * 100 + 50
              const dx = x2 - x1
              const dy = y2 - y1
              const len = Math.hypot(dx, dy) || 1
              return (
                <line
                  key={`${arrow.from}-${arrow.to}-${index}`}
                  x1={x1 + (dx / len) * 14}
                  y1={y1 + (dy / len) * 14}
                  x2={x2 - (dx / len) * 24}
                  y2={y2 - (dy / len) * 24}
                  stroke={arrow.color ?? '#3fb97c'}
                  strokeWidth="16"
                  strokeOpacity="0.82"
                  strokeLinecap="round"
                  markerEnd={`url(#board-arrow-head-${index})`}
                />
              )
            })}
          </svg>
        )}
      </div>

      {drag?.moved && (
        <div className="drag-piece" style={{ left: `${drag.x}px`, top: `${drag.y}px` }} aria-hidden="true">
          <PieceSvg type={drag.piece.type} color={drag.piece.color} />
        </div>
      )}

      <dialog
        ref={promotionDialog}
        className="promotion-dialog"
        aria-label={language === 'vi' ? 'Phong cấp tốt' : 'Promote pawn'}
        onCancel={() => setSelection(null)}
      >
        <h2>{language === 'vi' ? 'Phong cấp tốt' : 'Promote pawn'}</h2>
        <div className="promotion-choices">
          {promotions.map((piece) => (
            <button key={piece} type="button" onClick={() => choosePromotion(piece)}>
              <PieceSvg type={piece} color={position.turn()} className="promotion-piece" />
              <span>{language === 'vi' ? namesVi[piece] : namesEn[piece]}</span>
            </button>
          ))}
        </div>
        <button type="button" className="btn btn-secondary" onClick={() => setSelection(null)}>
          {language === 'vi' ? 'Hủy' : 'Cancel'}
        </button>
      </dialog>
    </div>
  )
})
