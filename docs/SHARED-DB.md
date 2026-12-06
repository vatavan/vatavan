# One shared database for every family (live since Dec 2026: project `vatavan-families`)

Plan, costs and pricing: project doc "vatavan-shared-database-plan". This file is the engineering spec.

## The mechanism (proved in `tests/shared/prototype.sql`)

Instead of rewriting every policy and every function, each family table gets three things:

1. `family_id uuid not null default current_family()`, part of the primary key, and every foreign key to another
   family table becomes composite `(family_id, x) references t (family_id, id)`, so a row can never point at another
   family's person or thread. `on delete set null (col)` keeps family_id when a link is cleared (Postgres 15+).
2. One **restrictive** policy for every role: `using (family_id = current_family()) with check (family_id = current_family())`.
   Restrictive policies are ANDed with the existing permissive ones, so today's rules stay exactly as they are and
   simply stop at the family wall.
3. Every security-definer function and trigger function is owned by a new role `family_owner` that does **not**
   bypass row-level security, with a permissive `to family_owner using (true)` policy on each table. Definer code
   still sees everything a definer needs, but only inside the current family. No function needs a family filter
   of its own, and a forgotten one can't leak.

`current_family()` reads the `x-fam-family` request header, which only the Worker can set: the browser can't reach
the database without the Worker's proxy proof (0047), and the Worker overwrites any incoming value from the site's
host. No header means no family: every table reads empty. One-family self-host setups fall back to their only family.

Server-key jobs (service_role bypasses RLS) must name the family on each call: the Worker loops over families and
sends the header; jobs never query raw tables across families.

## Inventory (from the live migrations, 5 Dec 2026)

- 58 migrations, 37 tables in `public`, 149 functions (134 security definer), 11 storage policies.
- Family tables (get family_id): persons, parent_links, partnerships, profile_fields, members, invitations, consents,
  managers, deletion_requests, audit_log, family_info, photos, photo_tags, member_prefs, threads, thread_posts,
  reactions, welcome_emails, join_requests, mention_emails, member_presence, dm_conversations, dm_messages, ai_usage,
  push_subscriptions, push_queue, announcements, child_drafts, news_emails, weekly_emails, events, event_rsvps.
- Global tables (no family): policy_versions (shared consent wording), ops_runs, ops_alerts, proxy_tokens, dev_docs (unused).
- Keys that change: members PK user_id → (family_id, user_id) (one login, many families); member_prefs, member_presence,
  welcome_emails, ai_usage likewise; family_info id → family_id; persons/profile_fields/etc. composite as above;
  unique (path) on photos and (endpoint) on push_subscriptions become per family; dm_conversations unique (family_id, user_a, user_b).

## Order of work (phase 1)

1. 0059_families: families table, family_owner role, current_family(), family_id + composite keys on every family table,
   restrictive walls, function ownership. Existing data moves into one family row.
2. Guard test: lists every public table and fails unless it is in the global list or has the wall and family_id;
   lists every definer function and fails unless owned by family_owner.
3. Run all ~800 existing checks with one family, then again with a second family loaded alongside.
4. Two-family tests per table and per function (see the plan doc, section 5).

## Progress

- **Done (5 Dec):** `0059_shared_database.sql`, plus all ~800 existing privacy checks passing with one family. `tests/shared/two_family.sql` runs after them in `tests/run_rls_tests.sh`. It covers:
  - the guard (every table walled, every definer function behind the wall);
  - no, malformed or unknown family header shows nothing;
  - one login in two families with different people, details, Talk and family page;
  - an admin of one family is nobody in the other and can't add to, change or delete its rows;
  - links can't cross families;
  - change logs and signed-in lists stay inside the family;
  - welcome jobs stay per family;
  - a new login from the sign-in server joins only the family whose invitation it accepted.
