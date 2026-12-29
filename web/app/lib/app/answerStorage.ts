/**
 * Keeps the last answers on the device, so a page can show them before the line delivers new ones.
 * Every failure is silent: without storage the page only starts empty, as it did before.
 */
export interface StoredAnswer {
  text: string
  at: number
}

const DATABASE = 'vollyai-answers'
/** State and analytics of five matches, and the list. */
const KEPT = 11

let opened: Promise<IDBDatabase | null> | null = null

function open() {
  opened ??= new Promise(resolve => {
    if (typeof indexedDB === 'undefined') return resolve(null)
    try {
      const request = indexedDB.open(DATABASE, 1)
      request.onupgradeneeded = () => {
        request.result.createObjectStore('texts')
        // Times are separate: "still the same" must not write megabytes again.
        request.result.createObjectStore('times')
      }
      request.onsuccess = () => {
        request.result.onversionchange = () => request.result.close()
        resolve(request.result)
      }
      request.onerror = () => resolve(null)
      request.onblocked = () => resolve(null)
    } catch {
      resolve(null)
    }
  })
  return opened
}

function done<T>(request: IDBRequest<T>) {
  return new Promise<T>((resolve, reject) => {
    request.onsuccess = () => resolve(request.result)
    request.onerror = () => reject(request.error)
  })
}

async function stores(mode: IDBTransactionMode) {
  const database = await open()
  if (!database) return null
  const transaction = database.transaction(['texts', 'times'], mode)
  return { texts: transaction.objectStore('texts'), times: transaction.objectStore('times') }
}

export async function readAnswer(key: string): Promise<StoredAnswer | null> {
  try {
    const opened = await stores('readonly')
    if (!opened) return null
    const [text, at] = await Promise.all([
      done<unknown>(opened.texts.get(key)),
      done<unknown>(opened.times.get(key)),
    ])
    return typeof text === 'string' && typeof at === 'number' ? { text, at } : null
  } catch {
    return null
  }
}

/** `text` null: the answer is still the same, only its time moves. */
export async function writeAnswer(key: string, text: string | null, at: number) {
  try {
    const opened = await stores('readwrite')
    if (!opened) return
    if (text !== null) opened.texts.put(text, key)
    opened.times.put(at, key)
    if (text === null) return
    const [keys, times] = await Promise.all([
      done(opened.times.getAllKeys()),
      done<number[]>(opened.times.getAll()),
    ])
    const old = keys
      .map((name, index) => ({ name, at: times[index] ?? 0 }))
      .toSorted((left, right) => right.at - left.at)
      .slice(KEPT)
    for (const { name } of old) {
      opened.texts.delete(name)
      opened.times.delete(name)
    }
  } catch {
    /* A full or closed storage only costs the head start next time. */
  }
}

export async function removeAnswer(key: string) {
  try {
    const opened = await stores('readwrite')
    opened?.texts.delete(key)
    opened?.times.delete(key)
  } catch {
    /* Nothing to do. */
  }
}

/** On logout: the next person at this device must not see the matches. */
export async function clearAnswers() {
  try {
    const opened = await stores('readwrite')
    opened?.texts.clear()
    opened?.times.clear()
  } catch {
    /* Nothing to do. */
  }
}
