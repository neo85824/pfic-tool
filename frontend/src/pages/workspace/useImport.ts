/** Rows from a CSV file or a paste: looked over first, then saved. */
import { useRef, useState, type RefObject } from 'react'
import { txnsApi, type CsvPreview, type CsvRow, type Transaction } from '../../api'
import { earliestDate, replacedFrom } from '../../lib/changeDates'
import { draftFile, parsePaste, type CellName, type DraftRow } from '../../lib/draftRows'
import { errorMessage, noAnswer, NO_ANSWER_SAVE, UNREADABLE } from '../../lib/errors'
import { plural } from '../../lib/format'

export interface Review {
  source: 'file' | 'paste'
  name: string
  /** The chosen file, sent as it is while no row has been changed. */
  file: File | null
  rows: DraftRow[]
  /** The server's reading of the rows as they are now, or were a moment ago. */
  checked: CsvPreview
  fileNotes: string[]
  mode: 'replace' | 'append'
  /** What to do with rows the holding has already. Nothing is assumed. */
  duplicates: '' | 'add' | 'skip'
}

/** The question before an import that removes rows or leaves some of the file out. */
function replaceQuestion({ valid_rows, existing_rows, errors }: CsvPreview, fileName: string): string {
  const question = `Replace the ${plural(existing_rows, 'transaction')} of this holding with ${plural(valid_rows, 'row')} from ${fileName}?`
  if (errors.length === 0) return question
  return `${question}\n${plural(errors.length, 'row')} will be left out: ${errors.slice(0, 3).join('\n')}`
}

const draftOf = (r: CsvRow): DraftRow => ({
  line: r.row,
  skipped: false,
  cells: {
    date: r.raw.txn_date ?? '', type: r.raw.txn_type ?? '', units: r.raw.units ?? '',
    amount: r.raw.total_value_usd ?? '', notes: r.notes ?? '',
  },
  // More columns than the header: what was read may not be what was meant.
  broken: r.errors.find((e) => e.field === 'row')?.message,
})

export const alreadyThere = (checked: CsvPreview) => checked.rows?.filter((r) => r.exists && !r.errors.length).length ?? 0

const noRows = (checked: CsvPreview) =>
  `Import failed: No usable rows, so nothing was changed. ${checked.errors.slice(0, 5).join(' ')}`

interface Options {
  holdingId: string
  /** The list as it is before the import. */
  txns: Transaction[]
  /** False once the page is left: an import then asks and changes nothing. */
  onPage: RefObject<boolean>
  /** Sends what is waiting to be deleted. False when that failed. */
  settle: () => Promise<boolean>
  changed: (from: string) => void
  load: () => Promise<unknown>
  setError: (message: string) => void
}

