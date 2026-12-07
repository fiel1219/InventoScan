import { useEffect, useId, useLayoutEffect, useRef, useState } from 'react'
import AppIcon from './AppIcon'
import LoadingIndicator from './LoadingIndicator'
import { supabase } from './lib/supabase'
import { itemLabel, itemName } from './lib/inventory'
import { localDateValue } from './lib/dates'
import { checkSubmission, countedQuantity, inspectionItems, inspectionResultText, isInspectionReviewed, loadInventoryChecks, loadShelfCheckStatuses, quantityDifferenceLabel } from './lib/inventoryChecks'
import './InventoryChecks.css'

function InspectionItem({ item, shelf, finding = {}, disabled, update }) {
  const consumable = item.inventory_kind === 'consumable'
  const reference = itemLabel(item, shelf)
  const actual = consumable ? countedQuantity(item, finding) : null
  const options = consumable ? [['matches', 'Good · matches record'], ['different', 'Different quantity']] : [['good', 'Good'], ['damaged', 'Damaged']]
  const field = consumable ? 'count_result' : 'condition'
  return <article className={`check-item${item.skip_reason ? ' check-item-skipped' : ''}`}>
    <div className="check-item-info"><b>{itemName(item, shelf)}</b><span>{reference}{consumable && ` · Recorded quantity: ${item.check_quantity}`}</span><small>Recorded: {item.condition} · {item.status.replaceAll('_', ' ')}</small>{item.description && <p>{item.description}</p>}</div>
    {item.skip_reason ? <p className="check-skip-reason">{item.skip_reason}</p> : <div className="check-item-controls">
      <fieldset disabled={disabled}><legend>{consumable ? 'Quantity' : 'Condition'} of {reference}</legend><div className="check-condition-options">{options.map(([value, label]) => <label className={finding[field] === value ? `selected ${value}` : ''} key={value}><input type="radio" required name={`${field}-${item.id}`} value={value} checked={finding[field] === value} onChange={() => update(item.id, field, value)}/>{label}</label>)}</div></fieldset>
      {consumable && finding.count_result === 'different' && <div className="check-count">
        <label>Actual quantity<input aria-label={`Actual quantity for ${reference}`} type="number" required min="0" max="2147483647" step="1" disabled={disabled} value={finding.actual_quantity ?? ''} onChange={event => update(item.id, 'actual_quantity', event.target.value)}/></label>
        {actual !== null && <p className={actual === item.check_quantity ? 'check-count-warning' : 'check-count-difference'}>{actual === item.check_quantity ? 'This count matches the record. Select Good · matches record.' : `${quantityDifferenceLabel(actual, item.check_quantity)} · saved for review`}</p>}
      </div>}
      <label className="check-note">Observation (optional)<input aria-label={`Observation for ${reference}`} maxLength={1000} disabled={disabled} value={finding.notes || ''} onChange={event => update(item.id, 'notes', event.target.value)} placeholder={consumable ? 'e.g. counted 40 instead of 50' : 'e.g. cracked screen'}/></label>
    </div>}
  </article>
}

function SavedCheck({ check, showItems }) {
  return <details open={showItems}>
    <summary>
      <b>{check.shelf_code} · {check.shelf_name}</b>
      <span>{new Date(check.checked_at).toLocaleString()} · {check.performed_by}</span>
      <span>{check.present_units} inspected · {check.damaged_units} damaged · {check.skipped_units || 0} skipped{check.quantity_discrepancies > 0 && ` · ${check.quantity_discrepancies} quantity ${check.quantity_discrepancies === 1 ? 'difference' : 'differences'}`}</span>
    </summary>
    {check.comments && <p className="check-history-notes">{check.comments}</p>}
    {check.item_results?.length ? <ul>{check.item_results.map(item => <li key={item.unit_id}><b>{item.item_name}</b> · {item.reference} · {inspectionResultText(item)}{item.notes && <p>{item.notes}</p>}</li>)}</ul>
      : <p>No item details were recorded for this check.</p>}
  </details>
}

