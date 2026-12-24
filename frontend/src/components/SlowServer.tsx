import { SERVER_SLOW } from '../lib/errors'
import { useServerSlow } from '../lib/slow'

/** Says why nothing has happened yet, on every page. It takes no clicks and goes with the answer. */
export default function SlowServer() {
  const slow = useServerSlow()
  return (
    <div className="slow" role="status" aria-label="Server">
      {slow && <p>{SERVER_SLOW}</p>}
    </div>
  )
}
