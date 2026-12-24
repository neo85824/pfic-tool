import { useEffect, useRef } from 'react'
import { Link } from 'react-router-dom'
import { IconButton } from '../../ui/Button'

interface Props {
  kind: 'client' | 'holding'
  name: string
  to: string
  editing: boolean
  value: string
  onValue: (value: string) => void
  onStart: () => void
  onSave: () => void
  onCancel: () => void
  /** Leave out to hide both actions, as while selecting. */
  onDelete?: () => void
}

/**
 * A record's name, leading to the record, with rename in place and delete beside it.
 * Enter or leaving the field saves; Escape does not.
 */
export default function RecordName(props: Props) {
  const { kind, name, to, editing, value, onValue, onStart, onSave, onCancel, onDelete } = props
  const rename = useRef<HTMLButtonElement>(null)
  const returnFocus = useRef(false) // after the keyboard ended the rename, not after a click elsewhere

  useEffect(() => {
    if (editing || !returnFocus.current) return
    returnFocus.current = false
    rename.current?.focus()
  }, [editing])

  if (editing) {
    return (
      <input
        autoFocus
        className="in rename"
        aria-label={`New name for ${name}`}
        value={value}
        onChange={(e) => onValue(e.target.value)}
        onBlur={onSave}
        onClick={(e) => e.stopPropagation()}
        onKeyDown={(e) => {
          if (e.nativeEvent.isComposing) return // Enter that only picks a character
          if (e.key === 'Enter') { returnFocus.current = true; onSave() }
          if (e.key === 'Escape') { returnFocus.current = true; onCancel() }
        }}
      />
    )
  }
  return (
    <span className="record">
      <Link to={to} className="rname" data-record onClick={(e) => e.stopPropagation()}>{name}</Link>
      {onDelete && (
        <span className="ractions" onClick={(e) => e.stopPropagation()}>
          <IconButton ref={rename} icon="pen" label={`Rename ${name}`} title={`Rename ${kind}`} onClick={onStart} />
          <IconButton icon="bin" danger label={`Delete ${name}`} title={`Delete ${kind}`} onClick={onDelete} />
        </span>
      )}
    </span>
  )
}
