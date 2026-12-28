# Work mail: Gmail or Mailflare

The owner is leaving Google Workspace (Dec 28, 2026). All CRM mail already goes through one function, `sendPrimaryGmail`, and one table, `gmail_messages`. This change adds a server switch so the same code can use Mailflare instead of Gmail. Nothing changes until the server is switched.

## What the switch covers

With `CRM_MAIL_PROVIDER=mailflare` and every `CRM_MAILFLARE_*` variable set (see `.env.example`):

- Sending: КП, staff notices, lead auto-replies and the touch chain, the client-hours queue, password recovery and letters written on the CRM mail screen go out through Mailflare `POST /api/v1/send`.
- Receiving: Mailflare's `message.inbound` webhook calls `POST /api/webhooks/mailflare` (HMAC-SHA256 of the body, header `X-Email-Platform-Signature`). The CRM then pulls the newest letters with its key, because the webhook body carries no text. The existing «Обновить» sync button pulls the same way.
- Letters are stored in `gmail_messages` under the existing primary mailbox row with ids starting `mf_`, so the mail screen and client cards keep one history. Read, star and label changes on these rows stay in the CRM.
- A missing or invalid variable keeps Gmail. The URL must be HTTPS.

Not covered yet: attachments in and out (Mailflare opens them itself), Plaud by e-mail (it reads Gmail directly), and the old Gmail archive, which is imported into Mailflare from Google Takeout.

## Switch order (each step needs the owner's yes)

1. Mailflare runs on Cloudflare Workers, separate from the CRM droplet (2 GB RAM; DigitalOcean blocks outgoing SMTP). Sending through Cloudflare needs the Workers Paid plan ($5/month).
2. Create the work mailbox and a key with `send` and `read` on that mailbox only; add the webhook to `/api/webhooks/mailflare` with a new secret.
3. Set the variables on the server and test with a non-client address while MX still points to Google.
4. Import the Gmail archive and Drive from Takeout.
5. Switch MX for the domain. Keep Google until mail is seen arriving in Mailflare and the CRM, then cancel Workspace.

Rollback: set `CRM_MAIL_PROVIDER=gmail` (or remove it) and restart; MX rollback restores the recorded Google records.
