# Running your family website

Day to day it runs itself. This page is for the admin.


## Vatavan's addresses (one per job, Dec 2026)

Every Vatavan account and every automated email uses a vatavan.com role address. All of them forward to the owner's Gmail through Cloudflare Email Routing (vatavan.com → Email Routing → Routing rules), so adding a person later means changing one destination, not every account. No account should be registered with a personal address.

| Address | Its job | Used by |
|---|---|---|
| admin@vatavan.com | Owns the infrastructure | Cloudflare (account + Registrar), Supabase, GitHub org owner, #admin sign-in codes (function secret `ADMIN_EMAIL`) |
| billing@vatavan.com | Money in and out | Razorpay account, invoices from Cloudflare, Supabase, Resend and any paid plan |
| hello@vatavan.com | Public contact | Website contact page, Resend account |
| support@vatavan.com | Website problems families report | Support helper "site" tickets (`SUPPORT_EMAIL` on the shared and hosted Workers) |
| alerts@vatavan.com | Machines asking for help | Health checks, stuck queues, probe alarm (`REMINDER_EMAIL` on the shared Worker and the `REMINDER_EMAIL` GitHub secret for hosted builds), failed workflow runs |
| dev@vatavan.com | Code and sign-in apps | GitHub notifications and Dependabot; Google's developer notices for the sign-in app. Google-side logins use the Google account **dev.vatavan@gmail.com** (Gmail can't sign in as a forwarding address): sole owner of Google Cloud project `vatavan` (Google sign-in client for api.vatavan.com, published, since 6 Dec 2026), verified owner of Search Console `vatavan.com`, owner in Bing Webmaster. Microsoft sign-in app (`vatavan`, b3d5762a…): dev.vatavan@gmail.com is its only owner, as a guest in the Default Directory that still belongs to the owner's personal Microsoft account (shared with pbvrfamily.com's app). Yahoo sign-in app (`Vatavan`, app RRi1RoAm) is owned by the Yahoo account **vatavan.dev@yahoo.com** (since 6 Dec 2026); the older apps on the owner's personal Yahoo account are no longer used by Vatavan. |
| privacy@vatavan.com | Privacy requests | Privacy notice, deletion requests |
| security@vatavan.com | Vulnerability reports | security.txt, SECURITY.md |
| legal@vatavan.com | Company, lawyer, accountant | Company registration, contracts, tax |

Sending addresses (`family@mail.vatavan.com`) only send; replies are not expected.

## Sending email: Resend now, ZeptoMail when ready (Dec 2026)
Every email goes through one place: `reminders/src/mail.ts` (family sites, sign-in codes via the send-email hook, notices,
reminders) and `mail()` in the `vatavan` Edge Function (sign-up codes, receipts, closing records). Both send with Zoho
ZeptoMail when `MAIL_PROVIDER` is `zeptomail` and `ZEPTOMAIL_TOKEN` is set, otherwise Resend; if ZeptoMail fails and a
Resend key is still set, the email goes through Resend instead. Why: Resend Free stops at 100 emails a day and Pro is
$20 a month; ZeptoMail is about $2.50 per 10,000 emails (credits last 6 months), no monthly fee, no daily cap.

