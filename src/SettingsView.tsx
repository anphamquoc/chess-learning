import type { AuthUser } from './authClient'
import type { GameRecord } from './chess'
import { GameData, loadLastGameBackupMeta } from './GameData'
import { t } from './i18n'
import { IconMoon, IconSun } from './Icons'
import type { AppSettings, BoardTheme } from './settings'

const boardSwatches: Array<{ id: BoardTheme; label: string; light: string; dark: string }> = [
  { id: 'emerald', label: 'Emerald', light: '#e9edcc', dark: '#648f6e' },
  { id: 'walnut', label: 'Walnut', light: '#f0d9b5', dark: '#b58863' },
  { id: 'slate', label: 'Slate', light: '#dce3ea', dark: '#6b7f93' },
  { id: 'midnight', label: 'Midnight', light: '#cbd5e1', dark: '#43566e' },
]

interface SettingsProps {
  settings: AppSettings
  user?: AuthUser | null
  onOpenAuth?: () => void
  onChange: (next: AppSettings) => void
  onUpdateGames: (records: GameRecord[]) => void
}

export function Settings({ settings, user = null, onOpenAuth, onChange, onUpdateGames }: SettingsProps) {
  const lang = settings.language
  const backupMeta = loadLastGameBackupMeta()

  function patch(partial: Partial<AppSettings>) {
    onChange({ ...settings, ...partial })
  }

  return (
    <div className="page-container">
      <div className="page-header">
        <div className="page-title-group">
          <h1 className="page-title">{t(lang, 'settingsTitle')}</h1>
          <p className="page-subtitle">{t(lang, 'settingsSubtitle')}</p>
        </div>
      </div>

      <div className="settings-grid">
        <section className="panel">
          <div className="panel-head">
            <h2>{t(lang, 'appearanceSection')}</h2>
          </div>
          <div className="panel-body">
            <div className="field">
              <span>{t(lang, 'themeModeLabel')}</span>
              <div className="theme-swatches">
                <button
                  type="button"
                  className="btn btn-secondary"
                  aria-pressed={settings.theme === 'dark'}
                  onClick={() => patch({ theme: 'dark' })}
                >
                  <IconMoon size={16} />
                  {t(lang, 'themeDark')}
                </button>
                <button
                  type="button"
                  className="btn btn-secondary"
                  aria-pressed={settings.theme === 'light'}
                  onClick={() => patch({ theme: 'light' })}
                >
                  <IconSun size={16} />
                  {t(lang, 'themeLight')}
                </button>
              </div>
            </div>

            <div className="field">
              <span>{t(lang, 'boardThemeLabel')}</span>
              <div className="board-swatch-grid">
                {boardSwatches.map((swatch) => (
                  <button
                    key={swatch.id}
                    type="button"
                    className="swatch-btn"
                    aria-pressed={settings.boardTheme === swatch.id}
                    onClick={() => patch({ boardTheme: swatch.id })}
                  >
                    <span className="swatch-mini-board" aria-hidden="true">
                      <span style={{ background: swatch.light }} />
                      <span style={{ background: swatch.dark }} />
                      <span style={{ background: swatch.dark }} />
                      <span style={{ background: swatch.light }} />
                    </span>
                    <span>{swatch.label}</span>
                  </button>
                ))}
              </div>
            </div>

            <div className="field">
              <span>{t(lang, 'languageLabel')}</span>
              <div className="theme-swatches">
                <button
                  type="button"
                  className="btn btn-secondary"
                  aria-pressed={settings.language === 'vi'}
                  onClick={() => patch({ language: 'vi' })}
                >
                  Tiếng Việt
                </button>
                <button
                  type="button"
                  className="btn btn-secondary"
                  aria-pressed={settings.language === 'en'}
                  onClick={() => patch({ language: 'en' })}
                >
                  English
                </button>
              </div>
            </div>
          </div>
        </section>

        <section className="panel">
          <div className="panel-head">
            <h2>{t(lang, 'gameplaySection')}</h2>
          </div>
          <div className="panel-body">
            <label className="toggle-row">
              <span>{t(lang, 'soundLabel')}</span>
              <input
                type="checkbox"
                className="switch-input"
                checked={settings.soundEnabled}
                onChange={(e) => patch({ soundEnabled: e.target.checked })}
              />
            </label>
            <label className="toggle-row">
              <span>{t(lang, 'autoQueenLabel')}</span>
              <input
                type="checkbox"
                className="switch-input"
                checked={settings.autoQueen}
                onChange={(e) => patch({ autoQueen: e.target.checked })}
              />
            </label>
            <label className="toggle-row">
              <span>{t(lang, 'coordsLabel')}</span>
              <input
                type="checkbox"
                className="switch-input"
                checked={settings.showCoordinates}
                onChange={(e) => patch({ showCoordinates: e.target.checked })}
              />
            </label>
            <label className="field">
              {t(lang, 'defaultDepthLabel')}
              <select
                className="select"
                value={settings.defaultEngineDepth}
                onChange={(e) => patch({ defaultEngineDepth: Number(e.target.value) })}
              >
                {[4, 6, 8, 10, 12, 14].map((depth) => (
                  <option key={depth} value={depth}>
                    Depth {depth}
                  </option>
                ))}
              </select>
            </label>
          </div>
        </section>
      </div>

      <GameData embedded language={lang} user={user} onOpenAuth={onOpenAuth} onUpdate={onUpdateGames} />

      <section className="panel" aria-labelledby="data-ownership-heading">
        <div className="panel-head">
          <h2 id="data-ownership-heading">
            {lang === 'vi' ? 'Quyền sở hữu & Đồng bộ dữ liệu' : 'Data Ownership & Sync Matrix'}
          </h2>
        </div>
        <div className="panel-body">
          <div style={{ overflowX: 'auto' }}>
            <table className="ownership-table">
              <thead>
                <tr>
                  <th>{lang === 'vi' ? 'Loại dữ liệu' : 'Data Domain'}</th>
                  <th>{lang === 'vi' ? 'Nơi lưu chính' : 'Primary Store'}</th>
                  <th>{lang === 'vi' ? 'Quy tắc đồng bộ / xung đột' : 'Sync & Conflict Rule'}</th>
                </tr>
              </thead>
              <tbody>
                <tr>
                  <td><strong>{lang === 'vi' ? 'Ván đấu' : 'Games'}</strong></td>
                  <td className="mono">
                    {lang === 'vi'
                      ? 'IndexedDB (cục bộ, chính) · /api/sync (sao lưu thủ công tùy chọn)'
                      : 'IndexedDB (local, primary) · /api/sync (optional manual backup)'}
                  </td>
                  <td>
                    {lang === 'vi'
                      ? `Lưu bền vững trên thiết bị (IndexedDB). Sao lưu đám mây thủ công (/api/sync) merge theo updatedAt + revision guard; tách biệt với đồng bộ tiến độ tự động. (${
                          backupMeta
                            ? `Sao lưu gần nhất: Rev ${backupMeta.revision} · ${backupMeta.count} ván`
                            : 'Chưa sao lưu đám mây'
                        })`
                      : `Persisted locally on device (IndexedDB). Optional manual cloud backup (/api/sync) merges by updatedAt with revision guard; separate from auto progress sync. (${
                          backupMeta
                            ? `Last backup: Rev ${backupMeta.revision} · ${backupMeta.count} games`
                            : 'Not backed up to cloud yet'
                        })`}
                  </td>
                </tr>
                <tr>
                  <td><strong>{lang === 'vi' ? 'Tiến độ câu đố & SRS' : 'Puzzle Progress & SRS'}</strong></td>
                  <td className="mono">{lang === 'vi' ? 'PostgreSQL (/api/progress)' : 'PostgreSQL (/api/progress)'}</td>
                  <td>{lang === 'vi' ? 'Idempotent theo attemptId; không cộng điểm Elo hai lần.' : 'Idempotent by attemptId; never double-rates.'}</td>
                </tr>
                <tr>
                  <td><strong>{lang === 'vi' ? 'Sổ tay, Khai cuộc & Cài đặt' : 'Notes, Repertoire & Settings'}</strong></td>
                  <td className="mono">{lang === 'vi' ? 'PostgreSQL (user_state_kv)' : 'PostgreSQL (user_state_kv)'}</td>
                  <td>{lang === 'vi' ? 'Tự đồng bộ khi đăng nhập; khách chỉ giữ tạm trong RAM phiên.' : 'Auto-synced when signed in; session RAM for guests.'}</td>
                </tr>
                <tr>
                  <td><strong>{lang === 'vi' ? 'Kho câu đố R2' : 'R2 Puzzle Catalog'}</strong></td>
                  <td className="mono">{lang === 'vi' ? 'Cloudflare R2 → IndexedDB' : 'Cloudflare R2 → IndexedDB'}</td>
                  <td>{lang === 'vi' ? 'Cache chỉ đọc, xác thực SHA-256, chạy offline sau khi tải.' : 'Read-only cache, SHA-256 verified, works offline.'}</td>
                </tr>
                <tr>
                  <td><strong>{lang === 'vi' ? 'Sao lưu thủ công' : 'Manual Backups'}</strong></td>
                  <td className="mono">{lang === 'vi' ? 'File JSON trên máy' : 'Local JSON files'}</td>
                  <td>{lang === 'vi' ? 'Xem trước số lượng, chọn Gộp/Thay thế, rollback tự động nếu lỗi.' : 'Preview counts, choose Merge/Replace, auto-rollback on error.'}</td>
                </tr>
              </tbody>
            </table>
          </div>
          <p className="subtle-text mono" data-testid="app-build-id" style={{ fontSize: '0.72rem', margin: '0.5rem 0 0' }}>
            {lang === 'vi' ? `Phiên bản build: ${__APP_BUILD_ID__}` : `Build: ${__APP_BUILD_ID__}`}
          </p>
        </div>
      </section>
    </div>
  )
}
