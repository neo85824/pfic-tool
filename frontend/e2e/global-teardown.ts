import { rmSync } from 'node:fs'

/** Removes the temporary database of this run. */
export default function globalTeardown() {
  const db = process.env.PFIC_E2E_DB
  if (!db) return
  for (const suffix of ['', '-wal', '-shm', '-journal']) {
    try {
      rmSync(db + suffix, { force: true })
    } catch {
      // Windows keeps the file locked while the API is still running.
    }
  }
}
