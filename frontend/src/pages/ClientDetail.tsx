import { useState, useEffect, useRef, useCallback } from 'react'
import { useParams, useNavigate, useLocation, Link } from 'react-router-dom'
import { clientsApi, holdingsApi, type Client, type Holding } from '../api'
import { errorMessage, expectData, isNotFound, UNREADABLE } from '../lib/errors'
import { plural } from '../lib/format'
import { useMediaQuery } from '../lib/useMediaQuery'
import Button, { IconButton } from '../ui/Button'
import EmptyState from '../ui/EmptyState'
import { TextField } from '../ui/Field'
import Notice from '../ui/Notice'
import Table from '../ui/Table'
import ConfirmDelete, { type Deletion } from './records/ConfirmDelete'
import FundCells, { FundHeads, Steps } from './records/FundCells'
import PageHeader from './records/PageHeader'
import RecordName from './records/RecordName'
import { useFundStates } from './records/useFundStates'
import HeaderLinks from './workspace/HeaderLinks'
import Methodology from './workspace/Methodology'

/** One page per client: nothing typed or selected is carried to another. */
export default function ClientDetail() {
  const { clientId } = useParams<{ clientId: string }>()
  return <ClientPage key={clientId} clientId={clientId} />
}

function ClientPage({ clientId }: { clientId: string | undefined }) {
  const nav = useNavigate()
  const location = useLocation()
  const [client, setClient] = useState<Client | null>(null)
  const [holdings, setHoldings] = useState<Holding[]>([])
  // "Add a fund" on the list of clients arrives here with the form open.
  const [showNew, setShowNew] = useState(() => location.state?.add === true)
  const [form, setForm] = useState({ pfic_name: '', first_pfic_year: '', reference_id: '' })
  const [error, setError] = useState('')
  const [editMode, setEditMode] = useState(false)
  const [selected, setSelected] = useState<Set<string>>(new Set())
  const [deleting, setDeleting] = useState(false)
  const [renamingId, setRenamingId] = useState<string | null>(null)
  const [renamingVal, setRenamingVal] = useState('')
  const [renamingClient, setRenamingClient] = useState(false)
  const [clientNameVal, setClientNameVal] = useState('')
  const [loadError, setLoadError] = useState<{ message: string; gone: boolean } | null>(null)
  const [problem, setProblem] = useState('') // a delete that did not work
  const [asking, setAsking] = useState<Deletion | null>(null) // the delete waiting for a yes
  const [showMethodology, setShowMethodology] = useState(false)
  const links = useMediaQuery('(min-width: 761px)')
  const latestLoad = useRef(0)
  const createBusy = useRef(false)
  const [creating, setCreating] = useState(false)
  const renameBusy = useRef(new Set<string>())
  const newButton = useRef<HTMLButtonElement>(null)
  const { states, retry: retryFund } = useFundStates(holdings.map((h) => h.id))

  // Asked once: coming back to this page later does not open the form again.
  useEffect(() => {
    if (location.state?.add) nav(location.pathname, { replace: true, state: null })
  }, [location, nav])

  // Also run after every change, also a failed one. Gives the holdings, or null when they could not be read.
  const load = useCallback(() => {
    const mine = ++latestLoad.current // an older answer that arrives late is dropped
    return Promise.all([clientsApi.get(clientId!), holdingsApi.list(clientId!)])
      .then(([c, h]) => {
        expectData(typeof c.data?.client_code === 'string' && Array.isArray(h.data))
        if (mine === latestLoad.current) { setClient(c.data); setHoldings(h.data); setLoadError(null) }
        return h.data
      })
      .catch((err) => {
        if (mine === latestLoad.current) setLoadError({ message: errorMessage(err, UNREADABLE), gone: isNotFound(err) })
        return null
      })
  }, [clientId])

  useEffect(() => { load() }, [load])

  const retry = () => {
    setClient(null)
    setLoadError(null)
    load()
  }

  const createHolding = async (e: React.FormEvent) => {
    e.preventDefault()
    if (createBusy.current) return
    createBusy.current = true
    setCreating(true)
    setError('')
    try {
      const r = await holdingsApi.create(clientId!, {
        pfic_name: form.pfic_name,
        currency: 'USD',
        method: '1291',
        first_pfic_year: form.first_pfic_year ? parseInt(form.first_pfic_year) : undefined,
        reference_id: form.reference_id || undefined,
      })
      expectData(typeof r.data?.id === 'string')
      setShowNew(false)
      setForm({ pfic_name: '', first_pfic_year: '', reference_id: '' })
      requestAnimationFrame(() => newButton.current?.focus())
    } catch (err) {
      setError(errorMessage(err, 'Failed to create holding'))
    } finally {
      await load()
      createBusy.current = false
      setCreating(false)
    }
  }

  const remove = async (id: string) => expectData((await holdingsApi.delete(clientId!, id)).status === 204)

  const toggleSelect = (id: string) => {
    setSelected((prev) => {
      const next = new Set(prev)
      if (next.has(id)) next.delete(id)
      else next.add(id)
      return next
    })
  }

  const chosen = holdings.filter((h) => selected.has(h.id))

  const toggleAll = () => {
    setSelected(chosen.length === holdings.length ? new Set() : new Set(holdings.map((h) => h.id)))
  }

  const exitEditMode = () => {
    setEditMode(false)
    setSelected(new Set())
    setProblem('')
  }

  // Focus was on something that is gone: give it a place.
  const keepFocus = () => requestAnimationFrame(() => {
    if (document.activeElement === document.body) newButton.current?.focus()
  })

  const askSelected = () => setAsking({
    ids: chosen.map((h) => h.id),
    title: `Delete ${chosen.length} holding(s)?`,
    names: chosen.map((h) => h.pfic_name).join(', '),
    consequence: 'This will remove all associated transactions and calculations.',
    confirm: `Delete ${plural(chosen.length, 'holding')}`,
  })

  const askSingle = (h: Holding) => setAsking({
    ids: [h.id],
    title: `Delete holding "${h.pfic_name}"?`,
    consequence: 'This will remove all associated transactions and calculations.',
    confirm: 'Delete holding',
  })

  const deleteSelected = async (ids: string[]) => {
    setDeleting(true)
    setProblem('')
    const results = await Promise.allSettled(ids.map(remove))
    const now = await load()
    // The reloaded list says what is gone, also when the answer to a delete was lost.
    const failed = ids.filter((id, i) => (now ? now.some((h) => h.id === id) : results[i].status === 'rejected'))
    if (failed.length === 0) exitEditMode()
    else {
      setSelected(new Set(failed))
      setProblem(`${ids.length - failed.length} deleted, ${failed.length} could not be deleted.`)
    }
    setDeleting(false)
    keepFocus()
  }

  const startRename = (h: Holding) => {
    setRenamingId(h.id)
    setRenamingVal(h.pfic_name)
  }

  const saveRename = async (h: Holding) => {
    if (renameBusy.current.has(h.id)) return // Enter, then leaving the field, or Enter twice
    const val = renamingVal.trim()
    if (val && val !== h.pfic_name) {
      renameBusy.current.add(h.id)
      try {
        const r = await holdingsApi.update(clientId!, h.id, { pfic_name: val })
        expectData(typeof r.data?.id === 'string')
      } catch (err) {
        alert(errorMessage(err, 'Rename failed'))
      }
      await load()
      renameBusy.current.delete(h.id)
    }
    setRenamingId((current) => (current === h.id ? null : current))
  }

  const saveClientRename = async () => {
    if (renameBusy.current.has(clientId!)) return
    const val = clientNameVal.trim()
    if (val && client && val !== client.client_code) {
      renameBusy.current.add(clientId!)
      try {
        const r = await clientsApi.update(clientId!, { client_code: val })
        expectData(typeof r.data?.id === 'string')
      } catch (err) {
        alert(errorMessage(err, 'Rename failed'))
      }
      await load()
      renameBusy.current.delete(clientId!)
    }
    setRenamingClient(false)
  }

  const deleteSingle = async (id: string) => {
    const name = holdings.find((h) => h.id === id)?.pfic_name ?? 'the holding'
    setProblem('')
    let failure = ''
    try {
      await remove(id)
    } catch (err) {
      failure = errorMessage(err, `Could not delete ${name}`)
    }
    const now = await load()
    if (failure && (!now || now.some((x) => x.id === id))) setProblem(failure)
    keepFocus()
  }

  const confirmed = ({ ids }: Deletion) => {
    setAsking(null)
    if (editMode) deleteSelected(ids)
    else deleteSingle(ids[0])
  }

  const closeNew = () => {
    setShowNew(false)
    requestAnimationFrame(() => newButton.current?.focus())
  }

  // The client's own name, renamed in place like a record's.
  const pencil = useRef<HTMLButtonElement>(null)
  const returnFocus = useRef(false)
  useEffect(() => {
    if (renamingClient || !returnFocus.current) return
    returnFocus.current = false
    pencil.current?.focus()
  }, [renamingClient])

  const header = (
    <>
      <Link to="/" className="crumb">Clients</Link>
      {client && !loadError && (
        <>
          <i aria-hidden="true" />
          {renamingClient ? (
            <input
              autoFocus
              className="in rename"
              aria-label={`New name for ${client.client_code}`}
              value={clientNameVal}
              onChange={(e) => setClientNameVal(e.target.value)}
              onBlur={saveClientRename}
              onKeyDown={(e) => {
                if (e.nativeEvent.isComposing) return
                if (e.key === 'Enter') { returnFocus.current = true; saveClientRename() }
                if (e.key === 'Escape') { returnFocus.current = true; setRenamingClient(false) }
              }}
            />
          ) : (
            <>
              <h1>{client.client_code}</h1>
              <IconButton ref={pencil} icon="pen" label={`Rename ${client.client_code}`} title="Rename client"
                onClick={() => { setRenamingClient(true); setClientNameVal(client.client_code) }} />
            </>
          )}
        </>
      )}
    </>
  )

  const page = (children: React.ReactNode) => (
    <div className="rc">
      <PageHeader links={links} onMethodology={() => setShowMethodology(true)}>{header}</PageHeader>
      {showMethodology && <Methodology onClose={() => setShowMethodology(false)} />}
      {asking && <ConfirmDelete {...asking} onKeep={() => setAsking(null)} onDelete={() => confirmed(asking)} />}
      <main className="rc-main mx-auto">
        {children}
        {!links && (
          <footer className="foot-links">
            <HeaderLinks onMethodology={() => setShowMethodology(true)} />
          </footer>
        )}
      </main>
    </div>
  )

  if (loadError) {
    return page(
      <div className="empty">
        {loadError.gone ? (
          <>
            <p>This client no longer exists.</p>
            <Link to="/" className="lk mt-4">← Back to clients</Link>
          </>
        ) : (
          <>
            <p role="alert">Could not load this client. {loadError.message}</p>
            <Button variant="primary" className="mt-4" onClick={retry}>Retry</Button>
          </>
        )}
      </div>,
    )
  }

  if (!client) return page(<p className="sub">Loading…</p>)

  return page(
    <>
      <div className="rc-top">
        <div>
          <h2 className="h1">PFIC Holdings</h2>
          {client.tax_year_start && <p className="sub">First year: {client.tax_year_start}</p>}
        </div>
        <div className="acts">
          {editMode ? (
            <>
              <Button variant="danger-solid" onClick={askSelected} disabled={chosen.length === 0 || deleting}>
                {deleting ? 'Deleting…' : `Delete${chosen.length > 0 ? ` (${chosen.length})` : ''}`}
              </Button>
              <Button onClick={exitEditMode}>Cancel</Button>
            </>
          ) : (
            <>
              {holdings.length > 0 && <Button onClick={() => setEditMode(true)}>Edit</Button>}
              <Button ref={newButton} variant="primary" onClick={() => setShowNew(true)}>+ New PFIC</Button>
            </>
          )}
        </div>
      </div>

      {showNew && (
        <div className="rc-new">
          <h2 className="h2">New PFIC Holding</h2>
          <form onSubmit={createHolding}>
            <TextField label="PFIC Name *" value={form.pfic_name} placeholder="e.g. Vanguard FTSE All-World" required
              autoFocus onChange={(e) => setForm({ ...form, pfic_name: e.target.value })} />
            <TextField label="First PFIC Year" type="number" value={form.first_pfic_year} placeholder="e.g. 2018"
              fieldClass="short" onChange={(e) => setForm({ ...form, first_pfic_year: e.target.value })} />
            <TextField label="IRS Reference ID" value={form.reference_id} placeholder="optional" fieldClass="short"
              onChange={(e) => setForm({ ...form, reference_id: e.target.value })} />
            <span className="sub">Currency: USD (MVP)</span>
            <Button type="submit" variant="primary" disabled={creating}>Create</Button>
            <Button variant="quiet" onClick={closeNew}>Cancel</Button>
          </form>
          {error && <p className="msg e mt-2" role="alert">{error}</p>}
        </div>
      )}

      {problem && <div className="mb-4"><Notice kind="error" title={problem} role="alert" /></div>}

      {holdings.length === 0 ? (
        <EmptyState title="No PFIC holdings yet for this client.">
          <p>Each PFIC gets its own Form 8621.</p>
          {!showNew && (
            <Button variant="primary" className="mt-4" onClick={() => setShowNew(true)}>Add the first fund</Button>
          )}
        </EmptyState>
      ) : (
        <>
          {editMode && (
            <div className="rc-tools">
              <label className="checkbox">
                <input type="checkbox" className="check" checked={chosen.length === holdings.length} onChange={toggleAll} />
                Select all
              </label>
            </div>
          )}
          <Table className="records">
            <thead>
              <tr>
                <th className="g"><span className="sr-only">Progress</span></th>
                <th>PFIC name</th>
                <FundHeads />
              </tr>
            </thead>
            <tbody>
              {holdings.map((h) => (
                <tr key={h.id} className={`fund ${editMode && selected.has(h.id) ? 'chosen' : ''}`} data-row
                  onClick={() => {
                    if (renamingId === h.id) return
                    if (editMode) toggleSelect(h.id)
                    else nav(`/holdings/${h.id}`)
                  }}>
                  <td className="g">
                    {editMode ? (
                      <label className="checkbox" onClick={(e) => e.stopPropagation()}>
                        <input type="checkbox" className="check" checked={selected.has(h.id)}
                          aria-label={`Select ${h.pfic_name}`} onChange={() => toggleSelect(h.id)} />
                      </label>
                    ) : <Steps load={states[h.id]} />}
                  </td>
                  <td className="c-name">
                    <RecordName kind="holding" name={h.pfic_name} to={`/holdings/${h.id}`}
                      editing={renamingId === h.id} value={renamingVal} onValue={setRenamingVal}
                      onStart={() => startRename(h)} onSave={() => saveRename(h)}
                      onCancel={() => setRenamingId(null)} onDelete={editMode ? undefined : () => askSingle(h)} />
                    <span className="meta">
                      {h.currency} · §{h.method} · {h.first_pfic_year ? `First PFIC year: ${h.first_pfic_year}` : 'First PFIC year: not set'}
                    </span>
                  </td>
                  <FundCells id={h.id} name={h.pfic_name} load={states[h.id]} onRetry={() => retryFund(h.id)} />
                </tr>
              ))}
            </tbody>
          </Table>
        </>
      )}
    </>,
  )
}
