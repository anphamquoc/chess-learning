import { appStorage } from './remoteStorage'
export type ThemeMode = 'dark' | 'light'
export type BoardTheme = 'emerald' | 'walnut' | 'slate' | 'midnight'
export type Language = 'vi' | 'en'
export type BoardSize = 'compact' | 'normal' | 'large'

export interface AppSettings {
  theme: ThemeMode
  boardTheme: BoardTheme
  language: Language
  soundEnabled: boolean
  autoQueen: boolean
  showCoordinates: boolean
  defaultEngineDepth: number
  boardSize: BoardSize
}

const STORAGE_KEY = 'gambit-settings:v1'

export const defaultSettings: AppSettings = {
  theme: 'dark',
  boardTheme: 'emerald',
  language: 'vi',
  soundEnabled: true,
  autoQueen: false,
  showCoordinates: true,
  defaultEngineDepth: 8,
  boardSize: 'normal',
}

const validThemes: readonly ThemeMode[] = ['dark', 'light']
const validBoardThemes: readonly BoardTheme[] = ['emerald', 'walnut', 'slate', 'midnight']
const validLanguages: readonly Language[] = ['vi', 'en']
const validBoardSizes: readonly BoardSize[] = ['compact', 'normal', 'large']

export function loadSettings(): AppSettings {
  try {
    const raw = appStorage.getItem(STORAGE_KEY)
    if (!raw) return defaultSettings
    const parsed = JSON.parse(raw) as Partial<AppSettings>
    return {
      theme: parsed.theme && validThemes.includes(parsed.theme) ? parsed.theme : defaultSettings.theme,
      boardTheme:
        parsed.boardTheme && validBoardThemes.includes(parsed.boardTheme)
          ? parsed.boardTheme
          : defaultSettings.boardTheme,
      language:
        parsed.language && validLanguages.includes(parsed.language)
          ? parsed.language
          : defaultSettings.language,
      soundEnabled: typeof parsed.soundEnabled === 'boolean' ? parsed.soundEnabled : defaultSettings.soundEnabled,
      autoQueen: typeof parsed.autoQueen === 'boolean' ? parsed.autoQueen : defaultSettings.autoQueen,
      showCoordinates:
        typeof parsed.showCoordinates === 'boolean' ? parsed.showCoordinates : defaultSettings.showCoordinates,
      defaultEngineDepth:
        typeof parsed.defaultEngineDepth === 'number' &&
        Number.isInteger(parsed.defaultEngineDepth) &&
        parsed.defaultEngineDepth >= 2 &&
        parsed.defaultEngineDepth <= 18
          ? parsed.defaultEngineDepth
          : defaultSettings.defaultEngineDepth,
      boardSize:
        parsed.boardSize && validBoardSizes.includes(parsed.boardSize)
          ? parsed.boardSize
          : defaultSettings.boardSize,
    }
  } catch {
    return defaultSettings
  }
}

export function saveSettings(next: AppSettings): void {
  try {
    appStorage.setItem(STORAGE_KEY, JSON.stringify(next))
  } catch {
    // Ignore storage quota errors in restricted environments.
  }
}

export function applySettingsToDom(settings: AppSettings): void {
  document.documentElement.dataset.theme = settings.theme
  document.documentElement.dataset.boardTheme = settings.boardTheme
  document.documentElement.dataset.boardSize = settings.boardSize
  document.documentElement.lang = settings.language
}
