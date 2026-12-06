-- Captioned photos on land-based roles and specialist qualifications,
-- plus the missing public read for onboard experience photos.
-- 2026-12-07, v652. Jack: "Yes, build it" (show what a green crew member can
-- do ashore, e.g. a bar job or a dive course, with pictures employers see).
--
-- 1. land_experiences.photos and specialist_qualifications.photos: jsonb
--    arrays of { path, label, caption, ... }, at most 4, same shape and limit
--    as onboard_experiences.photos (v536). Granted to anon so the public
--    profile can read them (also in PUBLIC_ARRAY_COLUMNS in js/api.js).
-- 2. Storage: anon may read a photo file only when it is listed in the photos
--    of a row whose owner has public_enabled, and the file sits in that
--    owner's folder (the 2026-10-08 folder-only rule). The `attachment`
--    files (reference letters, certificates) stay private: no policy names them.
-- 3. BUG FIX: onboard_experience_files_public_read only matched the
--    `attachment` path on 'Signed Off' rows. Photos (v536) were never
--    readable by anon, so employers never saw them (checked 2026-12-07:
--    signing jack-sorrell's Helicopter Operations photo as anon returned
--    "Object not found"). New policy for photos with the same rule as the
--    rows (v549: every status, owner public). The old attachment policy is
--    left exactly as it was.
--
-- APPLIED + SMOKE-TESTED 2026-12-07 (see the CLAUDE.md v652 entry): old
-- columns unchanged (hash match), anon reads the new columns, anon signs a
-- public photo and is refused an attachment and a non-public owner's photo,
-- security advisors unchanged.

alter table public.land_experiences
  add column if not exists photos jsonb not null default '[]'::jsonb;
alter table public.land_experiences
  drop constraint if exists land_experiences_photos_is_array;
alter table public.land_experiences
  add constraint land_experiences_photos_is_array
  check (jsonb_typeof(photos) = 'array' and jsonb_array_length(photos) <= 4);
grant select (photos) on public.land_experiences to anon;

alter table public.specialist_qualifications
  add column if not exists photos jsonb not null default '[]'::jsonb;
alter table public.specialist_qualifications
  drop constraint if exists specialist_qualifications_photos_is_array;
alter table public.specialist_qualifications
  add constraint specialist_qualifications_photos_is_array
  check (jsonb_typeof(photos) = 'array' and jsonb_array_length(photos) <= 4);
grant select (photos) on public.specialist_qualifications to anon;

drop policy if exists land_experience_photos_public_read on storage.objects;
create policy land_experience_photos_public_read on storage.objects
  for select to anon
  using (
    bucket_id = 'land-experience-files'
    and exists (
      select 1
      from public.land_experiences le
      join public.profile p on p.user_id = le.user_id
      cross join lateral jsonb_array_elements(coalesce(le.photos, '[]'::jsonb)) photo(value)
      where p.public_enabled = true
        and photo.value ->> 'path' = objects.name
        and (storage.foldername(objects.name))[1] = le.user_id::text
    )
  );

drop policy if exists specialist_qualification_photos_public_read on storage.objects;
create policy specialist_qualification_photos_public_read on storage.objects
  for select to anon
  using (
    bucket_id = 'specialist-qualification-files'
    and exists (
      select 1
      from public.specialist_qualifications sq
      join public.profile p on p.user_id = sq.user_id
      cross join lateral jsonb_array_elements(coalesce(sq.photos, '[]'::jsonb)) photo(value)
      where p.public_enabled = true
        and photo.value ->> 'path' = objects.name
        and (storage.foldername(objects.name))[1] = sq.user_id::text
    )
  );

drop policy if exists onboard_experience_photos_public_read on storage.objects;
create policy onboard_experience_photos_public_read on storage.objects
  for select to anon
  using (
    bucket_id = 'onboard-experience-files'
    and exists (
      select 1
      from public.onboard_experiences oe
      join public.profile p on p.user_id = oe.user_id
      cross join lateral jsonb_array_elements(coalesce(oe.photos, '[]'::jsonb)) photo(value)
      where p.public_enabled = true
        and photo.value ->> 'path' = objects.name
        and (storage.foldername(objects.name))[1] = oe.user_id::text
    )
  );
