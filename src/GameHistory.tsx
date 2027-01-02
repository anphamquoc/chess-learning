import { useEffect, useMemo, useState } from 'react'
import { buildPosition, classifyPersonalGameResult, detectPgnAnnotations, exportGamePgn, gameOutcome, importGamePgn } from './chess'
import type { Color, GameRecord } from './chess'
import { loadLastGameBackupMeta } from './GameData'
import { t, translateReason } from './i18n'
import { IconCheck, IconCopy, IconPlay, IconPlus, IconReview, IconSearch, IconTrash } from './Icons'
import { countMistakesForGame } from './mistakes'
import { detectOpening, getOpeningBookVersion, isFullOpeningBookLoaded, loadFullOpeningBook, subscribeOpeningBook } from './openings'
import { fetchChessComPublicGames, previewBulkPgnImport } from './pgnBatch'
import type { BulkPgnPreviewResult } from './pgnBatch'
import type { Language } from './settings'

const formatDate = new Intl.DateTimeFormat(undefined, { dateStyle: 'medium', timeStyle: 'short' })

const COLLECTION_PRESETS: Array<{ id: string; vi: string; en: string }> = [
  { id: 'review-later', vi: 'Xem lại sau', en: 'Review later' },
  { id: 'best-games', vi: 'Ván hay nhất', en: 'My best games' },
  { id: 'opening-traps', vi: 'Bẫy khai cuộc', en: 'Opening traps' },
  { id: 'lost-endgames', vi: 'Tàn cuộc thua', en: 'Lost endgames' },
]

type ResultFilter = 'all' | 'win' | 'draw' | 'loss' | 'neutral' | 'active' | 'fav'
type ModeFilter = 'all' | 'bot' | 'local' | 'practice' | 'guided'

interface GameHistoryProps {
  games: GameRecord[]
  language: Language
  onOpenGame: (game: GameRecord) => void
  onReviewGame: (game: GameRecord) => void
  onDeleteGame: (id: string, removeLinkedSrs?: boolean) => void
  onImportGame: (game: GameRecord) => void
  onUpdateGameMeta: (game: GameRecord) => void
}

