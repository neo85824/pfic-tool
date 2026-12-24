import type { ReactNode } from 'react'

/** A short message at the foot of the screen, with at most one thing to do about it. */
export default function Toast({ children, action }: { children: ReactNode; action?: { label: string; run: () => void } }) {
  return (
    <div className="toast" role="status">
      <span>{children}</span>
      {action && <button type="button" onClick={action.run}>{action.label}</button>}
    </div>
  )
}
