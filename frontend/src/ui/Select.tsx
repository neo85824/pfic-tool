import type { ReactNode, Ref, SelectHTMLAttributes } from 'react'
import Field from './Field'

type Props = SelectHTMLAttributes<HTMLSelectElement> & {
  label: ReactNode
  fieldClass?: string
  ref?: Ref<HTMLSelectElement>
}

export default function Select({ label, fieldClass, className = '', children, ...rest }: Props) {
  return (
    <Field label={label} className={fieldClass}>
      {(control) => (
        <select {...rest} {...control} className={`in ${className}`}>
          {children}
        </select>
      )}
    </Field>
  )
}
