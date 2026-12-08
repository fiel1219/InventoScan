import { useEffect, useId, useRef, useState } from 'react'
import { supabase } from './lib/supabase'
import { activeUnits, recordQuantity, itemLabel, itemName, shelfItems, inventorySummary, downloadCsv } from './lib/inventory'
import { isConsumableUnit } from './lib/inventoryQR'
import './InventoryFeatures.css'
import DetailsDialog from './DetailsDialog'
import { ItemQRPreview } from './InventoryQR'
import TableScroll from './TableScroll'

function Message({ error, success }) {
  return <>{error && <div role="alert" className="connection-error">{error}</div>}{success && <div role="status" className="success-message">{success}</div>}</>
}

const emptyShelf = { code: '', name: '', description: '' }

async function saveShelf(id, form, laboratoryId) {
  const args = { p_id: id, p_code: form.code, p_name: form.name, p_description: (form.description || '').trim() }
  const response = laboratoryId
    ? await supabase.rpc('inventory_save_laboratory_shelf',{ ...args,p_laboratory_id:laboratoryId })
    : await supabase.rpc('inventory_save_shelf_details',args)
  if (response.error?.code === 'PGRST202') return { ...response, error: { ...response.error,
    message: 'Shelf descriptions need a system update. Please contact an administrator.' } }
  return response
}

function ShelfForm({ form, setForm, onSubmit, onCancel, busy, title }) {
  return <form className="inventory-form shelf-details-form" onSubmit={onSubmit} aria-label={title}>
    {[['code','Shelf code'],['name','Shelf name']].map(([key,label]) => <label key={key}>{label}<input required maxLength={120} disabled={busy} autoFocus={key === 'code'} value={form[key]} onChange={event => setForm({ ...form, [key]: event.target.value })}/></label>)}
    <label>Description (optional)<textarea aria-label="Description (optional)" maxLength={1000} disabled={busy} value={form.description || ''} onChange={event => setForm({ ...form, description: event.target.value })}/></label>
    <div className="inventory-buttons"><button className="primary" disabled={busy}>{busy ? 'Saving…' : 'Save shelf'}</button><button type="button" className="secondary" disabled={busy} onClick={onCancel}>Cancel</button></div>
  </form>
}

export function ShelfDetailsDialog({ shelf, onClose, onSaved, laboratoryId }) {
  const [form, setForm] = useState(() => shelf.id
    ? { code: shelf.code, name: shelf.name, description: shelf.description }
    : emptyShelf)
  const [busy, setBusy] = useState(false), [error, setError] = useState('')
  const titleId = useId()
  const title = shelf.id ? 'Edit shelf' : 'Add shelf'
  useEffect(() => {
    const escape = event => { if (event.key === 'Escape' && !busy) onClose() }
    document.addEventListener('keydown', escape)
    return () => document.removeEventListener('keydown', escape)
  }, [busy,onClose])
  function close() { if (!busy) onClose() }
  async function save(event) {
    event.preventDefault()
    if (busy) return
    setBusy(true); setError('')
    try {
      const { data, error: failure } = await saveShelf(shelf.id ?? null, form, laboratoryId)
      if (failure) throw failure
      await onSaved(data)
    } catch (failure) { setError(failure.message) }
    finally { setBusy(false) }
  }
  return <div className="backdrop shelf-form-backdrop" onClick={close}><div className="modal inventory-feature shelf-form-modal" role="dialog" aria-modal="true" aria-labelledby={titleId} onClick={event => event.stopPropagation()}>
    <button className="x" type="button" onClick={close} disabled={busy} aria-label={`Close ${title.toLowerCase()}`}>×</button>
    <h2 id={titleId}>{title}</h2>
    <Message error={error}/>
    <ShelfForm form={form} setForm={setForm} onSubmit={save} onCancel={close} busy={busy} title={title}/>
  </div></div>
}

