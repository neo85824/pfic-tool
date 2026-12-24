import { useState, type ReactNode } from 'react'
import { parseDate } from '../lib/dates'
import { TextField } from './Field'

interface Props {
  label: ReactNode
  /** The text as typed. */
  value: string
  /** `iso` is null while the text is not a date. */
  onChange: (text: string, iso: string | null) => void
}

const isoOf = (text: string) => {
  const parsed = parseDate(text)
  return 'iso' in parsed ? parsed.iso : null
}

/** A date typed or pasted as 2023-06-30 or 6/30/2023. It is checked when the field is left. */
export default function DateInput({ label, value, onChange }: Props) {
  const [checked, setChecked] = useState(() => value !== '')
  const parsed = parseDate(value)
  const problem = checked && value.trim() !== '' && 'error' in parsed ? parsed : null
  const fix = problem?.fix

  return (
    <TextField
      label={label}
      value={value}
      placeholder="06/30/2023"
      autoComplete="off"
      onChange={(e) => {
        setChecked(false)
        onChange(e.target.value, isoOf(e.target.value))
      }}
      onBlur={() => setChecked(true)}
      error={problem && (
        <>
          {problem.error}
          {fix && (
            <>
              {' '}
              {/* mousedown, not click: leaving the input must not move the button before it is pressed. */}
              <button type="button" className="lk" onMouseDown={(e) => e.preventDefault()}
                onClick={() => onChange(fix, isoOf(fix))}>
                Use {fix}
              </button>
            </>
          )}
        </>
      )}
    />
  )
}
