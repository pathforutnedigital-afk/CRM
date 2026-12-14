import { createClient } from 'https://esm.sh/@supabase/supabase-js@2'
const cors = { 'Access-Control-Allow-Origin': '*', 'Access-Control-Allow-Headers': 'authorization, apikey, content-type', 'Access-Control-Allow-Methods': 'POST, OPTIONS' }
const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status, headers: { ...cors, 'Content-Type': 'application/json' } })
Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: cors })
  if (req.method !== 'POST') return json({ error: 'Method not allowed' }, 405)
  try {
    const url = Deno.env.get('SUPABASE_URL')!, anon = Deno.env.get('SUPABASE_ANON_KEY')!, service = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!
    const auth = req.headers.get('Authorization') || ''; const userClient = createClient(url, anon, { global: { headers: { Authorization: auth } } })
    const { data: { user }, error } = await userClient.auth.getUser(); if (error || !user) return json({ error: 'Sign in required' }, 401)
    const { workspace_id } = await req.json(); if (!workspace_id) return json({ error: 'Workspace ID is required.' }, 400)
    const admin = createClient(url, service)
    const { data: member } = await admin.from('workspace_members').select('workspace_id,role').eq('workspace_id', workspace_id).eq('user_id', user.id).maybeSingle()
    if (!member) return json({ error: 'You do not have access to this workspace.' }, 403)
    if (!['owner','admin','studio_admin'].includes(String(member.role || '').toLowerCase())) return json({ error: 'Only a workspace owner or admin can disconnect its WhatsApp number.' }, 403)
    const { data: account, error: updateError } = await admin.from('whatsapp_accounts').update({ status: 'disconnected', updated_at: new Date().toISOString() }).eq('workspace_id', workspace_id).select('id').maybeSingle()
    if (updateError) throw updateError
    if (account?.id) { const { error: secretError } = await admin.from('whatsapp_secrets').delete().eq('account_id', account.id); if (secretError) throw secretError }
    return json({ disconnected: true })
  } catch (e) { return json({ error: e instanceof Error ? e.message : 'Disconnect failed' }, 500) }
})