function ItemList({ kind, title, rows, search, onDetails }) {
  const consumable = kind === 'consumable'
  const kindLabel = title.toLowerCase()

  return <section className="item-list-section" aria-label={title}>
    <h3>{title} <span>{rows.length}</span></h3>
    {rows.length ? <TableScroll className="inventory-table mobile-summary-table" label={`${title} inventory`} visibleRows={5}>
      <table>
        <thead><tr><th className={consumable ? 'desktop-table-column' : undefined}>Reference</th><th>Item name</th>
          <th className={consumable ? undefined : 'desktop-table-column'}>{consumable ? 'Quantity' : 'Status'}</th><th>Details</th></tr></thead>
        <tbody>{rows.map(({ shelf, item }) => {
          const reference = itemLabel(consumable ? item.units[0] : item, shelf)
          const name = consumable ? item.name : itemName(item, shelf)
          const key = consumable ? item.key : item.id
          return <tr key={`${shelf.id}:${key}`}>
            <td className={consumable ? 'desktop-table-column' : undefined}>{reference}</td><td><b>{name}</b></td>
            <td className={consumable ? undefined : 'desktop-table-column'}>{consumable ? item.quantity : item.status.replaceAll('_', ' ')}</td>
            <td><button type="button" className="secondary inventory-details-trigger" aria-haspopup="dialog" aria-label={`Details for ${name} · ${reference}`} onClick={() => onDetails({ kind, shelfId: shelf.id, key })}>Details</button></td>
          </tr>
        })}</tbody>
      </table>
    </TableScroll> : <p className="item-list-empty">{search ? `No ${kindLabel} ${consumable ? 'match' : 'matches'} your search.` : `No ${kindLabel} yet.`}</p>}
  </section>
}

function InventoryItemDetails({ shelf, item, consumable, canManage, onClose, onEdit }) {
  const [showQR, setShowQR] = useState(false)
  const units = consumable ? item.units : [item]
  const qrUnit = units[0]
  const editableUnit = units.find(unit => unit.status !== 'borrowed')
  const description = [...new Set(units.map(unit => unit.description).filter(Boolean))].join('\n')
  const fields = [
    ['Reference', itemLabel(qrUnit, shelf)],
    ['Item name', consumable ? item.name : itemName(item, shelf)],
    [!consumable && item.status === 'borrowed' ? 'Last shelf' : 'Shelf', [shelf.name, shelf.code].filter(Boolean).join(' · ')],
    ...(consumable ? [['Quantity', item.quantity], ['Available', item.available]] : [['Status', item.status.replaceAll('_', ' ')], ['Condition', item.condition]]),
  ]

  function close(action) {
    if (action === 'qr') {
      setShowQR(true)
      return
    }
    onClose()
    if (action === 'edit' && canManage && editableUnit) onEdit(shelf, editableUnit, consumable ? item.key : undefined)
  }

  if (showQR) return <ItemQRPreview shelf={shelf} unit={qrUnit} onBack={() => setShowQR(false)}/>

  return <DetailsDialog title={consumable ? 'Consumable details' : 'Equipment details'} onClose={close} actions={<>
    {canManage && <button type="submit" value="edit" className="secondary" aria-haspopup="dialog" disabled={!editableUnit} title={!consumable && !editableUnit ? 'Return this equipment before editing it' : undefined}>Edit item</button>}
    <button type="submit" value="qr" className="secondary">View QR</button>
  </>}>
    <dl>
      {fields.map(([label, value]) => <div key={label}><dt>{label}</dt><dd>{value ?? '—'}</dd></div>)}
      <div className="details-dialog-notes"><dt>Description</dt><dd>{description || '—'}</dd></div>
      {!consumable && <div className="details-dialog-notes"><dt>Comment</dt><dd>{item.comment || '—'}</dd></div>}
    </dl>
    {consumable && <section className="inventory-stock-details" aria-label="Stock records">
      <h3>Stock records</h3>
      <ul>{units.map(stock => <li key={stock.id}>
        <span>Quantity: {recordQuantity(stock, shelf)} · Status: {stock.status.replaceAll('_', ' ')} · Condition: {stock.condition}</span>
        {stock.comment && <p>{stock.comment}</p>}
      </li>)}</ul>
    </section>}
  </DetailsDialog>
}

