import { Chess, type PieceSymbol, type Square } from 'chess.js'
import { useMemo, useState } from 'react'
import { PieceSvg } from './ChessPieces'
import type { Color } from './chess'
import { computeValidCastlingMask, formatCastlingMask, validateFenWithReason } from './fenValidation'
import { t } from './i18n'
import { IconCheck, IconCopy, IconFlip, IconPlay, IconRefresh, IconReview, IconTrash, IconX } from './Icons'
import type { AppSettings } from './settings'
import { appStorage } from './remoteStorage'

type Tool = { kind: 'piece'; color: Color; type: PieceSymbol } | { kind: 'erase' }
type SavedPosition = { id: string; name: string; fen: string; updatedAt: number }

const POS_KEY = 'gambit-positions:v1:'
const START_FEN = 'rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1'
const pieceNamesEn: Record<PieceSymbol, string> = {
  p: 'pawn',
  n: 'knight',
  b: 'bishop',
  r: 'rook',
  q: 'queen',
  k: 'king',
}
const pieceNamesVi: Record<PieceSymbol, string> = {
  p: 'tốt',
  n: 'mã',
  b: 'tượng',
  r: 'xe',
  q: 'hậu',
  k: 'vua',
}

function editorPieceName(color: Color, type: PieceSymbol, lang: 'vi' | 'en'): string {
  return lang === 'vi'
    ? `${pieceNamesVi[type]} ${color === 'w' ? 'trắng' : 'đen'}`
    : `${color === 'w' ? 'white' : 'black'} ${pieceNamesEn[type]}`
}

const files = 'abcdefgh'
const palettePieces: Array<{ color: Color; type: PieceSymbol }> = [
  { color: 'w', type: 'k' },
  { color: 'w', type: 'q' },
  { color: 'w', type: 'r' },
  { color: 'w', type: 'b' },
  { color: 'w', type: 'n' },
  { color: 'w', type: 'p' },
  { color: 'b', type: 'k' },
  { color: 'b', type: 'q' },
  { color: 'b', type: 'r' },
  { color: 'b', type: 'b' },
  { color: 'b', type: 'n' },
  { color: 'b', type: 'p' },
]

function loadPositions(): SavedPosition[] {
  const list: SavedPosition[] = []
  try {
    for (let i = 0; i < appStorage.length; i += 1) {
      const k = appStorage.key(i)
      if (!k?.startsWith(POS_KEY)) continue
      const raw = appStorage.getItem(k)
      if (!raw) continue
      const parsed = JSON.parse(raw) as SavedPosition
      if (parsed && typeof parsed.id === 'string' && typeof parsed.fen === 'string') list.push(parsed)
    }
  } catch {
    return []
  }
  return list.sort((a, b) => b.updatedAt - a.updatedAt)
}

function boardToPlacement(grid: Array<Array<{ color: Color; type: PieceSymbol } | null>>): string {
  return grid
    .map((row) => {
      let empty = 0
      let line = ''
      for (const cell of row) {
        if (!cell) empty += 1
        else {
          if (empty > 0) {
            line += String(empty)
            empty = 0
          }
          line += cell.color === 'w' ? cell.type.toUpperCase() : cell.type
        }
      }
      if (empty > 0) line += String(empty)
      return line
    })
    .join('/')
}

function parsePlacement(placement: string): Array<Array<{ color: Color; type: PieceSymbol } | null>> {
  const rows = placement.split('/')
  if (rows.length !== 8) return Array.from({ length: 8 }, () => Array(8).fill(null))
  return rows.map((row) => {
    const out: Array<{ color: Color; type: PieceSymbol } | null> = []
    for (const ch of row) {
      if (/[1-8]/.test(ch)) {
        for (let i = 0; i < Number(ch); i += 1) out.push(null)
      } else if (/[pnbrqkPNBRQK]/.test(ch)) {
        const isUpper = ch === ch.toUpperCase()
        out.push({ color: isUpper ? 'w' : 'b', type: ch.toLowerCase() as PieceSymbol })
      }
    }
    while (out.length < 8) out.push(null)
    return out.slice(0, 8)
  })
}

