import { useEffect, useRef, useState } from 'react'
import type { AuthUser } from './authClient'
import { IconDownload, IconTrash, IconX } from './Icons'
import { fetchRemoteManifest, fetchRemoteShardBytes, installPack, loadCachedManifest } from './datasetManager'
import type { V5ReleaseManifest } from './datasetManager'
import {
  exportPersonalTrainingBackup,
  importPersonalTrainingBackup,
  loadLastBackupAt,
  previewPersonalTrainingBackup,
} from './puzzleBackup'
import type { TrainingBackupPreview } from './puzzleBackup'
import { generatePuzzles } from './puzzleGenerator'
import type { GenerateReport, GeneratorTheme } from './puzzleGenerator'
import { t } from './i18n'
import { parseLichessCsvWithReport, parsePuzzleJsonWithReport } from './puzzlePack'
import type { PackPuzzle } from './puzzlePack'
import { translateThemeLabel } from './puzzleReview'
import {
  clearIndexedPuzzles,
  getStorageEstimate,
  loadDownloadJobs,
  loadInstalledPacks,
  pinPersonalPuzzle,
  removePackMembershipAndGc,
  requestPersistentStorage,
  saveIndexedPuzzles,
} from './puzzleStore'
import type { DownloadJobRecord, InstalledPackRecord } from './puzzleStore'
import type { Language } from './settings'

type DataCenterTab = 'installed' | 'packs' | 'import' | 'generator' | 'backup'

const GENERATOR_THEMES: GeneratorTheme[] = [
  'Back rank',
  'Mate in 1',
  'Mate in 2',
  'Knight fork',
  'Pin',
  'Skewer',
  'Promotion',
]

