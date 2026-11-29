export {}

const url = Deno.env.get('SUPABASE_URL')
const anonKey = Deno.env.get('SUPABASE_ANON_KEY')
const serviceKey = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')

const headers = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Methods': 'POST, OPTIONS',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
  'Cache-Control': 'no-store',
}

function reply(status: number, body: object): Response {
  return Response.json(body, { status, headers })
}

const uuid = /^[0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12}$/i

function generatePassword(): string {
  const bytes = crypto.getRandomValues(new Uint8Array(21))
  const alphabet = 'ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnopqrstuvwxyz23456789'
  return 'A7!' + Array.from(bytes, (byte) => alphabet[byte % alphabet.length]).join('')
}

Deno.serve(async (request: Request) => {
  if (request.method === 'OPTIONS') return new Response(null, { status: 204, headers })
  if (request.method !== 'POST') return reply(405, { error: 'method_not_allowed' })
  const authorization = request.headers.get('Authorization')
  if (!authorization?.startsWith('Bearer ')) return reply(401, { error: 'session_required' })
  if (!url || !anonKey || !serviceKey) return reply(503, { error: 'password_reset_unavailable' })

  let memberId: string
  let proposed: string | undefined
  try {
    const input = await request.json()
    if (typeof input?.member_id !== 'string' || !uuid.test(input.member_id)) {
      return reply(400, { error: 'invalid_task_assignee' })
    }
    memberId = input.member_id
    if (input.password !== undefined) {
      if (typeof input.password !== 'string' || !input.password.trim()
        || Array.from(input.password).length < 6 || new TextEncoder().encode(input.password).length > 72) {
        return reply(400, { error: 'invalid_new_password' })
      }
      proposed = input.password
    }
  } catch {
    return reply(400, { error: 'invalid_task_assignee' })
  }

  try {
    const userResponse = await fetch(`${url}/auth/v1/user`, {
      headers: { apikey: anonKey, Authorization: authorization },
    })
    if (!userResponse.ok) return reply(401, { error: 'session_required' })
    const user = await userResponse.json()
    if (typeof user.id !== 'string' || !uuid.test(user.id)) return reply(401, { error: 'session_required' })

    const serverHeaders = { apikey: serviceKey, Authorization: `Bearer ${serviceKey}`, 'Content-Type': 'application/json' }
    const permission = await fetch(`${url}/rest/v1/rpc/admin_password_target`, {
      method: 'POST', headers: serverHeaders,
      body: JSON.stringify({ p_actor: user.id, p_member: memberId }),
    })
    const target = await permission.json()
    if (!permission.ok) {
      if (target?.message === 'account_not_active') return reply(409, { error: 'account_not_active' })
      if (target?.message === 'forbidden') return reply(403, { error: 'forbidden' })
      return reply(503, { error: 'password_reset_unavailable' })
    }
    if (typeof target !== 'string' || !uuid.test(target)) return reply(503, { error: 'password_reset_unavailable' })

    const password = proposed ?? generatePassword()
    const updated = await fetch(`${url}/auth/v1/admin/users/${target}`, {
      method: 'PUT', headers: serverHeaders, body: JSON.stringify({ password }),
    })
    if (!updated.ok) {
      if (updated.status === 400 || updated.status === 422) return reply(422, { error: 'password_policy_rejected' })
      return reply(503, { error: 'password_reset_unavailable' })
    }
    return reply(200, { password })
  } catch {
    return reply(503, { error: 'password_reset_unavailable' })
  }
})