export default function InventoryChecks({ laboratoryId, shelves, onChange, registerNavigationGuard, inventoryLoading, inventoryError, setupRequired }) {
  const currentMonth = localDateValue().slice(0, 7)
  const [month, setMonth] = useState(currentMonth)
  const [monthInput, setMonthInput] = useState(month)
  const [shelfId, setShelfId] = useState(''), [snapshot, setSnapshot] = useState(null)
  const [findings, setFindings] = useState({}), [comments, setComments] = useState('')
  const [busy, setBusy] = useState(false), [error, setError] = useState(''), [success, setSuccess] = useState('')
  const [historyResponse, setHistoryResponse] = useState(null)
  const [historyVersion, setHistoryVersion] = useState(0)
  const [statusVersion, setStatusVersion] = useState(0)
  const [statusResponse, setStatusResponse] = useState(null)
  const pageHeading = useRef(null), shelfDetails = useRef(null), selectedCard = useRef(null)
  const shelfDetailsId = useId()
  const hasShelves = shelves.length > 0
  const statusKey = `${laboratoryId}:${month}:${statusVersion}`
  const historyKey = `${laboratoryId}:${month}:${shelfId}:${historyVersion}`
  const shelfStatuses = statusResponse?.key === statusKey ? statusResponse.result : null
  const historyResult = historyResponse?.key === historyKey ? historyResponse.result : null
  const history = historyResult?.data || []
  const historyError = historyResult?.error?.message
  const historyLoading = !historyResult
  const historySetupRequired = historyResult?.setupRequired
  const monthLabel = new Date(`${month}-01T00:00:00`).toLocaleDateString(undefined, { month: 'long', year: 'numeric' })

  useEffect(() => {
    if (!supabase || !hasShelves) return
    let active = true
    const complete = result => { if (active) setStatusResponse({ key: statusKey, result }) }
    loadShelfCheckStatuses(supabase, laboratoryId, month).then(complete).catch(error => complete({ error }))
    return () => { active = false }
  }, [hasShelves, laboratoryId, month, statusKey])

  useEffect(() => {
    if (!supabase) return
    let active = true
    const complete = result => { if (active) setHistoryResponse({ key: historyKey, result }) }
    loadInventoryChecks(supabase, laboratoryId, shelfId, month).then(complete).catch(error => complete({ error }))
    return () => { active = false }
  }, [laboratoryId, shelfId, month, historyKey])
  useLayoutEffect(() => {
    if (shelfId) shelfDetails.current?.focus()
  }, [shelfId])
  const items = snapshot ? inspectionItems(snapshot) : []
  const inspectable = items.filter(item => !item.skip_reason)
  const reviewed = inspectable.filter(item => isInspectionReviewed(item, findings[item.id])).length
  const dirty = Object.keys(findings).length > 0 || comments.length > 0
  useLayoutEffect(() => {
    const guard = () => {
      if (busy) { window.alert('Please wait until the inventory check finishes saving.'); return false }
      return !dirty || window.confirm('Discard this unfinished inventory check?')
    }
    return registerNavigationGuard?.(guard)
  }, [busy, dirty, registerNavigationGuard])
  useEffect(() => {
    if (!dirty && !busy) return
    const warn = event => { event.preventDefault(); event.returnValue = '' }
    window.addEventListener('beforeunload', warn)
    return () => window.removeEventListener('beforeunload', warn)
  }, [busy, dirty])
  const selectedShelf = shelves.find(shelf => shelf.id === shelfId)
  const shelfExists = Boolean(selectedShelf)
  const checkSetupRequired = setupRequired || historySetupRequired || shelfStatuses?.setupRequired
  const inspectionDisabled = busy || inventoryLoading || Boolean(inventoryError) || !shelfExists

  function discardDraft() {
    return !busy && (!dirty || window.confirm('Discard this unfinished inventory check?'))
  }
  function changeMonth(event) {
    const value = event.currentTarget.value
    setMonthInput(value)
    if (/^\d{4}-(0[1-9]|1[0-2])$/.test(value) && value >= '0001-01' && value <= currentMonth) {
      if (value !== month) setSuccess('')
      setMonth(value)
    }
  }
  function selectShelf(id, card) {
    if (!discardDraft()) return
    setShelfId(id); setSnapshot(null)
    setFindings({}); setComments(''); setError(''); setSuccess('')
    if (id) selectedCard.current = card
    else (selectedCard.current?.isConnected ? selectedCard.current : pageHeading.current)?.focus()
  }
  function startInspection() {
    if (inspectionDisabled || !discardDraft()) return
    setMonth(currentMonth); setMonthInput(currentMonth)
    setSnapshot(selectedShelf)
    setFindings({}); setComments(''); setError(''); setSuccess('')
  }
  function update(id, field, value) {
    setFindings(previous => ({ ...previous, [id]: { ...previous[id], [field]: value } }))
    setError(''); setSuccess('')
  }
  async function save(event) {
    event.preventDefault()
    if (!snapshot || inspectionDisabled || checkSetupRequired || historyLoading) return
    if (!inspectable.length || reviewed !== inspectable.length) { setError('Review every equipment condition and consumable quantity before saving.'); return }
    setBusy(true); setError(''); setSuccess('')
    try {
      const { error: failure } = await supabase.rpc('inventory_save_categorized_shelf_check', {
        p_laboratory_id: laboratoryId, p_shelf_id: shelfId,
        p_items: checkSubmission(items, findings), p_comments: comments.trim(),
      })
      if (failure) throw failure
      setSnapshot(null); setFindings({}); setComments('')
      setSuccess('Inventory check saved.')
      const savedMonth = localDateValue().slice(0, 7)
      setMonth(savedMonth); setMonthInput(savedMonth)
      setHistoryVersion(value => value + 1); setStatusVersion(value => value + 1)
      shelfDetails.current?.focus()
      const refreshed = await onChange()
      if (refreshed === false) setError('Your check was saved, but inventory could not be refreshed. Reload before starting another check.')
    } catch (failure) {
      setError(failure.code === 'PGRST202' ? 'Inventory checks need a system update. Please contact your System Admin.' : failure.message)
    } finally { setBusy(false) }
  }
  const historyContent = historyLoading ? <LoadingIndicator label="Loading checks…" />
    : historyError ? <p role="alert" className="connection-error">{historyError} <button type="button" className="secondary" onClick={() => setHistoryVersion(value => value + 1)}>Retry</button></p>
    : historySetupRequired ? null
    : !history.length ? <p>No saved checks in {monthLabel}.</p>
    : history.map((check, index) => <SavedCheck key={check.id} check={check} showItems={Boolean(shelfId) && index === 0}/>)

  return <section className="card page inventory-checks-page">
    <div className="cardhead check-page-heading">
      <h2 ref={pageHeading} tabIndex={-1}>Inventory Checks</h2>
      <label className="check-month-picker">Check month
        <input type="month" value={monthInput} min="0001-01" max={currentMonth} placeholder="YYYY-MM"
          disabled={busy} onChange={changeMonth} onBlur={() => setMonthInput(month)}/>
      </label>
    </div>
    {checkSetupRequired && <p className="connection-error" role="status">Inventory checks need a system update. Ask your System Admin to complete setup before saving checks.</p>}
    {shelfStatuses?.error && <p role="alert" className="connection-error">Could not load shelf check statuses. <button type="button" className="secondary" onClick={() => setStatusVersion(value => value + 1)}>Retry</button></p>}
    {hasShelves && <div className="shelves" aria-label="Shelf check status" role="group">
      {shelves.map(shelf => {
        const checkedAt = shelfStatuses?.data?.get(shelf.id)
        const status = checkedAt ? 'checked' : shelfStatuses?.data ? 'unchecked' : 'unknown'
        const label = checkedAt ? 'Checked' : status === 'unchecked' ? 'Not checked' : shelfStatuses ? 'Status unavailable' : 'Loading status…'
        return <button type="button" key={shelf.id} className="shelf check-shelf-card" data-status={status}
          aria-expanded={shelfId === shelf.id} aria-controls={shelfId === shelf.id ? shelfDetailsId : undefined}
          disabled={busy} onClick={event => selectShelf(shelfId === shelf.id ? '' : shelf.id, event.currentTarget)}>
          <span className="shelf-card-heading"><AppIcon name="shelves"/><span className="check-shelf-status">{label}</span></span>
          <strong>{shelf.name}</strong>
          <span>{shelf.code}</span>
          {checkedAt && <span className="check-shelf-date">Last checked <time dateTime={checkedAt}>{new Date(checkedAt).toLocaleDateString()}</time></span>}
        </button>
      })}
    </div>}
    {!shelves.length && !inventoryLoading && !inventoryError && <p className="empty">No shelves in this laboratory yet.</p>}
    {shelfId && <section id={shelfDetailsId} ref={shelfDetails} className="check-shelf-details" aria-label="Selected shelf check" tabIndex={-1}>
      <div className="check-progress">
        <h3>{selectedShelf ? `${selectedShelf.name} · ${selectedShelf.code}` : 'Shelf no longer available'}</h3>
        <div className="check-shelf-actions">
          <button type="button" className="secondary" disabled={busy} onClick={() => selectShelf('')}>Back to shelves</button>
          <button type="button" className="primary" disabled={inspectionDisabled || checkSetupRequired} onClick={startInspection}>{snapshot ? 'Reload shelf items' : month !== currentMonth ? 'Start a check for today' : history.length ? 'Start another check' : 'Start inventory check'}</button>
        </div>
      </div>
      {!snapshot && error && <p role="alert" className="connection-error">{error}</p>}
      {success && <p role="status" className="success-message">{success}</p>}
      {snapshot && <form aria-label="Shelf inventory check" onSubmit={save}>
        <div className="check-progress"><span>{reviewed} of {inspectable.length} records reviewed</span></div>
        {!shelfExists && <p role="alert" className="connection-error">This shelf is no longer available. Select another shelf.</p>}
        {!items.length ? <p className="empty">This shelf has no items to check.</p> : [['equipment', 'Equipment'], ['consumable', 'Consumables']].map(([kind, title]) => {
          const categoryItems = items.filter(item => item.inventory_kind === kind)
          return <section className="check-category" aria-label={`${title} checks`} key={kind}>
            <h3>{title} <span>{categoryItems.length}</span></h3>
            <p className="check-help">{kind === 'equipment' ? 'Mark equipment Good or Damaged. Damaged equipment is placed under maintenance.' : 'Good means the physical count matches the record. For a difference, enter the actual count. Counts and differences are saved for review.'}</p>
            {!categoryItems.length ? <p className="check-help">No {title.toLowerCase()} on this shelf.</p> : <div className="check-item-list">{categoryItems.map(item => <InspectionItem key={item.id} item={item} shelf={snapshot} finding={findings[item.id]} disabled={busy || !shelfExists} update={update}/>)}</div>}
          </section>
        })}
        {items.length > 0 && !inspectable.length && <p role="status">No items are available for inspection. Borrowed and missing items must be resolved first.</p>}
        {inspectable.length > 0 && <>
          <label className="check-comments">Check notes (optional)<textarea aria-label="Check notes" maxLength={1000} disabled={busy} value={comments} onChange={event => setComments(event.target.value)}/></label>
          {error && <p role="alert" className="connection-error">{error}</p>}
          <div className="check-save">
            <span>{reviewed === inspectable.length ? 'All inspectable items reviewed.' : 'Review each equipment condition and consumable quantity.'}</span>
            <button type="submit" className="primary" disabled={inspectionDisabled || checkSetupRequired || historyLoading || reviewed !== inspectable.length}>{busy ? 'Saving…' : 'Save inventory check'}</button>
          </div>
        </>}
      </form>}
      <section className="check-history" aria-label="Saved checks for this shelf">
        <h3>Saved checks in {monthLabel}</h3>
        {historyContent}
      </section>
    </section>}
    {!shelfId && <details className="check-history">
      <summary>Laboratory checks in {monthLabel}</summary>
      {historyContent}
    </details>}
  </section>
}
