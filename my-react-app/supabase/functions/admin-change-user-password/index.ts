import { createClient } from 'npm:@supabase/supabase-js@2.57.0'

const corsHeaders = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
  'Access-Control-Allow-Methods': 'POST, OPTIONS',
  'Content-Type': 'application/json',
}

function json(status: number, body: Record<string, string>) {
  return new Response(JSON.stringify(body), { status, headers: corsHeaders })
}

Deno.serve(async request => {
  if (request.method === 'OPTIONS') return new Response('ok', { headers: corsHeaders })
  if (request.method !== 'POST') return json(405, { error: 'Method not allowed.' })

  const url = Deno.env.get('SUPABASE_URL')
  const anonKey = Deno.env.get('SUPABASE_ANON_KEY')
  const serviceRoleKey = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')
  if (!url || !anonKey || !serviceRoleKey) return json(500, { error: 'Password changes are not configured on the server.' })

  const authorization = request.headers.get('Authorization')
  const token = authorization?.match(/^Bearer\s+(.+)$/i)?.[1]
  if (!token) return json(401, { error: 'Sign in with a System Admin account to continue.' })

  const authClient = createClient(url, anonKey, { auth: { persistSession: false, autoRefreshToken: false } })
  const { data: authData, error: authError } = await authClient.auth.getUser(token)
  if (authError || !authData.user?.email) return json(401, { error: 'Your session is invalid or expired. Sign in again.' })

  let input: { userId?: unknown; password?: unknown }
  try {
    input = await request.json()
  } catch {
    return json(400, { error: 'Invalid request.' })
  }
  if (typeof input.userId !== 'string' || !input.userId || typeof input.password !== 'string'
    || input.password.length < 8 || input.password.length > 128) {
    return json(400, { error: 'Choose a user and enter a password between 8 and 128 characters.' })
  }

  const callerEmail = authData.user.email.trim().toLowerCase()
  const callerClient = createClient(url, anonKey, {
    auth: { persistSession: false, autoRefreshToken: false },
    global: { headers: { Authorization: `Bearer ${token}` } },
  })
  const { data: callerAccount, error: callerAccountError } = await callerClient.from('user_accounts')
    .select('email,role,status').eq('email', callerEmail).maybeSingle()
  if (callerAccountError) return json(500, { error: 'Could not verify System Admin permissions.' })
  if (callerAccount?.role !== 'Admin' || callerAccount.status !== 'active') {
    return json(403, { error: 'Only an active System Admin can change account passwords.' })
  }

  const adminClient = createClient(url, serviceRoleKey, { auth: { persistSession: false, autoRefreshToken: false } })
  const { data: target, error: targetError } = await callerClient.from('user_accounts')
    .select('email').eq('id', input.userId).maybeSingle()
  if (targetError) return json(500, { error: 'Could not find the selected account.' })
  if (!target?.email) return json(404, { error: 'The selected account no longer exists.' })

  const targetEmail = target.email.trim().toLowerCase()
  let authUserId: string | null = null
  for (let page = 1; ; page++) {
    const { data, error } = await adminClient.auth.admin.listUsers({ page, perPage: 1000 })
    if (error) return json(500, { error: 'Could not locate the account sign-in record.' })
    const matches = (data.users || []).filter(user => user.email?.trim().toLowerCase() === targetEmail)
    if (matches.length) {
      if (matches.length > 1 || authUserId) {
        return json(409, { error: 'Multiple sign-in accounts match this email. Ask an administrator to resolve the duplicate accounts.' })
      }
      authUserId = matches[0].id
    }
    if (data.users.length < 1000) break
  }
  if (!authUserId) return json(404, { error: 'No sign-in account matches this user.' })

  const { error: updateError } = await adminClient.auth.admin.updateUserById(authUserId, { password: input.password })
  if (updateError) return json(400, { error: updateError.message })
  return json(200, { message: 'Password changed.' })
})