function formatBytes(bytes: number | null | undefined): string {
  if (bytes === null || bytes === undefined || !Number.isFinite(bytes)) return '—'
  if (bytes < 1024) return `${bytes} B`
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`
  return `${(bytes / (1024 * 1024)).toFixed(2)} MB`
}

function localizePackState(state: string, lang: Language): string {
  const viMap: Record<string, string> = {
    READY: 'Sẵn sàng',
    PARTIAL: 'Tải dở',
    FAILED: 'Lỗi tải',
    DOWNLOADING: 'Đang tải',
    VERIFYING: 'Đang kiểm tra SHA-256',
    IMPORTING: 'Đang lưu bộ nhớ đệm',
    CANCELLED: 'Đã hủy',
    QUEUED: 'Đang chờ',
  }
  const enMap: Record<string, string> = {
    READY: 'Ready',
    PARTIAL: 'Partial',
    FAILED: 'Failed',
    DOWNLOADING: 'Downloading',
    VERIFYING: 'Verifying SHA-256',
    IMPORTING: 'Saving to cache',
    CANCELLED: 'Cancelled',
    QUEUED: 'Queued',
  }
  return (lang === 'vi' ? viMap[state] : enMap[state]) ?? state
}

interface PuzzleDataCenterProps {
  open: boolean
  lang: Language
  pool: readonly PackPuzzle[]
  catalogLoading?: boolean
  user?: AuthUser | null
  onOpenAuth?: () => void
  solvedCount: number
  attemptedCount: number
  masteredCount: number
  favoriteCount: number
  failedCount: number
  protectedIds: Set<string>
  onClose: () => void
  onReloadPool: () => Promise<void>
}

export function PuzzleDataCenter({
  open,
  lang,
  pool,
  catalogLoading = false,
  user = null,
  onOpenAuth,
  solvedCount,
  attemptedCount,
  masteredCount,
  favoriteCount,
  failedCount,
  protectedIds,
  onClose,
  onReloadPool,
}: PuzzleDataCenterProps) {
  const [tab, setTab] = useState<DataCenterTab>('installed')
  const [installedPacks, setInstalledPacks] = useState<InstalledPackRecord[]>([])
  const [jobs, setJobs] = useState<DownloadJobRecord[]>([])
  const [metaStatus, setMetaStatus] = useState<'loading' | 'ready' | 'error'>('loading')
  const [metaError, setMetaError] = useState('')
  const [storageEst, setStorageEst] = useState<{ usageBytes: number | null; quotaBytes: number | null; persisted: boolean | null }>({
    usageBytes: null,
    quotaBytes: null,
    persisted: null,
  })
  const [manifest, setManifest] = useState<V5ReleaseManifest | null>(() => loadCachedManifest())
  const [manifestStatus, setManifestStatus] = useState('')
  const [busyPackId, setBusyPackId] = useState<string | null>(null)
  const [installProgress, setInstallProgress] = useState<{
    packId: string
    state: string
    completedShards: number
    totalShards: number
    bytesDownloaded: number
  } | null>(null)
  const [confirmLargePackId, setConfirmLargePackId] = useState<string | null>(null)
  const installAbortRef = useRef<AbortController | null>(null)

  // Import state
  const [importText, setImportText] = useState('')
  const [importMsg, setImportMsg] = useState('')
  const [importErr, setImportErr] = useState('')
  const [confirmClear, setConfirmClear] = useState(false)

  // Generator state
  const [genTheme, setGenTheme] = useState<GeneratorTheme>('Back rank')
  const [genLevel, setGenLevel] = useState(3)
  const [genCount, setGenCount] = useState(5)
  const [genSeed, setGenSeed] = useState(42)
  const [genReport, setGenReport] = useState<GenerateReport | null>(null)
  const [genMsg, setGenMsg] = useState('')

  // Backup state
  const [lastBackupAt, setLastBackupAt] = useState<string | null>(() => loadLastBackupAt())
  const [backupMsg, setBackupMsg] = useState('')
  const [backupErr, setBackupErr] = useState('')
  const [pendingBackup, setPendingBackup] = useState<{
    fileName: string
    jsonText: string
    preview: TrainingBackupPreview
    mode: 'merge' | 'replace'
  } | null>(null)

  async function refreshMeta() {
    setMetaStatus('loading')
    try {
      const [packs, dlJobs, est] = await Promise.all([loadInstalledPacks(), loadDownloadJobs(), getStorageEstimate()])
      setInstalledPacks(packs)
      setJobs(dlJobs)
      setStorageEst(est)
      setMetaError('')
      setMetaStatus('ready')
    } catch (err) {
      setMetaError(err instanceof Error ? err.message : lang === 'vi' ? 'Không thể đọc bộ nhớ IndexedDB.' : 'Unable to read IndexedDB storage.')
      setMetaStatus('error')
    }
  }

  useEffect(() => {
    if (!open) return
    void refreshMeta()
  }, [open])

  if (!open) return null

  const sourceBreakdown = pool.reduce<Record<string, number>>((acc, p) => {
    const key = p.provisional ? 'generated' : (p.source ?? 'curated')
    acc[key] = (acc[key] ?? 0) + 1
    return acc
  }, {})

  const totalDownloadedBytes = installedPacks.reduce((sum, p) => sum + (p.compressedBytes || 0), 0)
  const totalDecodedBytes = installedPacks.reduce((sum, p) => sum + (p.decodedBytes || 0), 0)
  const totalInstalledShards = installedPacks.reduce((sum, p) => sum + p.installedShardIds.length, 0)
  const isLoadingCatalog = catalogLoading || metaStatus === 'loading'

  async function runTextImport(raw: string) {
    try {
      const trimmed = raw.trim()
      const report = trimmed.startsWith('[')
        ? parsePuzzleJsonWithReport(trimmed, 1000)
        : parseLichessCsvWithReport(trimmed, 1000)
      if (!report.valid.length) throw new Error(lang === 'vi' ? 'Không tìm thấy câu đố hợp lệ.' : 'No valid puzzles found.')
      const tagged = report.valid.map((p) => ({ ...p, source: p.source ?? ('userImport' as const) }))
      await saveIndexedPuzzles(tagged)
      await onReloadPool()
      const extra =
        report.invalidCount > 0 || report.duplicateCount > 0
          ? lang === 'vi'
            ? ` (bỏ qua ${report.invalidCount} lỗi, ${report.duplicateCount} trùng)`
            : ` (skipped ${report.invalidCount} invalid, ${report.duplicateCount} duplicate)`
          : ''
      setImportMsg(`${t(lang, 'importedPuzzlesMsg')} (+${tagged.length})${extra}`)
      setImportErr('')
      setImportText('')
    } catch (err) {
      setImportMsg('')
      setImportErr(err instanceof Error ? err.message : 'Import failed.')
    }
  }

  async function handleFileImport(file: File) {
    try {
      if (file.size > 15_000_000) {
        throw new Error(
          lang === 'vi'
            ? 'File > 15 MB. Hãy dùng script ETL CLI (npm run puzzles:build-v5) để chia shard.'
            : 'File exceeds 15 MB. Use the streaming ETL CLI (npm run puzzles:build-v5) to shard it.',
        )
      }
      if (file.name.endsWith('.zst')) {
        throw new Error(
          lang === 'vi'
            ? 'File .zst cần xử lý qua ETL offline (npm run puzzles:build-v5 -- --input <file.zst>).'
            : '.zst archives require the offline ETL CLI (npm run puzzles:build-v5 -- --input <file.zst>).',
        )
      }
      const text = await file.text()
      await runTextImport(text)
    } catch (err) {
      setImportMsg('')
      setImportErr(err instanceof Error ? err.message : 'File import failed.')
    }
  }

  async function handleFetchManifest() {
    const apiBaseUrl = import.meta.env.VITE_DATASET_API_BASE_URL as string | undefined
    const publicBaseUrl = import.meta.env.VITE_DATASET_PUBLIC_BASE_URL as string | undefined
    if (!user && !publicBaseUrl) {
      onOpenAuth?.()
      return
    }
    setManifestStatus(lang === 'vi' ? 'Đang tải manifest…' : 'Fetching manifest…')
    try {
      const result = await fetchRemoteManifest({
        apiBaseUrl,
        publicBaseUrl,
        useSessionAuth: Boolean(user),
      })
      setManifest(result.manifest)
      setManifestStatus(
        lang === 'vi'
          ? `Đã tải release ${result.manifest.releaseId} (${result.source}).`
          : `Loaded release ${result.manifest.releaseId} (${result.source}).`,
      )
    } catch (err) {
      setManifestStatus(
        err instanceof Error
          ? err.message
          : lang === 'vi'
            ? 'Chưa cấu hình Cloudflare R2 / endpoint.'
            : 'No R2 dataset endpoint configured.',
      )
    }
  }

  async function handleInstallPack(packId: string, skipConfirm = false) {
    if (!manifest) return
    const packMeta = manifest.packs.find((p) => p.id === packId)
    if (packMeta && packMeta.uniqueCount > 50_000 && !skipConfirm) {
      setConfirmLargePackId(packId)
      return
    }
    setConfirmLargePackId(null)
    const apiBaseUrl = import.meta.env.VITE_DATASET_API_BASE_URL as string | undefined
    const publicBaseUrl = import.meta.env.VITE_DATASET_PUBLIC_BASE_URL as string | undefined
    const controller = new AbortController()
    installAbortRef.current = controller
    setBusyPackId(packId)
    setInstallProgress({
      packId,
      state: 'DOWNLOADING',
      completedShards: 0,
      totalShards: packMeta?.shardIds.length ?? 0,
      bytesDownloaded: 0,
    })
    try {
      const rec = await installPack(packId, manifest, {
        signal: controller.signal,
        onProgress: (p) => setInstallProgress(p),
        fetchShard: async (shard, signal) => {
          if (!user && !publicBaseUrl) {
            throw new Error(lang === 'vi' ? 'Vui lòng đăng nhập để tải gói từ Cloudflare R2.' : 'Please sign in to download R2 packs.')
          }
          return fetchRemoteShardBytes(manifest, shard, {
            apiBaseUrl,
            publicBaseUrl,
            useSessionAuth: Boolean(user),
            signal,
          })
        },
      })
      setManifestStatus(`${rec.name}: ${rec.state}${rec.error ? ` — ${rec.error}` : ''}`)
      await onReloadPool()
      await refreshMeta()
    } catch (err) {
      setManifestStatus(err instanceof Error ? err.message : 'Install failed.')
    } finally {
      installAbortRef.current = null
      setBusyPackId(null)
      setInstallProgress(null)
    }
  }

  async function handleRemovePack(packId: string) {
    const res = await removePackMembershipAndGc(packId, protectedIds)
    setManifestStatus(
      lang === 'vi'
        ? `Đã gỡ gói ${packId} (xóa ${res.deletedCount}, giữ lại/ghim ${res.pinnedCount} câu đang dùng cho SRS/yêu thích).`
        : `Removed pack ${packId} (deleted ${res.deletedCount}, pinned ${res.pinnedCount} protected items).`,
    )
    await onReloadPool()
    await refreshMeta()
  }

  async function handleGenerateAndSave() {
    const existingHashes = new Set(pool.map((p) => p.canonicalHash).filter((h): h is string => Boolean(h)))
    const report = generatePuzzles({
      theme: genTheme,
      level: genLevel,
      count: genCount,
      seed: genSeed,
      existingHashes,
    })
    setGenReport(report)
    if (report.accepted.length > 0) {
      for (const item of report.accepted) {
        await pinPersonalPuzzle(item)
      }
      await onReloadPool()
      setGenMsg(
        lang === 'vi'
          ? `Đã tạo và lưu ${report.accepted.length} câu đố tạm tính (không tính rating). Từ chối: ${report.rejectedCount}, trùng: ${report.duplicateCount}.`
          : `Generated & pinned ${report.accepted.length} provisional unrated puzzles. Rejected: ${report.rejectedCount}, duplicates: ${report.duplicateCount}.`,
      )
    } else {
      setGenMsg(
        lang === 'vi'
          ? 'Không tạo thêm được câu mới trong giới hạn thử.'
          : 'No new valid puzzles generated within budget.',
      )
    }
  }

  async function handleExportBackup() {
    try {
      const backup = await exportPersonalTrainingBackup()
      setLastBackupAt(backup.exportedAt)
      const blob = new Blob([JSON.stringify(backup, null, 2)], { type: 'application/json' })
      const url = URL.createObjectURL(blob)
      const link = document.createElement('a')
      link.href = url
      link.download = `gambit-training-backup-${backup.exportedAt.slice(0, 10)}.json`
      link.click()
      window.setTimeout(() => URL.revokeObjectURL(url), 1000)
      setBackupMsg(
        lang === 'vi'
          ? `Đã xuất bản sao lưu (${backup.attempts.length} lượt thử, ${backup.mistakes.length} SRS, ${backup.personalPuzzles.length} câu cá nhân).`
          : `Exported backup (${backup.attempts.length} attempts, ${backup.mistakes.length} SRS, ${backup.personalPuzzles.length} personal puzzles).`,
      )
      setBackupErr('')
    } catch (err) {
      setBackupErr(err instanceof Error ? err.message : 'Backup export failed.')
    }
  }

  async function handleSelectBackupFile(file: File) {
    try {
      const text = await file.text()
      const preview = previewPersonalTrainingBackup(text)
      setPendingBackup({ fileName: file.name, jsonText: text, preview, mode: 'merge' })
      setBackupErr('')
      setBackupMsg('')
    } catch (err) {
      setPendingBackup(null)
      setBackupErr(err instanceof Error ? err.message : 'Backup preview failed.')
    }
  }

  async function handleConfirmBackupRestore() {
    if (!pendingBackup) return
    try {
      const res = await importPersonalTrainingBackup(pendingBackup.jsonText, undefined, {
        mode: pendingBackup.mode,
      })
      setPendingBackup(null)
      await onReloadPool()
      setBackupMsg(
        lang === 'vi'
          ? `Đã khôi phục (${res.mode === 'replace' ? 'Thay thế' : 'Gộp'}): +${res.mergedAttempts} lượt thử, +${res.mergedMistakes} SRS, +${res.mergedPersonalPuzzles} câu cá nhân (bỏ qua ${res.conflictsSkipped} trùng).`
          : `Restored (${res.mode}): +${res.mergedAttempts} attempts, +${res.mergedMistakes} SRS, +${res.mergedPersonalPuzzles} personal puzzles (skipped ${res.conflictsSkipped} duplicates).`,
      )
      setBackupErr('')
    } catch (err) {
      setBackupErr(err instanceof Error ? err.message : 'Backup restore failed.')
    }
  }

  const tabs: Array<{ id: DataCenterTab; label: string }> = [
    { id: 'installed', label: lang === 'vi' ? 'Kho đã cài' : 'Installed' },
    { id: 'packs', label: lang === 'vi' ? 'Gói dữ liệu' : 'Packs' },
    { id: 'import', label: lang === 'vi' ? 'Nhập file' : 'Import' },
    { id: 'generator', label: lang === 'vi' ? 'Tạo câu đố' : 'Generator' },
    { id: 'backup', label: lang === 'vi' ? 'Lưu trữ & Sao lưu' : 'Storage & Backup' },
  ]

  return (
    <div className="modal-backdrop" onClick={onClose}>
      <div
        className="panel modal-card"
        style={{ maxWidth: '680px', width: '94vw' }}
        role="dialog"
        aria-modal="true"
        aria-label={lang === 'vi' ? 'Kho câu đố & Dữ liệu' : 'Puzzle Data Center'}
        onClick={(e) => e.stopPropagation()}
      >
        <div className="panel-head">
          <h2>{lang === 'vi' ? 'Kho câu đố & Dữ liệu' : 'Puzzle Library & Data Center'}</h2>
          <button
            type="button"
            className="btn btn-ghost btn-icon"
            aria-label={lang === 'vi' ? 'Đóng' : 'Close'}
            onClick={onClose}
          >
            <IconX size={16} />
          </button>
        </div>

        <div className="tab-bar" role="tablist" style={{ padding: '0 1rem', flexWrap: 'wrap' }}>
          {tabs.map((item) => (
            <button
              key={item.id}
              type="button"
              role="tab"
              className="tab-btn"
              aria-selected={tab === item.id}
              onClick={() => setTab(item.id)}
            >
              {item.label}
            </button>
          ))}
        </div>

        <div className="panel-body" style={{ maxHeight: '68vh', overflowY: 'auto' }}>
          {tab === 'installed' && (
            <>
              {metaStatus === 'error' && (
                <div className="status-alert" role="alert" style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: '0.5rem', flexWrap: 'wrap' }}>
                  <span>{metaError}</span>
                  <button type="button" className="btn btn-secondary btn-sm" onClick={() => void refreshMeta()}>
                    {lang === 'vi' ? 'Thử lại' : 'Retry'}
                  </button>
                </div>
              )}
              {isLoadingCatalog && (
                <div className="subtle-text" role="status" style={{ fontSize: '0.8rem' }}>
                  {lang === 'vi' ? 'Đang đọc kho dữ liệu IndexedDB…' : 'Loading IndexedDB catalog…'}
                </div>
              )}
              <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(120px, 1fr))', gap: '0.5rem' }}>
                <div className="stat-card">
                  <span className="stat-label">{lang === 'vi' ? 'Đã cài (duy nhất)' : 'Installed unique'}</span>
                  <strong className="mono">{isLoadingCatalog ? '…' : pool.length.toLocaleString()}</strong>
                </div>
                <div className="stat-card">
                  <span className="stat-label">{lang === 'vi' ? 'Đã giải độc lập' : 'Indep. solved'}</span>
                  <strong className="mono">{solvedCount}</strong>
                </div>
                <div className="stat-card">
                  <span className="stat-label">{lang === 'vi' ? 'Đã thử / Thành thạo' : 'Attempted / Mastered'}</span>
                  <strong className="mono">{attemptedCount} / {masteredCount}</strong>
                </div>
                <div className="stat-card">
                  <span className="stat-label">{lang === 'vi' ? 'Yêu thích / Từng sai' : 'Favorites / Failed'}</span>
                  <strong className="mono">{favoriteCount} / {failedCount}</strong>
                </div>
                <div className="stat-card">
                  <span className="stat-label">{lang === 'vi' ? 'Đã tải (R2)' : 'Downloaded (R2)'}</span>
                  <strong className="mono">{isLoadingCatalog ? '…' : formatBytes(totalDownloadedBytes)}</strong>
                  <span className="subtle-text mono" style={{ fontSize: '0.72rem' }}>
                    {isLoadingCatalog ? '…' : `${totalInstalledShards} ${totalInstalledShards === 1 ? 'shard' : 'shards'}`}
                  </span>
                </div>
                <div className="stat-card">
                  <span className="stat-label">{lang === 'vi' ? 'Bộ nhớ đệm (IndexedDB)' : 'Browser cache (IndexedDB)'}</span>
                  <strong className="mono">
                    {isLoadingCatalog
                      ? '…'
                      : storageEst.usageBytes !== null
                        ? formatBytes(storageEst.usageBytes)
                        : formatBytes(totalDecodedBytes)}
                  </strong>
                  <span className="subtle-text mono" style={{ fontSize: '0.72rem' }}>
                    {isLoadingCatalog
                      ? '…'
                      : storageEst.usageBytes !== null && storageEst.quotaBytes !== null
                        ? `${formatBytes(totalDecodedBytes)} raw / ${formatBytes(storageEst.quotaBytes)} quota`
                        : `${formatBytes(totalDecodedBytes)} raw`}
                  </span>
                </div>
              </div>
              {!isLoadingCatalog && (
                <div className="subtle-text" style={{ fontSize: '0.8rem' }}>
                  {lang === 'vi' ? 'Trạng thái nguồn dữ liệu đang hoạt động:' : 'Active dataset sources:'}{' '}
                  {Object.entries(sourceBreakdown)
                    .map(([src, cnt]) => {
                      const label =
                        src === 'curated'
                          ? lang === 'vi' ? 'Curated cục bộ' : 'Local curated'
                          : src === 'lichess'
                            ? lang === 'vi' ? 'R2 đã cache' : 'Cached R2'
                            : src
                      return `${label}: ${cnt.toLocaleString()}`
                    })
                    .join(' · ')}
                </div>
              )}
              {!isLoadingCatalog && manifest && (
                <div className="subtle-text" style={{ fontSize: '0.8rem' }}>
                  {lang === 'vi'
                    ? `Manifest trên server (${manifest.releaseId}): ${manifest.totalUnique.toLocaleString()} câu có thể tải thêm (${totalInstalledShards > 0 ? `đã cache ${totalInstalledShards} mảnh` : 'chưa tải mảnh nào'}).`
                    : `Remote manifest (${manifest.releaseId}): ${manifest.totalUnique.toLocaleString()} available on server (${totalInstalledShards > 0 ? `${totalInstalledShards} shards cached` : 'no shards cached yet'}).`}
                </div>
              )}
              {installedPacks.length > 0 && (
                <ul className="list-stack">
                  {installedPacks.map((pack) => (
                    <li key={pack.id} className="kv-row" style={{ alignItems: 'center', gap: '0.5rem' }}>
                      <div>
                        <strong>{pack.name}</strong>
                        <div className="subtle-text mono" style={{ fontSize: '0.75rem' }}>
                          {localizePackState(pack.state, lang)} · {pack.installedShardIds.length}/{pack.expectedShardIds.length} shards ·{' '}
                          {formatBytes(pack.compressedBytes)} {lang === 'vi' ? 'tải về' : 'download'} / {formatBytes(pack.decodedBytes)}{' '}
                          {lang === 'vi' ? 'bộ nhớ đệm' : 'cache'}
                        </div>
                      </div>
                      <button type="button" className="btn btn-ghost btn-sm" onClick={() => void handleRemovePack(pack.id)}>
                        {lang === 'vi' ? 'Gỡ gói' : 'Remove'}
                      </button>
                    </li>
                  ))}
                </ul>
              )}
            </>
          )}

          {tab === 'packs' && (
            <>
              <p className="muted-text" style={{ fontSize: '0.82rem' }}>
                {lang === 'vi'
                  ? 'Khi đã đăng nhập, trang Câu đố tự động tải ngầm từng mảnh nhỏ (~5.000 câu) vào bộ nhớ đệm trình duyệt (IndexedDB) theo mức Elo của bạn. Chỉ cần dùng mục này nếu bạn muốn tải trước gói lớn để chơi offline.'
                  : 'When signed in, Training automatically streams small Elo-matched shards (~5,000 puzzles) into your browser cache (IndexedDB) on demand. Use the packs below only to pre-cache larger offline bundles.'}
              </p>
              {!user && !(import.meta.env.VITE_DATASET_PUBLIC_BASE_URL as string | undefined) && (
                <div className="header-actions" style={{ flexWrap: 'wrap' }}>
                  <span className="subtle-text" style={{ fontSize: '0.8rem' }}>
                    {lang === 'vi'
                      ? 'Đăng nhập để tải gói câu đố từ Cloudflare R2.'
                      : 'Sign in to download puzzle packs from Cloudflare R2.'}
                  </span>
                  {onOpenAuth && (
                    <button type="button" className="btn btn-primary btn-sm" onClick={onOpenAuth}>
                      {lang === 'vi' ? 'Đăng nhập / Đăng ký' : 'Sign in / Register'}
                    </button>
                  )}
                </div>
              )}
              <div className="header-actions">
                <button type="button" className="btn btn-secondary btn-sm" onClick={() => void handleFetchManifest()}>
                  {lang === 'vi' ? 'Kiểm tra manifest' : 'Check manifest'}
                </button>
                <span className="subtle-text" style={{ fontSize: '0.78rem' }}>{manifestStatus}</span>
              </div>
              {installProgress && (
                <div className="field" style={{ gap: '0.35rem' }}>
                  <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', fontSize: '0.8rem' }}>
                    <span className="mono">
                      {localizePackState(installProgress.state, lang)}:{' '}
                      {lang === 'vi'
                        ? `đã lưu ${installProgress.completedShards}/${installProgress.totalShards} mảnh`
                        : `${installProgress.completedShards}/${installProgress.totalShards} shards saved`}{' '}
                      · {formatBytes(installProgress.bytesDownloaded)}
                    </span>
                    <button
                      type="button"
                      className="btn btn-ghost btn-sm"
                      onClick={() => installAbortRef.current?.abort()}
                    >
                      {lang === 'vi' ? 'Hủy tải' : 'Cancel'}
                    </button>
                  </div>
                  <div className="progress-track">
                    <div
                      className="progress-fill"
                      style={{
                        width: `${installProgress.totalShards > 0 ? Math.min(100, (installProgress.completedShards / installProgress.totalShards) * 100) : 0}%`,
                      }}
                    />
                  </div>
                </div>
              )}
              {confirmLargePackId && manifest && (
                <div className="coach-card" style={{ display: 'flex', flexDirection: 'column', gap: '0.45rem' }}>
                  <span style={{ fontSize: '0.82rem' }}>
                    {lang === 'vi'
                      ? `Gói này có >50.000 câu đố (${formatBytes(manifest.packs.find((p) => p.id === confirmLargePackId)?.decodedBytes)} khi giải nén chưa tính index IndexedDB). Nên cài Starter Pack (~14.9k câu) trước.`
                      : `This pack contains >50,000 puzzles (${formatBytes(manifest.packs.find((p) => p.id === confirmLargePackId)?.decodedBytes)} decoded before IndexedDB overhead). Consider installing Starter Pack (~14.9k) first.`}
                  </span>
                  <div className="header-actions">
                    <button
                      type="button"
                      className="btn btn-primary btn-sm"
                      onClick={() => void handleInstallPack(confirmLargePackId, true)}
                    >
                      {lang === 'vi' ? 'Vẫn tải gói này' : 'Install anyway'}
                    </button>
                    <button
                      type="button"
                      className="btn btn-ghost btn-sm"
                      onClick={() => setConfirmLargePackId(null)}
                    >
                      {t(lang, 'cancel')}
                    </button>
                  </div>
                </div>
              )}
              {manifest ? (
                <ul className="list-stack">
                  {manifest.packs.map((pack) => {
                    const installed = installedPacks.find((p) => p.id === pack.id && p.releaseId === manifest.releaseId)
                    return (
                      <li key={pack.id} className="kv-row" style={{ alignItems: 'center', gap: '0.5rem' }}>
                        <div>
                          <strong>{pack.label}</strong>
                          <div className="subtle-text mono" style={{ fontSize: '0.75rem' }}>
                            {pack.uniqueCount.toLocaleString()} {lang === 'vi' ? 'câu đố' : 'puzzles'} · {formatBytes(pack.compressedBytes)}{' '}
                            {lang === 'vi' ? 'tải về' : 'download'} / {formatBytes(pack.decodedBytes)}{' '}
                            {lang === 'vi' ? 'bộ nhớ đệm' : 'cache'}
                            {busyPackId === pack.id
                              ? lang === 'vi' ? ' · Đang tải lại…' : ' · Retrying…'
                              : installed
                                ? ` · ${localizePackState(installed.state, lang)}`
                                : ''}
                          </div>
                        </div>
                        <button
                          type="button"
                          className="btn btn-primary btn-sm"
                          disabled={busyPackId === pack.id}
                          onClick={() => void handleInstallPack(pack.id, installed?.state === 'PARTIAL' || installed?.state === 'FAILED')}
                        >
                          {installed?.state === 'PARTIAL' || installed?.state === 'FAILED'
                            ? lang === 'vi' ? 'Thử lại shard lỗi' : 'Retry failed'
                            : installed?.state === 'READY'
                              ? lang === 'vi' ? 'Kiểm tra lại' : 'Verify'
                              : lang === 'vi' ? 'Tải gói' : 'Install'}
                        </button>
                      </li>
                    )
                  })}
                </ul>
              ) : (
                <div className="subtle-text" style={{ fontSize: '0.8rem' }}>
                  {lang === 'vi'
                    ? 'Chưa có kết nối R2/manifest từ xa. Bạn vẫn có thể luyện offline với bộ câu đố đã cài, nhập file CSV/JSON, hoặc tạo câu đố mới.'
                    : 'No remote R2 manifest configured yet. Continue offline with installed puzzles, CSV/JSON import, or the procedural generator.'}
                </div>
              )}
              {jobs.length > 0 && (
                <div className="field">
                  <span>{lang === 'vi' ? 'Lịch sử tác vụ tải & chẩn đoán' : 'Download jobs & diagnostics'}</span>
                  {jobs.slice(0, 5).map((j) => {
                    const errEntries = Object.entries(j.failedShardErrors ?? {})
                    const canRetry = Boolean(manifest && (j.state === 'PARTIAL' || j.state === 'FAILED') && manifest.packs.some((p) => p.id === j.packId))
                    return (
                      <div key={j.jobId} className="coach-card" style={{ display: 'flex', flexDirection: 'column', gap: '0.25rem', padding: '0.5rem 0.65rem' }}>
                        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: '0.5rem', flexWrap: 'wrap' }}>
                          <span className="mono" style={{ fontSize: '0.75rem' }}>
                            <strong>{j.packId}</strong> (
                            {busyPackId === j.packId
                              ? lang === 'vi' ? 'Đang tải lại…' : 'Retrying…'
                              : localizePackState(j.state, lang)}
                            ) — {j.completedShardIds.length} {lang === 'vi' ? 'xong' : 'done'} / {j.failedShardIds.length}{' '}
                            {lang === 'vi' ? 'lỗi' : 'failed'}
                          </span>
                          {canRetry && (
                            <button
                              type="button"
                              className="btn btn-secondary btn-sm"
                              style={{ minHeight: 'auto', padding: '0.15rem 0.5rem', fontSize: '0.72rem' }}
                              disabled={busyPackId === j.packId}
                              onClick={() => void handleInstallPack(j.packId, true)}
                            >
                              {lang === 'vi' ? 'Thử lại' : 'Retry'}
                            </button>
                          )}
                        </div>
                        <span className="subtle-text mono" style={{ fontSize: '0.7rem' }}>
                          {j.releaseId} · {formatBytes(j.bytesDownloaded)}
                          {j.lastAttemptAt ? ` · ${j.lastAttemptAt.slice(0, 19).replace('T', ' ')}` : ''}
                        </span>
                        {j.error && (
                          <span className="status-alert" style={{ fontSize: '0.72rem' }}>{j.error}</span>
                        )}
                        {errEntries.length > 0 && (
                          <div className="subtle-text mono" style={{ fontSize: '0.68rem' }}>
                            {errEntries.slice(0, 3).map(([sid, msg]) => `${sid}: ${msg}`).join(' | ')}
                          </div>
                        )}
                      </div>
                    )
                  })}
                </div>
              )}
            </>
          )}

          {tab === 'import' && (
            <>
              <label className="field">
                <span>{lang === 'vi' ? 'Chọn file (.csv, .json, .jsonl)' : 'Select file (.csv, .json, .jsonl)'}</span>
                <input
                  type="file"
                  className="input"
                  accept=".csv,.json,.jsonl,text/csv,application/json"
                  onChange={(e) => {
                    const file = e.target.files?.[0]
                    e.target.value = ''
                    if (file) void handleFileImport(file)
                  }}
                />
              </label>
              <label className="field">
                <span>{t(lang, 'importPuzzlePack')}</span>
                <textarea
                  className="textarea mono"
                  rows={5}
                  placeholder="PuzzleId,FEN,Moves,Rating,... or JSON array"
                  value={importText}
                  onChange={(e) => setImportText(e.target.value)}
                />
              </label>
              {importErr && <p className="status-alert">{importErr}</p>}
              {importMsg && <p className="status-ok">{importMsg}</p>}
              <div className="header-actions" style={{ justifyContent: 'space-between', flexWrap: 'wrap' }}>
                <button
                  type="button"
                  className="btn btn-primary btn-sm"
                  disabled={!importText.trim()}
                  onClick={() => void runTextImport(importText)}
                >
                  {t(lang, 'importPuzzlesBtn')}
                </button>
                {confirmClear ? (
                  <div className="header-actions">
                    <span className="subtle-text" style={{ fontSize: '0.75rem' }}>
                      {lang === 'vi' ? 'Chỉ xóa câu đã nhập (giữ lịch sử)?' : 'Clear imported only (keep history)?'}
                    </span>
                    <button
                      type="button"
                      className="btn btn-danger btn-sm"
                      onClick={() => {
                        void clearIndexedPuzzles().then(() => onReloadPool())
                        setConfirmClear(false)
                      }}
                    >
                      {lang === 'vi' ? 'Xác nhận xóa' : 'Confirm'}
                    </button>
                    <button type="button" className="btn btn-ghost btn-sm" onClick={() => setConfirmClear(false)}>
                      {t(lang, 'cancel')}
                    </button>
                  </div>
                ) : (
                  <button type="button" className="btn btn-ghost btn-sm" onClick={() => setConfirmClear(true)}>
                    <IconTrash size={14} />
                    {t(lang, 'clearCustomPuzzles')}
                  </button>
                )}
              </div>
            </>
          )}

          {tab === 'generator' && (
            <>
              <p className="muted-text" style={{ fontSize: '0.82rem' }}>
                {lang === 'vi'
                  ? 'Tạo câu đố gốc bằng thuật toán + kiểm định hợp lệ. Mọi câu tự tạo mang nhãn Tạm tính (không tính rating chính thức).'
                  : 'Algorithmic puzzle generator with multi-stage rule validation. Generated items are tagged Provisional (unrated).'}
              </p>
              <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(140px, 1fr))', gap: '0.5rem' }}>
                <label className="field">
                  <span>{lang === 'vi' ? 'Chủ đề' : 'Theme'}</span>
                  <select className="select" value={genTheme} onChange={(e) => setGenTheme(e.target.value as GeneratorTheme)}>
                    {GENERATOR_THEMES.map((th) => (
                      <option key={th} value={th}>{translateThemeLabel(th, lang)}</option>
                    ))}
                  </select>
                </label>
                <label className="field">
                  <span>{lang === 'vi' ? 'Cấp độ (1–10)' : 'Level (1–10)'}</span>
                  <input
                    type="number"
                    className="input mono"
                    min={1}
                    max={10}
                    value={genLevel}
                    onChange={(e) => setGenLevel(Math.max(1, Math.min(10, Number(e.target.value) || 3)))}
                  />
                </label>
                <label className="field">
                  <span>{lang === 'vi' ? 'Số lượng' : 'Count'}</span>
                  <input
                    type="number"
                    className="input mono"
                    min={1}
                    max={25}
                    value={genCount}
                    onChange={(e) => setGenCount(Math.max(1, Math.min(25, Number(e.target.value) || 5)))}
                  />
                </label>
                <label className="field">
                  <span>Seed</span>
                  <input
                    type="number"
                    className="input mono"
                    value={genSeed}
                    onChange={(e) => setGenSeed(Number(e.target.value) || 42)}
                  />
                </label>
              </div>
              <button type="button" className="btn btn-primary btn-sm" style={{ alignSelf: 'start' }} onClick={() => void handleGenerateAndSave()}>
                {lang === 'vi' ? 'Tạo & Lưu câu đố' : 'Generate & Pin'}
              </button>
              {genMsg && <p className="status-ok">{genMsg}</p>}
              {genReport && (
                <div className="subtle-text mono" style={{ fontSize: '0.75rem' }}>
                  accepted={genReport.accepted.length} · attempted={genReport.attemptedCount} · rejected={genReport.rejectedCount} · dup={genReport.duplicateCount} · {genReport.elapsedMs}ms
                </div>
              )}
            </>
          )}

          {tab === 'backup' && (
            <>
              <div className="subtle-text">
                {lang === 'vi' ? 'Dung lượng trình duyệt ước lượng:' : 'Estimated browser storage:'}{' '}
                <strong className="mono">{formatBytes(storageEst.usageBytes)} / {formatBytes(storageEst.quotaBytes)}</strong>
                {storageEst.persisted !== null && (
                  <span> · {storageEst.persisted ? (lang === 'vi' ? 'Đã ghim bền vững' : 'Persistent') : (lang === 'vi' ? 'Có thể bị trình duyệt dọn' : 'Evictable')}</span>
                )}
              </div>
              <div className="subtle-text" style={{ fontSize: '0.8rem' }}>
                {lang === 'vi' ? 'Lần sao lưu cá nhân gần nhất:' : 'Last personal backup:'}{' '}
                <strong className="mono">{lastBackupAt ? lastBackupAt.slice(0, 19).replace('T', ' ') : (lang === 'vi' ? 'Chưa sao lưu' : 'Never')}</strong>
              </div>
              <div className="header-actions" style={{ flexWrap: 'wrap' }}>
                <button type="button" className="btn btn-primary btn-sm" onClick={() => void handleExportBackup()}>
                  <IconDownload size={14} />
                  {lang === 'vi' ? 'Xuất sao lưu luyện tập (JSON)' : 'Export training backup (JSON)'}
                </button>
                <button
                  type="button"
                  className="btn btn-secondary btn-sm"
                  onClick={() => void requestPersistentStorage().then(() => refreshMeta())}
                >
                  {lang === 'vi' ? 'Yêu cầu lưu bền vững' : 'Request persistent storage'}
                </button>
              </div>
              <label className="field">
                <span>{lang === 'vi' ? 'Khôi phục từ file sao lưu luyện tập (.json)' : 'Restore from training backup (.json)'}</span>
                <input
                  type="file"
                  className="input"
                  accept=".json,application/json"
                  onChange={(e) => {
                    const file = e.target.files?.[0]
                    e.target.value = ''
                    if (file) void handleSelectBackupFile(file)
                  }}
                />
              </label>
              {pendingBackup && (
                <div className="coach-card" style={{ display: 'flex', flexDirection: 'column', gap: '0.5rem' }}>
                  <strong style={{ fontSize: '0.85rem' }}>
                    {lang === 'vi' ? 'Xem trước bản sao lưu' : 'Restore preview'}: {pendingBackup.fileName}
                  </strong>
                  <div className="subtle-text mono" style={{ fontSize: '0.75rem' }}>
                    schema v{pendingBackup.preview.schemaVersion} ·{' '}
                    {pendingBackup.preview.exportedAt ? pendingBackup.preview.exportedAt.slice(0, 19).replace('T', ' ') : '—'} ·{' '}
                    {pendingBackup.preview.attemptsCount} attempts · {pendingBackup.preview.mistakesCount} SRS ·{' '}
                    {pendingBackup.preview.personalPuzzlesCount} personal · {pendingBackup.preview.presetsCount} presets
                  </div>
                  <div className="chip-row" role="group" aria-label={lang === 'vi' ? 'Chế độ khôi phục' : 'Restore mode'}>
                    <button
                      type="button"
                      className="chip"
                      aria-pressed={pendingBackup.mode === 'merge'}
                      onClick={() => setPendingBackup((prev) => (prev ? { ...prev, mode: 'merge' } : null))}
                    >
                      {lang === 'vi' ? 'Gộp an toàn (Merge)' : 'Safe merge'}
                    </button>
                    <button
                      type="button"
                      className="chip"
                      aria-pressed={pendingBackup.mode === 'replace'}
                      onClick={() => setPendingBackup((prev) => (prev ? { ...prev, mode: 'replace' } : null))}
                    >
                      {lang === 'vi' ? 'Thay thế dữ liệu luyện tập (Replace)' : 'Replace training data'}
                    </button>
                  </div>
                  {pendingBackup.mode === 'replace' && (
                    <span className="status-alert" style={{ fontSize: '0.76rem' }}>
                      {lang === 'vi'
                        ? 'Cảnh báo: Chế độ Thay thế sẽ xóa lịch sử câu đố/SRS hiện tại và ghi bằng file này (có rollback tự động nếu lỗi).'
                        : 'Warning: Replace mode swaps existing puzzle/SRS history with this file (rolls back automatically on error).'}
                    </span>
                  )}
                  <div className="header-actions">
                    <button type="button" className="btn btn-primary btn-sm" onClick={() => void handleConfirmBackupRestore()}>
                      {lang === 'vi' ? 'Xác nhận khôi phục' : 'Confirm restore'}
                    </button>
                    <button type="button" className="btn btn-ghost btn-sm" onClick={() => setPendingBackup(null)}>
                      {t(lang, 'cancel')}
                    </button>
                  </div>
                </div>
              )}
              {backupMsg && <p className="status-ok">{backupMsg}</p>}
              {backupErr && <p className="status-alert">{backupErr}</p>}
            </>
          )}
        </div>
      </div>
    </div>
  )
}
