# Vatavan, hosted: one site per family, run by Vatavan

Decided 24 Nov 2026. A family signs up on the Vatavan site, pays, and gets its own private family website a few
minutes later. They never see Supabase, Cloudflare or Resend, never copy a key, and never open GitHub.
The self-host edition (each family runs its own copy) stays exactly as it is; hosting reuses the same code.

## What a family sees

1. **Sign up** on vatavan.com (later the Vatavan domain): name, email, family name, traditions.
2. **Choose the address**: `sharma` → `sharma.<vatavan-domain>`. Checked for availability as they type.
3. **Read and accept the agreement** (docs/legal/): what Vatavan does with their family's data, their duties as admin.
4. **Pay**: monthly or yearly subscription (Razorpay: UPI AutoPay, cards, net banking).
5. **Wait 5–15 minutes** on a progress page ("Making your family's database… Setting up emails… Almost ready").
   Email when it's ready.
6. **Sign in** to their new site (Google or email link) as the first admin. 2-step sign-in is required at once.
7. **Bring in the family sheet** on their own site (Admin → **Import family**): the sheet goes straight into their
   own database, never through Vatavan's systems. Preview, plain-language checks, then load.
8. **Invite relatives** as today.

## What runs behind the scenes

| Piece | Where | Per family |
|---|---|---|
| Database, sign-in, photos | A Supabase project in Vatavan's organisation | one project (Micro compute) |
| Website | A Cloudflare Pages project, `sharma.<vatavan-domain>` | one project |
| Helper (API pass-through, emails, reminders, push, health) | A Cloudflare Worker, `sharma-api.<vatavan-domain>` | one Worker |
| Emails | Resend, Vatavan's sending domain, From "Sharma family" | shared domain |
| Sign-ups, subscriptions, provisioning status | The project backend (`project/`, Supabase project `vatavan`) | one row |
| Provisioning and updates | GitHub Actions in a private Vatavan ops repository, started by the project backend | one run |

Why `sharma-api.` and not `api.sharma.`: Cloudflare's free certificate covers one level of subdomain.

**Provisioning** = the existing one-click setup (`scripts/setup.mjs`) in a new *hosted* mode:
- uses Vatavan's tokens (never the family's), creates the family's Supabase project, applies `setup.sql`,
  sets sign-in, deploys the Worker and the Pages project under the Vatavan domain, adds DNS;
- builds the website with that family's `site.config.json` (kept in the project backend, public values only);
- creates the first admin invitation (0051) for the email that signed up;
- reports each step back to the project backend (the progress page reads it);
- never sees family data: the tree arrives later, through the family's own site.

**Updates** reach every family: a release runs a fleet workflow that applies new migrations to each family's
database and redeploys its Worker and website, a few families at a time, stopping on the first failure.

**Fleet care**: one health view across families (the Worker health checks already exist), nightly encrypted
backups per family, alerts to Vatavan's operations email.

## Money

Running cost per family, roughly (Nov 2026 prices; check before setting the price):
- Supabase: Pro organisation $25/month (includes the first project), then about **$10/month per family** (Micro compute).
- Cloudflare: Workers Paid $5/month for the account. The free plan allows 5 scheduled jobs per account in total and
  each family's Worker has 3; Workers Paid allows 250, so about 80 families per account. Before that, each family
  Worker moves to a single every-minute schedule that decides what to run (then about 250 families per account,
  within the 500 Workers an account may have), and later families go into a second account.
  Pages and Workers requests are well within limits for family sites.
- Resend: free up to 3,000 emails a month in total, then a paid plan.
- So about ₹900–1,000 a family a month at small scale, falling slightly as numbers grow.

Pricing (Dec 2026): by family size, counted as living people in the tree; every feature in every plan; one person pays
and everyone joins free. Small (up to 50) ₹4,990 a year / ₹499 a month, Medium (up to 200) ₹7,990 / ₹799, Large (up to 600)
₹14,990 / ₹1,499, Clan (600+) by email. Free 14-day trial. These are founding prices for the first 25 families: a family's
own Supabase project costs about ₹10,500 a year, so Small and Medium run at a loss until small families share one database
(each family's data walled off) and only Large keeps its own. After that: Small and Medium for everyone and a 30-day trial.

**Subscription life**: trial → active → payment failed (7 days' grace, reminders) → paused (site shows a polite
"paused" page; data kept 60 days; admin can download everything) → deleted (database and files removed, confirmed by
email). Cancel any time; same export and deletion path.

## The agreement

Drafts in `docs/legal/`: terms of service, privacy notice for the family admin, and the declaration the admin accepts.
In short:
- The **family admin** decides what is collected and who is invited; relatives still give their own consent on the
  site (already built: consent, per-detail visibility, under-18 rules).
- **Vatavan** runs the service on the family's behalf: keeps data in India where the providers allow it, uses it only to
  run their site, never sells or shares it, never reads it except to fix a problem the admin asks about, deletes it when
  they leave.
- India's DPDP Act exempts data an *individual* keeps for personal or domestic purposes, but not a business. Vatavan
  is a paid service, so it meets the Act in full (notice, consent, security, breach reporting, deletion, children,
  a grievance contact), whatever the family's own position.
- These are drafts. **A lawyer must review them before the first paying family.**

## Build order

1. ✅ **Hosted mode for setup** (24 Nov): `VATAVAN_HOSTED=1` with `VATAVAN_DOMAIN`, `VATAVAN_MAIL_DOMAIN`, `VATAVAN_SLUG`,
   `VATAVAN_ADMIN_EMAIL`, `VATAVAN_PROGRESS_URL/TOKEN`, Vatavan's Supabase, Cloudflare and Resend keys. Strict address
   rules (`checkSlug`), names `vatavan-<slug>`, shared sending domain with a send-only key per family, first admin
   invited once, progress reported step by step. Tested with fake services (`tests/setup.test.mjs`).
2. ✅ **Project backend** (24 Nov, `project/supabase/migrations/0004_hosted.sql`, Edge Function v4): families,
   subscriptions, provision events; `/address`, `/family/start`, `/family/status`, `/progress`; checked daily by
   `project-check.yml`. Still to set: the `PROVISION_TOKEN` Edge Function secret, together with the ops repository.
3. **Ops repository + provisioning workflow**, started by the project backend after payment.
4. **Import family on the site** (Admin → Import family), reusing `scripts/lib/sheet.mjs` in the browser.
5. **Sign-up journey** on the Vatavan site: address, agreement, payment, progress, ready.
6. **Razorpay** subscriptions and webhooks; pause, export, delete.
7. **Fleet updates, health and backups** across families.
8. Move the Vatavan site to the Vatavan domain; Vatavan's own privacy notice and terms pages live.

## What only you can do

- **Buy the Vatavan domain** families' sites will live under (for example `vatavan.com`, `vatavan.in` or
  `myvatavan.in`; check availability).
- **Accounts for Vatavan itself**, separate from your family site: a Supabase organisation on Pro, a Cloudflare account
  on Workers Paid, a Resend account, and a private GitHub repository for operations. Then give the ops repository three
  secrets (I'll walk you through it; I can't type tokens for you).
- **Razorpay**: a business account with KYC and Subscriptions turned on.
- **Price** and trial length.
- **A lawyer's review** of `docs/legal/` before the first paying family.
