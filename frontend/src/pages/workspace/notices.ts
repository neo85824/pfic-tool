import type { CalculationDetail } from '../../api'

export interface ShownNotice {
  severity: 'error' | 'warning'
  title: string
  text: string
}

/** full_result.notices, whatever a stored result has there: objects, plain strings or nothing. */
export function readNotices(result: CalculationDetail | null): ShownNotice[] {
  const raw: unknown = result?.full_result?.notices
  if (!Array.isArray(raw)) return []
  return raw.flatMap((n): ShownNotice[] => {
    if (typeof n === 'string') return n ? [{ severity: 'warning', title: '', text: n }] : []
    if (typeof n?.text !== 'string') return []
    return [{
      severity: n.severity === 'error' ? 'error' : 'warning',
      title: typeof n.title === 'string' ? n.title : '',
      text: n.text,
    }]
  })
}
