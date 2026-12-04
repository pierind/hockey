// Hosted planner (accounts, no team admin) or the local tool with everything; decided at build time (vite --mode hosted).
export const HOSTED = import.meta.env.MODE === 'hosted'

// Minimal IndexedDB key-value store. Promises resolve only after the transaction completes.
let opened: Promise<IDBDatabase> | undefined

function open() {
  return (opened ??= new Promise((resolve, reject) => {
    const req = indexedDB.open('hockey-planner', 1)
    req.onupgradeneeded = () => req.result.createObjectStore('kv')
    req.onsuccess = () => resolve(req.result)
    req.onerror = () => reject(req.error)
  }))
}

async function run<T>(mode: IDBTransactionMode, op: (store: IDBObjectStore) => IDBRequest): Promise<T> {
  const db = await open()
  return new Promise((resolve, reject) => {
    const tx = db.transaction('kv', mode)
    const req = op(tx.objectStore('kv'))
    tx.oncomplete = () => resolve(req.result as T)
    tx.onerror = () => reject(tx.error)
    tx.onabort = () => reject(tx.error ?? new Error('Speichervorgang abgebrochen'))
  })
}

export const load = <T>(key: string) => run<T | undefined>('readonly', (s) => s.get(key))
export const store = (key: string, value: unknown) => run<void>('readwrite', (s) => s.put(value, key))
export const remove = (key: string) => run<void>('readwrite', (s) => s.delete(key))

// Every save writes the whole database, so only one tab may work on it; another one waits until that tab is closed.
export const onlyTab = (waiting: () => void) => new Promise<void>((resolve, reject) => {
  if (!navigator.locks) return resolve() // only missing without https
  const timer = setTimeout(waiting, 500)
  navigator.locks.request('hockey-planner', () => {
    clearTimeout(timer)
    resolve()
    return new Promise(() => {}) // held until the tab closes
  }).catch(reject)
})

// Hands a generated file to the browser's download.
export function download(name: string, type: string, text: string) {
  const a = document.createElement('a')
  a.href = URL.createObjectURL(new Blob([text], { type }))
  a.download = name
  a.click()
  setTimeout(() => URL.revokeObjectURL(a.href), 1000)
}
