# CallRail incoming calls

Use **Post-Call** and **Outbound Post-Call** on the existing signed relay
`https://callrail.rolan-pro.com/integrations/callrail` after the receiving CRM
release has passed health checks. Both reach `/api/webhooks/callrail`. Preserve
the inbound subscription. Do not add Pre-Call, SMS or Call Modified events. CallRail can
delay Post-Call for up to 20 minutes. Recording is not needed.

For the branded ingress endpoint and its deployment/rollback checks, see
[`integrations/callrail-worker`](../integrations/callrail-worker/README.md).
The relay preserves the signed bytes; receiver authentication stays unchanged.

Set server-only `CALLRAIL_WEBHOOK_SIGNING_KEY` from Webhooks > Advanced settings
and `CALLRAIL_COMPANY_ID` to the **numeric company ID in the CallRail dashboard
URL** (the `company_id` field of its legacy-compatible webhook, not a `COM…`
API resource identifier). The production environment's protected GitHub Actions
secrets supply these values at deployment. The deployment backs up the prior
environment file and atomically updates only these two assignments. Never put
the signing key in the webhook URL, a browser, workspace JSON, logs or Git.

The endpoint verifies `Signature = base64(HMAC-SHA1(key, raw request bytes))`,
checks the company and handles inbound and outbound events separately. Every
completed inbound call, including a missed call or voicemail, is retained
as an enquiry/activity. Provider-marked spam is flagged for manager review,
never silently discarded. Managers can use **Spam / dismiss** to close an
unwanted enquiry without deleting its call history. Enriching client details
does not qualify it; the configured actual proposal-sent milestone does.
Neither duration nor CallRail's AI/good-lead label
qualifies or sells it. Unknown/withheld numbers remain visible without inventing
a contact phone. No recordings, transcripts, IP addresses or raw payloads are
stored by this importer.

Each company/call ID has one receipt. Transaction locks serialize retries and
calls from the same phone. A single existing canonical lead, including an
already-handled one with a linked project, keeps the activity on that project. Its contact,
source, attribution, consent, assignment, notes and pipeline stage are preserved.
Multiple matching leads use one visibly flagged open review enquiry without
claiming acquisition until staff resolves the identity. Dismissed enquiries
without a project and resolved review enquiries cannot hide a new call: it
creates a fresh enquiry. A legacy client with no canonical lead is shown by the
existing contact-match UI before a manager creates a project.

New enquiries appear in **New Leads** with the CallRail badge, source and call
details. Creating a project preserves `canonicalLeadId` and `leadSource`; the
same authorized call history appears on its project card. Caller ID names are
provider labels; staff should confirm the person's identity.
The latest 20 authorized calls also remain visible at the top of New Leads,
including calls attached to handled projects, so missed callbacks do not vanish
with the lead's closed status.

For new leads, genuine provider click IDs and matching landing-page campaign
parameters enter the existing acquisition ledger with `source_channel=PHONE`.
Do not join a top-level click ID to another milestone's first-touch campaign.
No call implies advertising consent: caller identifiers are not uploaded without
the existing consent gate. The ordinary proposal-sent and agreement/deposit
reconciler creates the existing Qualified/Converted events once, with PHONE as
their source. Unknown campaign IDs remain unknown; do not guess a campaign from
its name or a phone number.

CallRail's native Google Ads connection reports the initial call separately.
Use one call action, exclude text/form imports already tracked by the website,
and initially keep imported actions Secondary until a real import is verified.
Do not run Google's website forwarding-number swap and CallRail DNI against the
same number. Retain existing campaign/bidding choices pending owner review.

Before activation, verify the website loader, public webhook auth rejection,
runtime configuration and release. Then follow a genuine incoming call through
CallRail and CRM (including actual company-ID format, source and click fields).
A later genuine proposal/sale must verify Google delivery and matching. Passing
offline tests, an active integration badge and a reachable route are separate
from those production results. Never create fake Google clicks, consent or sales
to make the validation appear complete.

Reference: https://apidocs.callrail.com/ (Webhooks, Security, Calls).

## Missed calls and returned calls

