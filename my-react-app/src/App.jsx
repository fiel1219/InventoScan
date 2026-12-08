import { useCallback, useEffect, useRef, useState } from 'react'
import './App.css'
import './Theme.css'
import AppIcon from './AppIcon'
import BrandLogo from './BrandLogo'
import DetailsDialog from './DetailsDialog'
import TableScroll from './TableScroll'
import LoadingIndicator from './LoadingIndicator'
import { fetchShelves, fetchLaboratories, fetchTransactions, fetchApprovals, isSupabaseConfigured, returnEquipment, supabase } from './lib/supabase'
import { InventoryLabels, InventoryScanner, ReturnShelfSelect } from './InventoryQR'
import { ShelfItemEditDialog, ShelfDetailsDialog, ItemManagement, Reports } from './InventoryFeatures'
import { activeUnits, itemLabel, itemName, shelfItems, shelfUnits, availableQuantity, inventoryCategoryTotals, downloadCsv } from './lib/inventory'
import { LaboratorySelector, LaboratoryManager } from './Laboratories'
import { storedLaboratory, rememberLaboratory } from './lib/laboratories'
import Users from './Users'
import { assignedLaboratories, resolveAssignedLaboratory, loadUserLaboratories, userRoleLabel } from './lib/userLaboratories'
import InventoryChecks from './InventoryChecks'
import { canCheckInventory } from './lib/inventoryChecks'
import { navigationPages, canManageLaboratoryInventory } from './lib/navigationAccess'

const navSections = [
  { title: 'Overview', items: [{ page: 'Dashboard', icon: 'dashboard' }] },
  { title: 'Inventory', items: [
    { page: 'Shelves', icon: 'shelves' },
    { page: 'Items', label: 'Equipment and Consumables', icon: 'inventory' },
    { page: 'Inventory Checks', icon: 'checks' },
  ] },
  { title: 'Daily Operations', items: [
    { page: 'Scan QR', icon: 'scan' },
    { page: 'Returns', icon: 'returns' },
  ] },
  { title: 'Records & Reports', items: [
    { page: 'Transaction History', icon: 'history' },
    { page: 'Reports', icon: 'reports' },
  ] },
]
const admin = [{ page: 'Users', label: 'Personnel', icon: 'users' }, { page: 'Admin Approvals', icon: 'approvals' }]
const Badge = ({children,tone=''}) => <span className={'badge '+tone}>{children}</span>

function waitForRetry() {
  return new Promise(resolve => window.setTimeout(resolve, 2000))
}

function emptyShelfCardCount(cardCount, columns) {
  const rows = Math.max(2, Math.ceil(cardCount / columns))
  return rows * columns - cardCount
}

function NavigationButton({ item, active, onNavigate }) {
  return <button type="button" className={active ? 'active' : ''} aria-current={active ? 'page' : undefined} onClick={() => onNavigate(item.page)}>
    <AppIcon name={item.icon} />
    <span>{item.label || item.page}</span>
  </button>
}

