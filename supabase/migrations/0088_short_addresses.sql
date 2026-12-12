-- Two-letter family addresses (12 Dec 2026, owner's decision: kg.vatavan.com). Only Vatavan gives one, through
-- vatavan.rename_family(); a new sign-up still needs at least 3 letters (family_create(), the sign-up pages).
alter table public.families drop constraint if exists families_slug_check;
alter table public.families add constraint families_slug_check check (slug ~ '^[a-z0-9][a-z0-9-]{0,38}[a-z0-9]$');
