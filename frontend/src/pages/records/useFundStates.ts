import { useCallback, useEffect, useRef, useState } from 'react'
import { calcApi, txnsApi } from '../../api'
import { flushDeletes } from '../../lib/deletions'
import { expectData } from '../../lib/errors'
import type { FundLoad, FundState } from './fund'

const AT_ONCE = 4

async function read(holdingId: string): Promise<FundState> {
  await flushDeletes(holdingId) // a deletion still on its way would be read as not done
  const { data } = await calcApi.list(holdingId)
  expectData(Array.isArray(data))
  const result = data.reduce((latest, c) => (!latest || c.tax_year > latest.tax_year ? c : latest), data[0]) ?? null
  if (result) return { result, hasTransactions: true }
  const rows = await txnsApi.list(holdingId)
  expectData(Array.isArray(rows.data))
  return { result: null, hasTransactions: rows.data.length > 0 }
}

/**
 * Where each fund stands, a few at a time, so that a list shows at once and fills in.
 * A fund that cannot be read says so and can be asked for again; the list is unaffected.
 */
export function useFundStates(ids: string[]) {
  const [states, setStates] = useState<Record<string, FundLoad>>({})
  const asked = useRef(new Set<string>())
  const queue = useRef<string[]>([])
  const running = useRef(0)

  const pump = useCallback(function next() {
    while (running.current < AT_ONCE && queue.current.length > 0) {
      const id = queue.current.shift()!
      running.current += 1
      read(id)
        .catch(() => 'failed' as const)
        .then((load) => {
          running.current -= 1
          setStates((was) => ({ ...was, [id]: load }))
          next()
        })
    }
  }, [])

  const wanted = ids.join()
  useEffect(() => {
    for (const id of wanted ? wanted.split(',') : []) {
      if (asked.current.has(id)) continue
      asked.current.add(id)
      queue.current.push(id)
    }
    pump()
  }, [wanted, pump])

  const retry = (id: string) => {
    setStates((was) => ({ ...was, [id]: undefined }))
    queue.current.push(id)
    pump()
  }

  return { states, retry }
}