When sales reaches a real customer, select **Дозвонились** (Reached) on the
original inquiry in New Leads. This works for a rep using a regular phone too.
A ring, voicemail or device answer alone is an attempt. Correct a mistaken tag
on the same lead. The existing proposal and sale milestones stay separate.

The signed Outbound Post-Call event requires `direction` and `call_type` equal
to `outbound`. Match the customer number only, under the same call and phone
locks as inbound. A callback adds history to a unique CallRail inquiry that
started with a missed call. It cannot create a lead, update a stage, send a
message or supply marketing data. Shared numbers stay out of automatic matching.
A callback arriving before the inbound event can wait for 30 minutes. The
temporary activity contains a keyed match value, no customer number. Stale
unlinked receipts are removed on the next valid call. The original channel,
click, campaign and consent remain on the acquisition record.

An owner can GET `/api/v1/integrations/callrail/recovery` for private rolling
90-day totals by original inquiry date. One active Reached tag backed by a
staff activity within 30 days after the missed call counts once. Later sales
loss preserves contact history. Spam, wrong numbers, ambiguous or shared
numbers and form-origin leads do not qualify. A repeat missed call on an
existing inquiry does not start another acquisition. `callback_attempts`
counts linked CallRail callbacks, including failed attempts. Sales can confirm
a recovered contact without a matching provider attempt.

`paid_website_candidates` is a subset for reconciliation only. It requires
provider first-call evidence, the verified website tracker (numeric ID
`534634234`, optionally set the exact provider value in
`CALLRAIL_WEBSITE_TRACKER_ID`), and an original Google click identifier.
Missing tracker/first-call data, direct ad lines and disqualified leads stay
out. Check the actual provider fields on a genuine callback before relying on
the subset. No automatic Google upload, primary conversion or bidding change
is made by this report. Check existing native and direct-ad credits before
any recovery. Keep the single sender for each conversion.

For activation, read back both event destinations and verify a genuine
callback's timestamp, one history item and one staff-confirmed result.
Never make a test call to production. To roll back, remove only the new
Outbound Post-Call destination and use the previous numbered CRM release.
No schema migration is required.

## Residential phone inquiries · December 15, 2026

Google Ads customer `6421176143` has a separate secondary CRM import action
`7946627716`, counted once per click, for campaign `24223898316`. The existing
CallRail Phone Call feed remains a separate reporting measure. Never add the two
columns together to count customers. Neither the proposal nor the sale rule
changes. The action becomes biddable only in a campaign that selects the custom
goal containing it. Check the actual campaign assignment in Google Ads.

Only newly signed first inbound receipts for the website pool qualify. The CRM
requires a unique original phone and matching original account, campaign,
production landing and click. Staff must mark Reached after the call ends and
within 30 days. For a missed call, use the original inquiry even when returning
the call on an ordinary phone. A dial, automated answer, call length or repeated
call cannot confirm contact by itself. Remove mistaken tags on the same record.

The normal sync gives forms and corrections 24 hours from the staff mark before
queuing one transaction per original lead. A second check at delivery holds a
conflicting phone, shared click, additional source, consent denial or changed
outcome. Phone checks include clients still stored only in the legacy workspace.
A matching workspace client must have been created after intake and all its
active and archived projects must trace to this inquiry. Unlinked clients and
missing creation dates hold the inquiry. With unknown permission only the
original Google click is usable.
The dedicated payload omits phone, email, user identifiers and revenue.
The scoped receipt proof is bound to the original phone, call and existing
signing key. Rotating that key holds pending candidates for manual review.

Inspect the `residential` totals in the owner-only recovery endpoint. They cover
identified Residential inquiries over the same 90 days as the recovery report.
Answered and recovered are sales-confirmed candidates. Settling is a subset.
Confirmed delivery means Google reported success, distinct from campaign
attribution. Review late collisions and ambiguous delivery against the original
transaction before any manual correction. Never replay CallRail's raw import.

Rollback the Residential campaign independently to its former goal
`6454536128`. Use the previous numbered CRM release if needed. Before rolling
back code, pause the sync and drain or hold pending phone rows so an older
generic uploader cannot consume them without the phone-specific guards.
There are no database migrations. Preserve receipts and other action IDs.
