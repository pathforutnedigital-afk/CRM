-- API Studio CRM: native WhatsApp Cloud API + shared inbox (Phase 1 & 2)
-- Additive only. Does not modify or delete existing CRM tables or records.

create extension if not exists pgcrypto;

create table if not exists public.whatsapp_accounts (
  id uuid primary key default gen_random_uuid(),
  workspace_id uuid not null unique references public.workspaces(id) on delete cascade,
  phone_number_id text not null unique,
  waba_id text not null,
  display_phone_number text,
  verified_name text,
  status text not null default 'connected' check (status in ('connected','disconnected','error')),
  last_error text,
  connected_at timestamptz not null default now(),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

-- Secrets are deliberately isolated from the user-readable account table.
create table if not exists public.whatsapp_secrets (
  account_id uuid primary key references public.whatsapp_accounts(id) on delete cascade,
  access_token_ciphertext text not null,
  updated_at timestamptz not null default now()
);

create table if not exists public.whatsapp_contacts (
  id uuid primary key default gen_random_uuid(),
  workspace_id uuid not null references public.workspaces(id) on delete cascade,
  account_id uuid not null references public.whatsapp_accounts(id) on delete cascade,
  wa_id text not null,
  phone text,
  display_name text,
  linked_lead_id text,
  linked_client_id text,
  assigned_to text,
  tags text[] not null default '{}',
  opted_out boolean not null default false,
  last_message_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique(account_id, wa_id)
);

create table if not exists public.whatsapp_conversations (
  id uuid primary key default gen_random_uuid(),
  workspace_id uuid not null references public.workspaces(id) on delete cascade,
  account_id uuid not null references public.whatsapp_accounts(id) on delete cascade,
  contact_id uuid not null references public.whatsapp_contacts(id) on delete cascade,
  status text not null default 'open' check (status in ('open','pending','closed')),
  assigned_to text,
  unread_count integer not null default 0 check (unread_count >= 0),
  last_message_preview text,
  last_message_at timestamptz not null default now(),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique(account_id, contact_id)
);

create table if not exists public.whatsapp_messages (
  id uuid primary key default gen_random_uuid(),
  workspace_id uuid not null references public.workspaces(id) on delete cascade,
  account_id uuid not null references public.whatsapp_accounts(id) on delete cascade,
  conversation_id uuid not null references public.whatsapp_conversations(id) on delete cascade,
  meta_message_id text unique,
  direction text not null check (direction in ('inbound','outbound')),
  message_type text not null default 'text',
  body text,
  media_id text,
  media_mime_type text,
  media_filename text,
  status text not null default 'received',
  error_message text,
  sent_by text,
  occurred_at timestamptz not null default now(),
  created_at timestamptz not null default now()
);

create index if not exists whatsapp_contacts_workspace_phone_idx on public.whatsapp_contacts(workspace_id, phone);
create index if not exists whatsapp_conversations_workspace_recent_idx on public.whatsapp_conversations(workspace_id, last_message_at desc);
create index if not exists whatsapp_messages_conversation_time_idx on public.whatsapp_messages(conversation_id, occurred_at asc);
create index if not exists whatsapp_messages_workspace_time_idx on public.whatsapp_messages(workspace_id, occurred_at desc);

-- Membership helper mirrors the existing CRM's workspace_members model.
create or replace function public.is_api_studio_workspace_member(p_workspace_id uuid)
returns boolean language sql stable security definer set search_path = public
as $$
  select exists (
    select 1 from public.workspace_members wm
    where wm.workspace_id = p_workspace_id and wm.user_id = auth.uid()
  );
$$;
revoke all on function public.is_api_studio_workspace_member(uuid) from public;
grant execute on function public.is_api_studio_workspace_member(uuid) to authenticated;

alter table public.whatsapp_accounts enable row level security;
alter table public.whatsapp_secrets enable row level security;
alter table public.whatsapp_contacts enable row level security;
alter table public.whatsapp_conversations enable row level security;
alter table public.whatsapp_messages enable row level security;

drop policy if exists "Workspace members read WhatsApp account" on public.whatsapp_accounts;
create policy "Workspace members read WhatsApp account" on public.whatsapp_accounts
for select to authenticated using (public.is_api_studio_workspace_member(workspace_id));

drop policy if exists "Workspace members manage WhatsApp contacts" on public.whatsapp_contacts;
create policy "Workspace members manage WhatsApp contacts" on public.whatsapp_contacts
for all to authenticated using (public.is_api_studio_workspace_member(workspace_id)) with check (public.is_api_studio_workspace_member(workspace_id));

drop policy if exists "Workspace members manage WhatsApp conversations" on public.whatsapp_conversations;
create policy "Workspace members manage WhatsApp conversations" on public.whatsapp_conversations
for all to authenticated using (public.is_api_studio_workspace_member(workspace_id)) with check (public.is_api_studio_workspace_member(workspace_id));

drop policy if exists "Workspace members read WhatsApp messages" on public.whatsapp_messages;
create policy "Workspace members read WhatsApp messages" on public.whatsapp_messages
for select to authenticated using (public.is_api_studio_workspace_member(workspace_id));

-- No client policies on whatsapp_secrets. Only service-role Edge Functions may access tokens.
revoke all on public.whatsapp_secrets from anon, authenticated;
grant select on public.whatsapp_accounts to authenticated;
grant select, insert, update, delete on public.whatsapp_contacts to authenticated;
grant select, insert, update, delete on public.whatsapp_conversations to authenticated;
grant select on public.whatsapp_messages to authenticated;
grant all on public.whatsapp_accounts, public.whatsapp_secrets, public.whatsapp_contacts,
  public.whatsapp_conversations, public.whatsapp_messages to service_role;

-- Realtime is optional for this phase; the UI uses short polling as a safe fallback.
