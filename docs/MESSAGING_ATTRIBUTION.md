# Messaging attribution and release checklist

## Evidence on 23 December 2026

Meta Ads account `1110920322882721`, campaign `120255792069620230`, Page `140034465868291`. The two ad sets' promoted objects name the same Page.

| Destination | Ad set | Audited ad | Verified route |
| --- | --- | --- | --- |
| Messenger | 120255792089100230 | 120255924957540230 | RolanPRO app → `rolanpro-bot` → signed CRM leads or bookings |
| WhatsApp | 120256011895250230 | 120256011952040230 | Business App number ending 1212 → Business Suite Inbox. No confirmed CRM webhook. |

The Meta developer console for RolanPRO app `562105949877042` shows the running Worker callback. App-level `messages` and `messaging_postbacks` are subscribed at v26.0. **`messaging_referrals` is unsubscribed.** That can suppress standalone referrals. It does not explain every missing first-message referral. The console showed no Pages in this operator's token panel. The Ads reader lacks `pages_manage_metadata`, so the Page-specific app and fields remain unverified.

Worker version `2ac81fc2-24bf-492c-8435-5746e6917771` has served 100% since Dec 10 Pacific. Its configured Page and CRM URL match. The deployed parser reads referral fields but does not check Meta's signature. The oldest matching log entries returned were Dec 16. Worker state last updated Dec 9 and 14 had no saved ad IDs. KV is temporary and last-update time cannot identify a customer or prove delivery.

The Nov 17 ad setup and Dec 23 Business Settings agree on the advertised account (ending 5917). The portfolio shows **separate** connected numbers for this Business App and the Twilio account (ending 0512). CRM's release workflow binds Twilio to the latter. Neither a Business Suite connection nor a conversation start demonstrates a CRM receipt. The existing Messenger Worker and Lead Ads endpoint do not ingest WhatsApp.

## What gets counted

Run [messaging-attribution.sql](../analytics/messaging-attribution.sql) with a read-only PostgreSQL connection. It groups by Pacific first-touch day and returns counts and ad identifiers only. A qualifying new lead needs both an acquisition row and the corresponding creation receipt. Messages on existing leads can retain referral evidence on the receipt without changing acquisition or consent. An explicit native form or a parsed form summary takes no additional direct messaging credit. Generic tags, titles, organic messages, malformed IDs and missing evidence do not qualify. Spam is excluded.

- Messenger requires a signed Page event, matching recipient, `source=ADS`, a decimal ad ID and provider time. An organic first message stays organic. The Worker remembers the first touch in its existing 30-day KV state. KV can expire or be stale on concurrent delivery. CRM signatures and database replay checks protect lead creation separately.
- The Worker recognizes the plain-text form introduction or paired “Full name” and “Phone number” labels. “Name” and “Phone” alone collect contact details. Text cannot prove a native submission ID. A later independent form receipt can create a separate record. Never merge records on timing or phone alone.
- WhatsApp Cloud uses `messages[].referral.source_type=ad`, `source_id` and the message timestamp. Status and echo deliveries are ignored. The separate signed Twilio receiver uses `ReferralSourceType`, `ReferralSourceId` and the first stored receipt time. A click ID alone cannot establish the ad.
- [The ad inventory](../src/features/integrations/messaging-referral.ts) covers the five ads read from the verified ad sets. Refresh it from scoped Meta Ads reads when ads change. Other confirmed ad IDs keep empty campaign and ad set fields. A known ad on a contradictory receiver gets no credit.
- The active CRM already copies `canonicalLeadId` when making a project. Proposal publication links the deal to that lead and its touchpoint. The report uses active and archived order IDs and canonical project/deal links, never phone, client or name matching. It does not send conversions.
- The Dec 7–23 audit found two manual Messenger matches, one linked project and no confirmed direct WhatsApp lead. Seven WhatsApp starts and three visible replies cannot establish four lost leads. The later CallRail match remains a possible assist only. Keep historical evidence separate. Any proposed correction requires individual review of the exact thread ad, time, contact and original receipt, plus owner approval. Never replay a live webhook to repair attribution.

## Release and rollback

1. Complete cross-review and GitHub CI. Get production approval before merging. The CRM ships through the numbered release workflow. No schema changes. Check the serving commit and integration health. An old Worker without verified evidence cannot generate new paid credit.
2. Before separately releasing the Worker, provision `MESSENGER_APP_SECRET` for **this Messenger app** in the CRM Infisical project through the approved Cloudflare secret binding. Confirm `PAGE_ID` and existing bindings. Missing secret or Page returns 503, invalid signature returns 403. Check the Page-specific subscription and get approval before adding `messaging_referrals`. Preserve messages, postbacks and all other app subscriptions. Do not use the Lead Sync or Ads app secret.
3. Keep Cloud intake off until the owner approves the actual account, app, Business App coexistence and webhook delivery. Confirm the provider phone-number ID for 1212 and WABA ID in WhatsApp Manager. Provision server-only `WHATSAPP_CLOUD_ACCOUNT_ID`, `WHATSAPP_CLOUD_PHONE_NUMBER_ID`, `WHATSAPP_CLOUD_APP_SECRET` and `WHATSAPP_CLOUD_VERIFY_TOKEN` through the CRM's approved Infisical/runtime path. Confirm existing CRM actor and manager settings. Configure `/api/webhooks/whatsapp` for the exact WABA's `messages` only after approval. Do not migrate the number, disconnect the app or redirect Twilio. This receiver records inbound activity without sending a bot reply.
4. The current production workflow has no Cloud variable mapping. Verify approved runtime injection separately. Middleware permits the webhook path and the unconfigured receiver returns 503. Observe the next genuine referral per channel. Verify signature and scope, original timestamp and ad, one CRM receipt per event, one touchpoint on creation, preserved source and consent, and the resulting project count. Check provider delivery and CRM persistence separately. Keep raw messages, contact IDs, headers and secrets out of verification reports.
5. For rollback use [the previous numbered CRM release](RELEASES.md). Worker rollback and restoring only individually authorized subscription changes are separate operations. Preserve the prior configuration and do not delete captured records.
