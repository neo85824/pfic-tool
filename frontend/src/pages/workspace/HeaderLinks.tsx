import { Link } from 'react-router-dom'

export default function HeaderLinks({ onMethodology }: { onMethodology: () => void }) {
  return (
    <>
      <button type="button" className="ul" onClick={onMethodology}>How we calculate</button>
      <Link to="/manual" className="ul">User Manual</Link>
    </>
  )
}
