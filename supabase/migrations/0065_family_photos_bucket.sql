-- 0065 · Shared platform: a private bucket for every family's photo files, <family_id>/<path>. No policies: only the
-- Worker reaches it, with the server key, after the database has said yes (photo_access, 0062). R2 can replace it.
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('family-photos', 'family-photos', false, 26214400, array['image/jpeg', 'image/png', 'image/webp'])
on conflict (id) do nothing;
