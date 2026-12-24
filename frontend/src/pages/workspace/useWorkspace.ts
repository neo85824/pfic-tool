import { useState, useEffect, useLayoutEffect, useMemo, useRef, useCallback } from 'react'
import { useLocation, useNavigate } from 'react-router-dom'
import api, { txnsApi, calcApi, holdingContextApi, type Transaction, type HoldingContext } from '../../api'
import {
  blobErrorMessage, errorMessage, expectData, isNotFound, noAnswer, NO_ANSWER_SAVE, UNREADABLE,
} from '../../lib/errors'
import { earliestDate, reaches } from '../../lib/changeDates'
import { parseDate } from '../../lib/dates'
import { deleteSoon, flushDeletes, onDeleteOutcome, useDeletions } from '../../lib/deletions'
import { parseNumber } from '../../lib/numbers'
import { downloadText } from '../../lib/download'
import { TEMPLATE_CSV, transactionsToCsv } from '../../lib/transactionsCsv'
import {
  defaultInterestEnd, effectiveInterestEnd, isTaxYear, loadPrefs, saveInterestEnd, saveTaxYear,
} from '../../lib/holdingPrefs'
import { readNotices } from './notices'
import { useImport } from './useImport'
import { useSavedResult } from './useSavedResult'
import { readAddress, stepsInHistory, writeAddress, type Step } from './address'

export type { Step }

/**
 * The choices to open a holding with. A year in the address counts as chosen: it is stored, and
 * brings its own default interest date unless it is the stored year.
 */
function openingPrefs(holdingId: string, year: number | null) {
  const stored = loadPrefs(holdingId)
  if (year === null || year === stored.taxYear) return stored
  saveTaxYear(holdingId, year)
  saveInterestEnd(holdingId, defaultInterestEnd(year))
  return { taxYear: year, interestEnd: defaultInterestEnd(year) }
}

export interface EntryForm {
  txn_date: string
  txn_type: string
  units: string
  total_value_usd: string
  notes: string
}

/** Why the row being typed was not added, and at which field. */
export interface EntryProblem {
  field?: keyof EntryForm
  message: string
}

