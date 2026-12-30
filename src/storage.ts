import type { GameRecord } from './chess'

const databaseName = 'personal-chess'
const databaseVersion = 1
const gameStore = 'games'

let connection: Promise<IDBDatabase> | undefined

function openDatabase(): Promise<IDBDatabase> {
  if (connection) return connection

  const opening = new Promise<IDBDatabase>((resolve, reject) => {
    if (typeof indexedDB === 'undefined') {
      reject(new Error('IndexedDB is unavailable in this browser.'))
      return
    }

    const request = indexedDB.open(databaseName, databaseVersion)
    let blocked = false

    request.onupgradeneeded = () => {
      request.result.createObjectStore(gameStore, { keyPath: 'id' })
    }
    request.onerror = () => reject(request.error ?? new Error('Could not open the games database.'))
    request.onblocked = () => {
      blocked = true
      reject(new Error('Close other chess app tabs to open the games database.'))
    }
    request.onsuccess = () => {
      const database = request.result
      if (blocked) {
        database.close()
        return
      }

      const clearConnection = () => {
        if (connection === opening) connection = undefined
      }
      database.onversionchange = () => {
        database.close()
        clearConnection()
      }
      database.onclose = clearConnection
      resolve(database)
    }
  })

  connection = opening
  void opening.catch(() => {
    if (connection === opening) connection = undefined
  })
  return opening
}

async function withGames<T>(
  mode: IDBTransactionMode,
  useStore: (store: IDBObjectStore) => IDBRequest<T>,
): Promise<T> {
  const database = await openDatabase()

  return new Promise<T>((resolve, reject) => {
    const transaction = database.transaction(gameStore, mode)
    transaction.onabort = () => reject(transaction.error ?? new Error('Could not access saved games.'))
    const request = useStore(transaction.objectStore(gameStore))
    transaction.oncomplete = () => resolve(request.result)
  })
}

export async function loadGames(): Promise<GameRecord[]> {
  const records: GameRecord[] = await withGames('readonly', (store) => store.getAll())
  return records.sort((left, right) => right.updatedAt.localeCompare(left.updatedAt))
}

export async function saveGame(game: GameRecord): Promise<void> {
  await withGames('readwrite', (store) => store.put(game))
}

export async function deleteGame(id: string): Promise<void> {
  await withGames('readwrite', (store) => store.delete(id))
}

export async function mergeSavedGames(incoming: GameRecord[]): Promise<number> {
  const database = await openDatabase()
  return new Promise((resolve, reject) => {
    const transaction = database.transaction(gameStore, 'readwrite')
    const store = transaction.objectStore(gameStore)
    let changed = 0
    for (const candidate of incoming) {
      const request = store.get(candidate.id)
      request.onsuccess = () => {
        const existing: GameRecord | undefined = request.result
        if (!existing || candidate.updatedAt > existing.updatedAt) {
          store.put(candidate)
          changed += 1
        }
      }
    }
    transaction.onabort = () => reject(transaction.error ?? new Error('Could not import games.'))
    transaction.oncomplete = () => resolve(changed)
  })
}
