import Notice from '../../ui/Notice'
import type { ShownNotice } from './notices'

export default function Notices({ notices }: { notices: ShownNotice[] }) {
  return notices.map((n, i) => (
    <Notice key={i} kind={n.severity} title={n.title || undefined}>
      <p>{n.text}</p>
    </Notice>
  ))
}
