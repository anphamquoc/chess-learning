import { Chess } from 'chess.js'
import { useEffect, useMemo, useState } from 'react'
import type { AuthUser } from './authClient'
import { Board } from './Board'
import { t } from './i18n'
import { IconPlay, IconPlus, IconReview, IconSearch, IconTrash } from './Icons'
import { deleteNote, loadNotes, saveNote } from './notebook'
import type { ChessNote } from './notebook'
import { getProgressSyncMeta, subscribeProgressSyncMeta } from './remoteStorage'
import type { ProgressSyncMeta } from './remoteStorage'
import type { AppSettings } from './settings'

export function Notebook({
  settings,
  user = null,
  hydrating = false,
  onPlayFromFen,
  onAnalyzeFen,
}: {
  settings: AppSettings
  user?: AuthUser | null
  hydrating?: boolean
  onPlayFromFen: (fen: string) => void
  onAnalyzeFen: (fen: string) => void
}) {
  const lang = settings.language
  const [syncMeta, setSyncMeta] = useState<ProgressSyncMeta>(() => getProgressSyncMeta())
  useEffect(() => subscribeProgressSyncMeta(setSyncMeta), [])
  const isLoadingNotes = hydrating || syncMeta.state === 'loading'
  const [notes, setNotes] = useState<ChessNote[]>(() => loadNotes())
  const [selectedId, setSelectedId] = useState<string | null>(() => loadNotes()[0]?.id ?? null)
  const [query, setQuery] = useState('')
  const [title, setTitle] = useState(() => loadNotes()[0]?.title ?? '')
  const [body, setBody] = useState(() => loadNotes()[0]?.body ?? '')
  const [fen, setFen] = useState(() => loadNotes()[0]?.fen ?? '')
  const [tags, setTags] = useState(() => (loadNotes()[0]?.tags ?? []).join(', '))
  const [favorite, setFavorite] = useState(() => loadNotes()[0]?.favorite ?? false)
  const [status, setStatus] = useState('')

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase()
    if (!q) return notes
    return notes.filter(
      (n) =>
        n.title.toLowerCase().includes(q) ||
        n.body.toLowerCase().includes(q) ||
        n.tags.some((tag) => tag.toLowerCase().includes(q)),
    )
  }, [notes, query])

  const previewPos = useMemo(() => {
    if (!fen.trim()) return null
    try {
      return new Chess(fen.trim())
    } catch {
      return null
    }
  }, [fen])

  function selectNote(note: ChessNote) {
    setSelectedId(note.id)
    setTitle(note.title)
    setBody(note.body)
    setFen(note.fen ?? '')
    setTags(note.tags.join(', '))
    setFavorite(note.favorite)
    setStatus('')
  }

  function startNew() {
    setSelectedId(null)
    setTitle('')
    setBody('')
    setFen('')
    setTags('')
    setFavorite(false)
    setStatus('')
  }

  function handleSave() {
    if (!title.trim()) return
    const id = selectedId ?? Math.random().toString(36).slice(2, 10)
    const note: ChessNote = {
      id,
      title: title.trim(),
      body,
      ...(fen.trim() && { fen: fen.trim() }),
      tags: tags
        .split(',')
        .map((s) => s.trim())
        .filter(Boolean),
      favorite,
      updatedAt: Date.now(),
    }
    saveNote(note)
    setNotes(loadNotes())
    setSelectedId(id)
    const meta = getProgressSyncMeta()
    setStatus(
      user
        ? meta.state === 'error'
          ? lang === 'vi'
            ? 'Đã lưu tạm · Lỗi đồng bộ PostgreSQL'
            : 'Saved in session · PostgreSQL sync error'
          : meta.state === 'saving' || meta.pendingCount > 0
            ? lang === 'vi'
              ? 'Đã lưu · Đang đồng bộ PostgreSQL…'
              : 'Saved · Syncing to PostgreSQL…'
            : lang === 'vi'
              ? 'Đã lưu & đồng bộ PostgreSQL'
              : 'Saved & synced to PostgreSQL'
        : lang === 'vi'
          ? 'Chế độ khách · Chỉ lưu tạm trong phiên (đăng nhập để đồng bộ SQL)'
          : 'Guest mode · Session memory only — sign in to sync',
    )
  }

  function handleDelete(id: string) {
    deleteNote(id)
    const next = loadNotes()
    setNotes(next)
    if (selectedId === id) {
      if (next[0]) selectNote(next[0])
      else startNew()
    }
  }

  return (
    <div className="page-container">
      <div className="page-header">
        <div className="page-title-group">
          <h1 className="page-title">{t(lang, 'notebookTitle')}</h1>
          <p className="page-subtitle">
            {t(lang, 'notebookSubtitle')}{' '}
            <span className="badge badge-draw" style={{ marginInlineStart: '0.35rem', fontSize: '0.7rem' }}>
              {isLoadingNotes
                ? lang === 'vi' ? 'Đang tải ghi chú…' : 'Loading notes…'
                : user
                  ? syncMeta.state === 'error'
                    ? lang === 'vi' ? 'PostgreSQL lỗi đồng bộ' : 'PostgreSQL sync error'
                    : syncMeta.state === 'saving' || syncMeta.pendingCount > 0
                      ? lang === 'vi' ? 'Đang đồng bộ PostgreSQL…' : 'Syncing to PostgreSQL…'
                      : lang === 'vi' ? 'Đồng bộ PostgreSQL' : 'Synced via PostgreSQL'
                  : lang === 'vi' ? 'Chế độ khách (RAM phiên)' : 'Guest (session RAM)'}
            </span>
          </p>
        </div>
        <button type="button" className="btn btn-primary btn-sm" onClick={startNew}>
          <IconPlus size={15} />
          {t(lang, 'newNote')}
        </button>
      </div>

      <div className="notebook-grid">
        <section className="panel">
          <div className="panel-body">
            <div className="search-box">
              <IconSearch size={15} />
              <input
                type="search"
                className="input"
                placeholder={
                  lang === 'vi'
                    ? 'Tìm theo tiêu đề, nội dung, thẻ…'
                    : 'Search by title, body, tags…'
                }
                value={query}
                onChange={(e) => setQuery(e.target.value)}
              />
            </div>
            {isLoadingNotes ? (
              <p className="muted-text" role="status">
                {lang === 'vi' ? 'Đang tải ghi chú…' : 'Loading notes…'}
              </p>
            ) : filtered.length === 0 ? (
              query.trim() && notes.length > 0 ? (
                <div style={{ display: 'flex', flexDirection: 'column', gap: '0.45rem', alignItems: 'flex-start' }}>
                  <p className="muted-text" role="status" style={{ margin: 0 }}>
                    {lang === 'vi'
                      ? `Không tìm thấy ghi chú phù hợp với "${query.trim()}".`
                      : `No notes match "${query.trim()}".`}
                  </p>
                  <button type="button" className="btn btn-secondary btn-sm" onClick={() => setQuery('')}>
                    {lang === 'vi' ? 'Xóa tìm kiếm' : 'Clear search'}
                  </button>
                </div>
              ) : (
                <p className="muted-text">{t(lang, 'noNotesYet')}</p>
              )
            ) : (
              <ul className="list-stack">
                {filtered.map((note) => (
                  <li key={note.id} style={{ display: 'flex', gap: '0.35rem', alignItems: 'center' }}>
                    <button
                      type="button"
                      className="list-item-btn"
                      aria-current={note.id === selectedId}
                      onClick={() => selectNote(note)}
                    >
                      <strong>
                        {note.favorite ? '★ ' : ''}
                        {note.title}
                      </strong>
                      <span>{note.tags.join(', ') || new Date(note.updatedAt).toLocaleDateString()}</span>
                    </button>
                    <button
                      type="button"
                      className="btn btn-ghost btn-icon"
                      onClick={() => handleDelete(note.id)}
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

        <section className="panel">
          <div className="panel-body">
            <input
              className="input"
              placeholder={t(lang, 'noteTitlePlaceholder')}
              value={title}
              onChange={(e) => setTitle(e.target.value)}
            />
            <textarea
              className="textarea"
              rows={7}
              placeholder={t(lang, 'noteBodyPlaceholder')}
              value={body}
              onChange={(e) => setBody(e.target.value)}
            />
            <label className="field">
              FEN (optional)
              <input
                className="input mono"
                style={{ fontSize: '0.75rem' }}
                placeholder="rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1"
                value={fen}
                onChange={(e) => setFen(e.target.value)}
              />
            </label>
            {previewPos && (
              <div style={{ display: 'flex', flexWrap: 'wrap', gap: '1rem', alignItems: 'flex-start' }}>
                <div className="mini-board-wrap">
                  <Board
                    position={previewPos}
                    interactive={false}
                    showCoordinates={settings.showCoordinates}
                    language={lang}
                    onMove={() => {}}
                  />
                </div>
                <div className="header-actions">
                  <button
                    type="button"
                    className="btn btn-secondary btn-sm"
                    onClick={() => onPlayFromFen(previewPos.fen())}
                  >
                    <IconPlay size={14} />
                    {t(lang, 'playFromHere')}
                  </button>
                  <button
                    type="button"
                    className="btn btn-secondary btn-sm"
                    onClick={() => onAnalyzeFen(previewPos.fen())}
                  >
                    <IconReview size={14} />
                    {t(lang, 'analyzeFromHere')}
                  </button>
                </div>
              </div>
            )}
            <label className="field">
              {t(lang, 'tagsLabel')}
              <input className="input" value={tags} onChange={(e) => setTags(e.target.value)} />
            </label>
            <div className="header-actions">
              <button
                type="button"
                className="btn btn-primary btn-sm"
                disabled={!title.trim()}
                onClick={handleSave}
              >
                {t(lang, 'saveNote')}
              </button>
              <button
                type="button"
                className="btn btn-secondary btn-sm"
                aria-pressed={favorite}
                onClick={() => setFavorite((f) => !f)}
              >
                {favorite ? '★ ' : '☆ '}
                {t(lang, 'favoriteLabel')}
              </button>
              {status && <span className="subtle-text">{status}</span>}
            </div>
          </div>
        </section>
      </div>
    </div>
  )
}
