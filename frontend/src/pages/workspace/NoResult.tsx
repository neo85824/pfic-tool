import Button from '../../ui/Button'
import type { Workspace } from './useWorkspace'

/** Steps 4 and 5 without a result: says why there is none to show. `children`: there is simply none. */
export default function NoResult({ ws, children }: { ws: Workspace; children: React.ReactNode }) {
  const { validYear, saved, taxYear } = ws
  if (!validYear) return <p className="sub">Enter a tax year from 1987 to 2099.</p>
  if (!saved.current) return <p className="sub">Loading the saved result…</p>
  if (saved.current.status !== 'error') return children
  return (
    <div>
      <p role="alert">Could not load the saved result for {taxYear}. {saved.current.message}</p>
      <Button variant="primary" className="mt-3" onClick={saved.retry}>Retry</Button>
    </div>
  )
}
