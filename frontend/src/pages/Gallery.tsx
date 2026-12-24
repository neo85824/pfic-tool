import { useState } from 'react'
import Button, { IconButton } from '../ui/Button'
import DateInput from '../ui/DateInput'
import Dialog from '../ui/Dialog'
import EmptyState from '../ui/EmptyState'
import Field, { TextField } from '../ui/Field'
import MoneyInput from '../ui/MoneyInput'
import Notice from '../ui/Notice'
import Select from '../ui/Select'
import Skeleton from '../ui/Skeleton'
import StageBar from '../ui/StageBar'
import Table from '../ui/Table'
import Toast from '../ui/Toast'
import './gallery.css'

/** Every part of the interface on one page. Only in the development server: see App.tsx. */

const COLOURS = [
  ['ink', 'Form ink', '#0b5061'], ['data', 'Data', '#10191b'], ['paper', 'Paper', '#eaf1f1'],
  ['paper-2', 'Paper, darker', '#dbe7e8'], ['field', 'Field', '#ffffff'], ['mark', 'Trace', '#ffe873'],
  ['error', 'Error', '#a11a14'], ['warn', 'Warning', '#734600'], ['ok', 'Done', '#17603a'],
]

function Spec({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <section className="spec">
      <h2>{title}</h2>
      <div>{children}</div>
    </section>
  )
}

