import type { ReactNode } from 'react'

/** Nothing here yet: what this place is for, and how to start. */
export default function EmptyState({ title, children }: { title: ReactNode; children?: ReactNode }) {
  return (
    <div className="empty">
      <h2 className="h2">{title}</h2>
      {children}
    </div>
  )
}
