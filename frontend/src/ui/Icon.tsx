const PATHS = {
  chev: 'M3 6l5 5 5-5',
  left: 'M10 3L5 8l5 5',
  x: 'M4 4l8 8M12 4l-8 8',
  pen: 'M3 13l1-3.5L10.5 3 13 5.5 6.5 12zM9 4.5L11.5 7',
  bin: 'M3 4.5h10M6 4.5V3h4v1.5M4.5 4.5L5 13h6l.5-8.5',
  ok: 'M3 8.5l3.2 3.2L13 5',
  warn: 'M8 2.2L14.5 13.5h-13zM8 6.5v3.2M8 11.4v.6',
  err: 'M8 1.8a6.2 6.2 0 100 12.4A6.2 6.2 0 008 1.8zM8 4.8v4M8 10.8v.6',
  info: 'M8 1.8a6.2 6.2 0 100 12.4A6.2 6.2 0 008 1.8zM8 7.2v4M8 4.6v.6',
  doc: 'M4 1.8h5.5L12.5 5v9.2H4zM9.2 2v3.3h3.1M6 8.5h4.5M6 11h4.5',
  clip: 'M11.5 5v6.2a3.3 3.3 0 01-6.6 0V4.4a2.2 2.2 0 014.4 0v6.4a1.1 1.1 0 01-2.2 0V5',
  sheet: 'M2.5 3h11v10h-11zM2.5 6.3h11M2.5 9.6h11M6.5 3v10',
}

export type IconName = keyof typeof PATHS

export default function Icon({ name, size = 16 }: { name: IconName; size?: number }) {
  return (
    <svg width={size} height={size} viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="1.6"
      strokeLinejoin="round" strokeLinecap="round" aria-hidden="true" focusable="false" style={{ flex: 'none' }}>
      <path d={PATHS[name]} />
    </svg>
  )
}
