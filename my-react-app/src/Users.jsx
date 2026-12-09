import { useEffect, useState } from 'react'
import { fetchUsers, supabase } from './lib/supabase'
import { filterUsers, laboratoryRoles, loadUserLaboratories } from './lib/userLaboratories'
import './Users.css'
import TableScroll from './TableScroll'
import DetailsDialog from './DetailsDialog'
import LoadingIndicator from './LoadingIndicator'

const demoEmails = new Set([
  'demo.admin@inventoscan.test',
  'demo.labadmin@inventoscan.test',
  'demo.operator@inventoscan.test',
])

export default function Users({ laboratories, laboratorySetupRequired, onAccountChange, currentUser }) {
  const [users, setUsers] = useState([]), [assignments, setAssignments] = useState([])
  const [loading, setLoading] = useState(true), [error, setError] = useState(''), [success, setSuccess] = useState('')
  const [setupRequired, setSetupRequired] = useState(false)
  const [query, setQuery] = useState(''), [role, setRole] = useState('All'), [laboratory, setLaboratory] = useState('')
  const [detailsId, setDetailsId] = useState(null)
  const [editing, setEditing] = useState(null), [systemRole, setSystemRole] = useState('Operator'), [draft, setDraft] = useState([])
  const [busy, setBusy] = useState(false), [saveError, setSaveError] = useState('')
  const [reload, setReload] = useState(0)
  const [deleting, setDeleting] = useState(null), [confirmationEmail, setConfirmationEmail] = useState(''), [deleteError, setDeleteError] = useState('')
  const [passwordTarget, setPasswordTarget] = useState(null), [newPassword, setNewPassword] = useState(''), [confirmPassword, setConfirmPassword] = useState(''), [passwordError, setPasswordError] = useState('')
  const [showNewPassword, setShowNewPassword] = useState(false), [showConfirmPassword, setShowConfirmPassword] = useState(false)
  useEffect(() => {
    let active = true
    Promise.all([fetchUsers(), supabase ? loadUserLaboratories(supabase) : Promise.resolve({ data: [], setupRequired: true })])
      .then(([accounts, memberships]) => {
        if (!active) return
        if (accounts.error || memberships.error) throw accounts.error || memberships.error
        setUsers(accounts.data || []); setAssignments(memberships.data || []); setSetupRequired(Boolean(memberships.setupRequired))
      }).catch(failure => { if (active) setError(failure.message) })
      .finally(() => { if (active) setLoading(false) })
    return () => { active = false }
  }, [reload])
  useEffect(() => {
    if (!editing && !deleting && !passwordTarget) return
    const escape = event => { if (event.key === 'Escape' && !busy) { setEditing(null); setDeleting(null); setPasswordTarget(null) } }
    document.addEventListener('keydown', escape)
    const previous = document.activeElement
    const dialog = document.getElementById(passwordTarget ? 'user-password-dialog' : deleting ? 'user-delete-dialog' : 'user-assignment-dialog')
    dialog?.querySelector('select,input,button')?.focus()
    const trap = event => {
      if (event.key !== 'Tab') return
      const controls = [...dialog.querySelectorAll('button:not(:disabled),select:not(:disabled),input:not(:disabled)')]
      if (!controls.length) { event.preventDefault(); return }
      const first = controls[0], last = controls.at(-1)
      if (event.shiftKey && document.activeElement === first) { event.preventDefault(); last?.focus() }
      else if (!event.shiftKey && document.activeElement === last) { event.preventDefault(); first?.focus() }
    }
    dialog?.addEventListener('keydown', trap)
    return () => { document.removeEventListener('keydown', escape); dialog?.removeEventListener('keydown', trap); previous?.focus() }
  }, [editing, deleting, passwordTarget, busy])
  const activeAdmins = users.filter(user => user.role === 'Admin' && user.status === 'active').length
  const deletionBlocked = user => user.id === currentUser?.id ? 'You cannot delete your own signed-in account.'
    : user.role === 'Admin' && user.status === 'active' && activeAdmins <= 1 ? 'Keep at least one active System Admin.' : ''
  const personnel = users.filter(user => !demoEmails.has(user.email?.trim().toLowerCase()))
  const visible = filterUsers(personnel, assignments, query, role, laboratory)
  const details = personnel.find(user => user.id === detailsId)
  const rolesDisabled = busy || setupRequired || laboratorySetupRequired
  const shownAssignments = systemRole === 'Admin'
    ? assignments.filter(row => row.user_id === editing?.id).map(({ laboratory_id, role }) => ({ laboratory_id, role }))
    : draft
  const name = id => laboratories.find(lab => lab.id === id)?.name || 'Unavailable laboratory'
  function membershipDetails(user) {
    const memberships = assignments.filter(row => row.user_id === user.id)
    return <div className="user-memberships">
      {user.role === 'Admin' ? <span>All laboratories</span> : memberships.length ? memberships.map(row =>
        <div key={row.laboratory_id}><b>{name(row.laboratory_id)}</b><span>{row.role}</span></div>) : <span>Unassigned</span>}
    </div>
  }
  function open(user) {
    setEditing(user); setSystemRole(user.role); setDraft(assignments.filter(row => row.user_id === user.id).map(({ laboratory_id, role }) => ({ laboratory_id, role })))
    setSaveError(''); setSuccess('')
  }
  function openDelete(user) {
    setDeleting(user); setConfirmationEmail(''); setDeleteError(''); setSuccess('')
  }
  function openPasswordChange(user) {
    setPasswordTarget(user); setNewPassword(''); setConfirmPassword(''); setPasswordError(''); setSuccess('')
    setShowNewPassword(false); setShowConfirmPassword(false)
  }
  async function changePassword(event) {
    event.preventDefault()
    if (busy || !passwordTarget) return
    if (newPassword.length < 8) { setPasswordError('Use a password with at least 8 characters.'); return }
    if (newPassword !== confirmPassword) { setPasswordError('The passwords do not match.'); return }
    setBusy(true); setPasswordError('')
    try {
      if (!supabase) throw new Error('Connection setup required. Please contact an administrator.')
      const { data: { session }, error: sessionError } = await supabase.auth.getSession()
      if (sessionError) throw sessionError
      if (!session?.access_token) throw new Error('Your session has expired. Sign in again and retry.')
      const { error: failure } = await supabase.functions.invoke('admin-change-user-password', {
        body: { userId: passwordTarget.id, password: newPassword },
        headers: { Authorization: `Bearer ${session.access_token}` },
      })
      if (failure) {
        const payload = failure.context instanceof Response ? await failure.context.json().catch(() => null) : null
        throw new Error(payload?.error || failure.message)
      }
      setSuccess(`Password changed for ${passwordTarget.email}.`); setPasswordTarget(null); setNewPassword(''); setConfirmPassword('')
    } catch (failure) { setPasswordError(failure.message || 'Could not change this account password.') }
    finally { setBusy(false) }
  }
  function update(index, field, value) { setDraft(rows => rows.map((row, i) => i === index ? { ...row, [field]: value } : row)) }
  async function deleteAccount(event) {
    event.preventDefault()
    if (busy || !deleting || deletionBlocked(deleting) || confirmationEmail.trim().toLowerCase() !== deleting.email.toLowerCase()) return
    setBusy(true); setDeleteError('')
    try {
      const { error: failure } = await supabase.rpc('inventory_delete_user_account', { p_user_id: deleting.id, p_confirmation_email: confirmationEmail.trim() })
      if (failure) throw failure
      setUsers(rows => rows.filter(row => row.id !== deleting.id))
      setAssignments(rows => rows.filter(row => row.user_id !== deleting.id))
      setSuccess(`Account ${deleting.email} deleted.`); setDeleting(null)
      onAccountChange()
    } catch (failure) { setDeleteError(failure.code === 'PGRST202' ? 'Account deletion needs a system update. Apply account_deletion.sql in Supabase SQL Editor.' : failure.message) }
    finally { setBusy(false) }
  }
  async function save(event) {
    event.preventDefault()
    if (busy) return
    if (shownAssignments.some(row => !row.laboratory_id) || new Set(shownAssignments.map(row => row.laboratory_id)).size !== shownAssignments.length) { setSaveError('Choose a different laboratory for each assignment.'); return }
    setBusy(true); setSaveError('')
    try {
      const { error: failure } = await supabase.rpc('inventory_save_user_assignments', { p_user_id: editing.id, p_system_role: systemRole, p_assignments: shownAssignments })
      if (failure) throw failure
      setUsers(rows => rows.map(row => row.id === editing.id ? { ...row, role: systemRole } : row))
      setAssignments(rows => [...rows.filter(row => row.user_id !== editing.id), ...shownAssignments.map(row => ({ ...row, user_id: editing.id }))])
      setEditing(null); setSuccess('User roles and laboratory assignments saved.')
      onAccountChange()
    } catch (failure) { setSaveError(failure.code === 'PGRST202' ? 'User assignments need a system update. Please contact an administrator.' : failure.message) }
    finally { setBusy(false) }
  }
  return <><section className="card page users-page table-page">
    <div className="cardhead"><div><h2>Users</h2><p>Manage accounts and assign laboratory roles.</p></div><span className="badge">{visible.length} users</span></div>
    {(setupRequired || laboratorySetupRequired) && <p role="status" className="connection-error">Laboratory assignments need a system update. Existing accounts are available to view.</p>}
    {error && <div role="alert" className="connection-error">{error} <button type="button" className="secondary" onClick={() => { setLoading(true); setError(''); setReload(value => value + 1) }}>Retry</button></div>}
    {success && <p role="status" className="success-message">{success}</p>}
    <div className="users-filters">
      <label>Search users<input type="search" placeholder="Name or email" value={query} onChange={event => setQuery(event.target.value)}/></label>
      <label>Role<select aria-label="Role" value={role} onChange={event => setRole(event.target.value)}>{['All', 'System Admin', ...laboratoryRoles, 'Unassigned'].map(value => <option key={value}>{value}</option>)}</select></label>
      <label>Laboratory<select aria-label="Laboratory filter" value={laboratory} onChange={event => setLaboratory(event.target.value)}><option value="">All laboratories</option>{laboratories.map(lab => <option key={lab.id} value={lab.id}>{lab.name}</option>)}</select></label>
    </div>
    {loading ? <LoadingIndicator label="Loading personnel…" /> : !error && <>
      {!visible.length ? <div className="empty">No users match these filters.</div> : <TableScroll className="mobile-summary-table" label="User accounts">
        <table><thead><tr><th>NAME</th><th>EMAIL</th><th className="desktop-table-column">SYSTEM ROLE</th>
          <th className="desktop-table-column">LABORATORY / ROLE</th><th className="desktop-table-column">STATUS</th>
          <th className="desktop-table-column">ACTION</th><th className="mobile-table-column">DETAILS</th></tr></thead>
          <tbody>{visible.map(user => <tr key={user.id}>
            <td><b>{user.full_name}</b></td><td>{user.email}</td>
            <td className="desktop-table-column">{user.role === 'Admin' ? <span className="badge">System Admin</span> : '—'}</td>
            <td className="desktop-table-column">{membershipDetails(user)}</td>
            <td className="desktop-table-column">{user.status}</td>
            <td className="desktop-table-column"><div className="user-row-actions">
              <button type="button" className="secondary" disabled={rolesDisabled} onClick={() => open(user)} aria-label={`Manage assignments for ${user.full_name}`}>Manage roles</button>
              <button type="button" className="secondary" disabled={busy} onClick={() => openPasswordChange(user)} aria-label={`Change password for ${user.full_name}`}>Change password</button>
              <button type="button" className="user-delete-button" disabled={busy || !!deletionBlocked(user)} title={deletionBlocked(user) || undefined}
                aria-label={`Delete account for ${user.full_name}`} onClick={() => openDelete(user)}>Delete account</button>
            </div></td>
            <td className="mobile-table-column"><button type="button" className="secondary" aria-haspopup="dialog"
              aria-label={`Account details for ${user.full_name}`} onClick={() => setDetailsId(user.id)}>Details</button></td>
          </tr>)}</tbody>
        </table>
      </TableScroll>}
    </>}
    </section>
    {details && <DetailsDialog title="User details" actions={<>
      <button type="submit" value="manage" className="secondary" disabled={rolesDisabled}>Manage roles</button>
      <button type="submit" value="password" className="secondary" disabled={busy}>Change password</button>
      <button type="submit" value="delete" className="user-delete-button" disabled={busy || !!deletionBlocked(details)}
        title={deletionBlocked(details) || undefined}>Delete account</button>
    </>} onClose={action => {
      setDetailsId(null)
      if (action === 'manage' && !rolesDisabled) open(details)
      if (action === 'password' && !busy) openPasswordChange(details)
      if (action === 'delete' && !busy && !deletionBlocked(details)) openDelete(details)
    }}>
      <dl>
        <div><dt>Name</dt><dd>{details.full_name}</dd></div>
        <div><dt>Email</dt><dd>{details.email}</dd></div>
        <div><dt>System role</dt><dd>{details.role === 'Admin' ? 'System Admin' : 'Laboratory member'}</dd></div>
        <div><dt>Status</dt><dd>{details.status}</dd></div>
        <div><dt>Laboratory / role</dt><dd>{membershipDetails(details)}</dd></div>
      </dl>
    </DetailsDialog>}
    {editing && <div className="modal-backdrop"><form id="user-assignment-dialog" className="user-assignment-dialog" role="dialog" aria-modal="true" aria-labelledby="user-assignment-title" onSubmit={save}>
      <h2 id="user-assignment-title">Manage roles</h2><p>{editing.full_name} · {editing.email}</p>
      <label>System role<select aria-label="System role" value={systemRole} disabled={busy} onChange={event => { setSystemRole(event.target.value); setSaveError('') }}><option value="Operator">Laboratory member</option><option value="Admin">System Admin</option></select></label>
      <p className="assignment-help">{systemRole === 'Admin' ? 'System Admins can access all laboratories without assignments. Select Laboratory member to edit laboratory assignments.' : 'Assign laboratory responsibilities below.'}</p>
      <fieldset className="laboratory-assignment-fields" disabled={busy || systemRole === 'Admin'}>
      <legend>Laboratory assignments</legend>
      {!shownAssignments.length && <p>No laboratory assigned.</p>}
      <div className="assignment-list">{shownAssignments.map((row, index) => <div className="assignment-row" key={index}>
        <label>Laboratory<select aria-label="Assigned laboratory" required value={row.laboratory_id} disabled={busy} onChange={event => update(index, 'laboratory_id', event.target.value)}><option value="">Choose laboratory</option>{!laboratories.some(lab => lab.id === row.laboratory_id) && row.laboratory_id && <option value={row.laboratory_id}>Unavailable laboratory</option>}{laboratories.map(lab => <option key={lab.id} value={lab.id} disabled={shownAssignments.some((other, i) => i !== index && other.laboratory_id === lab.id)}>{lab.name}</option>)}</select></label>
        <label>Laboratory role<select aria-label="Laboratory role" value={row.role} disabled={busy} onChange={event => update(index, 'role', event.target.value)}>{laboratoryRoles.map(value => <option key={value}>{value}</option>)}</select></label>
        <button type="button" className="secondary" disabled={busy} onClick={() => setDraft(rows => rows.filter((_, i) => i !== index))} aria-label={`Remove assignment ${index + 1}`}>Remove</button>
      </div>)}</div>
      <button type="button" className="secondary" disabled={busy || !laboratories.some(lab => !draft.some(row => row.laboratory_id === lab.id))} onClick={() => setDraft(rows => [...rows, { laboratory_id: laboratories.find(lab => !rows.some(row => row.laboratory_id === lab.id)).id, role: 'Laboratory Operator' }])}>Add laboratory assignment</button>
      </fieldset>
      {saveError && <p role="alert" className="connection-error">{saveError}</p>}
      <div className="user-assignment-actions"><button type="button" className="secondary" disabled={busy} onClick={() => setEditing(null)}>Cancel</button><button type="submit" className="primary" disabled={busy}>{busy ? 'Saving…' : 'Save assignments'}</button></div>
    </form></div>}
    {passwordTarget && <div className="modal-backdrop"><form id="user-password-dialog" className="user-assignment-dialog user-password-dialog" role="dialog" aria-modal="true" aria-labelledby="user-password-title" onSubmit={changePassword}>
      <h2 id="user-password-title">Change account password</h2>
      <p><b>{passwordTarget.full_name}</b> · {passwordTarget.email}</p>
      <p>The new password takes effect immediately. The user will need it the next time they sign in.</p>
      <label>New password<div className="password-input-wrap"><input type={showNewPassword ? 'text' : 'password'} autoComplete="new-password" minLength={8} maxLength={128} required disabled={busy} value={newPassword} onChange={event => setNewPassword(event.target.value)}/><button type="button" className="password-visibility-toggle" aria-label={showNewPassword ? 'Hide new password' : 'Show new password'} aria-pressed={showNewPassword} onClick={() => setShowNewPassword(value => !value)}><svg viewBox="0 0 24 24" aria-hidden="true" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round">{showNewPassword ? <><path d="M3 3l18 18"/><path d="M10.6 10.6a2 2 0 002.8 2.8"/><path d="M9.9 5.2A10.8 10.8 0 0112 5c5.2 0 8.5 5.4 9 6.5a1.2 1.2 0 010 1c-.3.7-1.3 2.2-2.8 3.6M6.2 6.2c-1.8 1.3-2.9 3-3.2 3.8a1.2 1.2 0 000 1C3.5 12.1 6.8 17 12 17c.8 0 1.6-.1 2.3-.4"/></> : <><path d="M2.5 12s3.2-6 9.5-6 9.5 6 9.5 6-3.2 6-9.5 6-9.5-6-9.5-6z"/><circle cx="12" cy="12" r="2.5"/></>}</svg></button></div></label>
      <label>Confirm new password<div className="password-input-wrap"><input type={showConfirmPassword ? 'text' : 'password'} autoComplete="new-password" minLength={8} maxLength={128} required disabled={busy} value={confirmPassword} onChange={event => setConfirmPassword(event.target.value)}/><button type="button" className="password-visibility-toggle" aria-label={showConfirmPassword ? 'Hide confirmation password' : 'Show confirmation password'} aria-pressed={showConfirmPassword} onClick={() => setShowConfirmPassword(value => !value)}><svg viewBox="0 0 24 24" aria-hidden="true" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round">{showConfirmPassword ? <><path d="M3 3l18 18"/><path d="M10.6 10.6a2 2 0 002.8 2.8"/><path d="M9.9 5.2A10.8 10.8 0 0112 5c5.2 0 8.5 5.4 9 6.5a1.2 1.2 0 010 1c-.3.7-1.3 2.2-2.8 3.6M6.2 6.2c-1.8 1.3-2.9 3-3.2 3.8a1.2 1.2 0 000 1C3.5 12.1 6.8 17 12 17c.8 0 1.6-.1 2.3-.4"/></> : <><path d="M2.5 12s3.2-6 9.5-6 9.5 6 9.5 6-3.2 6-9.5 6-9.5-6-9.5-6z"/><circle cx="12" cy="12" r="2.5"/></>}</svg></button></div></label>
      {passwordError && <p role="alert" className="connection-error">{passwordError}</p>}
      <div className="user-assignment-actions"><button type="button" className="secondary" disabled={busy} onClick={() => setPasswordTarget(null)}>Cancel</button><button type="submit" className="primary" disabled={busy || newPassword.length < 8 || !confirmPassword}>{busy ? 'Changing…' : 'Change password'}</button></div>
    </form></div>}
    {deleting && <div className="modal-backdrop"><form id="user-delete-dialog" className="user-assignment-dialog user-delete-dialog" role="dialog" aria-modal="true" aria-labelledby="user-delete-title" onSubmit={deleteAccount}>
      <h2 id="user-delete-title">Delete account?</h2>
      <p><b>{deleting.full_name}</b> · {deleting.email}</p>
      <p>This permanently deletes the sign-in account and laboratory assignments. Inventory, loans, and audit history are preserved. This cannot be undone.</p>
      <label>Type {deleting.email} to confirm<input aria-label="Confirm account email" type="email" autoComplete="off" required disabled={busy} value={confirmationEmail} onChange={event => setConfirmationEmail(event.target.value)}/></label>
      {deleteError && <p role="alert" className="connection-error">{deleteError}</p>}
      <div className="user-assignment-actions"><button type="button" className="secondary" disabled={busy} onClick={() => setDeleting(null)}>Cancel</button><button type="submit" className="user-delete-button" disabled={busy || confirmationEmail.trim().toLowerCase() !== deleting.email.toLowerCase()}>{busy ? 'Deleting…' : 'Delete account permanently'}</button></div>
    </form></div>}
  </>
}