Switching (owner's steps marked *):
1. * Sign up at zeptomail.zoho.in with hello@vatavan.com (India data centre). The first 10,000 emails are free (valid 1 month).
2. * Add the sending domains: mail.vatavan.com, and pbvrfamily.com (its own sender). ZeptoMail shows a DKIM TXT record and a
   bounce CNAME for each; add them in Cloudflare DNS (Claude can do this with the records), then press Verify.
3. * Mail Agents → create a Send Mail token. Paste it as the secret ZEPTOMAIL_TOKEN in Cloudflare (Worker vatavan-families →
   Settings → Variables and Secrets) and in Supabase (vatavan-families → Edge Functions → Secrets).
4. Set `MAIL_PROVIDER = "zeptomail"` in `reminders/wrangler.shared.toml` and the Edge Function secret MAIL_PROVIDER = zeptomail,
   then deploy (shared-setup / project-function). Vatavan's account is Zoho CPaaS (India), whose email API is
   `https://cpaas.zoho.in/v1.1` (the default). A plain ZeptoMail account uses `https://api.zeptomail.in/v1.1`
   (or `.com` outside India): set ZEPTOMAIL_URL to it. Done 10 Dec 2026: mail.vatavan.com verified (DKIM
   `1019856._domainkey.mail`, bounce CNAME `bounce-zem.mail`, DNS only), agent `agent_1`.
5. Send test sign-in codes to Gmail, Yahoo and Outlook; check they land in the inbox. Keep the Resend key for a month as the
   fallback, then remove it. Health alert "Emails are waiting" also tells you to check ZeptoMail credits.

## WhatsApp (Dec 2026)
Vatavan's WhatsApp Business account sits in Zoho CPaaS → WhatsApp (WABA "Vatavan - Zoho Corporation", sender name Vatavan, agent vatavan-transactional). Business number +918971601002. Templates, all English and all approved by Meta on 12 Dec 2026 (aliases): `signin-code` (authentication, `{{code}}`), `family-day` (utility, `{{day_date}}`, `{{occasion}}`, `{{site_link}}`; the shared Worker's 7 am run for admins who turned on **Family days on WhatsApp** in My privacy, migration 0086), `family-invite`, `website-ready`, `join-waiting`, `payment-thanks`, `support-answer` (utility). Only signin-code and family-day are wired in. (trial-ending was deleted: Meta classed it as Marketing.)
- On since 12 Dec 2026: `WHATSAPP_ON = "yes"` and `WHATSAPP_FROM = "+918971601002"` in `reminders/wrangler.shared.toml`, deployed with the shared Worker. It sends with the same `ZEPTOMAIL_TOKEN` as email; without that secret nothing is sent.
- Turn it off: `WHATSAPP_ON = "no"` and deploy. Admins' numbers stay until they delete them.
- Costs: Zoho Message Credits (utility messages about ₹0.14 each incl. GST); buy more in Zoho → Subscription when low.
- The Worker log shows counts only (`whatsapp: N sent`); Zoho → WhatsApp logs show each message's delivery.
- Sign-in codes on WhatsApp (0087): any adult member adds and confirms their own number in My privacy (a code goes by WhatsApp through the family API's `/wa/send-code`, template `signin-code`); after that the send-email hook also sends each sign-in code there. The email always goes too. Works once `WHATSAPP_ON = "yes"`.
- Rejected templates: Zoho → WhatsApp → Templates → open the template; the dialog shows Meta's reason (for example "Variables can't be at the start or end of the template": never end a body on `{{…}}`). Templates can't be edited: delete and add a new one with a new name.

## Email bounces (Dec 2026)
Zoho tells the shared Worker when an email bounces: `POST https://hooks.vatavan.com/hooks/mail-events` with the header `x-vatavan-hook: <ZEPTO_WEBHOOK_KEY>` (older ZeptoMail agents sign with `producer-signature` instead; both are accepted). Every call gets 200 (Zoho asks for that), but only calls with the right header are recorded. Bounced addresses go in `private.email_bounces` (180 days); admins see who in Admin → To do → **Emails that didn’t arrive** (names only); 10 or more in an hour raise the health alert "Emails bouncing". Zoho also keeps its own suppression list (Zoho CPaaS → Suppression List) and stops sending to hard-bounced addresses.
One-time setup:
1. The owner makes a long random value (at least 24 characters, e.g. from a password manager) and adds it in Cloudflare → Workers & Pages → the shared Worker → Settings → Variables and Secrets as the secret `ZEPTO_WEBHOOK_KEY`.
2. Zoho CPaaS → Agents → vatavan-transactional → Webhooks → Add webhook: URL `https://hooks.vatavan.com/hooks/mail-events` (Verify), Authorization headers key `x-vatavan-hook` and the same value, events Soft bounces and Hard bounces only. Save.
3. Zoho's test sends a sample bounce: the Worker log shows `mail events 1 bounce(s)` (the sample address is made up; delete its row from `private.email_bounces` if you like).

## Health alerts
The Worker checks the website, database, sign-in, photos and email every 10 minutes and emails `REMINDER_EMAIL`
when something needs attention, with the fix for each problem. Full status: `https://api.<your domain>/ops/health?key=<PREVIEW_KEY>`.

## Backups
`.github/workflows/backup.yml` runs nightly at 02:00 India time in your **private** copy: the database every night,
photos on Sundays, encrypted with `BACKUP_PASSPHRASE` and kept 30 days as private artifacts (Actions → the run → Artifacts).
`.github/workflows/restore-test.yml` proves on the 4th of each month that the newest backup opens and loads.

Restore: download the artifact, then
`gpg -d fam-backup-<date>.tar.gz.gpg | tar xz` (it asks for the passphrase) and load `db.sql` into a new Supabase project
with `psql "<session pooler connection string>" -f db.sql`.

## Updating to a newer version of this project
In your copy on GitHub: **Sync fork** isn't available for template copies, so in the Codespace:
```bash
git remote add upstream https://github.com/<this project>.git   # once
git fetch upstream && git merge upstream/main
```
If there are new files in `supabase/migrations/`, run each new one (in order) in the Supabase SQL editor before pushing.
Your `site.config.json` is yours; keep your lines if Git asks.

## Adding an admin or steward
Admin → Members & roles. New admins must turn on 2-step sign-in within 7 days.

## If something goes wrong

If you think someone got into the site who shouldn't have, or a key was shared by mistake:

1. **Sign everyone out.** As admin: My privacy → **Sign out everywhere** signs you out on every device. To sign out every member,
   in Supabase → Authentication → Users, sign out the affected users (or all of them).
2. **Rotate the server key.** Supabase → Project Settings → API keys: create a new secret key, delete the old one, then put the new one
   in the Worker (`npx wrangler secret put SUPABASE_SERVICE_KEY` in `reminders/`, or re-run **Set up my site**) and in the backup secret.
3. **Check who has access.** Admin → Members & roles: suspend anyone you don't recognise; check the **2-step** column for admins.
4. **Look at what changed.** Every change is in the audit log (Supabase → Table editor → `audit_log`), with who and when.
5. **Restore if needed.** The nightly encrypted backup (GitHub → Actions → backup) can be restored; the restore test shows how.
6. **Tell the family** in plain words what happened and what you did (Admin → Messages → **Notify everyone**).
   Under India's DPDP Act, a breach of personal data must also be reported to the Data Protection Board and to the people affected.

If you found a weakness in Vatavan itself, please report it privately: see [SECURITY.md](../SECURITY.md).

---

# Vatavan's shared platform (for Vatavan, not for families)

## Backups (shared platform)
- **Nightly** (`shared-backup.yml`, 02:00 India time): every family's records and Vatavan's own records (schemas
  `public` and `vatavan`) plus sign-in accounts, encrypted with `BACKUP_PASSPHRASE` (AES-256) and stored in the private
  R2 bucket **vatavan-backups** in 90 MB parts with a checksum. **Sundays**: every family photo from
  `vatavan-family-photos`, encrypted the same way. The bucket deletes anything older than 30 days by its own rule.
  Never stored in this public repo.
- **Freshness alarm** (Dec 2026): each good run records `ops_record('backup')`; the shared Worker's health check emails
  alerts@ when there's been no good backup for 30 hours (GitHub sometimes skips a scheduled run). Fix: Actions →
  shared-backup → Run workflow.
- **Monthly proof** (`shared-restore-test.yml`, the 5th): downloads the newest backup, checks the checksum, decrypts
  it and loads it into a throwaway database; fails if the tree, members, consents, families or Vatavan's records
  don't come back. Counts only in the log.
- Secrets: `SHARED_DB_URL` (shared project → Connect → Session pooler), `BACKUP_PASSPHRASE` (20+ characters, kept in
  a password manager and on paper somewhere safe: without it no backup can be opened), plus the Cloudflare token
  (with "Workers R2 Storage: Edit") and account id.
- **Restore** (on a computer you trust):
  ```bash
  CLOUDFLARE_API_TOKEN=… CLOUDFLARE_ACCOUNT_ID=… node scripts/shared-backup.mjs latest db      # → db/<time>
  CLOUDFLARE_API_TOKEN=… CLOUDFLARE_ACCOUNT_ID=… node scripts/shared-backup.mjs get db/<time> db.tar.gz.gpg
  gpg -d db.tar.gz.gpg | tar xz        # asks for BACKUP_PASSPHRASE → backup/public.dump, backup/auth.dump
  pg_restore --no-owner --no-privileges -d "<new project's session pooler string>" backup/public.dump
  ```
  Supabase Pro also keeps 7 days of its own daily backups (Database → Backups): use those first for a recent mistake.
  The R2 copies cover a lost Supabase project or account. Photos: `get photos/<time>`, decrypt, then upload the
  folders back into R2 under the same keys.
- **Off-site copy** (`offsite-backup.yml`, Mondays 04:00 India time, Dec 2026): copies the newest encrypted database
  and photo backups, unopened, from R2 to the owner's Google Drive (folder `vatavan-offsite/<week>/`), keeps 8 weeks,
  records `ops_record('offsite')`. Covers losing the Cloudflare account, where the photos and their R2 backups both
  live. Uses rclone with Drive's `drive.file` permission, so it sees only the files it made, through Vatavan's own
  Google sign-in client (Google Cloud project `vatavan-backup`, venkat854@gmail.com: Desktop client "rclone weekly
  backup", published, scope drive.file only; rclone's shared client kept hitting Google's new-user limit). Secrets
  `GDRIVE_CLIENT_ID`, `GDRIVE_CLIENT_SECRET` (from that client) and `GDRIVE_TOKEN`, made on your own Mac with
  rclone installed: in zsh,
  `read "ID?Client ID: "; read -s "SEC?Client secret: "; echo; rclone authorize drive "$(printf '{"scope":"drive.file","client_id":"%s","client_secret":"%s"}' "$ID" "$SEC" | base64 | tr -d '=\n')" | sed -n '/^{/p' | pbcopy && echo "Token copied."`
  then paste into `GDRIVE_TOKEN` → Actions → offsite-backup → Run workflow. Until the secrets are set the job only
  leaves a notice. If Google revokes the permission (password change, or removed in Google Account → Security →
  Third-party access), run the command again and replace `GDRIVE_TOKEN`. Restore: download a week's files from Drive, then `gpg -d` as above.

## Admin page (#admin)
Password, then a 6-digit code emailed to `ADMIN_EMAIL` (function secret; default hello@vatavan.com, which forwards to
the owner), then a 12-hour session kept only as a fingerprint (`vatavan.admin_sessions`). Every sign-in emails an
alert. If an alert wasn't you: delete every row of `vatavan.admin_sessions` and `vatavan.admin_key`, add a new setup
code, and set a new password.

## Probe alarm
The shared Worker notices someone trying another family's data or closed addresses (a forged family header, a
closed auth or storage path, a photo they may not use). Three tries from one login or IP in 10 minutes →
`ops_record('probing')` → the health check emails the alert with the fix. Nothing was seen (the family wall stopped
every try); the alert means someone is looking.

## Outside test
`outside-test.yml` (Mondays, or by hand): probes vatavan.com, its helper and a family site the way a stranger could,
then signs in as Vatavan's made-up family **probe-a** and tries to read and write **probe-b** through the public
addresses (tables, forged family header, membership, photos, adding a person). Fails the run if anything leaks.
The two probe families hold one made-up person each; never put real data in them.
Run it by hand with **load** ticked for a short load test: 500 requests in 5 bursts as probe-a's member. It passes
when that member is slowed (429 after 300 a minute), nothing answers 5xx, and probe-b still answers at once. It
also sends you one "someone read unusually fast" alert; that is expected.
Load run finding (5 Dec 2026), fixed the same day: Cloudflare's rate-limit binding counts per machine, so the
runner's 500 requests over many connections all got through. Now every Worker copy also adds its count to one shared
counter per key every 5 requests (`exactOk` in `reminders/src/limits.ts`, Durable Object `RateCounter`, binding
`COUNTER` in wrangler.shared.toml), so a person past 300 a minute, or a family past 3,000, is stopped across machines
(at most a few requests over). If the counter can't be reached it fails open and the per-machine limit still applies.

Cloudflare security rules (vatavan.com, free plan): custom rule **Block exploit scans** (.env, .git, wp-admin,
wp-login, xmlrpc, phpmyadmin, .php/.asp/.jsp/.cgi/.sql/.bak paths → Block) and rate rule **Slow down sign-in and
code requests** (/auth/v1/otp, /signup/code, /delete/code, /admin/login, /admin/verify: 10 per 10 s per address →
blocked 10 s). Bot Fight Mode stays off: it can't be skipped on the free plan and would challenge GitHub's build jobs.

Rate limits on the shared Worker: 300 requests a minute per signed-in person (or per address when signed out),
5 sign-in emails a minute per address, and 3,000 a minute for one whole family together (`FAMILY_LIMIT`), so a very
busy family can't slow the others.

## Complimentary Lifetime
Vatavan can give a family Lifetime without a payment (project 0031): a `vatavan.payments` row with kind `lifetime`,
amount 0 and an order id starting `comp:` (counts as no money, no receipt), then
`select public.family_set_plan('<slug>', 'lifetime', 10);`. Sathyamangalam has it since 5 Dec 2026 (no longer a demo).

## Demo family
**demo.vatavan.com** = "The Iyer family (demo)": the made-up sample family from `templates/sample-family.xlsx`
(29 people, 105 details), admin hello@vatavan.com, marked demo (never billed, paused or closed). Use it for showing
Vatavan and for testing instead of a real family's site. Invite yourself from its Admin page to look around. Its
living people show only names until someone gives consent for them (the privacy model, on purpose).

## The server key in the shared Worker (audit, 5 Dec 2026)
The Worker holds one Supabase secret key, which bypasses row-level security. Supabase's secret keys can't be
narrowed, so the protection is that no member request can steer what it does:
- Members' reads and writes go through the pass-through with **their own token** and the publishable key; the server
  key only signs the helper's proof header (`proxyToken`, a hash, never the key).
- Photo files: the Worker uses the server key on its own bucket, but only after `photo_access` (asked with the
  member's token) said yes, on a path that passes `PATH`, has no `..`, and is prefixed with the family's id.
- Sign-in broker (`generate_link`): only for an email the provider verified; adds no access.
- Plan status and the closing export need `is_admin()` with the caller's token or the family's `STANDING_KEY`.
- Everything else (emails, reminders, health, retention) is scheduled work with no request input.
If the key ever leaks: rotate it (incident plan step 1). Revisit if Supabase offers scoped secret keys.

## If something goes wrong (incident plan)
1. **Stop the bleeding.**
   - One person: suspend them (the family's Admin → Members) or delete the login (Supabase → Authentication → Users).
   - Everyone: Cloudflare → vatavan.com → Security → **Under Attack mode**. To stop all family sites at once,
     remove the Worker route `*.vatavan.com/*` in Cloudflare (put it back to reopen). Without the Worker nobody can
     read the database: direct calls are already refused.
   - A leaked key: rotate it (Supabase → API keys; Cloudflare → API tokens; Resend → API keys) and update the GitHub
     secret and the Worker (`wrangler secret put`), then re-run **shared-setup**.
2. **Find out what happened.** `audit_log` (who changed what), Cloudflare → Workers → Logs, Supabase → Logs, the
   probe and rate-limit alerts.
3. **Tell people (India's data protection law).** If personal data was seen by someone who shouldn't have, tell the
   affected families and the Data Protection Board **without delay** (the Board within 72 hours, with the details),
   saying what happened, what data, what we did, and what they should do. Draft from the privacy notice's contact.
4. **Restore** from Supabase's own backups or the R2 copies above if data was damaged.
5. **Write it up** here: what happened, what fixed it, what changes so it can't happen again.

## Owner's security checklist (only you can do these)
- [x] 2-step sign-in with an authenticator app (not SMS) on: Supabase, Cloudflare, GitHub, Resend and the email
      inbox (done 5 Dec 2026). Razorpay has SMS OTP on (5 Dec; it offers no authenticator app). Still to do: the domain registrar. Save each account's
      recovery codes in a password manager.
- [x] GitHub → vatavan org → Settings → Authentication security: **require 2-step for everyone** in the org.
- [x] Supabase access token (`SUPABASE_ACCESS_TOKEN`): "vatavan-actions", made 5 Dec 2026, vatavan organisation
      only, full access there, **expires 5 Mar 2027**: make the next one (same settings) in late February, put it in
      GitHub, run the outside test, then delete the old one. The old account-wide token is deleted.
- [x] Cloudflare token "Vatavan builds" (`CLOUDFLARE_API_TOKEN`): one account only; Pages, R2, Workers Scripts edit,
      Account Settings read; vatavan.com only for Zone read + DNS edit. Rolled 5 Dec 2026; roll again by early March
      (Cloudflare → My Profile → API Tokens → … → Roll, paste into GitHub, run shared-backup + shared-setup).
- [ ] Resend build key: full access only where needed; family sending uses send-only keys.
- [ ] `BACKUP_PASSPHRASE`: in a password manager **and** written down somewhere safe at home.
- [ ] Review who can see the GitHub repo secrets and the Cloudflare and Supabase accounts: only you.

## Saved replies (hello@vatavan.com)

Five answers for the questions families ask most. Paste, put their name and family address in, and change anything that doesn't fit. Keep them true to the site when labels change.

**1. Sign-in trouble**
> Hi {name}, sorry about that. Three things fix almost every case:
> 1. Open {family}.vatavan.com in Chrome or Safari, not inside WhatsApp or Instagram (Google blocks sign-in there). In WhatsApp, tap ⋮ → Open in Chrome.
> 2. Sign in with the same email your invitation was sent to. A different email reaches a "Request to join" page instead.
> 3. If you asked for an email link, check Spam and Promotions, and use the newest link: older ones stop working.
> Still stuck? Reply with the email you're using and what you see on the screen, and I'll sort it out.

**2. Adding relatives**
> Hi {name}, two ways:
> - Lots of people at once: as the admin, open Admin → Set up your family, download the spreadsheet, fill one row per person and upload it. It adds and updates, and never deletes anyone.
> - One person: open a relative's page and choose Add a relative (admins and stewards).
> To bring someone onto the site, open their page and choose Invite, or share your family's join link in the family WhatsApp group. Anyone can ask to join; an admin or steward approves.

**3. Plans**
> Hi {name}, Free has the family tree, profiles with per-detail privacy, the calendar with reminders, Family notes and 2 GB for photos, for as many relatives as you have, with no time limit.
> Family (₹999 a year) adds private letters, events with replies, writing help, voice to text, the downloadable tree and 10 GB. Lifetime is ₹4,999 once.
> Stop renewing any time and the site goes back to Free; nothing is deleted. Payments aren't refundable once made, so do try Free first. All details: vatavan.com/pricing.html

**4. Deleting**
> Hi {name}, happy to help.
> - Just your own details: on the family site, open My privacy. Withdraw consent hides everything at once; Delete asks the family's admins to remove your details.
> - The whole family website (admins only): on vatavan.com open Privacy → Delete your family's website. We email a code to confirm, then send the family's records (tree file, printable tree and photos) to the admin and delete the site, its database and backups. We keep no copy.
> - Your Vatavan sign-up: vatavan.com → Privacy → delete my sign-up.

**5. Privacy**
> Hi {name}, short version:
> - Nothing on a family site is public. Only relatives the admin approves can sign in.
> - Each person decides who sees each detail: the whole family, close family or only them. Under-18s have no phone, email or address kept, and a parent approves what they add.
> - We never sell data, show ads or track visitors, and we don't look at your family's details.
> - Letters are seen only by the two people writing; admins can't read them.
> Full notice: vatavan.com/privacy.html. Questions to privacy@vatavan.com.
