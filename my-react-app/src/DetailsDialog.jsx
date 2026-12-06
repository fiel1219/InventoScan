import { useEffect, useId, useRef } from 'react'

export default function DetailsDialog({ title, children, actions, onClose }) {
  const dialogRef = useRef(null)
  const titleId = useId()

  useEffect(() => {
    const dialog = dialogRef.current
    if (!dialog.open) dialog.showModal()
  }, [])

  return <dialog ref={dialogRef} className="details-dialog" aria-labelledby={titleId} onClose={event => onClose(event.currentTarget.returnValue)}>
    <h2 id={titleId}>{title}</h2>
    {children}
    <form method="dialog">
      {actions}
      <button type="submit" value="close" className="secondary" autoFocus>Close</button>
    </form>
  </dialog>
}