export function ShelfItemEditDialog({ shelf, unit, quantity, onClose, onSaved }) {
  const originalKind = isConsumableUnit(unit, shelf) ? 'consumable' : 'equipment'
  const [name, setName] = useState(() => itemName(unit, shelf))
  const [kind, setKind] = useState(originalKind)
  const [count, setCount] = useState(quantity)
  const [description, setDescription] = useState(unit.description ?? '')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const dialog = useRef(null)
  const titleId = useId()
  const namesId = useId()
  const changingCategory = kind !== originalKind
  const min = kind === 'consumable' && !changingCategory ? 0 : 1
  const max = changingCategory ? 1000 : Math.max(1000, quantity)

  useEffect(() => {
    if (!dialog.current.open) dialog.current.showModal()
  }, [])

  async function save(event) {
    event.preventDefault()
    if (busy) return
    setBusy(true)
    setError('')
    try {
      const { error: failure } = await supabase.rpc('inventory_edit_shelf_item', {
        p_shelf_id: shelf.id,
        p_unit_id: unit.id,
        p_edit_version: unit.details_version ?? 0,
        p_original_quantity: quantity,
        p_item_name: name.trim(),
        p_inventory_kind: kind,
        p_quantity: Number(count),
        p_description: description.trim(),
      })
      if (failure) throw failure
    } catch (failure) {
      setError(failure.code === 'PGRST202'
        ? 'Editing item details needs the latest database update. Please contact an administrator.'
        : failure.message)
      setBusy(false)
      return
    }
    try {
      await onSaved()
    } finally {
      dialog.current?.close()
    }
  }

  return <dialog ref={dialog} className="details-dialog inventory-edit-dialog" aria-labelledby={titleId}
    onCancel={event => { if (busy) event.preventDefault() }} onClose={onClose}>
    <h2 id={titleId}>Edit {itemLabel(unit, shelf)} · {itemName(unit, shelf)}</h2>
    <form className="inventory-feature inventory-form inventory-edit-form" aria-label="Edit item" onSubmit={save}>
      {error && <div className="connection-error inventory-edit-full-width" role="alert">{error}</div>}
      <label className="inventory-edit-full-width">Item name
        <input required maxLength={120} autoFocus disabled={busy} list={namesId} value={name} onChange={event => setName(event.target.value)}/>
      </label>
      <datalist id={namesId}>
        {shelfItems(shelf).filter(item => item.kind === kind).map(item => <option key={item.key} value={item.name}/>)}
      </datalist>
      <label className="inventory-edit-full-width">Inventory category
        <select disabled={busy} value={kind} onChange={event => setKind(event.target.value)}>
          <option value="equipment">Equipment · QR per unit</option>
          <option value="consumable">Consumables · QR per item</option>
        </select>
      </label>
      <label className="inventory-edit-full-width">Quantity
        <input required type="number" min={min} max={max} step="1" disabled={busy} value={count} onChange={event => setCount(event.target.value)}/>
      </label>
      {changingCategory && <p>Changing the category replaces the current QR label. Print the new label after saving.</p>}
      {!changingCategory && kind === 'equipment' && Number(count) > 1 &&
        <p>Extra units will get their own QR codes.</p>}
      <label className="inventory-edit-full-width">Description (optional)
        <textarea maxLength={1000} disabled={busy} value={description} onChange={event => setDescription(event.target.value)}/>
      </label>
      <div className="inventory-buttons inventory-edit-full-width">
        <button className="primary" disabled={busy || !name.trim()}>{busy ? 'Saving…' : 'Save item'}</button>
        <button type="button" className="secondary" disabled={busy} onClick={() => dialog.current.close()}>Cancel</button>
      </div>
    </form>
  </dialog>
}

function ItemEditDialog({ shelf, initialUnit, stockRecords, onClose, onSaved }) {
  const [unit, setUnit] = useState(initialUnit)
  const [error, setError] = useState(''), [busy, setBusy] = useState(false)
  const dialog = useRef(null)
  const titleId = useId()
  const hasStockChoices = stockRecords.length > 1

  useEffect(() => {
    if (!dialog.current.open) dialog.current.showModal()
  }, [])

  useEffect(() => {
    if (!busy) return
    function keepOpenWhileSaving(event) {
      if (event.key === 'Escape' && dialog.current?.open) event.preventDefault()
    }
    document.addEventListener('keydown', keepOpenWhileSaving, true)
    return () => document.removeEventListener('keydown', keepOpenWhileSaving, true)
  }, [busy])

  async function save(event) {
    event.preventDefault()
    if (busy) return
    setBusy(true); setError('')
    try {
      const { error: failure } = await supabase.rpc('inventory_update_unit', {
        p_id: unit.id, p_status: unit.status, p_condition: unit.condition, p_comment: unit.comment || '',
      })
      if (failure) throw failure
    } catch (failure) {
      setError(failure.code === '23505' ? 'This consumable already has stock with that status and condition. Choose a different combination.' : failure.message)
      setBusy(false)
      return
    }
    try {
      await onSaved()
    } finally {
      dialog.current?.close()
    }
  }

  return <dialog ref={dialog} className="details-dialog inventory-edit-dialog" aria-labelledby={titleId}
    onCancel={event => { if (busy) event.preventDefault() }} onClose={onClose}>
    <h2 id={titleId}>Edit {itemLabel(unit, shelf)} · {itemName(unit, shelf)}</h2>
    <form className="inventory-feature inventory-form inventory-edit-form" aria-label="Edit item" onSubmit={save}>
      {hasStockChoices && <label className="inventory-edit-full-width">Stock record
        <select value={unit.id} disabled={busy} autoFocus
          onChange={event => setUnit(stockRecords.find(item => item.id === event.target.value))}>
          {stockRecords.map(stock => <option key={stock.id} value={stock.id} disabled={stock.status === 'borrowed'}>
            {recordQuantity(stock, shelf)} · {stock.status.replaceAll('_', ' ')} · {stock.condition}
          </option>)}
        </select>
      </label>}
      <label>Status
        <select value={unit.status} disabled={busy} autoFocus={!hasStockChoices}
          onChange={event => setUnit({ ...unit, status: event.target.value })}>
          {['available', 'under_maintenance', 'missing', 'not_found'].map(status =>
            <option key={status} value={status}>{status.replaceAll('_', ' ')}</option>)}
        </select>
      </label>
      <label>Condition
        <select value={unit.condition} disabled={busy} onChange={event => setUnit({ ...unit, condition: event.target.value })}>
          <option value="good">Good</option><option value="damaged">Damaged</option>
        </select>
      </label>
      <label className="inventory-edit-full-width">Comment
        <textarea maxLength={1000} disabled={busy} value={unit.comment || ''} onChange={event => setUnit({ ...unit, comment: event.target.value })}/>
      </label>
      {error && <div className="connection-error inventory-edit-full-width" role="alert">{error}</div>}
      <div className="inventory-buttons">
        <button type="submit" className="primary" disabled={busy}>{busy ? 'Saving…' : 'Save item'}</button>
        <button type="button" className="secondary" disabled={busy} onClick={() => dialog.current.close()}>Cancel</button>
      </div>
    </form>
  </dialog>
}

