import type { HTMLAttributes, ReactNode } from 'react'
import Icon, { type IconName } from './Icon'

export type NoticeKind = 'error' | 'warning' | 'info' | 'ok'

const LOOK: Record<NoticeKind, [className: string, icon: IconName]> = {
  error: ['e', 'err'],
  warning: ['w', 'warn'],
  info: ['i', 'info'],
  ok: ['o', 'ok'],
}

type Props = Omit<HTMLAttributes<HTMLDivElement>, 'title'> & {
  kind: NoticeKind
  title?: ReactNode
  actions?: ReactNode
}

export default function Notice({ kind, title, actions, children, className = '', ...rest }: Props) {
  const [look, icon] = LOOK[kind]
  return (
    <div {...rest} className={`note ${look} ${className}`}>
      <Icon name={icon} />
      {title && <h3>{title}</h3>}
      {children && <div>{children}</div>}
      {actions && <div className="do">{actions}</div>}
    </div>
  )
}
