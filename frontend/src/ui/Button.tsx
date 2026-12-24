import type { ButtonHTMLAttributes, Ref } from 'react'
import { buttonClass, type ButtonVariant } from './classes'
import Icon, { type IconName } from './Icon'

interface Props extends ButtonHTMLAttributes<HTMLButtonElement> {
  variant?: ButtonVariant
  small?: boolean
  /** Shows a spinner and refuses further presses. */
  busy?: boolean
  ref?: Ref<HTMLButtonElement>
}

export default function Button({ variant, small, busy, className, disabled, children, ...rest }: Props) {
  return (
    <button type="button" {...rest} className={buttonClass(variant, small, className)}
      disabled={disabled || busy} aria-busy={busy || undefined}>
      {busy && <span className="spin" aria-hidden="true" />}
      {children}
    </button>
  )
}

type IconButtonProps = Omit<ButtonHTMLAttributes<HTMLButtonElement>, 'aria-label'> & {
  icon: IconName
  /** What the button does and to what: it has no visible text. */
  label: string
  danger?: boolean
  ref?: Ref<HTMLButtonElement>
}

export function IconButton({ icon, label, danger, className = '', ...rest }: IconButtonProps) {
  return (
    <button type="button" {...rest} aria-label={label} className={`ib ${danger ? 'd' : ''} ${className}`}>
      <Icon name={icon} size={14} />
    </button>
  )
}
