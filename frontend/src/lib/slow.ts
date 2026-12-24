import { useSyncExternalStore } from 'react'
import api from '../api'

/** How long a request is out before the page says that the server is slow. */
export const SLOW_AFTER_MS = 5000

const out = new Map<object, number>() // request -> its timer
const late = new Set<object>() // the requests that have been out too long
const listeners = new Set<() => void>()
const tell = () => listeners.forEach((l) => l())

function settled(request: object | undefined) {
  if (!request) return
  window.clearTimeout(out.get(request))
  out.delete(request)
  if (late.delete(request)) tell()
}

api.interceptors.request.use((config) => {
  out.set(config, window.setTimeout(() => { late.add(config); tell() }, SLOW_AFTER_MS))
  return config
})
api.interceptors.response.use(
  (response) => { settled(response.config); return response },
  (error) => { settled(error?.config); return Promise.reject(error) },
)

const subscribe = (l: () => void) => {
  listeners.add(l)
  return () => { listeners.delete(l) }
}

/** True while any request has had no answer for five seconds. */
export function useServerSlow(): boolean {
  return useSyncExternalStore(subscribe, () => late.size > 0)
}
