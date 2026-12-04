# One shared database for every family (in progress, branch `shared-db`)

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
