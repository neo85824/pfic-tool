import { useState, useEffect, useRef, useCallback } from 'react'
import { clientsApi, holdingsApi, type Client, type Holding } from '../api'
import { useNavigate, Link } from 'react-router-dom'
import { errorMessage, expectData, UNREADABLE } from '../lib/errors'
import { plural } from '../lib/format'
import { useMediaQuery } from '../lib/useMediaQuery'
import Button from '../ui/Button'
import EmptyState from '../ui/EmptyState'
import { TextField } from '../ui/Field'
import Notice from '../ui/Notice'
import Select from '../ui/Select'
import Table from '../ui/Table'
import ConfirmDelete, { type Deletion } from './records/ConfirmDelete'
import { progress, STAGES, urgency, type FundStage } from './records/fund'
import FundCells, { FundHeads, Steps } from './records/FundCells'
import PageHeader from './records/PageHeader'
import RecordName from './records/RecordName'
import { useFundStates } from './records/useFundStates'
import HeaderLinks from './workspace/HeaderLinks'
import Methodology from './workspace/Methodology'

const ORDERS = [['added', 'As added'], ['name', 'By name'], ['work', 'Needs work first']]

export default function Dashboard() {
  const [clients, setClients] = useState<Client[]>([])
  const [loading, setLoading] = useState(true)
  const [loadError, setLoadError] = useState('')
  const [problem, setProblem] = useState('') // a delete that did not work
  const [showNew, setShowNew] = useState(false)
  const [newCode, setNewCode] = useState('')
  const [newYear, setNewYear] = useState('')
  const [error, setError] = useState('')
  const [editMode, setEditMode] = useState(false)
  const [selected, setSelected] = useState<Set<string>>(new Set())
  const [deleting, setDeleting] = useState(false)
  const [renamingId, setRenamingId] = useState<string | null>(null)
  const [renamingVal, setRenamingVal] = useState('')
  const [asking, setAsking] = useState<Deletion | null>(null) // the delete waiting for a yes
  const [holdings, setHoldings] = useState<Record<string, Holding[] | 'failed'>>({})
  const [find, setFind] = useState('')
  const [order, setOrder] = useState('added')
  const [stage, setStage] = useState<FundStage | ''>('')
  const [showMethodology, setShowMethodology] = useState(false)
  const nav = useNavigate()
  const links = useMediaQuery('(min-width: 761px)')
  const latestLoad = useRef(0)
  const createBusy = useRef(false)
  const [creating, setCreating] = useState(false)
  const renameBusy = useRef(new Set<string>())
  const newButton = useRef<HTMLButtonElement>(null)

  // Also run after every change, also a failed one. Gives the list, or null when it could not be read.
  const load = useCallback(() => {
    const mine = ++latestLoad.current // an older answer that arrives late is dropped
    return clientsApi.list()
      .then((r) => {
        expectData(Array.isArray(r.data))
        if (mine === latestLoad.current) { setClients(r.data); setLoadError('') }
        return r.data
      })
      .catch((err) => {
        if (mine === latestLoad.current) setLoadError(errorMessage(err, UNREADABLE))
        return null
      })
      .finally(() => setLoading(false))
  }, [])

  useEffect(() => { load() }, [load])

  const retry = () => {
    setLoading(true)
    setLoadError('')
    load()
  }

  const create = async (e: React.FormEvent) => {
    e.preventDefault()
    if (createBusy.current) return
    createBusy.current = true
    setCreating(true)
    setError('')
    try {
      const r = await clientsApi.create({ client_code: newCode, tax_year_start: newYear ? parseInt(newYear) : undefined })
      expectData(typeof r.data?.id === 'string')
      setShowNew(false)
      setNewCode('')
      setNewYear('')
      requestAnimationFrame(() => newButton.current?.focus())
    } catch (err) {
      setError(errorMessage(err, 'Failed to create client'))
    } finally {
      await load()
      createBusy.current = false
      setCreating(false)
    }
  }

  const remove = async (id: string) => expectData((await clientsApi.delete(id)).status === 204)

  // The funds come after the list, one client at a time: a fund that cannot be read hides no client.
  const askedFunds = useRef(new Set<string>())
  const loadFunds = useCallback((clientId: string) => {
    holdingsApi.list(clientId)
      .then((r) => {
        expectData(Array.isArray(r.data))
        setHoldings((was) => ({ ...was, [clientId]: r.data }))
      })
      .catch(() => setHoldings((was) => ({ ...was, [clientId]: 'failed' })))
  }, [])
  useEffect(() => {
    for (const c of clients) {
      if (askedFunds.current.has(c.id)) continue
      askedFunds.current.add(c.id)
      loadFunds(c.id)
    }
  }, [clients, loadFunds])
  const fundsOf = (clientId: string) => {
    const list = holdings[clientId]
    return Array.isArray(list) ? list : []
  }
  const allFunds = clients.flatMap((c) => fundsOf(c.id))
  const allRead = clients.every((c) => Array.isArray(holdings[c.id]))
  const { states, retry: retryFund } = useFundStates(allFunds.map((f) => f.id))
  const stageOf = (id: string) => {
    const load = states[id]
    return typeof load === 'object' ? progress(load).stage : null
  }
  const stale = allFunds.filter((f) => urgency(states[f.id]) === 0).length

  // What the search, the stage and the order leave to show.
  const sought = find.trim().toLowerCase()
  const rank = (clientId: string) => Math.min(9, ...fundsOf(clientId).map((f) => urgency(states[f.id])))
  const groups = clients
    .map((client) => {
      const hit = client.client_code.toLowerCase().includes(sought)
      const funds = fundsOf(client.id).filter((f) =>
        (hit || f.pfic_name.toLowerCase().includes(sought)) && (!stage || stageOf(f.id) === stage))
      if (order === 'name') funds.sort((a, b) => a.pfic_name.localeCompare(b.pfic_name))
      if (order === 'work') funds.sort((a, b) => urgency(states[a.id]) - urgency(states[b.id]))
      return { client, funds, shown: stage ? funds.length > 0 : hit || funds.length > 0 }
    })
    .filter((g) => g.shown)
  if (order === 'name') groups.sort((a, b) => a.client.client_code.localeCompare(b.client.client_code))
  if (order === 'work') groups.sort((a, b) => rank(a.client.id) - rank(b.client.id))

  // Only what is on screen can be selected for deletion.
  const chosen = groups.map((g) => g.client).filter((c) => selected.has(c.id))

  const toggleSelect = (id: string) => {
    setSelected((prev) => {
      const next = new Set(prev)
      if (next.has(id)) next.delete(id)
      else next.add(id)
      return next
    })
  }

  const toggleAll = () => {
    setSelected(chosen.length === groups.length ? new Set() : new Set(groups.map((g) => g.client.id)))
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
    ids: chosen.map((c) => c.id),
    title: `Delete ${chosen.length} client(s)?`,
    names: chosen.map((c) => c.client_code).join(', '),
    consequence: 'This will remove all associated holdings and transactions.',
    confirm: `Delete ${plural(chosen.length, 'client')}`,
  })

  const askSingle = (c: Client) => setAsking({
    ids: [c.id],
    title: `Delete client "${c.client_code}"?`,
    consequence: 'This will remove all associated holdings and transactions.',
    confirm: 'Delete client',
  })

  const deleteSelected = async (ids: string[]) => {
    setDeleting(true)
    setProblem('')
    const results = await Promise.allSettled(ids.map(remove))
    const now = await load()
    // The reloaded list says what is gone, also when the answer to a delete was lost.
    const failed = ids.filter((id, i) => (now ? now.some((c) => c.id === id) : results[i].status === 'rejected'))
    if (failed.length === 0) exitEditMode()
    else {
      setSelected(new Set(failed))
      setProblem(`${ids.length - failed.length} deleted, ${failed.length} could not be deleted.`)
    }
    setDeleting(false)
    keepFocus()
  }

  const startRename = (c: Client) => {
    setRenamingId(c.id)
    setRenamingVal(c.client_code)
  }

  const saveRename = async (id: string) => {
    if (renameBusy.current.has(id)) return // Enter, then leaving the field, or Enter twice
    const val = renamingVal.trim()
    if (val && val !== clients.find((c) => c.id === id)?.client_code) {
      renameBusy.current.add(id)
      try {
        const r = await clientsApi.update(id, { client_code: val })
        expectData(typeof r.data?.id === 'string')
      } catch (err) {
        alert(errorMessage(err, 'Rename failed'))
      }
      await load()
      renameBusy.current.delete(id)
    }
    setRenamingId((current) => (current === id ? null : current))
  }

  const deleteSingle = async (id: string) => {
    const code = clients.find((c) => c.id === id)?.client_code ?? 'the client'
    setProblem('')
    let failure = ''
    try {
      await remove(id)
    } catch (err) {
      failure = errorMessage(err, `Could not delete ${code}`)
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

  const stageButton = (key: FundStage | '', label: string, note: string) => (
    <li key={key || 'all'}>
      <button type="button" className="rl stage" aria-pressed={stage === key} onClick={() => setStage(key)}>
        <span className="lt">{label}<span className="lab">{note}</span></span>
        <span className="num">{key ? allFunds.filter((f) => stageOf(f.id) === key).length : allFunds.length}</span>
      </button>
    </li>
  )

  const empty = !loading && !loadError && clients.length === 0
  const listed = !loading && !loadError && clients.length > 0

  return (
    <div className="rc">
      <PageHeader links={links} onMethodology={() => setShowMethodology(true)}>
        <h1>Clients</h1>
      </PageHeader>
      {showMethodology && <Methodology onClose={() => setShowMethodology(false)} />}
      {asking && <ConfirmDelete {...asking} onKeep={() => setAsking(null)} onDelete={() => confirmed(asking)} />}

      <div className="rc-body">
        {empty ? (
          <aside className="rail" aria-label="What to have ready">
            <h2>Have these ready</h2>
            <p className="lab">For each fund the client holds</p>
            <ul className="ready">
              <li>Every purchase: date, units, cost in USD</li>
              <li>Distributions for the 3 years before the tax year</li>
              <li>Distributions in the tax year</li>
              <li>Any sales: date, units, proceeds</li>
            </ul>
          </aside>
        ) : (
          <aside className="rail" aria-label="Filter by stage">
            <h2>Funds</h2>
            <p className="lab">One Form 8621 for each fund.</p>
            {listed && (
              <>
                <h3>Stage reached</h3>
                <ul>
                  {stageButton('', 'Everything', 'All stages')}
                  {STAGES.map((s) => stageButton(s.key, s.label, s.note))}
                </ul>
              </>
            )}
          </aside>
        )}

        <main className="rc-main">
          <div className="rc-top">
            <div>
              {listed && allRead && (
                <>
                  <h2 className="h1">{plural(allFunds.length, 'fund')}</h2>
                  <p className="sub">
                    {plural(clients.length, 'client')}
                    {stale > 0 && `, ${plural(stale, 'fund needs', 'funds need')} running again`}.
                  </p>
                </>
              )}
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
                  {!loadError && clients.length > 0 && <Button onClick={() => setEditMode(true)}>Edit</Button>}
                  <Button ref={newButton} variant="primary" onClick={() => setShowNew(true)}>+ New Client</Button>
                </>
              )}
            </div>
          </div>

          {showNew && (
            <div className="rc-new">
              <h2 className="h2">New Client</h2>
              <form onSubmit={create}>
                <TextField label="Client Code *" value={newCode} onChange={(e) => setNewCode(e.target.value)}
                  placeholder="e.g. SMITH-2024" required autoFocus />
                <TextField label="First Tax Year" type="number" value={newYear} onChange={(e) => setNewYear(e.target.value)}
                  placeholder="e.g. 2020" fieldClass="short" />
                <Button type="submit" variant="primary" disabled={creating}>Create</Button>
                <Button variant="quiet" onClick={closeNew}>Cancel</Button>
              </form>
              {error && <p className="msg e mt-2" role="alert">{error}</p>}
            </div>
          )}

          {problem && <div className="mb-4"><Notice kind="error" title={problem} role="alert" /></div>}

          {loading ? (
            <p className="sub">Loading…</p>
          ) : loadError ? (
            <div className="empty">
              <p role="alert">Could not load the client list. {loadError}</p>
              <Button variant="primary" className="mt-4" onClick={retry}>Retry</Button>
            </div>
          ) : clients.length === 0 ? (
            <EmptyState title="No clients yet.">
              <p>A client is one taxpayer. Each PFIC they hold gets its own Form 8621, so you add the funds next.</p>
              {!showNew && (
                <Button variant="primary" className="mt-4" onClick={() => setShowNew(true)}>Add the first client</Button>
              )}
            </EmptyState>
          ) : (
            <>
              <div className="rc-tools">
                <div className="f find">
                  <label htmlFor="find" className="sr-only">Find a client or fund</label>
                  <input id="find" type="search" className="in" placeholder="Find a client or fund" value={find}
                    onChange={(e) => setFind(e.target.value)} />
                </div>
                <Select label="Order" value={order} onChange={(e) => setOrder(e.target.value)}>
                  {ORDERS.map(([value, label]) => <option key={value} value={value}>{label}</option>)}
                </Select>
                <Select label="Stage reached" fieldClass="narrow-only" value={stage}
                  onChange={(e) => setStage(e.target.value as FundStage | '')}>
                  <option value="">All stages</option>
                  {STAGES.map((s) => <option key={s.key} value={s.key}>{s.label}</option>)}
                </Select>
                {editMode && (
                  <label className="checkbox">
                    <input type="checkbox" className="check" onChange={toggleAll}
                      checked={groups.length > 0 && chosen.length === groups.length} />
                    Select all
                  </label>
                )}
              </div>

              <Table className="records">
                <thead>
                  <tr>
                    <th className="g"><span className="sr-only">Progress</span></th>
                    <th>Client and fund</th>
                    <FundHeads />
                  </tr>
                </thead>
                {groups.map(({ client: c, funds }) => (
                  <tbody key={c.id}>
                    <tr className={`cr ${editMode && selected.has(c.id) ? 'chosen' : ''}`} data-row
                      onClick={() => {
                        if (renamingId === c.id) return
                        if (editMode) toggleSelect(c.id)
                        else nav(`/clients/${c.id}`)
                      }}>
                      <td className="g">
                        {editMode && (
                          <label className="checkbox" onClick={(e) => e.stopPropagation()}>
                            <input type="checkbox" className="check" checked={selected.has(c.id)}
                              aria-label={`Select ${c.client_code}`} onChange={() => toggleSelect(c.id)} />
                          </label>
                        )}
                      </td>
                      <td className="c-name">
                        <RecordName kind="client" name={c.client_code} to={`/clients/${c.id}`}
                          editing={renamingId === c.id} value={renamingVal} onValue={setRenamingVal}
                          onStart={() => startRename(c)} onSave={() => saveRename(c.id)}
                          onCancel={() => setRenamingId(null)} onDelete={editMode ? undefined : () => askSingle(c)} />
                        {c.tax_year_start && <span className="meta">First year: {c.tax_year_start}</span>}
                      </td>
                      <td /><td /><td className="h" /><td className="h" /><td className="h" /><td />
                      <td className="act">
                        {!editMode && (
                          <Link to={`/clients/${c.id}`} state={{ add: true }} className="lk"
                            onClick={(e) => e.stopPropagation()}>
                            Add a fund<span className="sr-only"> for {c.client_code}</span>
                          </Link>
                        )}
                      </td>
                    </tr>
                    {funds.map((f) => (
                      <tr key={f.id} className="fund">
                        <td className="g"><Steps load={states[f.id]} /></td>
                        <td className="c-name">
                          <Link to={`/holdings/${f.id}`} className="rname">{f.pfic_name}</Link>
                        </td>
                        <FundCells id={f.id} name={f.pfic_name} load={states[f.id]} onRetry={() => retryFund(f.id)} />
                      </tr>
                    ))}
                    {!sought && !stage && !holdings[c.id] && (
                      <tr className="fund">
                        <td className="g" />
                        <td className="c-name"><span className="sk" role="img" aria-label={`Reading the funds of ${c.client_code}`} /></td>
                        <td /><td /><td className="h" /><td className="h" /><td className="h" /><td /><td />
                      </tr>
                    )}
                    {!sought && !stage && (holdings[c.id] === 'failed' || holdings[c.id]?.length === 0) && (
                      <tr className="fund">
                        <td className="g" />
                        <td className="c-name">
                          {holdings[c.id] === 'failed' ? (
                            <p className="msg e">
                              <span>
                                Its funds could not be read.{' '}
                                <button type="button" className="lk" aria-label={`Retry the funds of ${c.client_code}`}
                                  onClick={() => loadFunds(c.id)}>Retry</button>
                              </span>
                            </p>
                          ) : <span className="sub">No funds yet.</span>}
                        </td>
                        <td /><td /><td className="h" /><td className="h" /><td className="h" /><td /><td />
                      </tr>
                    )}
                  </tbody>
                ))}
              </Table>
              {groups.length === 0 && (
                <p className="sub mt-4">
                  No client or fund matches.{' '}
                  <button type="button" className="lk" onClick={() => { setFind(''); setStage('') }}>Show all</button>
                </p>
              )}
            </>
          )}

          {!links && (
            <footer className="foot-links">
              <HeaderLinks onMethodology={() => setShowMethodology(true)} />
            </footer>
          )}
        </main>
      </div>
    </div>
  )
}
