# API Studio CRM – WhatsApp Cloud API (Phase 1 & 2)

This is an additive implementation against the existing single-file API Studio CRM and its existing Supabase workspace model. It does not replace `public.records`, modify existing client/lead/payment records, or add gallery/photo-selection features.

## Included in this package

- Native WhatsApp CRM navigation and shared inbox UI.
- Workspace-owned WhatsApp account connection screen.
- Official Meta Cloud API phone-number verification.
- Encrypted access-token storage in a service-role-only table.
- Meta webhook verification and HMAC-SHA256 signature validation.
- Inbound text/media metadata capture and message status updates.
- Outbound text message sending through Meta Cloud API.
- Conversation status (Open / Pending / Closed), team assignment, unread count and manual link to existing leads/clients.
- Supabase RLS policies scoped to `workspace_members`.
- Polling fallback for inbox refresh; no client-side secret or service-role key.

## 1. Back up and stage first

1. Download a backup from API Studio CRM.
2. Apply this in a staging Supabase project/workspace first.
3. Do not run any old wacrm migrations in the API Studio project. This package contains its own small additive migration.

## 2. Apply database migration

Open Supabase Dashboard → SQL Editor and run:

`supabase/migrations/202612140001_whatsapp_crm_phase1_2.sql`

The migration assumes the existing API Studio schema has `public.workspaces(id)` and `public.workspace_members(workspace_id, user_id, role)`, matching the existing CRM workspace membership query. If your deployed membership table uses a different user key, adjust the helper function before applying.

## 3. Configure Edge Function secrets

Install/use Supabase CLI and link the existing project. Generate a random 32-byte encryption key and a webhook verification token:

```bash
openssl rand -hex 32
openssl rand -hex 24
```

Set secrets (replace placeholders):

```bash
supabase secrets set \
  WHATSAPP_ENCRYPTION_KEY="<64-hex-character-key>" \
  WHATSAPP_VERIFY_TOKEN="<random-webhook-verify-token>" \
  META_APP_SECRET="<Meta-App-Secret>" \
  META_API_VERSION="<currently-supported-Graph-API-version>"
```

Supabase provides `SUPABASE_URL`, `SUPABASE_ANON_KEY` and `SUPABASE_SERVICE_ROLE_KEY` to Edge Functions. Never put the service-role key, Meta App Secret or encryption key in `index.html`, browser storage, or a public repository.

## 4. Deploy Edge Functions

```bash
supabase functions deploy whatsapp-connect
supabase functions deploy whatsapp-send
supabase functions deploy whatsapp-disconnect
supabase functions deploy whatsapp-webhook --no-verify-jwt
```

`whatsapp-webhook` disables JWT verification because Meta calls it. The function independently validates the `X-Hub-Signature-256` HMAC using `META_APP_SECRET`. Connect, send and disconnect require a valid Supabase user JWT and verify that user belongs to the supplied workspace.

## 5. Configure Meta for Developers

1. Create/select a Meta App and add the WhatsApp product.
2. Configure the WhatsApp webhook callback URL:
   `https://<PROJECT-REF>.supabase.co/functions/v1/whatsapp-webhook`
3. Enter the exact `WHATSAPP_VERIFY_TOKEN` value set in Supabase secrets.
4. Subscribe the app to the `messages` webhook field.
5. Generate a System User permanent access token with the required WhatsApp permissions, including `whatsapp_business_management` and `whatsapp_business_messaging`.
6. Use the Phone Number ID and WhatsApp Business Account ID (WABA ID) from Meta's WhatsApp API setup.

The connection function verifies the phone number using Graph API and subscribes the Meta app to the WABA. The Graph API version must be set to a version currently supported by Meta.

## 6. Connect from API Studio CRM

1. Deploy the updated `index.html` and `assets/crm-style.css` to the existing Cloudflare Pages project.
2. Sign in to the workspace.
3. Open Engagement → WhatsApp CRM.
4. Enter Phone Number ID, WABA ID and permanent access token.
5. Click Connect WhatsApp number.
6. Send a test message to the connected business number from a personal WhatsApp account.

## Phase 1 & 2 boundaries

- Text messages can be sent from the inbox. Meta controls the customer-service window; outside the 24-hour window, an approved message template is required. Template sending is not part of this phase.
- Incoming message text and media metadata are stored. Media binaries are not mirrored/downloaded in this phase; media messages appear as attachment placeholders.
- AI replies, campaigns/broadcasts, template management, workflow automation, group messaging, voice/video calling and photo galleries are not included in this phase.
- Inbox refresh uses 12-second polling. Supabase Realtime can be added after production validation.
- The UI can manually link a WhatsApp contact to an existing lead or client. Automatic contact/lead matching is a later enhancement.

## Security and operational notes

- Access tokens are AES-GCM encrypted with `WHATSAPP_ENCRYPTION_KEY` and stored only in `whatsapp_secrets`, which has no authenticated-user policy.
- Meta webhook POST requests are accepted only after signature verification.
- Workspace membership is checked by every user-facing Edge Function; database RLS isolates contacts, conversations and messages by workspace.
- The `whatsapp_accounts` table exposes only safe account metadata to authenticated workspace members.
- Disconnect marks the account disconnected but preserves conversation history and encrypted token row. Reconnecting updates the same workspace account.
- Meta message fees and WhatsApp policy/template rules apply. This integration does not bypass opt-in or messaging restrictions.

## Validation performed in this package

- JavaScript syntax check on the embedded CRM script.
- Static checks for the new navigation entry, page renderer, connect/send actions and Edge Function endpoints.
- SQL/Edge Function source included for review.

Not performed: live Supabase migration, Meta app verification, real webhook delivery, real message send, browser end-to-end test, RLS penetration test or Cloudflare deployment. Those require your Meta credentials and Supabase deployment access.

## Existing CRM compatibility note

The WhatsApp inbox is a separate page in the existing application navigation. It does not add WhatsApp message objects to `public.records`, so the current full-record loader and backup/restore logic are not disrupted. The contact link stores the existing `leads.id` or `clients.id` string in `linked_lead_id` / `linked_client_id`; it does not copy, rename or duplicate those records.
