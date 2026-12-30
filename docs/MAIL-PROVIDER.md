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

## Managers' own addresses while the mail is still Gmail

Owner, Dec 29, 2026: info@ stays in Google for about a month; Daniel's and Misha's Google mailboxes are removed, their addresses become free aliases of info@, and each manager works their own mail in the CRM. `CRM_GMAIL_ALIASES` lists those aliases (address, CRM user id, name). Empty or unset changes nothing.

- A letter sent from an alias, or to it (To or Cc), is that manager's box; every other info@ letter is the shared box. A letter that reached an alias only through Bcc shows as info@, because Gmail does not keep the alias in its headers.
- The same rule as above: the owner sees every box, a manager info@ plus their own, on the server (list, counters, marking, files), not only on the screen. A letter to both managers is seen by both.
- A manager replies and writes from their own address by default and may pick info@; the server refuses the other manager's address. Automatic letters go from info@.
- Gmail sends from an alias only when it is a «Send mail as» address of info@ (Gmail settings → Accounts → «Send mail as»). Without that Google itself puts info@ in From, so nothing is lost. No new Google access is needed: the CRM's existing `gmail.modify` access already lets it send as a verified alias.

Setup (the owner's or an admin's step, in Google): delete the user (move their mail to info@ first if it should stay), add the address as an alternate email of info@, add it in info@ Gmail under «Send mail as», then add it to `CRM_GMAIL_ALIASES` in the release step «Sync managers' mail addresses» (.github/workflows/deploy-production.yml). The release writes it on the server, keeps a copy of the previous settings file and restarts the CRM; nobody edits the server by hand. The step takes the team card id that «Команда» shows (u_m1, u_srv_…) or the CRM user id, finds the person in the database (exactly one, or the release stops) and writes the CRM user id, so an older release started by a rollback still knows each manager. A letter to both managers is in each one's own box.

Not covered yet: attachments in and out (Mailflare opens them itself), Plaud by e-mail (it reads Gmail directly), and the old Gmail archive, which is imported into Mailflare from Google Takeout.

## Switch order (each step needs the owner's yes)

1. Mailflare runs on Cloudflare Workers, separate from the CRM droplet (2 GB RAM; DigitalOcean blocks outgoing SMTP). Sending through Cloudflare needs the Workers Paid plan ($5/month).
2. Create the work mailbox and the managers' boxes, and a key with `send` and `read` on those boxes only; add the webhook to `/api/webhooks/mailflare` with a new secret.
3. Set the variables on the server and test with a non-client address while MX still points to Google.
4. Import the Gmail archive and Drive from Takeout.
5. Switch MX for the domain. Keep Google until mail is seen arriving in Mailflare and the CRM, then cancel Workspace.

Rollback: set `CRM_MAIL_PROVIDER=gmail` (or remove it) and restart; MX rollback restores the recorded Google records.