- **Login replacement:** `approve_join_replacing` now deletes a login only when no family still has it (`private.drop_login_if_unused`).
- **Your families:** `my_families()` returns the address and name of every family the login belongs to, for the switcher. Tested.
- **Trusted functions working outside a family's request** name the family with `set_config('fam.family', …, true)`. Only `accept_invitation` does this today.

## Still to do in phase 1

- `note_first_signin` marks "joined" in every family the login belongs to. That's acceptable, since a member row means they were invited there and they've now signed in, but recheck it in phase 2.
- The storage policies (photo bucket) aren't family-aware yet. They're replaced by R2 in phase 3; until then, keep one family per project.
- `families` needs plan, status, settings (name, traditions, theme, menu language) and the old slugs. Move `family_info` defaults there or keep both.
- **One account, many family trees (Venkat, 5 Dec):**
  - The database already allows one login in many families.
  - Still needed: vatavan.com sign-ups owning several families (drop "one family per sign-up"), each family with its own plan and billing.
  - A **Your families** switcher in each site's menu (`my_families()` is ready), plus **Start another family tree**.
- More two-family tests: messages, photos and tags, invitations and join requests, under-18 drafts, bell (`recent_joins`, announcements), events, push and mention queues, exports, retention counts.

## Live (5 Dec 2026)

- **Shared Supabase project:** `vatavan-families` (ref `vxnzwoymzieyroduonnn`, Mumbai), migrations 0001–0064 applied.
- **Shared Worker:** `vatavan-families` (vatavan-families.vatavan.workers.dev), deployed by **Set up the shared platform**.
- **Cloudflare routes** (zone vatavan.com → Workers Routes; the build token can't change routes, so these are set by hand):
  - `*.vatavan.com/*` goes to `vatavan-families`.
  - "No Worker" exclusion for www (vatavan.com's own site).
  - **The wildcard route beats Workers custom domains**, so every other Worker host needs its own route (found 5 Dec 2026, when `api.vatavan.com` and the old `*-api` helpers answered "No family website here"): `api.vatavan.com/*` → `vatavan-api` (the old `*-api` helpers had routes too until their sites were deleted). Add one for any new Worker host under vatavan.com.
- **Test family:** `shared-test.vatavan.com`. Sign-in email arrives (send-email hook), the login joined as the family's admin, and a photo upload landed in R2.
- **Photos:** R2 bucket `vatavan-family-photos`, bound to the shared Worker (5 Dec 2026).
- **Vatavan's function:** has `SHARED_SUPABASE_URL`, `SHARED_SERVICE_KEY` and `SHARED_STANDING_ROOT`, set by **Set up the shared platform** on every run (with the Worker's `STANDING_ROOT`). New families are made there in seconds once `SIGNUPS_PAUSED=off`.
- **Plans** (project 0026): Free 2 GB · Family ₹999/yr 10 GB · Lifetime ₹4,999 once 10 GB · extra space ₹399/yr per 10 GB · pay-what-you-like support · vouchers (`insert into vouchers (code, percent, uses_left, expires_at, note) …` in the project database). Plan and photo space are written to the shared database by `syncPlan()` after every payment event. A lapsed Family goes back to Free; shared families never enter the trial closing path.

**Waiting:**
- **Payments:** the new Razorpay account (IT and Software → SaaS). Until its keys are set, every plan page answers "Payments open in a few days".
- **Sign-ups:** paused (`SIGNUPS_PAUSED`) until launch (security pass, then merge `shared-db` into main and set `SIGNUPS_PAUSED=off`).

**Moved (5 Dec 2026):** Sathyamangalam (demo, Lifetime 10 GB; pbvr redirects to it) and Balasubramanian (Free 2 GB), with **Move a family to the shared platform** (`scripts/move-family.mjs`: a practice run first, row counts checked, logins and 2-step factors kept; members sign in once more). Their old databases, helpers, Pages projects, DNS names and email keys were then deleted with **Delete a moved family's old site** (`scripts/retire-old-site.mjs`, refuses unless the family is on the shared platform).
