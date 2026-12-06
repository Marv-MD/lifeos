-- Privater Bucket für LifeOS-Körperfotos. Bereits angewendet am 06.12.2026.
-- Pfad: <user_id>/<datei>. Nur der eigene Ordner ist lesbar und schreibbar.
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('lifeos-photos', 'lifeos-photos', false, 2097152, array['image/jpeg'])
on conflict (id) do nothing;

create policy "lifeos photos select own" on storage.objects for select to authenticated
  using (bucket_id = 'lifeos-photos' and (storage.foldername(name))[1] = (select auth.uid())::text);
create policy "lifeos photos insert own" on storage.objects for insert to authenticated
  with check (bucket_id = 'lifeos-photos' and (storage.foldername(name))[1] = (select auth.uid())::text);
create policy "lifeos photos update own" on storage.objects for update to authenticated
  using (bucket_id = 'lifeos-photos' and (storage.foldername(name))[1] = (select auth.uid())::text)
  with check (bucket_id = 'lifeos-photos' and (storage.foldername(name))[1] = (select auth.uid())::text);
create policy "lifeos photos delete own" on storage.objects for delete to authenticated
  using (bucket_id = 'lifeos-photos' and (storage.foldername(name))[1] = (select auth.uid())::text);
