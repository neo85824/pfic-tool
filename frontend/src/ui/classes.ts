export type ButtonVariant = 'primary' | 'default' | 'quiet' | 'danger' | 'danger-solid'

const VARIANT: Record<ButtonVariant, string> = {
  primary: 'pri',
  default: '',
  quiet: 'q',
  danger: 'dan',
  'danger-solid': 'dan pri',
}

/** The look of a button, also for a link that looks like one. */
export function buttonClass(variant: ButtonVariant = 'default', small = false, extra = ''): string {
  return ['btn', VARIANT[variant], small ? 's' : '', extra].filter(Boolean).join(' ')
}
