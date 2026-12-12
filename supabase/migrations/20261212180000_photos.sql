-- Photo dumps (PH1): photograph a handwritten list and it becomes a dump like any other.
--
-- A photo dump has source 'photo' and up to four photos in the private `photos` bucket at
-- "<user id>/<capture id>-<n>.jpg", listed in captures.image_paths. The app shrinks each
-- photo on the device (longest side 2000 px, JPEG) and strips its EXIF before upload.
-- Reading the photos is PH2; until then a photo dump without words is kept as it is.

alter table public.captures add column image_paths text[]
  check (image_paths is null or (cardinality(image_paths) between 1 and 4));

alter table public.captures drop constraint captures_source_check;
alter table public.captures add constraint captures_source_check
  check (source in ('text', 'voice', 'link', 'share', 'photo'));

-- A dump holds something: words, a link, a recording or photos.
alter table public.captures drop constraint captures_check;
alter table public.captures add constraint captures_check
  check (raw_text is not null or url is not null or audio_path is not null or image_paths is not null);

-- ---------------------------------------------------------------------------
-- Photos: private bucket, one folder per user ("<user id>/<file>"), 8 MB a file.
-- ---------------------------------------------------------------------------
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('photos', 'photos', false, 8388608, array['image/jpeg', 'image/png', 'image/webp'])
on conflict (id) do nothing;

create policy "Own photos: read" on storage.objects for select to authenticated
  using (bucket_id = 'photos' and (storage.foldername(name))[1] = (select auth.uid())::text);
create policy "Own photos: add" on storage.objects for insert to authenticated
  with check (bucket_id = 'photos' and (storage.foldername(name))[1] = (select auth.uid())::text);
create policy "Own photos: change" on storage.objects for update to authenticated
  using (bucket_id = 'photos' and (storage.foldername(name))[1] = (select auth.uid())::text);
create policy "Own photos: delete" on storage.objects for delete to authenticated
  using (bucket_id = 'photos' and (storage.foldername(name))[1] = (select auth.uid())::text);