export function GameHistory({
  games,
  language,
  onOpenGame,
  onReviewGame,
  onDeleteGame,
  onImportGame,
  onUpdateGameMeta,
}: GameHistoryProps) {
  const [query, setQuery] = useState('')
  const [resultFilter, setResultFilter] = useState<ResultFilter>('all')
  const [modeFilter, setModeFilter] = useState<ModeFilter>('all')
  const [confirmId, setConfirmId] = useState<string | null>(null)
  const [copiedId, setCopiedId] = useState<string | null>(null)
  const [showImport, setShowImport] = useState(false)
  const [importTab, setImportTab] = useState<'single' | 'bulk' | 'chesscom'>('single')
  const [pgnText, setPgnText] = useState('')
  const [importColor, setImportColor] = useState<'' | Color>('')
  const [bulkPreview, setBulkPreview] = useState<BulkPgnPreviewResult | null>(null)
  const [chessComUser, setChessComUser] = useState('')
  const [chessComBusy, setChessComBusy] = useState(false)
  const [importMsg, setImportMsg] = useState('')
  const [importErr, setImportErr] = useState('')
  const [collectionFilter, setCollectionFilter] = useState<string>('all')
  const [editingId, setEditingId] = useState<string | null>(null)
  const [draftTags, setDraftTags] = useState('')
  const [draftNotes, setDraftNotes] = useState('')
  const [draftCollections, setDraftCollections] = useState<string[]>([])
  const [bookVersion, setBookVersion] = useState(getOpeningBookVersion)
  const backupMeta = useMemo(() => loadLastGameBackupMeta(), [])
  const pgnAnnotations = useMemo(() => detectPgnAnnotations(pgnText), [pgnText])

  useEffect(() => {
    const unsub = subscribeOpeningBook(() => setBookVersion(getOpeningBookVersion()))
    if (!isFullOpeningBookLoaded()) void loadFullOpeningBook()
    return unsub
  }, [])

  const ecoReady = useMemo(() => {
    void bookVersion
    return isFullOpeningBookLoaded()
  }, [bookVersion])

  const openingMap = useMemo(() => {
    const map = new Map<string, string>()
    if (!ecoReady) return map
    for (const entry of games) {
      if (entry.startingFen || entry.moves.length === 0) continue
      const op = detectOpening(buildPosition(entry).history())
      if (op) map.set(entry.id, `${op.eco} ${op.name}`)
    }
    return map
  }, [ecoReady, games])

  const filtered = useMemo(() => {
    const normalized = query.trim().toLowerCase()
    return games.filter((entry) => {
      if (modeFilter === 'bot' && (entry.mode !== 'bot' || entry.isPractice || entry.playVariant === 'guided')) return false
      if (modeFilter === 'local' && entry.mode === 'bot') return false
      if (modeFilter === 'practice' && !entry.isPractice) return false
      if (modeFilter === 'guided' && entry.playVariant !== 'guided') return false
      if (collectionFilter !== 'all' && !(entry.collections ?? []).includes(collectionFilter)) return false
      if (resultFilter === 'fav' && !entry.favorite) return false
      const cls = classifyPersonalGameResult(entry)
      if (resultFilter !== 'all' && resultFilter !== 'fav' && cls !== resultFilter) return false
      if (!normalized) return true
      const outcome = gameOutcome(entry, buildPosition(entry))
      const text = [
        entry.mode === 'bot' ? `stockfish bot ${entry.botElo ?? ''}` : 'local 2 người',
        entry.pgnHeaders?.White ?? '',
        entry.pgnHeaders?.Black ?? '',
        entry.pgnHeaders?.Event ?? '',
        entry.timeControlLabel ?? '',
        openingMap.get(entry.id) ?? '',
        (entry.tags ?? []).join(' '),
        entry.notes ?? '',
        outcome ? translateReason(language, outcome.reason) : t(language, 'inProgress'),
        formatDate.format(new Date(entry.updatedAt)),
      ]
        .join(' ')
        .toLowerCase()
      return text.includes(normalized)
    })
  }, [collectionFilter, games, language, modeFilter, openingMap, query, resultFilter])

  async function copyPgn(entry: GameRecord) {
    try {
      await navigator.clipboard.writeText(exportGamePgn(entry))
      setCopiedId(entry.id)
      window.setTimeout(() => setCopiedId(null), 1500)
    } catch {
      // Ignore.
    }
  }

  function handleImport() {
    try {
      const record = importGamePgn(pgnText, language, importColor || undefined)
      onImportGame(record)
      setPgnText('')
      setImportColor('')
      setImportErr('')
      setImportMsg(t(language, 'importPgnSuccess'))
      setShowImport(false)
    } catch (err) {
      setImportMsg('')
      setImportErr(
        err instanceof Error
          ? err.message
          : language === 'vi'
            ? 'Không thể đọc PGN. Vui lòng kiểm tra lại định dạng.'
            : 'Invalid PGN.',
      )
    }
  }

  return (
    <div className="page-container">
      <div className="page-header">
        <div className="page-title-group">
          <h1 className="page-title">{t(language, 'historyTitle')}</h1>
          <p className="page-subtitle">{t(language, 'historySubtitle')}</p>
          <p className="subtle-text" style={{ fontSize: '0.72rem', margin: '0.2rem 0 0' }}>
            {language === 'vi'
              ? `Lịch sử ván lưu cục bộ (IndexedDB) · Sao lưu đám mây thủ công (/api/sync): ${
                  backupMeta
                    ? `Rev ${backupMeta.revision} · ${backupMeta.count} ván · ${formatDate.format(new Date(backupMeta.at))}`
                    : 'Chưa sao lưu'
                } (tách biệt với đồng bộ tiến độ/SRS/Sổ tay tự động).`
              : `Games stored locally (IndexedDB) · Manual cloud backup (/api/sync): ${
                  backupMeta
                    ? `Rev ${backupMeta.revision} · ${backupMeta.count} games · ${formatDate.format(new Date(backupMeta.at))}`
                    : 'Not backed up yet'
                } (separate from automatic progress/SRS/notes sync).`}
          </p>
        </div>
        <div className="header-actions">
          <span className="subtle-text mono">
            {filtered.length}/{games.length}
          </span>
          <button type="button" className="btn btn-primary btn-sm" onClick={() => setShowImport((v) => !v)}>
            <IconPlus size={14} />
            {t(language, 'importPgn')}
          </button>
        </div>
      </div>

      {showImport && (
        <section className="panel">
          <div className="panel-body">
            <div className="tab-bar" role="tablist" aria-label={language === 'vi' ? 'Chế độ nhập PGN' : 'Import mode'}>
              <button type="button" role="tab" className="tab-btn" aria-selected={importTab === 'single'} onClick={() => setImportTab('single')}>
                {language === 'vi' ? '1 ván PGN' : 'Single PGN'}
              </button>
              <button type="button" role="tab" className="tab-btn" aria-selected={importTab === 'bulk'} onClick={() => setImportTab('bulk')}>
                {language === 'vi' ? 'Hàng loạt (Preview)' : 'Bulk (Preview)'}
              </button>
              <button type="button" role="tab" className="tab-btn" aria-selected={importTab === 'chesscom'} onClick={() => setImportTab('chesscom')}>
                {language === 'vi' ? 'Chess.com (công khai)' : 'Chess.com (public)'}
              </button>
            </div>

            {importTab === 'chesscom' && (
              <div style={{ display: 'flex', gap: '0.4rem', alignItems: 'center', flexWrap: 'wrap' }}>
                <input
                  className="input"
                  style={{ maxWidth: '18rem' }}
                  placeholder={language === 'vi' ? 'Username Chess.com công khai…' : 'Public Chess.com username…'}
                  value={chessComUser}
                  onChange={(e) => setChessComUser(e.target.value)}
                />
                <button
                  type="button"
                  className="btn btn-secondary btn-sm"
                  disabled={chessComBusy || !chessComUser.trim()}
                  onClick={() => {
                    setChessComBusy(true)
                    setImportErr('')
                    void fetchChessComPublicGames(chessComUser, language)
                      .then((res) => {
                        if (!res.ok || !res.pgn) {
                          setImportErr(res.error ?? 'Error')
                          return
                        }
                        setPgnText(res.pgn)
                        setBulkPreview(previewBulkPgnImport(res.pgn, games, language, importColor || undefined))
                        setImportTab('bulk')
                        setImportMsg(
                          language === 'vi'
                            ? `Đã tải ${res.count ?? 0} ván công khai mới nhất — kiểm tra preview rồi xác nhận nhập.`
                            : `Loaded ${res.count ?? 0} latest public games — review preview before importing.`,
                        )
                      })
                      .finally(() => setChessComBusy(false))
                  }}
                >
                  {chessComBusy ? (language === 'vi' ? 'Đang tải…' : 'Loading…') : (language === 'vi' ? 'Tải tháng gần nhất' : 'Fetch latest month')}
                </button>
                <span className="subtle-text" style={{ fontSize: '0.72rem' }}>
                  {language === 'vi'
                    ? 'Chỉ đọc ván đã kết thúc công khai qua PubAPI chính thức, không cần mật khẩu.'
                    : 'Read-only finished public games via official PubAPI; no password required.'}
                </span>
              </div>
            )}

            {importTab !== 'chesscom' && (
              <>
                <textarea
                  className="textarea mono"
                  rows={5}
                  placeholder={t(language, 'importPgnPlaceholder')}
                  value={pgnText}
                  onChange={(e) => {
                    setPgnText(e.target.value)
                    if (bulkPreview) setBulkPreview(null)
                  }}
                />
                <label className="field" style={{ maxWidth: '24rem' }}>
                  {language === 'vi' ? 'Màu của bạn (tùy chọn)' : 'Your side (optional)'}
                  <select
                    className="select"
                    value={importColor}
                    onChange={(e) => {
                      setImportColor(e.target.value as '' | Color)
                      if (bulkPreview) setBulkPreview(null)
                    }}
                  >
                    <option value="">
                      {language === 'vi'
                        ? 'Trung lập / Phân tích (không tính tỷ lệ thắng cá nhân)'
                        : 'Neutral / Analysis (excluded from personal win rate)'}
                    </option>
                    <option value="w">{language === 'vi' ? 'Trắng' : 'White'}</option>
                    <option value="b">{language === 'vi' ? 'Đen' : 'Black'}</option>
                  </select>
                </label>
              </>
            )}

            {importTab !== 'chesscom' && pgnAnnotations.hasAny && (
              <p className="status-ok" role="status" style={{ fontSize: '0.78rem', margin: 0 }}>
                {language === 'vi'
                  ? 'Phát hiện chú thích / NAG / biến phụ trong PGN — app sẽ bảo toàn nguyên văn PGN gốc khi sao chép, đồng thời hiển thị nhánh chính trên bàn cờ.'
                  : 'Comments / NAGs / variations detected — raw PGN will be preserved verbatim on copy while the mainline is shown on the board.'}
              </p>
            )}

            {bulkPreview && (
              <div className="coach-card" style={{ display: 'flex', flexDirection: 'column', gap: '0.35rem', fontSize: '0.8rem' }}>
                <strong>
                  {language === 'vi'
                    ? `Xem trước: ${bulkPreview.valid.length} hợp lệ · ${bulkPreview.duplicateCount} trùng · ${bulkPreview.invalid.length} lỗi (tổng ${bulkPreview.total})`
                    : `Preview: ${bulkPreview.valid.length} valid · ${bulkPreview.duplicateCount} duplicates · ${bulkPreview.invalid.length} invalid (total ${bulkPreview.total})`}
                </strong>
                <span>{language === 'vi' ? 'Ván trùng: cùng thế cờ ban đầu, nước đi và kết quả; nếu có đủ hai người chơi và ngày, thông tin này cùng vòng đấu cũng phải khớp.' : 'Duplicates share the starting position, moves and result; when both players and a complete date are present, these and the round must also match.'}</span>
                {bulkPreview.invalid.length > 0 && (
                  <span className="status-alert" style={{ fontSize: '0.74rem' }}>
                    {bulkPreview.invalid.slice(0, 3).map((item) => `#${item.index}: ${item.reason}`).join(' | ')}
                  </span>
                )}
              </div>
            )}

            {importErr && <p className="status-alert">{importErr}</p>}
            <div className="header-actions" style={{ flexWrap: 'wrap' }}>
              {importTab === 'single' ? (
                <button type="button" className="btn btn-primary btn-sm" disabled={!pgnText.trim()} onClick={handleImport}>
                  {t(language, 'importPgnBtn')}
                </button>
              ) : importTab === 'bulk' ? (
                <>
                  <button
                    type="button"
                    className="btn btn-secondary btn-sm"
                    disabled={!pgnText.trim()}
                    onClick={() => {
                      setImportErr('')
                      setBulkPreview(previewBulkPgnImport(pgnText, games, language, importColor || undefined))
                    }}
                  >
                    {language === 'vi' ? 'Kiểm tra & Xem trước' : 'Preview batch'}
                  </button>
                  {bulkPreview && bulkPreview.valid.length > 0 && (
                    <button
                      type="button"
                      className="btn btn-primary btn-sm"
                      onClick={() => {
                        for (const rec of bulkPreview.valid) onImportGame(rec)
                        setImportMsg(
                          language === 'vi'
                            ? `Đã nhập ${bulkPreview.valid.length} ván hợp lệ.`
                            : `Imported ${bulkPreview.valid.length} valid games.`,
                        )
                        setBulkPreview(null)
                        setPgnText('')
                        setShowImport(false)
                      }}
                    >
                      {language === 'vi'
                        ? `Xác nhận nhập ${bulkPreview.valid.length} ván hợp lệ`
                        : `Confirm import (${bulkPreview.valid.length})`}
                    </button>
                  )}
                </>
              ) : null}
              <button type="button" className="btn btn-secondary btn-sm" onClick={() => setShowImport(false)}>
                {t(language, 'cancel')}
              </button>
            </div>
          </div>
        </section>
      )}
      {importMsg && <p className="status-ok">{importMsg}</p>}

      <div className="filter-bar">
        <div className="search-box">
          <IconSearch size={16} />
          <input
            type="search"
            className="input"
            placeholder={t(language, 'searchPlaceholder')}
            value={query}
            onChange={(e) => setQuery(e.target.value)}
          />
        </div>
        <div className="chip-row" role="group" aria-label="Result filter">
          {(
            [
              ['all', 'filterAll'],
              ['win', 'filterWin'],
              ['draw', 'filterDraw'],
              ['loss', 'filterLoss'],
              ['neutral', null],
              ['active', 'filterActive'],
              ['fav', 'favoriteLabel'],
            ] as const
          ).map(([val, key]) => (
            <button
              key={val}
              type="button"
              className="chip"
              aria-pressed={resultFilter === val}
              onClick={() => setResultFilter(val)}
            >
              {key ? t(language, key) : language === 'vi' ? 'Trung lập' : 'Neutral'}
            </button>
          ))}
        </div>
        <select
          className="select"
          style={{ width: 'auto', minWidth: '130px' }}
          value={modeFilter}
          onChange={(e) => setModeFilter(e.target.value as ModeFilter)}
          aria-label="Mode filter"
        >
          <option value="all">{t(language, 'filterAll')}</option>
          <option value="bot">{t(language, 'filterBot')}</option>
          <option value="local">{t(language, 'filterLocal')}</option>
          <option value="guided">{language === 'vi' ? 'Học từng nước' : 'Guided'}</option>
          <option value="practice">{language === 'vi' ? 'Luyện tập' : 'Practice'}</option>
        </select>
        <select
          className="select"
          style={{ width: 'auto', minWidth: '150px' }}
          value={collectionFilter}
          onChange={(e) => setCollectionFilter(e.target.value)}
          aria-label={language === 'vi' ? 'Bộ sưu tập' : 'Collection filter'}
        >
          <option value="all">{language === 'vi' ? 'Bộ sưu tập: Tất cả' : 'Collection: All'}</option>
          {COLLECTION_PRESETS.map((c) => (
            <option key={c.id} value={c.id}>{language === 'vi' ? c.vi : c.en}</option>
          ))}
        </select>
      </div>

      <section className="panel">
        {filtered.length === 0 ? (
          <div className="panel-body">
            <p className="muted-text">
              {games.length === 0 ? t(language, 'noGamesYet') : t(language, 'noMatchingGames')}
            </p>
          </div>
        ) : (
          <div className="game-row-list">
            {filtered.map((entry) => {
              const outcome = gameOutcome(entry, buildPosition(entry))
              const cls = classifyPersonalGameResult(entry)
              const badgeClass =
                cls === 'win'
                  ? 'badge-win'
                  : cls === 'loss'
                    ? 'badge-loss'
                    : cls === 'draw' || cls === 'neutral'
                      ? 'badge-draw'
                      : 'badge-active'
              const badgeText = outcome
                ? outcome.winner === 'w'
                  ? t(language, 'whiteWins')
                  : outcome.winner === 'b'
                  ? t(language, 'blackWins')
                  : t(language, 'draw')
                : t(language, 'inProgress')
              const opLabel = openingMap.get(entry.id)
              const isEditing = editingId === entry.id
              return (
                <div key={entry.id} style={{ borderBottom: '1px solid var(--border)' }}>
                  <div className="game-row" style={{ borderBottom: 0 }}>
                    <div className="game-row-main">
                      <div className="game-row-title">
                        <button
                          type="button"
                          className="btn btn-ghost btn-icon fav-btn"
                          style={{ minWidth: '1.75rem', minHeight: '1.75rem' }}
                          aria-pressed={Boolean(entry.favorite)}
                          aria-label={t(language, 'favoriteLabel')}
                          onClick={() =>
                            onUpdateGameMeta({
                              ...entry,
                              favorite: !entry.favorite,
                              updatedAt: new Date().toISOString(),
                            })
                          }
                        >
                          {entry.favorite ? '★' : '☆'}
                        </button>
                        <span className={`badge ${badgeClass}`}>{badgeText}</span>
                        {entry.isPractice && (
                          <span className="badge badge-active" style={{ fontSize: '0.7rem' }}>
                            {language === 'vi' ? 'Luyện tập' : 'Practice'}
                          </span>
                        )}
                        {entry.playVariant === 'guided' && (
                          <span className="badge guided-history-badge" style={{ fontSize: '0.7rem' }}>
                            {language === 'vi' ? 'Học từng nước' : 'Guided'}
                          </span>
                        )}
                        <span>
                          {entry.mode === 'bot'
                            ? `${t(language, 'opponentBot')}${entry.botElo ? ` ~${entry.botElo}` : ''}`
                            : entry.pgnHeaders?.White && entry.pgnHeaders?.Black && entry.pgnHeaders.White !== '?' && entry.pgnHeaders.Black !== '?'
                              ? `${entry.pgnHeaders.White} vs ${entry.pgnHeaders.Black}`
                              : t(language, 'opponentLocal')}
                        </span>
                        {opLabel ? (
                          <span className="opening-pill">{opLabel}</span>
                        ) : !ecoReady && !entry.startingFen && entry.moves.length > 0 ? (
                          <span className="opening-pill subtle-text">
                            {language === 'vi' ? 'Đang xác định khai cuộc…' : 'Identifying opening…'}
                          </span>
                        ) : null}
                        {entry.hasPgnAnnotations && (
                          <span className="badge badge-draw" style={{ fontSize: '0.68rem' }}>
                            {language === 'vi' ? 'PGN có chú thích' : 'Annotated PGN'}
                          </span>
                        )}
                        {entry.timeControlLabel && <span className="subtle-text mono">{entry.timeControlLabel}</span>}
                      </div>
                      <span className="game-row-meta">
                        {outcome ? `${translateReason(language, outcome.reason)} · ` : ''}
                        {entry.moves.length} {t(language, 'pliesUnit')} · {formatDate.format(new Date(entry.updatedAt))}
                        {entry.tags?.length ? ` · ${entry.tags.map((tag) => `#${tag}`).join(' ')}` : ''}
                      </span>
                    </div>
                    <div className="game-row-actions">
                      <button
                        type="button"
                        className="btn btn-ghost btn-sm"
                        onClick={() => {
                          if (isEditing) setEditingId(null)
                          else {
                            setEditingId(entry.id)
                            setDraftTags((entry.tags ?? []).join(', '))
                            setDraftNotes(entry.notes ?? '')
                            setDraftCollections(entry.collections ?? [])
                          }
                        }}
                      >
                        {t(language, 'notesLabel')}
                      </button>
                      <button type="button" className="btn btn-secondary btn-sm" onClick={() => onOpenGame(entry)}>
                        <IconPlay size={14} />
                        {t(language, 'openGame')}
                      </button>
                      {entry.moves.length > 0 && (
                        <>
                          <button type="button" className="btn btn-ghost btn-sm" onClick={() => onReviewGame(entry)}>
                            <IconReview size={14} />
                            {t(language, 'reviewAction')}
                          </button>
                          <button
                            type="button"
                            className="btn btn-ghost btn-icon"
                            title={t(language, 'copyPgn')}
                            aria-label={t(language, 'copyPgn')}
                            onClick={() => void copyPgn(entry)}
                          >
                            {copiedId === entry.id ? <IconCheck size={15} /> : <IconCopy size={15} />}
                          </button>
                        </>
                      )}
                      {confirmId === entry.id ? (() => {
                        const linkedCount = countMistakesForGame(entry.id)
                        return linkedCount > 0 ? (
                          <div className="header-actions" style={{ gap: '0.3rem' }}>
                            <button
                              type="button"
                              className="btn btn-danger btn-sm"
                              onClick={() => {
                                onDeleteGame(entry.id, false)
                                setConfirmId(null)
                              }}
                            >
                              {language === 'vi' ? `Xóa (giữ ${linkedCount} SRS)` : `Delete (keep ${linkedCount} SRS)`}
                            </button>
                            <button
                              type="button"
                              className="btn btn-ghost btn-sm"
                              onClick={() => {
                                onDeleteGame(entry.id, true)
                                setConfirmId(null)
                              }}
                            >
                              {language === 'vi' ? 'Xóa cả SRS' : 'Delete + SRS'}
                            </button>
                          </div>
                        ) : (
                          <button
                            type="button"
                            className="btn btn-danger btn-sm"
                            onClick={() => {
                              onDeleteGame(entry.id, false)
                              setConfirmId(null)
                            }}
                          >
                            {t(language, 'confirmDelete')}
                          </button>
                        )
                      })() : (
                        <button
                          type="button"
                          className="btn btn-ghost btn-icon"
                          title={t(language, 'deleteGame')}
                          aria-label={t(language, 'deleteGame')}
                          onClick={() => setConfirmId(entry.id)}
                        >
                          <IconTrash size={15} />
                        </button>
                      )}
                    </div>
                  </div>
                  {isEditing && (
                    <div className="panel-body" style={{ background: 'var(--bg-canvas)' }}>
                      <div className="chip-row" role="group" aria-label={language === 'vi' ? 'Bộ sưu tập của ván này' : 'Collections for this game'}>
                        {COLLECTION_PRESETS.map((c) => {
                          const on = draftCollections.includes(c.id)
                          return (
                            <button
                              key={c.id}
                              type="button"
                              className="chip"
                              aria-pressed={on}
                              onClick={() =>
                                setDraftCollections((prev) =>
                                  on ? prev.filter((id) => id !== c.id) : [...prev, c.id],
                                )
                              }
                            >
                              {language === 'vi' ? c.vi : c.en}
                            </button>
                          )
                        })}
                      </div>
                      <input
                        className="input"
                        placeholder={t(language, 'tagsLabel')}
                        value={draftTags}
                        onChange={(e) => setDraftTags(e.target.value)}
                      />
                      <textarea
                        className="textarea"
                        rows={2}
                        placeholder={t(language, 'notesLabel')}
                        value={draftNotes}
                        onChange={(e) => setDraftNotes(e.target.value)}
                      />
                      <div className="header-actions">
                        <button
                          type="button"
                          className="btn btn-primary btn-sm"
                          onClick={() => {
                            onUpdateGameMeta({
                              ...entry,
                              tags: draftTags.split(',').map((s) => s.trim()).filter(Boolean),
                              collections: draftCollections,
                              notes: draftNotes,
                              updatedAt: new Date().toISOString(),
                            })
                            setEditingId(null)
                          }}
                        >
                          {t(language, 'saveMeta')}
                        </button>
                        <button type="button" className="btn btn-secondary btn-sm" onClick={() => setEditingId(null)}>
                          {t(language, 'cancel')}
                        </button>
                      </div>
                    </div>
                  )}
                </div>
              )
            })}
          </div>
        )}
      </section>
    </div>
  )
}
