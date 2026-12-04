-- 0064 · On Supabase the auth schema belongs to supabase_admin, and the migrating role can't pass on its USAGE
-- (0059's grant does nothing there). family_owner needs it for auth.uid() and auth.jwt() in every function it owns,
-- so it inherits it from anon, which has exactly that and almost nothing else (anon's policies only ever refuse).
-- (family_owner was made noinherit in 0059, so this membership names inherit explicitly.)
grant anon to family_owner with inherit true;
