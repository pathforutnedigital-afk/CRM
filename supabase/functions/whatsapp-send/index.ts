import { createClient } from 'https://esm.sh/@supabase/supabase-js@2'
const cors = { 'Access-Control-Allow-Origin': '*', 'Access-Control-Allow-Headers': 'authorization, apikey, content-type', 'Access-Control-Allow-Methods': 'POST, OPTIONS' }
const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status, headers: { ...cors, 'Content-Type': 'application/json' } })
function fromB64(s: string) { return Uint8Array.from(atob(s), c => c.charCodeAt(0)) }
function hexBytes(hex: string) { if (!/^[0-9a-f]{64}$/i.test(hex)) throw new Error('Invalid encryption key configuration.'); return new Uint8Array(hex.match(/.{2}/g)!.map(x => parseInt(x, 16))) }
async function decryptToken(value: string) { const [v, iv, data] = value.split('.'); if (v !== 'v1' || !iv || !data) throw new Error('Stored WhatsApp token format is invalid.'); const key = await crypto.subtle.importKey('raw', hexBytes(Deno.env.get('WHATSAPP_ENCRYPTION_KEY') || ''), 'AES-GCM', false, ['decrypt']); const plain = await crypto.subtle.decrypt({ name: 'AES-GCM', iv: fromB64(iv) }, key, fromB64(data)); return new TextDecoder().decode(plain) }
Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: cors })
  if (req.method !== 'POST') return json({ error: 'Method not allowed' }, 405)
  try {
    const url = Deno.env.get('SUPABASE_URL')!, anon = Deno.env.get('SUPABASE_ANON_KEY')!, service = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!
    const auth = req.headers.get('Authorization') || ''; const userClient = createClient(url, anon, { global: { headers: { Authorization: auth } } })
    const { data: { user }, error: authError } = await userClient.auth.getUser(); if (authError || !user) return json({ error: 'Sign in required' }, 401)
    const { workspace_id, conversation_id, text } = await req.json()
    if (!workspace_id || !conversation_id || !String(text || '').trim()) return json({ error: 'Workspace, conversation and message text are required.' }, 400)
    if (String(text).length > 4096) return json({ error: 'Text messages must be 4096 characters or fewer.' }, 400)
    const admin = createClient(url, service)
    const { data: membership } = await admin.from('workspace_members').select('workspace_id').eq('workspace_id', workspace_id).eq('user_id', user.id).maybeSingle()
    if (!membership) return json({ error: 'You do not have access to this workspace.' }, 403)
    const { data: conv, error: convError } = await admin.from('whatsapp_conversations').select('id,workspace_id,account_id,contact_id,whatsapp_contacts(phone)').eq('id', conversation_id).eq('workspace_id', workspace_id).single()
    if (convError || !conv) return json({ error: 'Conversation not found in this workspace.' }, 404)
    const { data: secret } = await admin.from('whatsapp_secrets').select('access_token_ciphertext').eq('account_id', conv.account_id).single()
    const { data: account } = await admin.from('whatsapp_accounts').select('phone_number_id,status').eq('id', conv.account_id).single()
    if (!secret || !account || account.status !== 'connected') return json({ error: 'WhatsApp account is not connected.' }, 409)
    const token = await decryptToken(secret.access_token_ciphertext)
    const contact = Array.isArray(conv.whatsapp_contacts) ? conv.whatsapp_contacts[0] : conv.whatsapp_contacts
    const to = String(contact?.phone || '').replace(/\D/g, '')
    if (!to) return json({ error: 'This contact has no usable phone number.' }, 400)
    const version = Deno.env.get('META_API_VERSION'); if (!version) return json({ error: 'Set META_API_VERSION to a currently supported Meta Graph API version.' }, 500)
    const meta = await fetch(`https://graph.facebook.com/${version}/${account.phone_number_id}/messages`, { method: 'POST', headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' }, body: JSON.stringify({ messaging_product: 'whatsapp', recipient_type: 'individual', to, type: 'text', text: { preview_url: true, body: String(text).trim() } }) })
    const result = await meta.json()
    if (!meta.ok) return json({ error: result?.error?.message || 'Meta rejected this message.', meta_error: result?.error?.code || null }, 400)
    const messageId = result?.messages?.[0]?.id || null
    const { data: saved, error: saveError } = await admin.from('whatsapp_messages').insert({ workspace_id, account_id: conv.account_id, conversation_id, meta_message_id: messageId, direction: 'outbound', message_type: 'text', body: String(text).trim(), status: 'sent', sent_by: user.id, occurred_at: new Date().toISOString() }).select('*').single()
    if (saveError) throw saveError
    await admin.from('whatsapp_conversations').update({ last_message_preview: String(text).trim().slice(0, 180), last_message_at: new Date().toISOString(), updated_at: new Date().toISOString(), status: 'open' }).eq('id', conversation_id).eq('workspace_id', workspace_id)
    return json({ message: saved })
  } catch (e) { return json({ error: e instanceof Error ? e.message : 'Unexpected send error' }, 500) }
})