export function PositionEditor({
  settings,
  onPlayFromFen,
  onAnalyzeFen,
}: {
  settings: AppSettings
  onPlayFromFen: (fen: string) => void
  onAnalyzeFen: (fen: string) => void
}) {
  const lang = settings.language
  const [grid, setGrid] = useState(() => parsePlacement(START_FEN.split(' ')[0]))
  const [turn, setTurn] = useState<Color>('w')
  const [castling, setCastling] = useState({ K: true, Q: true, k: true, q: true })
  const [tool, setTool] = useState<Tool>({ kind: 'piece', color: 'w', type: 'q' })
  const [orientation, setOrientation] = useState<Color>('w')
  const [fenDraft, setFenDraft] = useState(START_FEN)
  const [name, setName] = useState('')
  const [saved, setSaved] = useState<SavedPosition[]>(loadPositions)
  const [copied, setCopied] = useState(false)
  const [status, setStatus] = useState('')

  const placement = useMemo(() => boardToPlacement(grid), [grid])
  const validCastlingMask = useMemo(() => computeValidCastlingMask(placement), [placement])
  const castlingStr = formatCastlingMask({
    K: castling.K && validCastlingMask.K,
    Q: castling.Q && validCastlingMask.Q,
    k: castling.k && validCastlingMask.k,
    q: castling.q && validCastlingMask.q,
  })
  const fen = `${placement} ${turn} ${castlingStr} - 0 1`

  const isValid = useMemo(() => {
    try {
      new Chess(fen)
      return true
    } catch {
      return false
    }
  }, [fen])

  function applyFen(raw: string) {
    const checked = validateFenWithReason(raw, lang)
    if (!checked.ok || !checked.fen) {
      setStatus(checked.error ?? t(lang, 'invalidFen'))
      return
    }
    const parts = checked.fen.split(' ')
    setGrid(parsePlacement(parts[0]))
    setTurn(parts[1] === 'b' ? 'b' : 'w')
    setCastling({
      K: parts[2].includes('K'),
      Q: parts[2].includes('Q'),
      k: parts[2].includes('k'),
      q: parts[2].includes('q'),
    })
    setFenDraft(checked.fen)
    setStatus('')
  }

  function clickSquare(row: number, col: number) {
    const next = grid.map((r) => [...r])
    if (tool.kind === 'erase') next[row][col] = null
    else next[row][col] = { color: tool.color, type: tool.type }
    const mask = computeValidCastlingMask(boardToPlacement(next))
    setGrid(next)
    setCastling((prev) => ({
      K: prev.K && mask.K,
      Q: prev.Q && mask.Q,
      k: prev.k && mask.k,
      q: prev.q && mask.q,
    }))
    setStatus('')
  }

  function saveCurrent() {
    if (!isValid || !name.trim()) return
    const id = Math.random().toString(36).slice(2, 10)
    const entry: SavedPosition = { id, name: name.trim(), fen, updatedAt: Date.now() }
    try {
      appStorage.setItem(POS_KEY + id, JSON.stringify(entry))
      setSaved(loadPositions())
      setName('')
    } catch {
      setStatus(t(lang, 'saveError'))
    }
  }

  function removeSaved(id: string) {
    try {
      appStorage.removeItem(POS_KEY + id)
      setSaved(loadPositions())
    } catch {
      // Ignore.
    }
  }

  async function copyFen() {
    try {
      await navigator.clipboard.writeText(fen)
      setCopied(true)
      window.setTimeout(() => setCopied(false), 1500)
    } catch {
      // Ignore.
    }
  }

  return (
    <div className="page-container">
      <div className="page-header">
        <div className="page-title-group">
          <h1 className="page-title">{t(lang, 'editorTitle')}</h1>
          <p className="page-subtitle">{t(lang, 'editorSubtitle')}</p>
        </div>
      </div>

      <div className="play-layout">
        <div className="board-column">
          <div className="board-frame">
            <div className="chess-board" role="grid" aria-label="Position editor board">
              {Array.from({ length: 8 }, (_, displayRow) => {
                const r = orientation === 'w' ? displayRow : 7 - displayRow
                return (
                  <div className="board-rank" role="row" key={r}>
                    {Array.from({ length: 8 }, (_, displayCol) => {
                      const c = orientation === 'w' ? displayCol : 7 - displayCol
                      const piece = grid[r][c]
                      const isDark = (r + c) % 2 === 1
                      const sq = `${files[c]}${8 - r}` as Square
                      return (
                        <div key={sq} role="gridcell">
                          <button
                            type="button"
                            className={`board-square ${isDark ? 'board-square--dark' : 'board-square--light'}`}
                            aria-label={
                              lang === 'vi'
                                ? `Ô ${sq}, ${piece ? editorPieceName(piece.color, piece.type, 'vi') : 'trống'}`
                                : `${sq}, ${piece ? editorPieceName(piece.color, piece.type, 'en') : 'empty'}`
                            }
                            onClick={() => clickSquare(r, c)}
                          >
                            {settings.showCoordinates && displayCol === 0 && (
                              <span className="board-coordinate board-coordinate--rank" aria-hidden="true">
                                {sq[1]}
                              </span>
                            )}
                            {settings.showCoordinates && displayRow === 7 && (
                              <span className="board-coordinate board-coordinate--file" aria-hidden="true">
                                {sq[0]}
                              </span>
                            )}
                            {piece && <PieceSvg type={piece.type} color={piece.color} className="chess-piece" />}
                          </button>
                        </div>
                      )
                    })}
                  </div>
                )
              })}
            </div>
          </div>

          <div className="piece-palette" role="group" aria-label="Piece palette">
            {palettePieces.map((p) => {
              const active = tool.kind === 'piece' && tool.color === p.color && tool.type === p.type
              return (
                <button
                  key={`${p.color}${p.type}`}
                  type="button"
                  className="palette-btn"
                  aria-pressed={active}
                  aria-label={
                    lang === 'vi'
                      ? `Chọn ${editorPieceName(p.color, p.type, 'vi')}`
                      : `Select ${editorPieceName(p.color, p.type, 'en')}`
                  }
                  onClick={() => setTool({ kind: 'piece', color: p.color, type: p.type })}
                >
                  <PieceSvg type={p.type} color={p.color} />
                </button>
              )
            })}
            <button
              type="button"
              className="palette-btn"
              aria-pressed={tool.kind === 'erase'}
              aria-label={lang === 'vi' ? 'Xóa quân' : 'Eraser'}
              onClick={() => setTool({ kind: 'erase' })}
            >
              <IconX size={18} />
            </button>
          </div>
        </div>

        <div style={{ display: 'flex', flexDirection: 'column', gap: '1rem' }}>
          <section className="panel">
            <div className="toolbar-row">
              <button type="button" className="btn btn-secondary btn-sm" onClick={() => applyFen(START_FEN)}>
                <IconRefresh size={14} />
                {t(lang, 'resetPosition')}
              </button>
              <button
                type="button"
                className="btn btn-secondary btn-sm"
                onClick={() => {
                  setGrid(Array.from({ length: 8 }, () => Array(8).fill(null)))
                  setCastling({ K: false, Q: false, k: false, q: false })
                  setStatus('')
                }}
              >
                <IconTrash size={14} />
                {t(lang, 'clearBoard')}
              </button>
              <button
                type="button"
                className="btn btn-secondary btn-sm"
                aria-label={t(lang, 'flipBoard')}
                title={t(lang, 'flipBoard')}
                onClick={() => setOrientation((o) => (o === 'w' ? 'b' : 'w'))}
              >
                <IconFlip size={14} />
              </button>
            </div>

            <div className="panel-body">
              <div className="field">
                <span>{t(lang, 'sideToMove')}</span>
                <div className="theme-swatches">
                  <button
                    type="button"
                    className="btn btn-secondary btn-sm"
                    aria-pressed={turn === 'w'}
                    onClick={() => setTurn('w')}
                  >
                    {t(lang, 'white')}
                  </button>
                  <button
                    type="button"
                    className="btn btn-secondary btn-sm"
                    aria-pressed={turn === 'b'}
                    onClick={() => setTurn('b')}
                  >
                    {t(lang, 'black')}
                  </button>
                </div>
              </div>

              <div className="field">
                <span>{t(lang, 'castlingRights')}</span>
                <div className="chip-row">
                  {(['K', 'Q', 'k', 'q'] as const).map((flag) => {
                    const allowed = validCastlingMask[flag]
                    const pressed = castling[flag] && allowed
                    const hint =
                      flag === 'K'
                        ? lang === 'vi' ? 'Cần Vua Trắng ở e1 và Xe Trắng ở h1' : 'Requires White King on e1 and Rook on h1'
                        : flag === 'Q'
                          ? lang === 'vi' ? 'Cần Vua Trắng ở e1 và Xe Trắng ở a1' : 'Requires White King on e1 and Rook on a1'
                          : flag === 'k'
                            ? lang === 'vi' ? 'Cần Vua Đen ở e8 và Xe Đen ở h8' : 'Requires Black King on e8 and Rook on h8'
                            : lang === 'vi' ? 'Cần Vua Đen ở e8 và Xe Đen ở a8' : 'Requires Black King on e8 and Rook on a8'
                    return (
                      <button
                        key={flag}
                        type="button"
                        className="chip mono"
                        disabled={!allowed}
                        aria-pressed={pressed}
                        title={allowed ? undefined : hint}
                        onClick={() => setCastling((c) => ({ ...c, [flag]: !c[flag] }))}
                      >
                        {flag}
                      </button>
                    )
                  })}
                </div>
              </div>

              <label className="field">
                FEN
                <div style={{ display: 'flex', gap: '0.4rem' }}>
                  <input
                    className="input mono"
                    style={{ fontSize: '0.75rem' }}
                    value={fenDraft}
                    onChange={(e) => {
                      setFenDraft(e.target.value)
                      if (status) setStatus('')
                    }}
                  />
                  <button type="button" className="btn btn-secondary btn-sm" onClick={() => applyFen(fenDraft)}>
                    {t(lang, 'loadFen')}
                  </button>
                  <button
                    type="button"
                    className="btn btn-ghost btn-icon"
                    onClick={() => void copyFen()}
                    aria-label={lang === 'vi' ? 'Sao chép FEN' : 'Copy FEN'}
                    title={lang === 'vi' ? 'Sao chép FEN' : 'Copy FEN'}
                  >
                    {copied ? <IconCheck size={15} /> : <IconCopy size={15} />}
                  </button>
                </div>
              </label>

              <p className="subtle-text mono" style={{ wordBreak: 'break-all', fontSize: '0.72rem' }}>
                {fen}
              </p>

              {!isValid && <p className="status-alert">{t(lang, 'invalidFen')}</p>}
              {status && <p className="status-alert">{status}</p>}

              <div className="header-actions">
                <button
                  type="button"
                  className="btn btn-primary btn-sm"
                  disabled={!isValid}
                  onClick={() => onPlayFromFen(fen)}
                >
                  <IconPlay size={14} />
                  {t(lang, 'playFromHere')}
                </button>
                <button
                  type="button"
                  className="btn btn-secondary btn-sm"
                  disabled={!isValid}
                  onClick={() => onAnalyzeFen(fen)}
                >
                  <IconReview size={14} />
                  {t(lang, 'analyzeFromHere')}
                </button>
              </div>
            </div>
          </section>

          <section className="panel">
            <div className="panel-head">
              <h2>{t(lang, 'savedPositions')}</h2>
            </div>
            <div className="panel-body">
              <div style={{ display: 'flex', gap: '0.4rem' }}>
                <input
                  className="input"
                  placeholder={t(lang, 'positionName')}
                  value={name}
                  onChange={(e) => setName(e.target.value)}
                />
                <button
                  type="button"
                  className="btn btn-secondary btn-sm"
                  disabled={!isValid || !name.trim()}
                  onClick={saveCurrent}
                >
                  {t(lang, 'savePosition')}
                </button>
              </div>
              {saved.length > 0 && (
                <ul className="list-stack">
                  {saved.map((item) => (
                    <li key={item.id} style={{ display: 'flex', gap: '0.4rem', alignItems: 'center' }}>
                      <button
                        type="button"
                        className="list-item-btn"
                        onClick={() => applyFen(item.fen)}
                      >
                        <strong>{item.name}</strong>
                        <span className="mono">{item.fen.split(' ')[0]}</span>
                      </button>
                      <button
                        type="button"
                        className="btn btn-ghost btn-icon"
                        onClick={() => removeSaved(item.id)}
                        aria-label={t(lang, 'deleteLine')}
                      >
                        <IconTrash size={14} />
                      </button>
                    </li>
                  ))}
                </ul>
              )}
            </div>
          </section>
        </div>
      </div>
    </div>
  )
}
