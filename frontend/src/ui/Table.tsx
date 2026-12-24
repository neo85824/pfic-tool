import type { TableHTMLAttributes } from 'react'

/** Ruled like a form. `num` marks a column of figures, `g` the line-number gutter. */
export default function Table({ className = '', ...rest }: TableHTMLAttributes<HTMLTableElement>) {
  return <table {...rest} className={`t ${className}`} />
}
