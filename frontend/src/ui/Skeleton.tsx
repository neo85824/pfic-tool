/** Holds the place of a figure that is on its way. */
export default function Skeleton({ width = 80 }: { width?: number }) {
  return <span className="sk" style={{ width }} aria-hidden="true" />
}
