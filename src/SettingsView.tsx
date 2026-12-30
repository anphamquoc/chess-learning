import type { AuthUser } from './authClient'
import type { GameRecord } from './chess'
import { GameData } from './GameData'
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
    </div>
  )
}
