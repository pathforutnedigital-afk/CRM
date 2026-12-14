import { createClient } from 'https://esm.sh/@supabase/supabase-js@2'
const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } })
async function verifySignature(raw: string, signature: string | null, secret: string) {
  if (!signature?.startsWith('sha256=')) return false
  const key = await crypto.subtle.importKey('raw', new TextEncoder().encode(secret), { name: 'HMAC', hash: 'SHA-256' }, false, ['sign'])
  const digest = new Uint8Array(await crypto.subtle.sign('HMAC', key, new TextEncoder().encode(raw)))
  const hex = [...digest].map(b => b.toString(16).padStart(2, '0')).join('')
  const supplied = signature.slice(7).toLowerCase(); if (hex.length !== supplied.length) return false
  let diff = 0; for (let i = 0; i < hex.length; i++) diff |= hex.charCodeAt(i) ^ supplied.charCodeAt(i); return diff === 0
}
Deno.serve(async (req) => {
  if (req.method === 'GET') {
    const u = new URL(req.url), mode = u.searchParams.get('hub.mode'), token = u.searchParams.get('hub.verify_token'), challenge = u.searchParams.get('hub.challenge')
    if (mode === 'subscribe' && token && token === Deno.env.get('WHATSAPP_VERIFY_TOKEN') && challenge) return new Response(challenge, { status: 200, headers: { 'Content-Type': 'text/plain' } })
    return new Response('Webhook verification failed', { status: 403 })
  }
  if (req.method !== 'POST') return json({ error: 'Method not allowed' }, 405)
  const raw = await req.text(), appSecret = Deno.env.get('META_APP_SECRET') || ''
  if (!appSecret || !(await verifySignature(raw, req.headers.get('x-hub-signature-256'), appSecret))) return json({ error: 'Invalid webhook signature' }, 401)
  try {
    const admin = createClient(Deno.env.get('SUPABASE_URL')!, Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!)
    const payload = JSON.parse(raw)
    for (const entry of payload.entry || []) for (const change of entry.changes || []) {
      const value = change.value || {}, phoneId = value.metadata?.phone_number_id
      if (!phoneId) continue
      const { data: account } = await admin.from('whatsapp_accounts').select('id,workspace_id,status').eq('phone_number_id', String(phoneId)).maybeSingle()
      if (!account || account.status !== 'connected') continue
      for (const msg of value.messages || []) {
        const waId = String(msg.from || msg.from_user_id || ''); if (!waId) continue
        const profile = (value.contacts || []).find((c: any) => String(c.wa_id || c.user_id || '') === waId)?.profile
        const phone = String(msg.from || '').replace(/\D/g, '') || null
        const displayName = profile?.name || profile?.username || phone || 'WhatsApp contact'
        const { data: contact, error: contactError } = await admin.from('whatsapp_contacts').upsert({ workspace_id: account.workspace_id, account_id: account.id, wa_id: waId, phone, display_name: displayName, last_message_at: new Date(Number(msg.timestamp || Date.now()/1000) * 1000).toISOString(), updated_at: new Date().toISOString() }, { onConflict: 'account_id,wa_id' }).select('id').single()
        if (contactError || !contact) continue
        const { data: conv } = await admin.from('whatsapp_conversations').upsert({ workspace_id: account.workspace_id, account_id: account.id, contact_id: contact.id, status: 'open', last_message_preview: msg.text?.body || `[${msg.type || 'message'}]`, last_message_at: new Date(Number(msg.timestamp || Date.now()/1000) * 1000).toISOString(), updated_at: new Date().toISOString() }, { onConflict: 'account_id,contact_id' }).select('id,unread_count').single()
        if (!conv) continue
        const occurredAt = new Date(Number(msg.timestamp || Date.now()/1000) * 1000).toISOString()
        const body = msg.text?.body || msg.image?.caption || msg.video?.caption || msg.document?.caption || (msg.type === 'location' ? `${msg.location?.name || 'Location'} ${msg.location?.latitude || ''},${msg.location?.longitude || ''}` : '')
        const { data: inserted } = await admin.from('whatsapp_messages').upsert({ workspace_id: account.workspace_id, account_id: account.id, conversation_id: conv.id, meta_message_id: msg.id, direction: 'inbound', message_type: msg.type || 'unknown', body, media_id: msg[msg.type]?.id || null, media_mime_type: msg[msg.type]?.mime_type || null, media_filename: msg.document?.filename || null, status: 'received', occurred_at: occurredAt }, { onConflict: 'meta_message_id', ignoreDuplicates: true }).select('id')
        if (inserted?.length) await admin.from('whatsapp_conversations').update({ unread_count: Number(conv.unread_count || 0) + 1 }).eq('id', conv.id)
      }
      for (const status of value.statuses || []) {
        await admin.from('whatsapp_messages').update({ status: status.status || 'unknown', error_message: status.errors?.[0]?.title || null }).eq('meta_message_id', status.id).eq('workspace_id', account.workspace_id)
      }
    }
    return json({ received: true })
  } catch (e) { console.error('WhatsApp webhook processing failed', e); return json({ error: 'Webhook processing failed' }, 500) }
})
