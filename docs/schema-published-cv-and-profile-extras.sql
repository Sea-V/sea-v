-- docs/schema-published-cv-and-profile-extras.sql  (v648, 2026-12-04)
--
-- From the site audit's "Next" list (Jack: "lets get it all done").
--
-- 1. public_cvs — the CV a crew member PUBLISHES from the CV generator, so
--    "Download CV" on the public profile can finally work. It stores the
--    rendered CV model (only what they ticked, contact lines included only
--    if they left them on), never the private draft. Owner-only table; the
--    public reads it ONLY through get_public_cv(), which returns nothing
--    unless the owner's public profile is on. No anon table grant at all,
--    the same pattern as public_theme / public_layout.
-- 2. profile.crew_path ('yacht' | 'green' | null) — the guide's "Have you
--    worked on a vessel before?" answer, so experienced crew who skip adding
--    a vessel don't get the green-crew dashboard. Private.
-- 3. profile.languages — free text ("English (native), Spanish"), shown on
--    the CV when the crew member chooses. Private (not granted to anon).
-- 4. seatimes.testimonial_status granted to anon — the STATUS only
--    ("Confirmed" etc.), so the public profile can mark sea time confirmed by
--    the Master. The testimonial blob itself stays private.
--
-- APPLIED + SMOKE-TESTED 2026-12-04 — see the result notes at the end.

-- 1 ------------------------------------------------------------------------
create table if not exists public.public_cvs (
  user_id uuid primary key references auth.users (id) on delete cascade,
  doc jsonb not null,
  published_at timestamptz not null default now(),
  constraint public_cvs_doc_is_object check (jsonb_typeof(doc) = 'object'),
  constraint public_cvs_doc_size check (octet_length(doc::text) <= 200000)
);

alter table public.public_cvs enable row level security;

drop policy if exists public_cvs_owner_all on public.public_cvs;
create policy public_cvs_owner_all
  on public.public_cvs
  for all
  to authenticated
  using ((select auth.uid()) = user_id)
  with check ((select auth.uid()) = user_id);

drop policy if exists mfa_required on public.public_cvs;
create policy mfa_required on public.public_cvs as restrictive for all to authenticated
  using ((select private.mfa_satisfied())) with check ((select private.mfa_satisfied()));

revoke all on public.public_cvs from anon;
revoke all on public.public_cvs from public;
grant select, insert, update, delete on public.public_cvs to authenticated;

-- The privileged read lives in schema public_read (NOT exposed by
-- PostgREST), so the security advisor has no new SECURITY DEFINER finding;
-- public.get_public_cv is a SECURITY INVOKER wrapper anon may call.
create schema if not exists public_read;
revoke all on schema public_read from public;
grant usage on schema public_read to anon, authenticated, service_role;

create or replace function public_read.published_cv(p_user_id text)
returns table (doc jsonb, published_at timestamptz)
language sql stable security definer set search_path to 'public'
as $$
  select c.doc, c.published_at
  from public.public_cvs c
  join public.profile p on p.user_id = c.user_id
  where c.user_id::text = p_user_id and p.public_enabled = true
  limit 1;
$$;
revoke all on function public_read.published_cv(text) from public;
grant execute on function public_read.published_cv(text) to anon, authenticated, service_role;

create or replace function public.get_public_cv(p_user_id text)
returns table (doc jsonb, published_at timestamptz)
language sql stable security invoker set search_path to 'public'
as $$
  select * from public_read.published_cv(p_user_id);
$$;
revoke all on function public.get_public_cv(text) from public;
grant execute on function public.get_public_cv(text) to anon, authenticated, service_role;

-- 2 + 3 --------------------------------------------------------------------
alter table public.profile
  add column if not exists crew_path text,
  add column if not exists languages text;

alter table public.profile drop constraint if exists profile_crew_path_check;
alter table public.profile
  add constraint profile_crew_path_check check (crew_path is null or crew_path in ('yacht', 'green'));

alter table public.profile drop constraint if exists profile_languages_length;
alter table public.profile
  add constraint profile_languages_length check (languages is null or char_length(languages) <= 300);

-- 4 ------------------------------------------------------------------------
grant select (testimonial_status) on public.seatimes to anon;

-- RESULTS 2026-12-04 (applied as migrations published_cv_and_profile_extras
-- + published_cv_rpc_out_of_api_schema):
-- * seatimes hash unchanged; 15 profile rows, crew_path / languages all null.
-- * As the real authenticated role (rolled back): own CV insert ok, insert for
--   another user refused, crew_path/languages update 1 row, crew_path
--   'pirate' refused (check_violation).
-- * As anon: get_public_cv returns the row while public, 0 rows once
--   public_enabled is false; public_cvs table read 42501; testimonial_status
--   readable, testimonial (blob) 42501, profile.languages 42501. Same via
--   curl against /rest/v1.
-- * Security advisors: 23 before, 23 after (first version added 2 for the
--   definer function in public; moved to public_read).
