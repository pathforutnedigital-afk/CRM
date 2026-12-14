import { createClient } from 'https://esm.sh/@supabase/supabase-js@2'
const cors = { 'Access-Control-Allow-Origin': '*', 'Access-Control-Allow-Headers': 'authorization, apikey, content-type', 'Access-Control-Allow-Methods': 'POST, OPTIONS' }
const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status, headers: { ...cors, 'Content-Type': 'application/json' } })
function hexBytes(hex: string) { if (!/^[0-9a-f]{64}$/i.test(hex)) throw new Error('WHATSAPP_ENCRYPTION_KEY must be 64 hexadecimal characters (32 bytes).'); return new Uint8Array(hex.match(/.{2}/g)!.map(x => parseInt(x, 16))) }
function b64(bytes: Uint8Array) { let s = ''; bytes.forEach(b => s += String.fromCharCode(b)); return btoa(s) }
async function encryptToken(token: string) { const key = await crypto.subtle.importKey('raw', hexBytes(Deno.env.get('WHATSAPP_ENCRYPTION_KEY') || ''), 'AES-GCM', false, ['encrypt']); const iv = crypto.getRandomValues(new Uint8Array(12)); const data = new TextEncoder().encode(token); const encrypted = new Uint8Array(await crypto.subtle.encrypt({ name: 'AES-GCM', iv }, key, data)); return `v1.${b64(iv)}.${b64(encrypted)}` }
Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: cors })
  if (req.method !== 'POST') return json({ error: 'Method not allowed' }, 405)
  try {
    const url = Deno.env.get('SUPABASE_URL')!, anon = Deno.env.get('SUPABASE_ANON_KEY')!, service = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!
    const auth = req.headers.get('Authorization') || ''; const userClient = createClient(url, anon, { global: { headers: { Authorization: auth } } })
    const { data: { user }, error: authError } = await userClient.auth.getUser(); if (authError || !user) return json({ error: 'Sign in required' }, 401)
    const { workspace_id, phone_number_id, waba_id, access_token } = await req.json()
    if (!workspace_id || !/^\d+$/.test(String(phone_number_id || '')) || !/^\d+$/.test(String(waba_id || '')) || !access_token) return json({ error: 'Workspace ID, Phone Number ID, WhatsApp Business Account ID and permanent access token are required.' }, 400)
    const admin = createClient(url, service)
    const { data: membership } = await admin.from('workspace_members').select('workspace_id,role').eq('workspace_id', workspace_id).eq('user_id', user.id).maybeSingle()
    if (!membership) return json({ error: 'You do not have access to this workspace.' }, 403)
    if (!['owner','admin','studio_admin'].includes(String(membership.role || '').toLowerCase())) return json({ error: 'Only a workspace owner or admin can connect or disconnect its WhatsApp number.' }, 403)
    const version = Deno.env.get('META_API_VERSION'); if (!version) return json({ error: 'Set META_API_VERSION in Supabase Edge Function secrets to a currently supported Meta Graph API version.' }, 500)
    const meta = await fetch(`https://graph.facebook.com/${version}/${phone_number_id}?fields=display_phone_number,verified_name`, { headers: { Authorization: `Bearer ${access_token}` } })
    const metaData = await meta.json(); if (!meta.ok) return json({ error: metaData?.error?.message || 'Meta could not verify this phone number. Check the token and Phone Number ID.' }, 400)
    const subscription = await fetch(`https://graph.facebook.com/${version}/${waba_id}/subscribed_apps`, { method: 'POST', headers: { Authorization: `Bearer ${access_token}` } })
    const subscriptionData = await subscription.json(); if (!subscription.ok) return json({ error: subscriptionData?.error?.message || 'Phone number verified, but Meta app subscription failed. Check whatsapp_business_management permission and webhook setup.' }, 400)
    const { data: account, error: accountError } = await admin.from('whatsapp_accounts').upsert({ workspace_id, phone_number_id: String(phone_number_id), waba_id: String(waba_id), display_phone_number: metaData.display_phone_number || null, verified_name: metaData.verified_name || null, status: 'connected', last_error: null, updated_at: new Date().toISOString() }, { onConflict: 'workspace_id' }).select('id,workspace_id,phone_number_id,waba_id,display_phone_number,verified_name,status,connected_at').single()
    if (accountError || !account) throw accountError || new Error('Could not save WhatsApp account.')
    const encrypted = await encryptToken(String(access_token))
    const { error: secretError } = await admin.from('whatsapp_secrets').upsert({ account_id: account.id, access_token_ciphertext: encrypted, updated_at: new Date().toISOString() }, { onConflict: 'account_id' })
    if (secretError) throw secretError
    return json({ account, message: 'WhatsApp number verified and connected.' })
  } catch (e) { return json({ error: e instanceof Error ? e.message : 'Unexpected connection error' }, 500) }
})
