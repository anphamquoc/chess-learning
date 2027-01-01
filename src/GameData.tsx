import { useEffect, useRef, useState } from 'react'
import type { AuthUser } from './authClient'
import type { GameRecord } from './chess'
import { maxBackupBytes, readBackup, validateGames } from './gameBackup'
import { t } from './i18n'
import { IconDownload } from './Icons'
import { downloadOfflineEngine } from './pwa'
import { appStorage } from './remoteStorage'
import type { Language } from './settings'
import { loadGames, mergeSavedGames } from './storage'

export const LAST_GAME_BACKUP_KEY = 'gambit-last-game-backup:v1'

export function loadLastGameBackupMeta(): { revision: number; count: number; at: string } | null {
  try {
    const raw = appStorage.getItem(LAST_GAME_BACKUP_KEY)
    if (!raw) return null
    const parsed = JSON.parse(raw) as { revision?: unknown; count?: unknown; at?: unknown }
    if (
      typeof parsed?.revision === 'number' &&
      typeof parsed?.count === 'number' &&
      typeof parsed?.at === 'string'
    ) {
      return { revision: parsed.revision, count: parsed.count, at: parsed.at }
    }
    return null
  } catch {
    return null
  }
}

type Snapshot = { revision: number; games: GameRecord[]; deleted: boolean }