export function ItemManagement({ shelves, onChange, canManage = false }) {
  const [query,setQuery] = useState('')
  const [details, setDetails] = useState(null)
  const [editing, setEditing] = useState(null)
  const [success, setSuccess] = useState('')
  const search = query.trim().toLowerCase()
  const allEquipment = shelves.flatMap(shelf => activeUnits(shelf).filter(item => !isConsumableUnit(item,shelf)).map(item => ({ shelf,item })))
    .sort((a,b) => itemName(a.item,a.shelf).localeCompare(itemName(b.item,b.shelf)) || a.item.unit_number-b.item.unit_number || a.item.id.localeCompare(b.item.id))
  const allConsumables = shelves.flatMap(shelf => shelfItems(shelf).filter(item => item.kind === 'consumable').map(item => ({ shelf,item })))
    .sort((a,b) => a.item.name.localeCompare(b.item.name) || a.shelf.id.localeCompare(b.shelf.id))
  const matches = values => values.some(value => String(value || '').toLowerCase().includes(search))
  const equipment = allEquipment.filter(({shelf,item}) => matches([itemLabel(item,shelf),itemName(item,shelf),item.description]))
  const consumables = allConsumables.filter(({shelf,item}) => matches([itemLabel(item.units[0],shelf),item.name,...item.units.map(stock => stock.description)]))
  function exportItems() {
    const headers = ['Category', 'Reference', 'Item name', 'Description', 'Quantity', 'Status', 'Condition', 'Shelf code', 'Shelf name', 'Laboratory']
    const rows = [
      ...allEquipment.map(({ shelf, item }) => [
        'Equipment', itemLabel(item, shelf), itemName(item, shelf), item.description || '', 1,
        item.status.replaceAll('_', ' '), item.condition, shelf.code, shelf.name, shelf.laboratory_name || '',
      ]),
      ...allConsumables.map(({ shelf, item }) => [
        'Consumable', itemLabel(item.units[0], shelf), item.name, item.units[0]?.description || '', item.quantity,
        item.units.map(unit => unit.status.replaceAll('_', ' ')).join(', '),
        item.units.map(unit => unit.condition).join(', '), shelf.code, shelf.name, shelf.laboratory_name || '',
      ]),
    ]
    downloadCsv('inventoscan-equipment-and-consumables.csv', headers, rows)
  }
  const detailsConsumable = details?.kind === 'consumable'
  const detailsRow = details && (detailsConsumable ? allConsumables : allEquipment).find(({ shelf, item }) => shelf.id === details.shelfId && (detailsConsumable ? item.key : item.id) === details.key)
  const editingShelf = shelves.find(shelf => shelf.id === editing?.shelfId)
  const editingGroup = editing?.groupKey && editingShelf ? shelfItems(editingShelf).find(item => item.key === editing.groupKey) : null
  function edit(shelf,item,groupKey) {
    if (!canManage || item.status === 'borrowed') return
    setEditing({ shelfId: shelf.id, unit: item, groupKey }); setSuccess('')
  }
  async function saved() {
    setSuccess('Item updated.')
    await onChange()
  }
  return <><section className="card page inventory-feature item-management">
    <div className="cardhead cardhead-with-search">
      <div><h2>Equipment and Consumables</h2><p>{allEquipment.length} equipment · {allConsumables.length} consumable items</p></div>
      <button type="button" className="secondary" onClick={exportItems}>Export items CSV</button>
      <input className="cardhead-search" type="search" aria-label="Search items" value={query}
        onChange={event => setQuery(event.target.value)} placeholder="Search by name, reference, or description"/>
    </div>
    <Message success={success}/>
    <div className="item-inventory-columns">
      <ItemList kind="equipment" title="Equipment" rows={equipment} search={search} onDetails={setDetails} />
      <ItemList kind="consumable" title="Consumables" rows={consumables} search={search} onDetails={setDetails} />
    </div>
  </section>
    {detailsRow && <InventoryItemDetails {...detailsRow} consumable={detailsConsumable} canManage={canManage} onClose={() => setDetails(null)} onEdit={edit} />}
    {canManage && editingShelf && <ItemEditDialog shelf={editingShelf} initialUnit={editing.unit} stockRecords={editingGroup?.units || []}
      onClose={() => setEditing(null)} onSaved={saved}/>}
  </>
}

