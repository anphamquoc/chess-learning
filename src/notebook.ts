import { appStorage } from './remoteStorage'
export interface ChessNote {
  id: string
  title: string
  body: string
  fen?: string
  tags: string[]
  favorite: boolean
  updatedAt: number
}

const KEY_PREFIX = 'gambit-notes:v1:'

export function loadNotes(storage: Storage = appStorage): ChessNote[] {
  const notes: ChessNote[] = []
  try {
    for (let i = 0; i < storage.length; i += 1) {
      const key = storage.key(i)
      if (!key?.startsWith(KEY_PREFIX)) continue
      const raw = storage.getItem(key)
      if (!raw) continue
      try {
        const note = JSON.parse(raw) as ChessNote
        if (note && typeof note.id === 'string' && typeof note.title === 'string') notes.push(note)
      } catch {
        // Ignore corrupt note.
      }
    }
  } catch {
    return []
  }
  return notes.sort((a, b) => Number(b.favorite) - Number(a.favorite) || b.updatedAt - a.updatedAt)
}

export function saveNote(note: ChessNote, storage: Storage = appStorage): void {
  try {
    storage.setItem(KEY_PREFIX + note.id, JSON.stringify(note))
  } catch {
    // Ignore quota errors.
  }
}

export function deleteNote(id: string, storage: Storage = appStorage): void {
  try {
    storage.removeItem(KEY_PREFIX + id)
  } catch {
    // Ignore.
  }
}