export function GameData({
  onUpdate,
  language = 'vi',
  user = null,
  onOpenAuth,
}: {
  embedded?: boolean
  language?: Language
  user?: AuthUser | null
  onOpenAuth?: () => void
  onUpdate: (games: GameRecord[]) => void
}) {
  const [snapshot, setSnapshot] = useState<Snapshot | null>(null)
  const [busy, setBusy] = useState(false)
  const [message, setMessage] = useState('')
  const [error, setError] = useState('')
  const [confirmDelete, setConfirmDelete] = useState(false)
  const [pendingImport, setPendingImport] = useState<{ fileName: string; games: GameRecord[] } | null>(null)
  const request = useRef<AbortController | null>(null)

  useEffect(() => () => request.current?.abort(), [])

  async function task(action: (signal: AbortSignal) => Promise<string>) {
    const controller = new AbortController()
    request.current = controller
    setBusy(true)
    setMessage('')
    setError('')
    try {
      const note = await action(controller.signal)
      if (!controller.signal.aborted) setMessage(note)
    } catch (problem) {
      if (!controller.signal.aborted)
        setError(problem instanceof Error ? problem.message : 'Could not access game data.')
    } finally {
      if (!controller.signal.aborted) setBusy(false)
    }
  }

  async function merge(records: GameRecord[]) {
    const changed = await mergeSavedGames(records)
    onUpdate(await loadGames())
    return `${changed} ${changed === 1 ? 'game' : 'games'} updated.`
  }

  function importFile(file: File) {
    return task(async () => {
      if (file.size > maxBackupBytes) throw new Error('Backup exceeds 10 MB.')
      const games = readBackup(await file.text())
      setPendingImport({ fileName: file.name, games })
      return language === 'vi'
        ? `Đã đọc trước ${games.length} ván từ ${file.name}. Bấm Xác nhận để gộp an toàn.`
        : `Previewed ${games.length} game(s) from ${file.name}. Confirm to safely merge.`
    })
  }

  function confirmImportMerge() {
    if (!pendingImport) return
    const records = pendingImport.games
    return task(async () => {
      const note = await merge(records)
      setPendingImport(null)
      return note
    })
  }

  function exportFile() {
    return task(async () => {
      const games = await loadGames()
      const file = new Blob([JSON.stringify({ version: 1, games }, null, 2)], { type: 'application/json' })
      if (games.length > 5000 || file.size > maxBackupBytes)
        throw new Error('The game history exceeds the local backup size limit.')
      const url = URL.createObjectURL(file)
      const link = document.createElement('a')
      link.href = url
      link.download = 'gambit-journal-games.json'
      link.click()
      window.setTimeout(() => URL.revokeObjectURL(url), 1000)
      return `Exported ${games.length} ${games.length === 1 ? 'game' : 'games'}.`
    })
  }

  function cloud(method: 'GET' | 'PUT' | 'DELETE') {
    return task(async (signal) => {
      const revision = snapshot?.revision
      if (method !== 'GET' && revision === undefined) throw new Error('Check the cloud backup first.')
      let body: string | undefined
      if (method === 'PUT') {
        const local = await loadGames()
        const combined = new Map(snapshot?.games.map((game) => [game.id, game]))
        for (const game of local) {
          const remote = combined.get(game.id)
          if (!remote || game.updatedAt > remote.updatedAt) combined.set(game.id, game)
        }
        body = JSON.stringify({ revision, games: validateGames([...combined.values()]) })
      } else if (method === 'DELETE') {
        body = JSON.stringify({ revision })
      }
      const response = await fetch('/api/sync', {
        method,
        credentials: 'same-origin',
        signal,
        body,
        headers: {
          ...(body && { 'Content-Type': 'application/json' }),
        },
      })
      const result = await response.json().catch(() => null)
      if (response.status === 409) {
        setSnapshot(null)
        setConfirmDelete(false)
        throw new Error('The cloud backup changed. Check its current revision before trying again.')
      }
      if (!response.ok || !Number.isSafeInteger(result?.revision) || typeof result?.deleted !== 'boolean')
        throw new Error(result?.error ?? 'Cloud backup is unavailable on this server.')
      const received = {
        revision: result.revision,
        deleted: result.deleted,
        games: validateGames(result.games),
      }
      setSnapshot(received)
      setConfirmDelete(false)
      if (method === 'DELETE') {
        appStorage.removeItem(LAST_GAME_BACKUP_KEY)
        return 'Cloud backup deleted.'
      }
      if (method === 'PUT') {
        appStorage.setItem(
          LAST_GAME_BACKUP_KEY,
          JSON.stringify({
            revision: received.revision,
            count: received.games.length,
            at: new Date().toISOString(),
          }),
        )
        return `Cloud backup updated (${received.games.length} games). ${await merge(received.games)}`
      }
      return `Revision ${received.revision}: ${received.games.length} games.`
    })
  }

  return (
    <div className="settings-grid">
      <section className="panel">
        <div className="panel-head">
          <h2>{t(language, 'localBackupTitle')}</h2>
        </div>
        <div className="panel-body">
          <div className="header-actions">
            <button type="button" className="btn btn-secondary" disabled={busy} onClick={() => void exportFile()}>
              <IconDownload size={15} />
              {t(language, 'exportJson')}
            </button>
            <button
              type="button"
              className="btn btn-secondary"
              disabled={busy}
              onClick={() =>
                void task(async (signal) => {
                  await downloadOfflineEngine(signal)
                  return 'Stockfish is available offline on this device.'
                })
              }
            >
              {t(language, 'downloadEngine')}
            </button>
          </div>
          <label className="field">
            {t(language, 'importJson')}
            <input
              type="file"
              className="input"
              accept=".json,application/json"
              disabled={busy}
              onChange={(event) => {
                const file = event.target.files?.[0]
                event.target.value = ''
                if (file) void importFile(file)
              }}
            />
          </label>
          {pendingImport && (
            <div className="coach-card" style={{ display: 'flex', flexDirection: 'column', gap: '0.45rem' }}>
              <span style={{ fontSize: '0.82rem' }}>
                {language === 'vi'
                  ? `Xem trước: ${pendingImport.fileName} (${pendingImport.games.length} ván, schema v1). Gộp an toàn sẽ chỉ cập nhật ván mới hơn.`
                  : `Preview: ${pendingImport.fileName} (${pendingImport.games.length} games, schema v1). Safe merge only updates newer games.`}
              </span>
              <div className="header-actions">
                <button
                  type="button"
                  className="btn btn-primary btn-sm"
                  disabled={busy}
                  onClick={() => void confirmImportMerge()}
                >
                  {language === 'vi' ? 'Xác nhận gộp' : 'Confirm merge'}
                </button>
                <button
                  type="button"
                  className="btn btn-ghost btn-sm"
                  onClick={() => setPendingImport(null)}
                >
                  {t(language, 'cancel')}
                </button>
              </div>
            </div>
          )}
        </div>
      </section>

      <section className="panel">
        <div className="panel-head">
          <h2>{t(language, 'cloudBackupTitle')}</h2>
        </div>
        <div className="panel-body">
          <p className="subtle-text" style={{ fontSize: '0.78rem', margin: 0 }}>
            {language === 'vi'
              ? 'Bản sao lưu ván đấu thủ công (/api/sync) — tách biệt với đồng bộ tiến độ PostgreSQL tự động. Hiện "Revision 0: 0 games" là bình thường nếu bạn chưa từng tải bản sao lưu thủ công lên đây.'
              : 'Optional manual game backup snapshot (/api/sync) — separate from automatic PostgreSQL progress sync. "Revision 0: 0 games" is normal if no manual backup has been uploaded yet.'}
          </p>
          {!user ? (
            <div className="field">
              <p className="subtle-text" style={{ fontSize: '0.82rem' }}>
                {language === 'vi'
                  ? 'Đăng nhập hoặc đăng ký tài khoản để bật đồng bộ đám mây (PostgreSQL).'
                  : 'Sign in or register an account to enable cloud sync (PostgreSQL).'}
              </p>
              {onOpenAuth && (
                <button type="button" className="btn btn-primary btn-sm" style={{ alignSelf: 'start' }} onClick={onOpenAuth}>
                  {language === 'vi' ? 'Đăng nhập / Đăng ký' : 'Sign in / Register'}
                </button>
              )}
            </div>
          ) : (
            <>
              <p className="subtle-text" style={{ fontSize: '0.8rem' }}>
                {language === 'vi' ? 'Đang đăng nhập:' : 'Signed in as:'} <strong>{user.displayName}</strong> ({user.email})
              </p>
              <button
                type="button"
                className="btn btn-secondary btn-sm"
                style={{ alignSelf: 'start' }}
                disabled={busy}
                onClick={() => void cloud('GET')}
              >
                {t(language, 'checkCloud')}
              </button>
            </>
          )}
          {snapshot && (
            <>
              <p className="subtle-text">
                {snapshot.deleted
                  ? 'Deleted'
                  : `${snapshot.games.length} games · rev ${snapshot.revision}`}
              </p>
              <div className="header-actions">
                <button
                  type="button"
                  className="btn btn-secondary btn-sm"
                  disabled={busy || snapshot.games.length === 0}
                  onClick={() => void task(() => merge(snapshot.games))}
                >
                  {t(language, 'mergeCloudToLocal')}
                </button>
                <button
                  type="button"
                  className="btn btn-secondary btn-sm"
                  disabled={busy}
                  onClick={() => void cloud('PUT')}
                >
                  {t(language, 'mergeLocalToCloud')}
                </button>
                {!snapshot.deleted && snapshot.games.length > 0 && !confirmDelete && (
                  <button
                    type="button"
                    className="btn btn-danger btn-sm"
                    disabled={busy}
                    onClick={() => setConfirmDelete(true)}
                  >
                    {t(language, 'deleteCloud')}
                  </button>
                )}
                {confirmDelete && (
                  <button
                    type="button"
                    className="btn btn-danger btn-sm"
                    disabled={busy}
                    onClick={() => void cloud('DELETE')}
                  >
                    {t(language, 'confirmCloudDelete')}
                  </button>
                )}
              </div>
            </>
          )}
        </div>
      </section>

      {message && (
        <p className="status-ok" role="status" style={{ gridColumn: '1 / -1' }}>
          {message}
        </p>
      )}
      {error && (
        <p className="status-alert" role="alert" style={{ gridColumn: '1 / -1' }}>
          {error}
        </p>
      )}
    </div>
  )
}
