# Work mail: Gmail or Mailflare

The owner is leaving Google Workspace (Dec 28, 2026). All CRM mail already goes through one function, `sendPrimaryGmail`, and one table, `gmail_messages`. This change adds a server switch so the same code can use Mailflare instead of Gmail. Nothing changes until the server is switched.

## What the switch covers

With `CRM_MAIL_PROVIDER=mailflare` and every `CRM_MAILFLARE_*` variable set (see `.env.example`):

- Sending: КП, staff notices, lead auto-replies and the touch chain, the client-hours queue, password recovery and letters written on the CRM mail screen go out through Mailflare `POST /api/v1/send`.
- Receiving: Mailflare's `message.inbound` webhook calls `POST /api/webhooks/mailflare` (HMAC-SHA256 of the body, header `X-Email-Platform-Signature`). The CRM then pulls the newest letters with its key, because the webhook body carries no text. The existing «Обновить» sync button pulls the same way.
- Letters are stored in `gmail_messages` under the existing primary mailbox row with ids starting `mf_`, so the mail screen and client cards keep one history. Read, star and label changes on these rows stay in the CRM.
- A missing or invalid variable keeps Gmail. The URL must be HTTPS.

## Each manager's own mailbox

Owner, Dec 28, 2026: both managers see the shared info@ with the site leads, and each one writes to clients from their own address. `CRM_MAILFLARE_MAILBOXES` lists the personal boxes (Mailflare mailbox id, address, CRM user id, name); the addresses are a setting, so a name can change without a release.

- The owner sees every box. A manager sees info@ and their own box, never the other manager's. The list, the counters, marking a letter and opening its files all follow this rule on the server, not only on the screen.
- «Почта» shows a «Ящики» block (all boxes, then each one) and «От кого» in the letter window, only when the user has more than one box. A reply goes from the box the letter came to; a new letter from the box that is open, otherwise a manager's own box and the owner's info@.
- The server refuses an «От кого» address the user may not use, before the letter can wait in the client-hours queue. Automatic letters (КП notices, auto-replies, password recovery) go from info@.
- Old Gmail letters count as info@ history.
- The sync and the webhook pull every listed box.

Not covered yet: attachments in and out (Mailflare opens them itself), Plaud by e-mail (it reads Gmail directly), and the old Gmail archive, which is imported into Mailflare from Google Takeout.

## Switch order (each step needs the owner's yes)

1. Mailflare runs on Cloudflare Workers, separate from the CRM droplet (2 GB RAM; DigitalOcean blocks outgoing SMTP). Sending through Cloudflare needs the Workers Paid plan ($5/month).
2. Create the work mailbox and the managers' boxes, and a key with `send` and `read` on those boxes only; add the webhook to `/api/webhooks/mailflare` with a new secret.
3. Set the variables on the server and test with a non-client address while MX still points to Google.
4. Import the Gmail archive and Drive from Takeout.
5. Switch MX for the domain. Keep Google until mail is seen arriving in Mailflare and the CRM, then cancel Workspace.

Rollback: set `CRM_MAIL_PROVIDER=gmail` (or remove it) and restart; MX rollback restores the recorded Google records.
