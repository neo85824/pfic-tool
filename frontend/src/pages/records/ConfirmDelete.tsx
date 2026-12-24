import Button from '../../ui/Button'
import Dialog from '../../ui/Dialog'

export interface Deletion {
  ids: string[]
  title: string
  names?: string
  /** What goes with the records. */
  consequence: string
  confirm: string
}

/** Asked before anything is deleted: it names what will go. */
export default function ConfirmDelete({ title, names, consequence, confirm, ids, onKeep, onDelete }: Deletion & {
  onKeep: () => void
  onDelete: () => void
}) {
  return (
    <Dialog title={title} onClose={onKeep}>
      {names && <p>{names}</p>}
      <p>{consequence}</p>
      <div className="acts">
        <Button variant="danger-solid" onClick={onDelete}>{confirm}</Button>
        <Button data-autofocus onClick={onKeep}>{ids.length === 1 ? 'Keep it' : 'Keep them'}</Button>
      </div>
    </Dialog>
  )
}
