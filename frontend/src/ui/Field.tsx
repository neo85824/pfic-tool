import { useId, type InputHTMLAttributes, type ReactNode, type Ref } from 'react'
import Icon from './Icon'

/** What the control inside a field needs so that its label and message are announced. */
export interface ControlProps {
  id: string
  'aria-invalid'?: true
  'aria-describedby'?: string
}

interface Props {
  label: ReactNode
  error?: ReactNode
  className?: string
  children: (control: ControlProps) => ReactNode
}

export default function Field({ label, error, className = '', children }: Props) {
  const id = useId()
  const messageId = `${id}-error`
  return (
    <div className={`f ${className}`}>
      <label htmlFor={id}>{label}</label>
      {children({ id, ...(error ? { 'aria-invalid': true, 'aria-describedby': messageId } : {}) })}
      {error && (
        <div className="msg e" id={messageId}>
          <Icon name="err" />
          <span>{error}</span>
        </div>
      )}
    </div>
  )
}

export type InputProps = InputHTMLAttributes<HTMLInputElement> & {
  label: ReactNode
  error?: ReactNode
  fieldClass?: string
  ref?: Ref<HTMLInputElement>
}

export function TextField({ label, error, fieldClass, className = '', ...rest }: InputProps) {
  return (
    <Field label={label} error={error} className={fieldClass}>
      {(control) => <input {...rest} {...control} className={`in ${className}`} />}
    </Field>
  )
}
