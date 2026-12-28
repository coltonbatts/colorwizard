import type { RecordsMap } from './studioArchive'

function database() {
  return new Promise<IDBDatabase>((resolve, reject) => {
    const request = indexedDB.open('colorwizard-artwork', 1)
    request.onupgradeneeded = () =>
      request.result.createObjectStore('originals')
    request.onsuccess = () => resolve(request.result)
    request.onerror = () => reject(request.error)
  })
}
export async function original(key: string) {
  const db = await database()
  try {
    return await new Promise<string | undefined>((resolve, reject) => {
      const read = db.transaction('originals').objectStore('originals').get(key)
      read.onsuccess = () => resolve(read.result)
      read.onerror = () => reject(read.error)
    })
  } finally {
    db.close()
  }
}
// Queue every picture first. A synchronous record failure aborts this transaction.
// If IndexedDB fails to commit, undo the localStorage writes in reverse order.
export async function withImages(images: RecordsMap, write: () => () => void) {
  if (!Object.keys(images).length) {
    write()
    return
  }
  const db = await database()
  try {
    await new Promise<void>((resolve, reject) => {
      const tx = db.transaction('originals', 'readwrite')
      let undo: (() => void) | undefined
      tx.oncomplete = () => resolve()
      tx.onabort = () => {
        try {
          undo?.()
          reject(tx.error ?? Error('Artwork storage unavailable.'))
        } catch (error) {
          reject(error)
        }
      }
      try {
        for (const [key, src] of Object.entries(images))
          tx.objectStore('originals').put(src, key)
        undo = write()
      } catch (error) {
        tx.abort()
        reject(error)
      }
    })
  } finally {
    db.close()
  }
}
