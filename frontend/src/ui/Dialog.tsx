import { useEffect, useId, useRef, type ReactNode, type RefObject } from 'react'

interface Props {
  /** The heading. Leave it out, and give `label` or `labelledBy`, to draw your own. */
  title?: ReactNode
  label?: string
  labelledBy?: string
  /** Escape, or a click outside when `light` is set. */
  onClose: () => void
  /** A click outside closes it: only for a dialog that loses nothing. */
  light?: boolean
  /** Where focus goes afterwards, when what had it before is gone. */
  fallbackFocus?: RefObject<HTMLElement | null>
  className?: string
  children: ReactNode
}

/** A modal dialog. Mount it to open it, unmount it to close: focus goes back to where it was. */
export default function Dialog({ title, label, labelledBy, onClose, light, fallbackFocus, className = 'dlg', children }: Props) {
  const ref = useRef<HTMLDialogElement>(null)
  const titleId = useId()

  useEffect(() => {
    const dialog = ref.current!
    const before = document.activeElement as HTMLElement | null
    const fallback = fallbackFocus
    if (!dialog.open) dialog.showModal()
    // Not `autoFocus`: React applies it before the dialog is open, which does nothing.
    dialog.querySelector<HTMLElement>('[data-autofocus]')?.focus()
    // The page behind must not scroll.
    const overflow = document.documentElement.style.overflow
    document.documentElement.style.overflow = 'hidden'
    return () => {
      document.documentElement.style.overflow = overflow
      dialog.close()
      if (before?.isConnected && before !== document.body) before.focus()
      else fallback?.current?.focus()
    }
  }, [fallbackFocus])

  return (
    <dialog
      ref={ref}
      className={className}
      aria-label={label}
      aria-labelledby={title ? titleId : labelledBy}
      // Escape: the owner of the dialog closes it, by unmounting it.
      onCancel={(e) => {
        e.preventDefault()
        onClose()
      }}
      // The browser can close a dialog by itself on a second Escape. The event arrives late, so
      // one for a dialog that is open again (development mode mounts twice) is ignored.
      onClose={() => {
        if (!ref.current?.open) onClose()
      }}
      onClick={(e) => {
        if (light && e.target === ref.current) onClose()
      }}
    >
      {title && <h2 id={titleId}>{title}</h2>}
      {children}
    </dialog>
  )
}
