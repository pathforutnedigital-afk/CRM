API STUDIO CRM – PHOTOGRAPHY WORKFLOW & BUSINESS MANAGEMENT UPDATE

Package files
- index.html
- assets/crm-style.css

Included improvements
1. Unified blue visual system based on Deep Navy #0B2E55, Primary Blue #145A9E, Medium Blue #2878B8, Light Blue #6FA9D5, Pale Blue #EEF6FC and white.
2. Cleaner grouped navigation for Workspace, Customer Management, Photography Studio, Client Experience, Sales & Finance, Engagement and Team & Settings.
3. Added Payment Ledger records for instalments, payment method, transaction reference, received/refunded/pending status. For clients using the ledger, the existing advance is preserved as the opening balance and ledger entries are included in the received amount calculation.
4. Added Contracts & Booking Terms tracker: package scope, deliverables, payment milestones, cancellation terms, signed document reference, signatory and status. It records contract workflow; it is not a legally verified e-signature service.
5. Added Shoot-day Call Sheets with reporting time, venue/map link, crew contacts, timings, shot requirements and client instructions.
6. Added Card & Backup Checklist with primary and secondary backup verification and card return/safe-to-format status. It is a checklist only and does not copy or back up files.
7. Added Album Design Revisions to track version, assigned designer, revision notes, approval and print dispatch. It does not include online gallery or client photo-selection functionality.
8. Added Reviews & Referrals tracker.
9. Added operational dashboard indicators for contracts awaiting response, payment entries pending, overdue production deadlines and unverified backup checks.
10. Added stable clientId links to new/updated related records where a matching client is selected, and linked lead tasks when a lead is converted to a client. Existing name-based records remain readable; old records are not bulk-rewritten or deleted.
11. Added crew-overlap warning when saving an event with a photographer or videographer already assigned to another event on the same date.
12. Extended Client 360° with a Wedding Project Workspace summary, contracts, payment ledger, album revision and review/referral panels.

Explicitly not added
- No new gallery hosting, photo-selection portal or client photo-favourite functionality.
- Existing delivery/gallery fields in the prior CRM are retained and not expanded.

Data / deployment
- New modules use the existing workspace-scoped public.records JSON data model and workspace_id.
- No SQL migration is included or required by this frontend update.
- Existing records are preserved. The new record kinds are additive.
- Before deployment, download a CRM backup from the sidebar.
- Replace index.html and assets/crm-style.css in the existing Cloudflare Pages project. Keep the existing Supabase URL, publishable key, authentication, workspace tables, RLS policies and all existing data unchanged.

Validation
- JavaScript syntax checked with Node.js.
- Static checks confirmed the new record kinds are initialized and included in the data loader.
- Live browser, Cloudflare deployment, Supabase RLS and multi-user concurrency testing have not been performed. Test in a staging workspace before production deployment.

11. Native WhatsApp CRM (Phase 1 & 2): Official Meta Cloud API connection per workspace, encrypted token storage, webhook ingestion, shared inbox, text sending, conversation status and team assignment. See WHATSAPP_PHASE_1_2_SETUP.md and supabase/ for migration and Edge Functions. Requires Supabase Edge Function deployment and Meta configuration; not active until those steps are completed.