export default function Gallery() {
  const [date, setDate] = useState('')
  const [iso, setIso] = useState<string | null>(null)
  const [badDate, setBadDate] = useState('06/31/2023')
  const [amount, setAmount] = useState('1,234.50')
  const [dialog, setDialog] = useState(false)
  const [toast, setToast] = useState(false)
  const [stage, setStage] = useState('transactions')

  return (
    <div className="c-page">
      <header className="head">
        <a className="brand" href="/"><b>Form 8621</b><span>PFIC §1291 calculator</span></a>
        <div className="who"><h1>Components</h1></div>
      </header>
      <main className="gallery">
        <h2 className="h1">Parts of the interface</h2>
        <p style={{ maxWidth: '70ch', margin: '0 0 16px' }}>
          Petrol ink is what the form says. Black is what someone entered or the engine worked out. White is a
          place to type. Yellow marks where a number comes from, and nothing else.
        </p>

        <Spec title="Colour">
          <div className="row">
            {COLOURS.map(([token, name, hex]) => (
              <div className="sw" key={token}><i style={{ background: `var(--${token})` }} />{name}<br /><code>{hex}</code></div>
            ))}
          </div>
        </Spec>

        <Spec title="Type">
          <div className="row" style={{ gap: 40, alignItems: 'flex-end' }}>
            <div><span className="no" style={{ fontSize: '1.5rem' }}>16f</span><p className="lab">Line number, 118% width</p></div>
            <div><span className="h1">Added to the tax</span><p className="lab">Heading, 105%</p></div>
            <div><span className="num" style={{ fontSize: '1.0625rem', fontWeight: 650 }}>12,345.67</span><p className="lab">Amount, tabular figures</p></div>
            <div><span className="lab">Distributions, 3 years before</span><p className="lab">Label, 82% width</p></div>
          </div>
        </Spec>

        <Spec title="Buttons">
          <div className="row">
            <Button variant="primary">Run the calculation</Button>
            <Button>Import CSV</Button>
            <Button variant="quiet">Get the template</Button>
            <Button variant="danger">Delete 2 clients</Button>
            <Button variant="primary" disabled>Save 14 rows</Button>
            <Button variant="primary" busy>Calculating</Button>
            <Button small>Copy</Button>
            <IconButton icon="pen" label="Rename the example" />
            <IconButton icon="x" label="Delete the example" danger />
            <button type="button" className="lk">Show these 4 rows</button>
          </div>
        </Spec>

        <Spec title="Fields">
          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(200px, 1fr))', gap: '18px 20px', maxWidth: 820 }}>
            <div>
              <DateInput label="Date" value={date} onChange={(text, value) => { setDate(text); setIso(value) }} />
              <p className="sub" data-testid="iso">{iso ?? 'No date yet'}</p>
            </div>
            <MoneyInput label="Amount USD" value={amount} onChange={(e) => setAmount(e.target.value)} />
            <Select label="Type" defaultValue="distribution">
              <option value="distribution">Distribution</option>
              <option value="purchase">Purchase</option>
            </Select>
            <DateInput label="Date of the example with a mistake" value={badDate} onChange={setBadDate} />
            <TextField label="Currency" value="USD" readOnly />
            <Field label="Select">
              {({ id }) => <label className="checkbox"><input id={id} type="checkbox" className="check" defaultChecked />DEMO-1</label>}
            </Field>
          </div>
        </Spec>

        <Spec title="Notices">
          <div style={{ display: 'grid', gap: 12, maxWidth: 760 }}>
            <Notice kind="error" title="The calculation did not run"
              actions={<button type="button" className="lk">Change the date</button>}>
              <p>No interest rate is loaded for that quarter.</p>
            </Notice>
            <Notice kind="warning" title="No distributions in one year"><p>Confirm that the fund paid nothing.</p></Notice>
            <Notice kind="info" title="Attach the line 16a statement to the return"><p>IRC §6501(c)(8).</p></Notice>
            <Notice kind="ok" title="14 transactions saved" />
          </div>
        </Spec>

        <Spec title="Table">
          <Table style={{ maxWidth: 640, borderTop: '2px solid var(--ink)' }}>
            <thead><tr><th className="g">Line</th><th>Date</th><th>Type</th><th className="num">Amount USD</th></tr></thead>
            <tbody>
              <tr className="gh"><td className="g"><span className="no">15e(2)</span></td><td colSpan={2}>Excess distribution<small>2 rows</small></td><td className="num">2,000.00</td></tr>
              <tr className="marked"><td className="g" /><td>30 Jun 2020</td><td>Distribution</td><td className="num">900.00</td></tr>
              <tr><td className="g" /><td>31 Dec 2020</td><td>Distribution</td><td className="num">1,100.00</td></tr>
            </tbody>
          </Table>
          <p className="lab">First row: marked by a trace.</p>
        </Spec>

        <Spec title="Stages">
          <StageBar current={stage} onSelect={setStage} stages={[
            { key: 'info', label: 'PFIC Info', detail: 'USD', done: true },
            { key: 'transactions', label: 'Transactions', detail: '14 entered', done: true },
            { key: 'parameters', label: 'Parameters', detail: 'Interest to April 15' },
            { key: 'results', label: 'Results', detail: 'Not calculated' },
            { key: 'export', label: 'Export' },
          ]} />
        </Spec>

        <Spec title="Dialog">
          <div className="row">
            <Button onClick={() => setDialog(true)}>Open as a dialog</Button>
            <Button onClick={() => setToast((shown) => !shown)}>Show a message</Button>
          </div>
          {dialog && (
            <Dialog title="Delete DEMO-1 and DEMO-2?" onClose={() => setDialog(false)}>
              <p>This removes their funds with all transactions and results. It cannot be undone.</p>
              <div className="acts">
                <Button variant="danger-solid" onClick={() => setDialog(false)}>Delete 2 clients</Button>
                <Button onClick={() => setDialog(false)} data-autofocus>Keep them</Button>
              </div>
            </Dialog>
          )}
          {toast && <Toast action={{ label: 'Undo', run: () => setToast(false) }}>Transaction deleted.</Toast>}
        </Spec>

        <Spec title="Empty">
          <EmptyState title="No transactions yet">
            <p>Start with the first purchase. It sets the start of the holding period.</p>
            <div className="acts" style={{ marginTop: 16 }}>
              <Button variant="primary">Enter the first purchase</Button>
              <Button>Import CSV</Button>
            </div>
          </EmptyState>
        </Spec>

        <Spec title="Loading">
          <Table role="status" aria-label="Calculating" style={{ maxWidth: 560, borderTop: '2px solid var(--ink)' }}>
            <tbody>
              {[['Excess distribution', 0], ['Additional tax', 82], ['§6621 interest', 54]].map(([label, width]) => (
                <tr key={label}><td>{label}</td><td className="num">{width ? <Skeleton width={Number(width)} /> : '1,234.50'}</td></tr>
              ))}
            </tbody>
          </Table>
          <p className="lab">The lines stay in place. Only the amounts wait.</p>
        </Spec>
      </main>
    </div>
  )
}
