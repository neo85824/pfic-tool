import { TextField, type InputProps } from './Field'

/** An amount in USD, set right as in a column of figures. */
export default function MoneyInput({ className = '', ...rest }: InputProps) {
  return <TextField inputMode="decimal" autoComplete="off" {...rest} className={`num ${className}`} />
}