const summaryColumns = [
  ['code', 'Code'],
  ['name', 'Name'],
  ['item_type', 'Item type'],
  ['category', 'Category'],
  ['total', 'Total'],
  ['available', 'Available'],
  ['borrowed', 'Borrowed'],
]

const summaryDetails = [
  ...summaryColumns,
  ['damaged', 'Damaged'],
  ['maintenance', 'Maintenance'],
  ['missing', 'Missing / not found'],
  ['threshold', 'Threshold'],
  ['low_stock', 'Low stock'],
]

export function Reports({ shelves }) {
  const [query, setQuery] = useState(''), [onlyLow, setOnlyLow] = useState(false)
  const [details, setDetails] = useState(null)
  const summary = inventorySummary(shelves).filter(row => `${row.code} ${row.name} ${row.item_type}`.toLowerCase().includes(query.toLowerCase()) && (!onlyLow || row.low_stock === 'Yes'))

  function exportSummary() {
    downloadCsv('inventoscan-inventory.csv', summaryDetails.map(([, label]) => label),
      summary.map(row => summaryDetails.map(([field]) => row[field])))
  }

  return <><section className="card inventory-feature table-page">
    <div className="cardhead">
      <div><h2>Inventory summary</h2><p>Current active inventory.</p></div>
      <button type="button" className="primary" onClick={exportSummary}>Export summary CSV</button>
    </div>
    <div className="inventory-filters">
      <label>Search<input value={query} onChange={event => setQuery(event.target.value)} placeholder="Shelf or item type"/></label>
      <label className="inventory-checkbox"><input type="checkbox" checked={onlyLow} onChange={event => setOnlyLow(event.target.checked)}/>Low stock only</label>
    </div>
    <TableScroll className="inventory-table inventory-summary-table mobile-summary-table" label="Inventory summary">
      <table role="table">
        <thead role="rowgroup"><tr role="row">
          {summaryColumns.map(([field, label]) => <th key={field} scope="col" role="columnheader"
            className={field === 'code' || field === 'item_type' ? undefined : 'desktop-table-column'}>{label}</th>)}
          <th scope="col" role="columnheader">Details</th>
        </tr></thead>
        <tbody role="rowgroup">
          {summary.map(row => <tr key={`${row.code}:${row.inventory_kind}:${row.item_type}`} role="row">
            {summaryColumns.map(([field, label]) => <td key={field} role="cell"
              className={field === 'code' || field === 'item_type' ? undefined : 'desktop-table-column'}>
              <span className="summary-cell-label" aria-hidden="true">{label}</span>
              {row[field] === '' ? '—' : row[field]}
            </td>)}
            <td role="cell"><button type="button" className="secondary inventory-details-trigger" aria-haspopup="dialog"
              aria-label={`Details for ${row.item_type || row.name} · ${row.code}`} onClick={() => setDetails(row)}>Details</button></td>
          </tr>)}
        </tbody>
      </table>
    </TableScroll>
    {!summary.length && <p className="empty">No inventory matches these filters.</p>}
  </section>
    {details && <DetailsDialog title="Inventory details" onClose={() => setDetails(null)}>
      <dl>{summaryDetails.map(([field, label]) => <div key={field}><dt>{label}</dt><dd>{details[field] === '' ? '—' : details[field]}</dd></div>)}</dl>
      <p className="summary-details-note">Damaged and maintenance counts may overlap.</p>
    </DetailsDialog>}
  </>
}