export default function App() {
  const [compactNavigation, setCompactNavigation] = useState(() => window.matchMedia('(max-width: 1200px)').matches)
  useEffect(() => {
    const viewport = window.matchMedia('(max-width: 1200px)')
    const update = () => setCompactNavigation(viewport.matches)
    update()
    viewport.addEventListener('change', update)
    return () => viewport.removeEventListener('change', update)
  }, [])
  const [theme, setTheme] = useState(() => {
    try { return localStorage.getItem('inventoscan.theme') === 'dark' ? 'dark' : 'light' }
    catch { return 'light' }
  })
  useEffect(() => {
    try { localStorage.setItem('inventoscan.theme', theme) }
    catch { /* Theme switching still works when browser storage is unavailable. */ }
  }, [theme])
  const [requestedPage,setPage] = useState('Dashboard')
  const [mobile,setMobile] = useState(false)
  const [sidebarCollapsed, setSidebarCollapsed] = useState(false)
  const navigationToggle = useRef(null)
  const inventoryCheckGuard = useRef(null)
  const registerInventoryCheckGuard = useCallback(guard => {
    inventoryCheckGuard.current = guard
    return () => { if (inventoryCheckGuard.current === guard) inventoryCheckGuard.current = null }
  }, [])
  const canLeaveInventoryCheck = () => !inventoryCheckGuard.current || inventoryCheckGuard.current()
  const [query,setQuery] = useState('')
  const [allShelves,setAllShelves] = useState([])
  const [laboratories,setLaboratories] = useState([]), [preferredLaboratoryId,setPreferredLaboratoryId] = useState(storedLaboratory)
  const [laboratorySetupRequired,setLaboratorySetupRequired] = useState(false), [managingLaboratories,setManagingLaboratories] = useState(false)
  const refreshVersion = useRef(0), pendingRefreshes = useRef(0)
  const [loading,setLoading] = useState(true)
  const [error,setError] = useState('')
  const [currentUser,setCurrentUser] = useState(null)
  const [userAssignments,setUserAssignments] = useState([]), [accountVersion,setAccountVersion] = useState(0)
  const [assignmentError,setAssignmentError] = useState('')
  const [accountLoading,setAccountLoading] = useState(Boolean(supabase)), [assignmentSetupRequired,setAssignmentSetupRequired] = useState(false)
  const [selectedShelf,setSelectedShelf] = useState(null)
  const [shelfForm,setShelfForm] = useState(null)
  const [shelfItemEditor, setShelfItemEditor] = useState(null)
  const [migrationRequired,setMigrationRequired] = useState(false)
  const [unitActionsRequired,setUnitActionsRequired] = useState(true)
  const [permanentDeleteRequired,setPermanentDeleteRequired] = useState(true)
  const [itemNamesRequired,setItemNamesRequired] = useState(true)
  const [itemCategoriesRequired,setItemCategoriesRequired] = useState(true)
  async function refreshInventory(preferredLaboratoryId) {
    const version = ++refreshVersion.current
    pendingRefreshes.current++
    try {
      while (version === refreshVersion.current) {
        try {
          const [inventory,labs] = await Promise.all([fetchShelves(),fetchLaboratories()])
          if (version !== refreshVersion.current) return false
          if (inventory.error || labs.error) throw inventory.error || labs.error
          setAllShelves(inventory.data || []);setLaboratories(labs.data || []);setLaboratorySetupRequired(Boolean(labs.setupRequired))
          if (typeof preferredLaboratoryId === 'string') setPreferredLaboratoryId(preferredLaboratoryId)
          setMigrationRequired(Boolean(inventory.migrationRequired));setUnitActionsRequired(Boolean(inventory.unitActionsRequired))
          setPermanentDeleteRequired(Boolean(inventory.permanentDeleteRequired));setItemNamesRequired(Boolean(inventory.itemNamesRequired))
          setItemCategoriesRequired(Boolean(inventory.itemCategoriesRequired));setError('')
          return true
        } catch (failure) {
          if (version !== refreshVersion.current) return false
          setError(failure.message)
          await waitForRetry()
        }
      }
      return false
    }
    finally { pendingRefreshes.current--; if (version === refreshVersion.current) setLoading(false) }
  }
  function selectLaboratory(id) {
    if (!availableLaboratories.some(laboratory=>laboratory.id===id)) return
    if (id === laboratoryId || !canLeaveInventoryCheck()) return
    setPage(previous => navigationPages(currentUser,userAssignments,id).includes(previous) ? previous : 'Dashboard')
    setPreferredLaboratoryId(id);setQuery('');setSelectedShelf(null);setShelfForm(null);setShelfItemEditor(null);setMobile(false)
  }
  useEffect(() => {
    let active = true
    const invalidate = () => { refreshVersion.current++ }
    Promise.resolve().then(()=>{if(active)refreshInventory()})
    const refreshAccountAndInventory = () => { if (document.visibilityState !== 'visible') return; if (!pendingRefreshes.current) refreshInventory(); setAccountVersion(value=>value+1) }
    const timer = setInterval(refreshAccountAndInventory, 30000)
    const refresh = () => { if (document.visibilityState === 'visible') refreshAccountAndInventory() }
    document.addEventListener('visibilitychange', refresh)
    return () => { active = false; invalidate(); clearInterval(timer); document.removeEventListener('visibilitychange', refresh) }
  }, [])
  useEffect(() => {
    let active = true
    const loadAccount = async () => {
      while (active) {
        try {
          const { data, error: authError } = await supabase.auth.getUser()
          if (!active) return
          if (authError) throw authError
          if (!data.user) { setCurrentUser(null); setUserAssignments([]); return }
          const { data: account, error: accountError } = await supabase.from('user_accounts').select('id,full_name,email,role,status').eq('email', data.user.email).maybeSingle()
          if (!active) return
          if (accountError) throw accountError
          let assignments = []
          if (account?.id && account.role !== 'Admin') {
            const result = await loadUserLaboratories(supabase, account.id)
            if (!active) return
            if (result.error) throw result.error
            assignments = result.data || []
            setAssignmentSetupRequired(Boolean(result.setupRequired))
          } else setAssignmentSetupRequired(false)
          setUserAssignments(assignments)
          setAssignmentError('')
          setCurrentUser(account || { full_name: data.user.user_metadata?.full_name || 'User', email: data.user.email, role: 'Operator' })
          return
        } catch (failure) {
          if (!active) return
          setAssignmentError(failure.message)
          setCurrentUser(null)
          setUserAssignments([])
          await waitForRetry()
        }
      }
    }
    if (supabase) loadAccount().finally(()=>{if(active)setAccountLoading(false)})
    else setAccountLoading(false)
    return () => { active = false }
  }, [accountVersion])
  const availableLaboratories = accountLoading ? [] : assignedLaboratories(laboratories,currentUser,userAssignments)
  const laboratoryId = resolveAssignedLaboratory(availableLaboratories,preferredLaboratoryId)
  useEffect(() => { if (!accountLoading && !loading) rememberLaboratory(laboratoryId) }, [laboratoryId,accountLoading,loading])
  const selectedLaboratory = availableLaboratories.find(lab => lab.id === laboratoryId)
  const scopedLaboratoryId = laboratorySetupRequired ? null : selectedLaboratory?.id || null
  const dbShelves = laboratoryId ? allShelves.filter(shelf => shelf.laboratory_id === laboratoryId) : []
  const canAccessInventory = !!selectedLaboratory && !accountLoading
  const canManageInventory = canAccessInventory && canManageLaboratoryInventory(currentUser,userAssignments,scopedLaboratoryId)
  const isSystemAdmin = currentUser?.role==='Admin' && currentUser?.status==='active'
  const canInspect = !laboratorySetupRequired && canCheckInventory(currentUser,userAssignments,scopedLaboratoryId)
  const allowedPages = navigationPages(currentUser,userAssignments,scopedLaboratoryId)
  const page = allowedPages.includes(requestedPage) ? requestedPage : 'Dashboard'
  const visibleNavSections = navSections.map(section => ({ ...section, items: section.items.filter(item =>
    allowedPages.includes(item.page) && (item.page !== 'Inventory Checks' || canInspect)) })).filter(section => section.items.length)
  const shelves = dbShelves.filter(s => (s.code+' '+s.name+' '+shelfItems({ ...s, inventory_units: shelfUnits(s) }).map(item => item.name).join(' ')).toLowerCase().includes(query.toLowerCase()))
  const shelfCardCount = shelves.length + Number(canManageInventory)
  const emptyDesktopCards = emptyShelfCardCount(shelfCardCount, 3)
  const emptyTabletCards = emptyShelfCardCount(shelfCardCount, 2)
  const inventoryTotals = dbShelves.reduce((totals,shelf) => {
    const shelfTotals = inventoryCategoryTotals(shelf)
    totals.equipment += shelfTotals.equipment
    totals.consumables += shelfTotals.consumables
    return totals
  }, { equipment:0, consumables:0 })
  const go = name => { if (!allowedPages.includes(name) || (name==='Inventory Checks' && !canInspect)) return; if (name !== page && !canLeaveInventoryCheck()) return; setPage(name); setMobile(false) }
  const compactPage = ['Shelves','Returns','Transaction History','Inventory Checks','Reports','Users','Admin Approvals'].includes(page)
  const tablePage = ['Returns','Transaction History','Reports','Users','Admin Approvals'].includes(page)
  const hidePageHeader = compactPage || page === 'Items'
  const shelvesPage = page === 'Dashboard' || page === 'Shelves'
  const sidebarToggleLabel = sidebarCollapsed ? 'Expand sidebar' : 'Collapse sidebar'
  const laboratoryControls = <LaboratorySelector laboratories={availableLaboratories} selectedId={laboratoryId} loading={loading || accountLoading} onManage={isSystemAdmin ? ()=>setManagingLaboratories(true) : undefined} onSelect={selectLaboratory}/>
  const administrationLinks = isSystemAdmin && <nav className={compactNavigation ? 'sidebar-admin-nav' : 'header-admin-nav'} aria-label="Administration">
    {admin.map(item => <NavigationButton key={item.page} item={item} active={page === item.page} onNavigate={go} />)}
  </nav>
  return <div className={tablePage ? 'app table-view' : 'app'} data-theme={theme} data-sidebar-collapsed={sidebarCollapsed}><MainBrand theme={theme} onToggleTheme={() => setTheme(value => value === 'dark' ? 'light' : 'dark')}>
      {!compactNavigation && <>{laboratoryControls}{administrationLinks}</>}
    </MainBrand>
    <aside id="app-sidebar" className={mobile ? 'side open' : 'side'}>
      <div className="brand"><BrandLogo/><span><strong>VSU InventoScan</strong><small>Inventory system</small></span></div>
      <div className="sidebar-user">
        <div className="user-avatar">{(currentUser?.full_name || 'U').charAt(0).toUpperCase()}</div>
        <div><b>{currentUser?.full_name || 'Loading user...'}</b><small>{currentUser?.email || ''}</small><span>{currentUser ? userRoleLabel(currentUser,userAssignments,laboratoryId) : 'Loading role…'}{currentUser?.role !== 'Admin' && userAssignments.some(row=>row.user_id===currentUser?.id && row.laboratory_id===laboratoryId) && selectedLaboratory && ` · ${selectedLaboratory.name}`}</span></div>
        <button type="button" className="sidebar-toggle" aria-label={sidebarToggleLabel} title={sidebarToggleLabel} aria-expanded={!sidebarCollapsed} aria-controls="app-sidebar-navigation" onClick={() => setSidebarCollapsed(collapsed => !collapsed)}>
          <svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
            <path d={sidebarCollapsed ? 'M4 6h16M4 12h16M4 18h16' : 'm6 6 12 12M18 6 6 18'} />
          </svg>
        </button>
        {mobile && <button type="button" className="sidebar-close" aria-label="Close sidebar" title="Close sidebar" onClick={() => { setMobile(false); navigationToggle.current?.focus() }}><svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" aria-hidden="true"><path d="m6 6 12 12M18 6 6 18"/></svg></button>}
      </div><div id="app-sidebar-navigation" className="sidebar-navigation">
      {compactNavigation && <div className="sidebar-laboratories">{laboratoryControls}</div>}
      {visibleNavSections.map(section =>
      <section className="sidebar-section" key={section.title} aria-label={section.title}>
        <h2 className="sidebar-section-title">{section.title}</h2>
        <nav aria-label={section.title}>{section.items.map(item => <NavigationButton key={item.page} item={item} active={page === item.page} onNavigate={go} />)}</nav>
      </section>
    )}
      {compactNavigation && isSystemAdmin && <section className="sidebar-section" aria-label="Administration links"><h2 className="sidebar-section-title">Administration</h2>{administrationLinks}</section>}
    </div><nav className="sidebar-footer" aria-label="Account"><button type="button" onClick={()=>{if(canLeaveInventoryCheck())supabase?.auth.signOut()}}><AppIcon name="logout" /><span>Log out</span></button></nav></aside>
    {managingLaboratories && isSystemAdmin && <LaboratoryManager laboratories={laboratories} shelves={allShelves} setupRequired={laboratorySetupRequired} onClose={()=>setManagingLaboratories(false)} onChange={async preferredId=>{
      const nextId = typeof preferredId === 'string' && preferredId !== laboratoryId && !canLeaveInventoryCheck() ? undefined : preferredId
      if(!await refreshInventory(nextId))throw new Error('Changes were saved, but inventory could not be refreshed. Refresh the page.')
    }}/>}
    <main key={laboratoryId || 'no-laboratory'} className={[compactPage && 'compact-page', shelvesPage && 'shelves-layout', tablePage && 'table-layout'].filter(Boolean).join(' ') || undefined}>
    <header className={hidePageHeader ? 'inventory-page-header' : ['Dashboard', 'Scan QR'].includes(page) ? 'page-header-start' : undefined}>
      <button ref={navigationToggle} className="mobile" aria-label={mobile ? 'Close navigation' : 'Open navigation'} aria-expanded={mobile} aria-controls="app-sidebar" onClick={()=>setMobile(!mobile)}>☰</button>
      {!hidePageHeader && <div><h1>{page}</h1><p>{isSupabaseConfigured ? selectedLaboratory?.name || 'Laboratory inventory' : 'Connection setup required'}</p></div>}
    </header>
    {assignmentError && <div role="alert" className="connection-error">Could not load account assignments: {assignmentError}</div>}
    {error && <div className="connection-error"><b>Database connection error:</b> {error}</div>}
    {(accountLoading || loading) && <LoadingIndicator label={accountLoading ? 'Loading your laboratory assignments…' : 'Loading inventory…'} />}
    {!loading && !accountLoading && !error && !canAccessInventory && ['Dashboard','Shelves','Items','Scan QR','Reports','Returns','Transaction History','Inventory Checks'].includes(page) && <section className="card page"><h2>{isSystemAdmin ? 'No laboratories available' : 'No laboratory assigned'}</h2><p>{assignmentSetupRequired || laboratorySetupRequired ? 'Laboratory assignments need a system update. Please contact your System Admin.' : isSystemAdmin ? 'Create a laboratory to start managing its inventory.' : 'Ask your System Admin to assign you to a laboratory.'}</p>{isSystemAdmin && <button type="button" className="primary" onClick={()=>go('Users')}>Open Users</button>}{isSystemAdmin && !laboratories.length && <button type="button" className="secondary" onClick={()=>setManagingLaboratories(true)}>Add laboratory</button>}</section>}

    {migrationRequired && <section className="card inventory-alerts" role="status"><h2>Inventory setup required</h2><p>You can view inventory. Ask an administrator to complete setup before managing stock, reports, and equipment loans.</p></section>}
    {!migrationRequired && unitActionsRequired && !loading && <section className="card inventory-alerts" role="status"><h2>Equipment management update required</h2><p>Ask an administrator to update equipment management before moving or deleting equipment.</p></section>}
    {!migrationRequired && permanentDeleteRequired && !loading && <section className="card inventory-alerts" role="status"><h2>Deletion update required</h2><p>Ask an administrator to enable permanent deletion for shelves and items.</p></section>}
    {!migrationRequired && itemNamesRequired && !loading && <section className="card inventory-alerts" role="status"><h2>Item management update required</h2><p>Ask an administrator to update item management before adding named items or issuing stock by item.</p></section>}
    {!migrationRequired && !itemNamesRequired && itemCategoriesRequired && !loading && <section className="card inventory-alerts" role="status"><h2>Consumable stock update required</h2><p>Ask an administrator to update consumable stock tracking before adding or issuing quantities.</p></section>}
    {page==='Dashboard' && canAccessInventory && <section className="stats">
      {[
        { icon: 'shelves', label: 'Shelves', count: dbShelves.length, description: 'Total shelves' },
        { icon: 'equipment', label: 'Equipments', count: inventoryTotals.equipment, description: 'Total equipment' },
        { icon: 'consumables', label: 'Consumables', count: inventoryTotals.consumables, description: 'Total quantity' },
      ].map(({ icon, label, count, description }) => <div className="stat" key={icon}>
        <div className="stat-heading">
          <span className={`stat-icon stat-icon-${icon}`}><AppIcon name={icon} /></span>
          <small>{label}</small>
        </div>
        <strong>{loading ? '…' : count}</strong>
        <em>{description}</em>
      </div>)}
    </section>}
    {page==='Users' && isSystemAdmin && <Users currentUser={currentUser} laboratories={laboratories} laboratorySetupRequired={laboratorySetupRequired} onAccountChange={()=>setAccountVersion(value=>value+1)}/>}
    {page==='Inventory Checks' && canAccessInventory && canInspect && <InventoryChecks laboratoryId={scopedLaboratoryId} shelves={dbShelves} onChange={refreshInventory} registerNavigationGuard={registerInventoryCheckGuard} inventoryLoading={loading} inventoryError={error} setupRequired={migrationRequired || itemNamesRequired || itemCategoriesRequired}/>}
    {page==='Items' && canAccessInventory && !migrationRequired && <ItemManagement canManage={canManageInventory} shelves={dbShelves} onChange={refreshInventory}/>}
    {page==='Reports' && canAccessInventory && !loading && !error && !migrationRequired && <Reports shelves={dbShelves}/>}
    {page==='Scan QR' && canAccessInventory && <InventoryScanner laboratoryId={scopedLaboratoryId} shelves={dbShelves} onChange={refreshInventory} migrationRequired={migrationRequired} itemNamesRequired={itemNamesRequired} itemCategoriesRequired={itemCategoriesRequired}/>}
    {canAccessInventory && shelvesPage && <section className="card page shelves-panel">
      <div className={page === 'Shelves' ? 'cardhead cardhead-with-search' : 'cardhead'}><div><h2>{page==='Dashboard'?'Shelves':page}</h2><p>{loading?'Loading shelves…':`${shelves.length} ${shelves.length === 1 ? 'shelf' : 'shelves'}`}</p></div>
        {page === 'Shelves' && <input className="cardhead-search" type="search" aria-label="Search shelves" value={query} onChange={event => setQuery(event.target.value)} placeholder="Search shelves…"/>}
        {(loading || error) && <Badge tone={error?'bad':''}>{loading?'Loading':'Error'}</Badge>}
      </div>
      <div className="shelves-scroll" role="region" aria-label="Shelves list" tabIndex={0}>
      {!loading && !error && !shelves.length && <div className="empty shelf-empty-state">
        {dbShelves.length ? <><p>No shelves match your search.</p><button type="button" className="secondary" onClick={()=>setQuery('')}>Clear search</button></> : <p>No shelves in this laboratory yet.</p>}
      </div>}
      <div className="shelves">{shelves.map(s=>{
        const totals = inventoryCategoryTotals({ ...s, inventory_units: shelfUnits(s) })
        return <article className="shelf" key={s.id} onClick={()=>setSelectedShelf(s)}><div className="shelf-card-heading"><AppIcon name="shelves" /><Badge>{availableQuantity(s)} available</Badge></div><h2>{s.name}</h2><p>{s.code}</p>{s.description && <p className="item-description">{s.description}</p>}<hr/>
          <div className="shelf-category-totals"><small><b>{totals.equipment}</b> total equipment</small><small><b>{totals.consumables}</b> total consumables</small></div>
          <small className="shelf-stock-total"><b>{totals.equipment + totals.consumables}</b> total quantity <span>{activeUnits(s).filter(u=>u.status==='borrowed').length} borrowed</span></small>
        </article>
      })}
        {canManageInventory && <button type="button" className="shelf shelf-add-card" aria-label="Add shelf" aria-haspopup="dialog" title="Add shelf" disabled={loading || Boolean(error) || migrationRequired} onClick={() => setShelfForm({})}>
          <AppIcon name="plus" />
        </button>}
        {!loading && !error && !query && Array.from({ length: Math.max(emptyDesktopCards, emptyTabletCards) }, (_, index) => (
          <div key={`empty-shelf-${index}`} className="shelf-placeholder" aria-hidden="true" data-desktop={index < emptyDesktopCards} data-tablet={index < emptyTabletCards} />
        ))}
      </div></div>
    </section>}
    {shelfForm && canManageInventory && <ShelfDetailsDialog shelf={shelfForm} laboratoryId={scopedLaboratoryId} onClose={()=>setShelfForm(null)} onSaved={async()=>{ setQuery(''); await refreshInventory(); setShelfForm(null) }}/>}
    {!shelfForm && selectedShelf && dbShelves.some(shelf=>shelf.id===selectedShelf.id) && <InventoryLabels key={selectedShelf.id} shelf={dbShelves.find(shelf => shelf.id === selectedShelf.id)} shelves={dbShelves} close={()=>setSelectedShelf(null)} onChange={refreshInventory} onEditShelf={setShelfForm} onEditItem={setShelfItemEditor} canManage={canManageInventory} migrationRequired={migrationRequired} unitActionsRequired={unitActionsRequired} permanentDeleteRequired={permanentDeleteRequired} itemNamesRequired={itemNamesRequired} itemCategoriesRequired={itemCategoriesRequired} />}
    {canManageInventory && shelfItemEditor && <ShelfItemEditDialog {...shelfItemEditor} onClose={() => setShelfItemEditor(null)} onSaved={() => refreshInventory()}/>}
    {((canAccessInventory && ['Returns','Transaction History'].includes(page)) || (isSystemAdmin && page==='Admin Approvals')) && <DatabaseTable key={`${page}:${laboratoryId}`} laboratoryId={scopedLaboratoryId} page={page} onChange={refreshInventory} migrationRequired={migrationRequired} shelves={dbShelves}/>}
    </main></div>
}

function MainBrand({ children, theme, onToggleTheme }) {
  const dark = theme === 'dark'
  return <div className="main-brand-user"><div className="brand"><BrandLogo/><span><strong>VSU InventoScan</strong><small>Inventory system</small></span></div><div className="header-controls">{children}</div>
    <button type="button" className="theme-toggle" onClick={onToggleTheme} aria-label={`Switch to ${dark ? 'light' : 'dark'} mode`} aria-pressed={dark} title={`Switch to ${dark ? 'light' : 'dark'} mode`}>
      <svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
        {dark ? <><circle cx="12" cy="12" r="4"/><path d="M12 2v2m0 16v2M2 12h2m16 0h2M5 5l1.5 1.5m11 11L19 19M5 19l1.5-1.5m11-11L19 5"/></> : <path d="M20.7 13.1A9 9 0 0 1 10.9 3.3 9 9 0 1 0 20.7 13.1Z"/>}
      </svg><span>{dark ? 'Light mode' : 'Dark mode'}</span>
    </button>
  </div>
}

function transactionItemLocation(record) {
  const shelf = record.checkout_shelf_code || record.inventory_units?.shelves?.code
  const unit = record.checkout_unit_number ?? record.inventory_units?.unit_number
  const unitLabel = unit == null ? '' : `#${String(unit).padStart(3, '0')}`
  return [shelf, unitLabel].filter(Boolean).join(' ')
}

function TransactionDetails({ record, onClose, title = 'Transaction details', actions }) {
  const details = [
    ['Reference', record.reference],
    ['Status', record.returned_at ? 'Returned' : 'Borrowed'],
    ['Borrower', record.borrowers?.name],
    ['Item', record.checkout_item_name || record.inventory_units?.shelves?.item_type],
    ['Shelf / unit', transactionItemLocation(record)],
    ['Borrowed', record.borrowed_at && new Date(record.borrowed_at).toLocaleString()],
    ['Expected return', record.expected_return_at],
    ['Returned', record.returned_at && new Date(record.returned_at).toLocaleString()],
    ['Borrowed by', record.borrowed_by],
    ['Returned by', record.returned_by],
    ['Return condition', record.return_condition?.replaceAll('_', ' ')],
  ]

  return <DetailsDialog title={title} onClose={onClose} actions={actions}>
    <dl>
      {details.map(([label, value]) => <div key={label}><dt>{label}</dt><dd>{value || '—'}</dd></div>)}
      <div className="details-dialog-notes"><dt>Notes</dt><dd>{record.comment || '—'}</dd></div>
    </dl>
  </DetailsDialog>
}

function TransactionHistory({ rows, loading, error }) {
  const [filter, setFilter] = useState('all')
  const [details, setDetails] = useState(null)
  const filteredRows = rows.filter(row => filter === 'all' || (filter === 'returned' ? Boolean(row.returned_at) : !row.returned_at))
  function exportHistory() {
    const headers = ['Reference', 'Borrower', 'Borrower ID', 'Item', 'Shelf', 'Unit number', 'Borrowed at', 'Expected return', 'Returned at', 'Status', 'Return condition', 'Borrowed by', 'Returned by', 'Comment']
    downloadCsv('inventoscan-transaction-history.csv', headers, filteredRows.map(record => [
      record.reference,
      record.borrowers?.name,
      record.borrowers?.identity_number,
      record.checkout_item_name || record.inventory_units?.shelves?.item_type,
      record.checkout_shelf_code || record.inventory_units?.shelves?.code,
      record.checkout_unit_number ?? record.inventory_units?.unit_number,
      record.borrowed_at,
      record.expected_return_at,
      record.returned_at,
      record.returned_at ? 'Returned' : 'Borrowed',
      record.return_condition?.replaceAll('_', ' '),
      record.borrowed_by,
      record.returned_by,
      record.comment,
    ]))
  }

  return <>
    <section className="card page transaction-history table-page">
      <div className="cardhead"><div><h2>Transaction History</h2><p>All checkout and return records.</p></div><div className="history-controls">
        <div className="history-filter-buttons" role="group" aria-label="Filter transaction history">
          {[['all', 'All'], ['borrowed', 'Borrow'], ['returned', 'Return']].map(([value, label]) => <button key={value} type="button" aria-pressed={filter === value} onClick={() => setFilter(value)}>{label}</button>)}
        </div>
        <Badge>{filteredRows.length} {filteredRows.length === 1 ? 'record' : 'records'}</Badge>
        <button type="button" className="primary" disabled={loading || Boolean(error) || !filteredRows.length} onClick={exportHistory}>Export CSV</button>
      </div></div>
      {error && <div className="connection-error">{error}</div>}
      {loading && <LoadingIndicator label="Loading transactions…" />}
      {!loading && !error && !filteredRows.length && <div className="empty">No transactions match this filter.</div>}
      {filteredRows.length > 0 && <TableScroll className="history-table-scroll mobile-summary-table" label="Transaction records">
        <table><thead><tr><th>BORROWER</th><th>ITEM</th><th className="desktop-table-column">BORROWED</th>
          <th className="desktop-table-column">EXPECTED RETURN</th><th className="desktop-table-column">BORROWED BY</th>
          <th className="desktop-table-column">STATUS</th><th>DETAILS</th></tr></thead>
          <tbody>{filteredRows.map(record => <tr key={record.id}>
            <td>{record.borrowers?.name || '—'}</td>
            <td>{record.checkout_item_name && <><b>{record.checkout_item_name}</b><br/></>}{transactionItemLocation(record) || '—'}</td>
            <td className="desktop-table-column">{new Date(record.borrowed_at).toLocaleDateString()}</td>
            <td className="desktop-table-column">{record.expected_return_at}</td><td className="desktop-table-column">{record.borrowed_by || '—'}</td>
            <td className="desktop-table-column"><Badge tone={record.returned_at ? 'neutral' : ''}>{record.returned_at ? 'Returned' : 'Borrowed'}</Badge></td>
            <td><button type="button" className="secondary" aria-haspopup="dialog" aria-label={record.borrowers?.name ? `Details for ${record.borrowers.name}` : 'Transaction details'} onClick={() => setDetails(record)}>Details</button></td>
          </tr>)}</tbody>
        </table>
      </TableScroll>}
    </section>
    {details && <TransactionDetails record={details} onClose={() => setDetails(null)} />}
  </>
}

function DatabaseTable({ page, onChange, migrationRequired, shelves = [], laboratoryId }) {
  const [returnBusy, setReturnBusy] = useState(false), [approvingId,setApprovingId] = useState(null)
  const [returnSearch, setReturnSearch] = useState('')
  const [rows, setRows] = useState([]), [loading, setLoading] = useState(true), [error, setError] = useState('')
  const [selectedRowId, setSelectedRowId] = useState(null)
  const [returning, setReturning] = useState(null), [returnCondition, setReturnCondition] = useState('good')
  const [returnShelfId, setReturnShelfId] = useState(''), [returnReason, setReturnReason] = useState('')
  const [physicalReturn, setPhysicalReturn] = useState(false), [returnNotice, setReturnNotice] = useState('')
  useEffect(() => {
    let active = true
    const load = page === 'Returns' || page === 'Transaction History' ? fetchTransactions(page === 'Returns',laboratoryId) : page === 'Admin Approvals' ? fetchApprovals() : Promise.resolve({ data: [] })
    load.then(({ data, error }) => { if (!active) return; if (error) setError(error.message); else setRows(data || []) })
      .catch(failure=>{if(active)setError(failure.message)})
      .finally(()=>{if(active)setLoading(false)})
    return ()=>{active=false}
  }, [page,laboratoryId])
  const isReturns = page === 'Returns', isHistory = page === 'Transaction History', isApprovals = page === 'Admin Approvals'
  const rowDetails = rows.find(row => row.id === selectedRowId)
  const activeReturns = rows.filter(r => !r.returned_at)
  const search = returnSearch.trim().toLowerCase()
  const matchingReturns = search ? activeReturns.filter(record => [
    record.reference,
    record.borrowers?.name,
    record.checkout_item_name || record.inventory_units?.shelves?.item_type,
    transactionItemLocation(record),
    record.inventory_units?.shelves?.name,
  ].some(value => value?.toLowerCase().includes(search))) : activeReturns
  const activeLoanUnits = new Set(activeReturns.map(row => row.unit_id))
  const recoveryItems = isReturns ? shelves.flatMap(shelf => activeUnits(shelf)
    .filter(unit => unit.status === 'borrowed' && !activeLoanUnits.has(unit.id)).map(unit => ({ shelf, unit }))) : []
  const returnStatusWarning = !loading && !returnBusy && !error && recoveryItems.length > 0 && <div className="return-status-warning">
    <p>Some equipment is marked borrowed without an active loan. Review it to confirm its physical return.</p>
    <div className="unit-action-buttons">{recoveryItems.map(item => <button type="button" className="secondary" key={item.unit.id}
      onClick={() => returnItem(item)}>Review {item.shelf.code} · {itemLabel(item.unit, item.shelf)}</button>)}</div>
  </div>
  function returnItem(item) {
    setReturning(item); setReturnCondition('good'); setReturnShelfId(''); setReturnReason('')
    setPhysicalReturn(false); setReturnNotice(''); setError('')
  }
  async function confirmReturn(event) {
    event.preventDefault()
    if (migrationRequired) { setError('Complete the database setup shown above before returning items.'); return }
    if (!returning || returnBusy) return
    const destination = shelves.find(shelf => shelf.id === returnShelfId && shelf.status === 'active')
    if (!destination) { setError('Choose an active return shelf.'); return }
    if (returning.unit && (!physicalReturn || !returnReason.trim())) {
      setError('Confirm that the equipment is physically back and enter a reason.')
      return
    }
    setReturnBusy(true); setError('')
    try {
      const placed = await returnEquipment({ loanId: returning.loan?.id, unitId: returning.unit?.id,
        condition: returnCondition, shelfId: destination.id, reason: returnReason.trim() })
      if (returning.loan) setRows(previous => previous.filter(item => item.id !== returning.loan.id))
      setReturnNotice(placed ? `Equipment returned to ${destination.name}.` : 'Return recorded. The equipment has another active loan.')
      setReturning(null)
      await onChange()
    } catch (failure) { setError(failure.message) } finally { setReturnBusy(false) }
  }
  const loan = returning?.loan
  const checkoutNumber = loan?.checkout_unit_number ?? loan?.inventory_units?.unit_number
  const checkoutShelf = loan?.checkout_shelf_code || loan?.inventory_units?.shelves?.code
  const returnModal = returning && <div className="modal-backdrop return-modal-backdrop">
    <form className="return-modal" aria-label="Return item" onSubmit={confirmReturn}>
      <div className="return-modal-heading">
        <span className="return-modal-icon" aria-hidden="true">↩</span>
        <h2>Return item</h2>
      </div>
      {loan ? <p>Confirm the return of <b>{loan.checkout_item_name || loan.inventory_units?.shelves?.item_type || 'equipment'}{checkoutShelf && checkoutNumber != null ? ` · ${checkoutShelf} #${String(checkoutNumber).padStart(3, '0')}` : ''}</b> from <b>{loan.borrowers?.name || 'the borrower'}</b>.</p>
        : <p>Confirm the physical return of <b>{itemName(returning.unit, returning.shelf)} · {itemLabel(returning.unit, returning.shelf)}</b>.</p>}
      <label>Return condition<select disabled={returnBusy} value={returnCondition} onChange={event => setReturnCondition(event.target.value)}><option value="good">Good</option><option value="damaged">Damaged</option></select></label>
      <ReturnShelfSelect shelves={shelves} value={returnShelfId} onChange={setReturnShelfId} disabled={returnBusy}/>
      {returning.unit && <>
        <label>Return confirmation reason<textarea required maxLength={1000} disabled={returnBusy} value={returnReason} onChange={event => setReturnReason(event.target.value)}/></label>
        <label className="unit-return-confirmation"><input type="checkbox" required disabled={returnBusy} checked={physicalReturn} onChange={event => setPhysicalReturn(event.target.checked)}/>Equipment is physically back in the laboratory</label>
      </>}
      {error && <div role="alert" className="connection-error">{error}</div>}
      <div className="return-modal-actions">
        <button type="button" className="secondary" onClick={() => { setReturning(null); setError('') }} disabled={returnBusy}>Cancel</button>
        <button type="submit" className="primary" disabled={returnBusy || !returnShelfId}>Confirm return</button>
      </div>
    </form>
  </div>
  async function approve(row, requestedRole) {
    if (approvingId) return
    setApprovingId(row.id);setError('')
    try {
      const {error:failure}=await supabase.rpc('inventory_approve_account',{p_approval_id:row.id,p_role:requestedRole})
      if(failure)throw failure
      setRows(previous=>previous.filter(item=>item.id!==row.id))
      setSelectedRowId(id => id === row.id ? null : id)
    }catch(failure){setError(failure.code==='PGRST202'?'Account approvals need the security update. Please contact your System Admin.':failure.message)}
    finally{setApprovingId(null)}
  }
  function approvalRoleSelect(row) {
    return <select aria-label={`Role for ${row.full_name}`} disabled={Boolean(approvingId)} value={row.requested_role || 'Operator'}
      onChange={event => {
        const requestedRole = event.target.value
        setRows(previous => previous.map(record => record.id === row.id ? { ...record, requested_role: requestedRole } : record))
      }}>
      <option value="Admin">System Admin</option><option value="Operator">Laboratory member</option>
    </select>
  }
  function approveButton(row) {
    return <button type="button" className="primary" disabled={Boolean(approvingId)}
      onClick={() => approve(row, row.requested_role || 'Operator')}>{approvingId === row.id ? 'Approving…' : 'Approve'}</button>
  }
  if (isHistory) return <TransactionHistory rows={rows} loading={loading} error={error} />
  if (isReturns) return <>
    <section className="card page table-page">
      <div className="cardhead cardhead-with-search returns-heading">
        <div><h2>Returns</h2><p>Process borrowed items returned to the laboratory.</p></div>
        <input className="cardhead-search" type="search" aria-label="Search returns" placeholder="Reference, borrower, or item"
          value={returnSearch} onChange={event => setReturnSearch(event.target.value)}/>
        <Badge>{search && activeReturns.length ? `${matchingReturns.length} of ${activeReturns.length}` : activeReturns.length} active</Badge>
      </div>
      {error && !returning && <div className="connection-error">{error}</div>}
      {returnNotice && <p className="success-message" role="status">{returnNotice}</p>}
      {returnStatusWarning}
      {loading && <LoadingIndicator label="Loading returns…" />}
      {!loading && !error && !activeReturns.length && <div className="empty">No active loan records are waiting for return.</div>}
      {activeReturns.length > 0 && !matchingReturns.length && <p className="empty" role="status">No active loans match your search.</p>}
      {matchingReturns.length > 0 && <TableScroll className="mobile-summary-table" label="Borrowed equipment">
        <table>
          <thead><tr><th className="desktop-table-column">REFERENCE</th><th>BORROWER</th><th>ITEM</th>
            <th className="desktop-table-column">BORROWED</th><th className="desktop-table-column">EXPECTED RETURN</th>
            <th className="desktop-table-column">ACTION</th><th className="mobile-table-column">DETAILS</th></tr></thead>
          <tbody>{matchingReturns.map(r => <tr key={r.id}>
            <td className="desktop-table-column"><b>{r.reference}</b></td><td>{r.borrowers?.name || '—'}</td>
            <td>{r.checkout_item_name && <b className="mobile-table-item-name">{r.checkout_item_name}</b>}{transactionItemLocation(r) || '—'}</td>
            <td className="desktop-table-column">{new Date(r.borrowed_at).toLocaleDateString()}</td>
            <td className="desktop-table-column">{r.expected_return_at}</td>
            <td className="desktop-table-column"><button type="button" className="primary" onClick={() => returnItem({ loan: r })}>Mark returned</button></td>
            <td className="mobile-table-column"><button type="button" className="secondary" aria-haspopup="dialog"
              aria-label={`Return details for ${r.borrowers?.name || r.reference}`} onClick={() => setSelectedRowId(r.id)}>Details</button></td>
          </tr>)}</tbody>
        </table>
      </TableScroll>}
    </section>
    {rowDetails && <TransactionDetails record={rowDetails} title="Return details"
      actions={<button type="submit" value="return" className="primary">Mark returned</button>}
      onClose={action => {
        setSelectedRowId(null)
        if (action === 'return') returnItem({ loan: rowDetails })
      }}/>}
    {returnModal}
  </>
  if (isApprovals) return <><section className="card page table-page admin-approvals">
    <div className="cardhead">
      <div><h2>Admin Approvals</h2><p>Choose a system role before approving each account</p></div>
      <Badge>{rows.length} {rows.length === 1 ? 'request' : 'requests'}</Badge>
    </div>
    {loading && <LoadingIndicator label="Loading requests…" />}
    {error && <div className="connection-error">{error}</div>}
    <TableScroll className="mobile-summary-table" label="Account approval requests">
      <table><thead><tr><th>NAME</th><th>EMAIL</th><th className="desktop-table-column">ASSIGN ROLE</th>
        <th className="desktop-table-column">STATUS</th><th className="desktop-table-column">ACTION</th>
        <th className="mobile-table-column">DETAILS</th></tr></thead>
        <tbody>
          {!loading && !error && !rows.length && <tr>
            <td colSpan={5} className="table-empty desktop-table-column">No pending account requests.</td>
            <td colSpan={3} className="table-empty mobile-table-column">No pending account requests.</td>
          </tr>}
          {rows.map(r => <tr key={r.id}>
            <td><b>{r.full_name}</b></td><td>{r.email}</td>
            <td className="desktop-table-column">{r.status === 'pending' ? approvalRoleSelect(r) : r.requested_role}</td>
            <td className="desktop-table-column"><Badge tone={r.status === 'pending' ? '' : 'neutral'}>{r.status}</Badge></td>
            <td className="desktop-table-column">{r.status === 'pending' && approveButton(r)}</td>
            <td className="mobile-table-column"><button type="button" className="secondary" aria-haspopup="dialog"
              aria-label={`Approval details for ${r.full_name}`} onClick={() => setSelectedRowId(r.id)}>Details</button></td>
          </tr>)}
        </tbody>
      </table>
    </TableScroll>
  </section>
    {rowDetails && <DetailsDialog title="Account request details" onClose={() => setSelectedRowId(null)}
      actions={rowDetails.status === 'pending' && approveButton(rowDetails)}>
      <dl>
        <div><dt>Name</dt><dd>{rowDetails.full_name}</dd></div>
        <div><dt>Email</dt><dd>{rowDetails.email}</dd></div>
        <div><dt>Status</dt><dd>{rowDetails.status}</dd></div>
        <div><dt>{rowDetails.status === 'pending' ? 'Assign role' : 'System role'}</dt>
          <dd>{rowDetails.status === 'pending' ? approvalRoleSelect(rowDetails) : rowDetails.requested_role}</dd></div>
      </dl>
      {error && <p role="alert" className="connection-error">{error}</p>}
    </DetailsDialog>}
  </>
  return null
}