export function useImport({ holdingId, txns, onPage, settle, changed, load, setError }: Options) {
  const [review, setReview] = useState<Review | null>(null)
  const [csvStatus, setCsvStatus] = useState('')
  const [csvNotes, setCsvNotes] = useState<string[]>([])
  const [problem, setProblem] = useState('') // something to notice in the review
  const busy = useRef(false)
  const [importing, setImporting] = useState(false)
  const latest = useRef(0) // only the last check of the rows counts

  const exclusive = async (work: () => Promise<void>) => {
    if (busy.current) return
    busy.current = true
    setImporting(true)
    setError('')
    setProblem('')
    try {
      await work()
    } finally {
      busy.current = false
      setImporting(false)
    }
  }

  // Anything but the expected answer stops the import before it starts.
  const preview = async (file: File): Promise<CsvPreview> => {
    const { data } = await txnsApi.previewCsv(holdingId, file)
    if (typeof data?.valid_rows !== 'number' || typeof data.existing_rows !== 'number' || !Array.isArray(data.errors)) {
      throw new Error('unreadable')
    }
    return data
  }

  const fileOf = (r: Review, rows = r.rows) => r.file ?? draftFile(rows, r.name, r.source === 'paste')

  /** True when the server answered that it saved the rows. */
  const send = async (r: Review, file: File, checked: CsvPreview): Promise<boolean> => {
    setCsvStatus('Uploading…')
    const there = alreadyThere(checked)
    // The earliest date the import touches, taken before it is sent.
    const usable = checked.rows?.filter((row) => !row.errors.length)
    const from = !usable ? ''
      : r.mode === 'replace' ? replacedFrom(txns, usable)
        : earliestDate(usable.filter((row) => !(row.exists && r.duplicates === 'skip')).map((row) => row.txn_date))
    try {
      const params = r.mode === 'append' ? { mode: 'append' as const, duplicates: r.duplicates || undefined } : undefined
      const { data } = await txnsApi.importCsv(holdingId, file, params)
      const { imported, skipped, errors, duplicates } = data
      if (typeof imported !== 'number') throw new Error('unreadable')
      changed(from)
      const left = skipped + r.rows.filter((row) => row.skipped).length
      const again = !duplicates ? ''
        : r.duplicates === 'skip' ? `, ${duplicates} already entered and left out`
          : `, ${duplicates} of them entered a second time`
      setCsvNotes(r.fileNotes)
      setCsvStatus(`✓ Imported ${imported} rows${left ? `, ${left} skipped` : ''}${again}${errors?.length ? ` — ${errors[0]}` : ''}`)
      return true
    } catch (err) {
      if (noAnswer(err)) {
        changed(from)
        setCsvStatus('')
        setError(NO_ANSWER_SAVE)
        setReview(null) // the list says what was saved
      } else {
        setCsvStatus('Import failed: ' + errorMessage(err, UNREADABLE))
        // Keep what was typed or pasted here; a chosen file is simply chosen again.
        if (r.file) setReview(null)
        else setReview({ ...r, checked: there ? checked : r.checked })
      }
      return false
    } finally {
      await load() // also after a failure: show what the server has now
    }
  }

  /** Replacing: what is removed is asked about first, with the numbers as they are at that moment. */
  const replace = async (r: Review, file: File, first: CsvPreview): Promise<void> => {
    let checked = first
    for (;;) {
      if (!onPage.current) return
      const { valid_rows, existing_rows, errors } = checked
      if (valid_rows === 0) {
        setCsvNotes(checked.notes ?? [])
        setCsvStatus(noRows(checked))
        return
      }
      if (existing_rows === 0 && errors.length === 0) break
      if (!window.confirm(replaceQuestion(checked, r.name))) {
        setReview(null)
        setCsvStatus('')
        await load()
        return
      }
      // The list can have changed, in another tab, while the question was open: then ask again.
      const again = await preview(file)
      const same = again.existing_rows === existing_rows && again.valid_rows === valid_rows
        && again.errors.length === errors.length
      checked = again
      if (same) break
    }
    if (await send(r, file, checked)) setReview(null)
  }

  const openFile = (file: File) => exclusive(async () => {
    setReview(null)
    setCsvNotes([])
    setCsvStatus('Checking…')
    latest.current += 1
    try {
      if (!(await settle())) return setCsvStatus('')
      const checked = await preview(file)
      if (!onPage.current) return
      const next: Review = {
        source: 'file', name: file.name, file, rows: checked.rows?.map(draftOf) ?? [], checked,
        fileNotes: checked.notes ?? [], mode: 'replace', duplicates: '',
      }
      if (!checked.rows) return await replace(next, file, checked) // nothing to show row by row
      setReview(next)
      setCsvStatus(checked.valid_rows === 0 ? noRows(checked) : '')
    } catch (err) {
      setCsvStatus('Import failed: ' + errorMessage(err, UNREADABLE))
    }
  })

  const openPaste = (text: string) => {
    const rows = parsePaste(text)
    if (rows.length === 0) return
    exclusive(async () => {
      setReview(null)
      setCsvNotes([])
      setCsvStatus('Checking…')
      latest.current += 1
      try {
        if (!(await settle())) return setCsvStatus('')
        const checked = await preview(draftFile(rows, 'pasted rows', true))
        if (!checked.rows) return setCsvStatus('Paste failed: the server cannot add rows in one go yet.')
        setReview({ source: 'paste', name: 'pasted rows', file: null, rows, checked, fileNotes: [], mode: 'append', duplicates: '' })
        setCsvStatus('')
      } catch (err) {
        setCsvStatus('Paste failed: ' + errorMessage(err, UNREADABLE))
      }
    })
  }

  /** After a cell was typed or a row skipped: ask what the server now makes of the rows. */
  const check = async (rows: DraftRow[]) => {
    if (!review) return
    const mine = ++latest.current
    try {
      const checked = await preview(draftFile(rows, review.name, review.source === 'paste'))
      if (mine !== latest.current) return
      setReview((r) => r && { ...r, checked, duplicates: alreadyThere(checked) === alreadyThere(r.checked) ? r.duplicates : '' })
      setCsvStatus('')
      setProblem('')
    } catch (err) {
      if (mine === latest.current) setProblem('The rows could not be checked. ' + errorMessage(err, UNREADABLE))
    }
  }

  const changeRows = (line: number, next: (row: DraftRow) => DraftRow) => {
    const rows = review?.rows.map((r) => (r.line === line ? next(r) : r)) ?? []
    setReview((r) => r && { ...r, rows, file: null })
    return rows
  }
  const edit = (line: number, cell: CellName, value: string) => {
    changeRows(line, (r) => ({ ...r, broken: undefined, cells: { ...r.cells, [cell]: value } }))
  }
  const skip = (line: number, skipped: boolean) => check(changeRows(line, (r) => ({ ...r, skipped })))
  const recheck = () => check(review?.rows ?? [])

  const commit = () => {
    const r = review
    if (!r) return
    exclusive(async () => {
      latest.current += 1
      try {
        if (!(await settle())) return
        const file = fileOf(r)
        const checked = await preview(file)
        if (!onPage.current) return
        setCsvStatus('')
        if (r.mode === 'replace') return await replace(r, file, checked)
        const there = alreadyThere(checked)
        if (checked.existing_rows !== r.checked.existing_rows || (there > 0 && !r.duplicates) || checked.valid_rows === 0) {
          setReview({ ...r, checked, duplicates: '' })
          if (checked.existing_rows !== r.checked.existing_rows) setProblem('The list changed while you were looking. Check the rows again.')
          return
        }
        if (!(await send(r, file, checked))) return
        // Pasted rows that were left out stay here, so that they can still be put right.
        const bad = new Set(checked.rows?.filter((x) => x.errors.length).map((x) => x.row))
        const rest = r.source === 'paste' ? r.rows.filter((row) => !row.skipped && bad.has(row.line)) : []
        if (rest.length === 0) return setReview(null)
        const next = await preview(draftFile(rest, r.name, true))
        setReview({ ...r, rows: rest, checked: next, duplicates: '' })
      } catch (err) {
        setCsvStatus('Import failed: ' + errorMessage(err, UNREADABLE))
      }
    })
  }

  const cancel = () => {
    latest.current += 1
    setReview(null)
    setProblem('')
    setCsvStatus('')
  }

  return {
    review, csvStatus, csvNotes, problem, importing, openFile, openPaste, commit, cancel, edit, skip, recheck,
    setMode: (mode: Review['mode']) => setReview((r) => r && { ...r, mode }),
    setDuplicates: (duplicates: Review['duplicates']) => setReview((r) => r && { ...r, duplicates }),
  }
}

export type Import = ReturnType<typeof useImport>