/** The state of one holding's workspace and its calls to the API. The steps only draw it. */
export function useWorkspace(holdingId: string | undefined) {
  const location = useLocation()
  const navigate = useNavigate()
  const { step } = readAddress(location.search)
  const [context, setContext] = useState<HoldingContext | null>(null)
  const [listed, setTxns] = useState<Transaction[]>([])
  const deletions = useDeletions(holdingId)
  // A row the user has deleted is gone from everything on the page, sent or not.
  const txns = useMemo(() => listed.filter((t) => !deletions.hidden.has(t.id)), [listed, deletions.hidden])
  const [prefs] = useState(() => openingPrefs(holdingId ?? '', readAddress(location.search).year))
  // What is in the year field. Only a valid year is used, stored or sent.
  const [taxYearText, setTaxYearText] = useState(() => String(prefs.taxYear))
  const taxYear = Number(taxYearText)
  const validYear = isTaxYear(taxYear)
  const selectedYear = useRef(taxYear) // for answers that arrive after the year was changed
  const read = useSavedResult(holdingId, taxYear, validYear)
  const calcResult = read.result
  const deleting = !!calcResult && deletions.pending.some((p) => reaches(p.txn.txn_date, calcResult.tax_year))
  const saved = { ...read, outdated: read.outdated || deleting }
  // The date the user chose, or the April 15 default. The interim date is derived from it, never stored.
  const [interestEndDate, setInterestEndDate] = useState(prefs.interestEnd)
  // True once a date is typed here: it is then used as typed, even when it equals the default.
  // Not stored: after a reload a stored April 15 counts as the default again.
  const [endTyped, setEndTyped] = useState(false)
  const interestEnd = endTyped ? interestEndDate : effectiveInterestEnd(interestEndDate, taxYear, context?.rates_through)
  const endsEarly = validYear && interestEnd !== '' && interestEnd < defaultInterestEnd(taxYear)
  const ratesThrough = context?.rates_through
  // Early because the next rate is not published yet, not because an earlier date was chosen.
  const isInterim = endsEarly && !!ratesThrough && ratesThrough < defaultInterestEnd(taxYear) && interestEnd <= ratesThrough
  const notices = readNotices(calcResult)
  const [loading, setLoading] = useState(true) // the holding and its transactions
  const [loadError, setLoadError] = useState<{ message: string; gone: boolean } | null>(null)
  const ready = !loading && !loadError
  const [calculating, setCalculating] = useState(false)
  const [error, setError] = useState('')
  const [editingId, setEditingId] = useState<string | null>(null) // the row being edited
  // A transaction to point out when the list is next shown.
  const [shownTxn, setShownTxn] = useState<string | null>(null)
  const [showMethodology, setShowMethodology] = useState(false)
  const [exportError, setExportError] = useState('')
  const [showRawJson, setShowRawJson] = useState(false)
  // False once the page is left: an import then asks and changes nothing.
  const onPage = useRef(true)
  useEffect(() => {
    onPage.current = true
    return () => { onPage.current = false }
  }, [])

  // A new step is a new entry in the history, so that Back returns to the one before.
  const setStep = (next: Step) => {
    const here = readAddress(window.location.search)
    // Not after the page was left: a late answer must not bring it back.
    if (!onPage.current || next === here.step) return
    const year = selectedYear.current
    navigate({ search: writeAddress(next, isTaxYear(year) ? year : null) }, { state: { steps: stepsInHistory() + 1 } })
  }

  const updateTaxYear = (text: string) => {
    setTaxYearText(text)
    const year = Number(text)
    selectedYear.current = year
    // The year belongs to the current history entry: typing it adds none.
    navigate(
      { search: writeAddress(readAddress(window.location.search).step, isTaxYear(year) ? year : null) },
      { replace: true, state: window.history.state?.usr },
    )
    if (!isTaxYear(year)) return
    setInterestEndDate(defaultInterestEnd(year))
    setEndTyped(false)
    if (holdingId) {
      saveTaxYear(holdingId, year)
      saveInterestEnd(holdingId, defaultInterestEnd(year))
    }
  }

  // The row being typed. It is kept here while another step is looked at.
  const [txnForm, setTxnForm] = useState<EntryForm>({ txn_date: '', txn_type: 'purchase', units: '', total_value_usd: '', notes: '' })
  const [entryProblem, setEntryProblem] = useState<EntryProblem | null>(null)
  const typeEntry = (field: keyof EntryForm, value: string) => {
    setTxnForm((f) => ({ ...f, [field]: value }))
    setEntryProblem(null)
  }

  const latestLoad = useRef(0)
  // Also run after every change, so that a list that cannot be re-read is not shown as current.
  const load = useCallback(() => {
    if (!holdingId) return Promise.resolve()
    const mine = ++latestLoad.current // an older answer that arrives late is dropped
    return Promise.all([holdingContextApi.get(holdingId), txnsApi.list(holdingId)])
      .then(([info, list]) => {
        expectData(typeof info.data?.pfic_name === 'string' && Array.isArray(list.data))
        if (mine !== latestLoad.current) return
        setContext(info.data)
        setTxns(list.data)
        setLoadError(null)
      })
      .catch((err) => {
        if (mine === latestLoad.current) setLoadError({ message: errorMessage(err, UNREADABLE), gone: isNotFound(err) })
      })
      .finally(() => setLoading(false))
  }, [holdingId])

  useEffect(() => { load() }, [load])

  const retry = () => {
    setLoading(true)
    setLoadError(null)
    load()
  }

  const addBusy = useRef(false)
  const [adding, setAdding] = useState(false)

  /** The values to send, or why the row cannot be sent. */
  const readEntry = (): EntryProblem | Omit<Transaction, 'id'> => {
    const date = parseDate(txnForm.txn_date)
    if ('error' in date) return { field: 'txn_date', message: date.error }
    const units = txnForm.units.trim() ? parseNumber(txnForm.units) : null
    if (units && 'error' in units) return { field: 'units', message: units.error }
    if (!txnForm.total_value_usd.trim()) return { field: 'total_value_usd', message: 'Enter an amount.' }
    const amount = parseNumber(txnForm.total_value_usd)
    if ('error' in amount) return { field: 'total_value_usd', message: amount.error }
    return {
      txn_date: date.iso,
      txn_type: txnForm.txn_type,
      units: units ? Number(units.value) : undefined,
      total_value_usd: Number(amount.value),
      notes: txnForm.notes || undefined,
    }
  }

  /** True when the row was added. */
  const addTxn = async (): Promise<boolean> => {
    if (addBusy.current) return false
    const entry = readEntry()
    if ('message' in entry) {
      setEntryProblem(entry)
      return false
    }
    addBusy.current = true
    setAdding(true)
    setError('')
    setEntryProblem(null)
    try {
      const res = await txnsApi.create(holdingId!, entry)
      expectData(typeof res.data?.id === 'string')
      saved.transactionsChanged(entry.txn_date)
      // The type stays: rows of one kind are usually typed one after another.
      setTxnForm({ txn_date: '', txn_type: txnForm.txn_type, units: '', total_value_usd: '', notes: '' })
      await load()
      return true
    } catch (err) {
      if (noAnswer(err)) saved.transactionsChanged(entry.txn_date) // it may have been saved
      setEntryProblem({ message: noAnswer(err) ? NO_ANSWER_SAVE : errorMessage(err, 'Failed to add transaction') })
      await load() // it may have been saved all the same
      return false
    } finally {
      addBusy.current = false
      setAdding(false)
    }
  }

  // Gone at once; the request follows, unless it is taken back.
  const deleteTxn = (txn: Transaction) => {
    setError('')
    deleteSoon(holdingId!, txn)
  }

  /**
   * Before anything that reads or changes the list on the server: what the user sees as deleted
   * is deleted there first.
   */
  const settle = async () => {
    const done = await flushDeletes(holdingId!)
    if (!done) setError('A deletion did not go through, so nothing else was done. The row is back in the list.')
    return done
  }

  // An answer about one row must not close the editor of another.
  const stopEditing = (id: string) => setEditingId((open) => (open === id ? null : open))

  const afterEdit = async (id: string, inputsChanged: boolean, from: string) => {
    setError('')
    if (inputsChanged) saved.transactionsChanged(from)
    await load()
    stopEditing(id)
  }

  const editedElsewhere = async (id: string) => {
    saved.transactionsChanged()
    stopEditing(id)
    setError('That transaction no longer exists. It was deleted elsewhere.')
    await load()
  }

  const edit = async (id: string) => {
    if (await settle()) setEditingId(id)
  }

  const showTxn = (id: string) => {
    setShownTxn(id)
    setStep(2)
  }
  const forgetShownTxn = useCallback(() => setShownTxn(null), [])

  const csv = useImport({
    holdingId: holdingId ?? '', txns, onPage, settle, changed: read.transactionsChanged, load, setError,
  })

  const runCalc = async () => {
    if (!validYear) return
    setCalculating(true)
    setError('')
    if (!(await settle())) return setCalculating(false)
    const changesBefore = saved.changesNow.current
    try {
      const res = await calcApi.run(holdingId!, taxYear, interestEnd)
      if (!res.data?.full_result) throw new Error('unreadable')
      // Another year was selected meanwhile: the result is stored, and shown with its year.
      if (selectedYear.current !== taxYear) return
      saved.show(res.data, taxYear, changesBefore)
      if (saved.changesNow.current !== changesBefore) saved.askAgain()
      setStep(4)
    } catch (err) {
      setError(errorMessage(err, `Calculation failed. ${UNREADABLE}`))
    } finally {
      setCalculating(false)
    }
  }

  const exportTxnsCsv = async () => {
    if (await settle()) downloadText(transactionsToCsv(txns), `transactions_${holdingId}_${taxYearText}.csv`)
  }

  const downloadTemplate = () => downloadText(TEMPLATE_CSV, 'pfic_transactions_template.csv')

  const downloadExport = async (type: 'pdf' | 'line16a' | 'excel') => {
    const exportTaxYear = calcResult?.tax_year ?? taxYear
    const path = `/holdings/${holdingId!}/calculations/${exportTaxYear}/export/${type}`
    setExportError('')
    if (!(await settle())) return
    try {
      const r = await api.get(path, { responseType: 'blob' })
      if (r.data.type.startsWith('text/html')) {
        setExportError('Export failed: the server sent a web page instead of the file. Try again shortly.')
        return
      }
      const a = document.createElement('a')
      a.href = URL.createObjectURL(r.data)
      a.download = `Form8621_${type}_${exportTaxYear}.${type === 'excel' ? 'xlsx' : 'pdf'}`
      a.click()
    } catch (err) {
      setExportError(await blobErrorMessage(err, 'Export failed'))
    }
  }

  // Back and Forward: show the year of the entry arrived at, and ask again for its result.
  const arrive = useRef(() => {})
  useLayoutEffect(() => {
    arrive.current = () => {
      if (window.location.pathname !== location.pathname) return // another page
      const there = readAddress(window.location.search)
      if (there.year !== null && there.year !== selectedYear.current) {
        const stored = loadPrefs(holdingId ?? '')
        if (there.year !== stored.taxYear) updateTaxYear(String(there.year))
        else {
          selectedYear.current = stored.taxYear
          setTaxYearText(String(stored.taxYear))
          setInterestEndDate(stored.interestEnd)
          setEndTyped(false)
        }
      }
      if (there.step >= 4 && step < 4) saved.askAgain()
    }
  })
  // Registered once: React renders between two listeners of an event, so one that is replaced
  // on every render can be gone before its turn.
  useEffect(() => {
    const onPop = () => arrive.current()
    window.addEventListener('popstate', onPop, true)
    return () => window.removeEventListener('popstate', onPop, true)
  }, [])

  // Leaving the holding sends what is waiting.
  useEffect(() => () => { flushDeletes(holdingId ?? '') }, [holdingId])
  // What became of a deletion: the stored result is compared again, and a list that may be
  // wrong is read again, quietly, for this is not the moment to lose the page over it.
  const afterDeletion = useRef<(outcome: string, date: string) => void>(() => {})
  useLayoutEffect(() => {
    afterDeletion.current = (outcome, date) => {
      if (outcome !== 'refused') read.transactionsChanged(earliestDate([date]))
      if (outcome !== 'deleted') {
        txnsApi.list(holdingId!).then(({ data }) => { if (Array.isArray(data)) setTxns(data) }).catch(() => {})
      }
    }
  })
  useEffect(() => onDeleteOutcome((id, outcome, date) => { if (id === holdingId) afterDeletion.current(outcome, date) }), [holdingId])

  const hasResultNote = !!calcResult && (saved.otherYear || saved.outdated)

  return {
    holdingId, step, setStep, context, txns, taxYearText, taxYear, validYear, updateTaxYear, saved, calcResult,
    interestEndDate, setInterestEndDate, setEndTyped, interestEnd, endsEarly, ratesThrough, isInterim, notices,
    loading, loadError, ready, retry, load, calculating, error, editingId, edit, csv, deletions, shownTxn, showTxn, forgetShownTxn,
    showMethodology, setShowMethodology, exportError, showRawJson, setShowRawJson,
    txnForm, typeEntry, entryProblem, showEntryProblem: setEntryProblem, adding, addTxn, deleteTxn, stopEditing, afterEdit, editedElsewhere,
    runCalc, exportTxnsCsv, downloadTemplate, downloadExport, hasResultNote,
  }
}

export type Workspace = ReturnType<typeof useWorkspace>
