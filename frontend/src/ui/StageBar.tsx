import Icon from './Icon'

export interface Stage<K extends string> {
  key: K
  label: string
  /** Where this stage stands, in a few words. */
  detail?: string
  done?: boolean
}

interface Props<K extends string> {
  stages: Stage<K>[]
  current: K
  onSelect: (key: K) => void
}

/** The stages of one form. All can be opened at any time. */
export default function StageBar<K extends string>({ stages, current, onSelect }: Props<K>) {
  return (
    <nav className="stages" aria-label="Steps">
      {stages.map((s, i) => (
        <button key={s.key} type="button" aria-current={s.key === current ? 'step' : undefined}
          onClick={() => onSelect(s.key)}>
          <b>
            <span>{i + 1}. </span>
            {s.label}
            {s.done && <Icon name="ok" size={14} />}
          </b>
          {s.detail && <span className="detail">{s.detail}</span>}
        </button>
      ))}
    </nav>
  )
}
