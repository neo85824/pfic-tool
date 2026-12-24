import type { ReactNode } from 'react'
import { Link } from 'react-router-dom'
import HeaderLinks from '../workspace/HeaderLinks'

/** The head of the pages above a holding. `links`: room for them here rather than at the foot. */
export default function PageHeader({ links, onMethodology, children }: {
  links: boolean
  onMethodology: () => void
  children: ReactNode
}) {
  return (
    <header className="head">
      <Link to="/" className="brand"><b>Form 8621</b><span>PFIC §1291 calculator</span></Link>
      <div className="who">{children}</div>
      <div className="util">{links && <HeaderLinks onMethodology={onMethodology} />}</div>
    </header>
  )
}
