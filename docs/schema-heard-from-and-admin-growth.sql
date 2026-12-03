-- v650 (2026-12-04): Instagram strategy groundwork.
--
-- 1. profile.heard_from — the answer to the welcome guide's optional
--    "How did you hear about SEA-V?" question. Private: never granted to
--    anon, not in get_public_profile, not in PUBLIC_ARRAY_COLUMNS. One of a
--    fixed list, or null (skipped / never asked).
-- 2. admin_growth_stats() — counts for the admin page: members, sign-ups per
--    week (last 12), public profiles on, CVs published, heard_from and
--    crew_path breakdowns. Counts only: no names, emails or ids leave it.
--    The privileged body lives in schema `private` (not exposed by
--    PostgREST) so the security advisor gets no new SECURITY DEFINER
--    finding; the public wrapper is SECURITY INVOKER. Non-admins get null.
--
-- APPLIED + SMOKE-TESTED 2026-12-04 — see the result notes at the end.

-- 1 ------------------------------------------------------------------------
alter table public.profile
  add column if not exists heard_from text;

alter table public.profile
  drop constraint if exists profile_heard_from_check;
alter table public.profile
  add constraint profile_heard_from_check check (
    heard_from is null or heard_from in (
      'instagram', 'friend', 'training_school', 'crew_group',
      'agency', 'search', 'other'
    )
  );

-- authenticated's profile access is column-scoped: a new column needs its
-- own grant or every owner select/upsert that names it fails with 42501.
grant select (heard_from), insert (heard_from), update (heard_from)
  on public.profile to authenticated;
-- anon: deliberately nothing.

-- 2 ------------------------------------------------------------------------
create schema if not exists private;
revoke all on schema private from public;
grant usage on schema private to authenticated;

create or replace function private.admin_growth_stats()
returns jsonb
language plpgsql stable security definer set search_path to 'public'
as $$
declare
  result jsonb;
begin
  if not exists (select 1 from public.admin_users where user_id = (select auth.uid())) then
    return null;
  end if;

  select jsonb_build_object(
    'generated_at', now(),
    'members', (select count(*) from auth.users),
    'signups_last_7_days', (select count(*) from auth.users where created_at >= now() - interval '7 days'),
    'public_profiles', (select count(*) from public.profile where public_enabled = true),
    'cvs_published', (select count(*) from public.public_cvs),
    'weeks', coalesce((
      select jsonb_agg(jsonb_build_object('week_start', w.week_start, 'signups', w.n) order by w.week_start desc)
      from (
        select gs::date as week_start,
               (select count(*) from auth.users u
                 where u.created_at >= gs and u.created_at < gs + interval '7 days') as n
        from generate_series(date_trunc('week', now()) - interval '11 weeks',
                             date_trunc('week', now()), interval '1 week') gs
      ) w
    ), '[]'::jsonb),
    'heard_from', coalesce((
      select jsonb_object_agg(k, n) from (
        select coalesce(heard_from, 'not_answered') as k, count(*) as n
        from public.profile group by 1
      ) h
    ), '{}'::jsonb),
    'crew_path', coalesce((
      select jsonb_object_agg(k, n) from (
        select coalesce(crew_path, 'not_answered') as k, count(*) as n
        from public.profile group by 1
      ) c
    ), '{}'::jsonb)
  ) into result;

  return result;
end;
$$;

revoke all on function private.admin_growth_stats() from public, anon;
grant execute on function private.admin_growth_stats() to authenticated;

create or replace function public.admin_growth_stats()
returns jsonb
language sql stable security invoker set search_path to 'public'
as $$ select private.admin_growth_stats(); $$;

revoke all on function public.admin_growth_stats() from public, anon;
grant execute on function public.admin_growth_stats() to authenticated;

-- RESULTS (2026-12-04, applied as migration
-- profile_heard_from_and_admin_growth_stats):
-- * 15 profile rows, md5 of the other columns identical before/after;
--   heard_from null on all.
-- * As the real authenticated role (JWT claims set, rolled back):
--   non-admin -> admin_growth_stats() null; owner set heard_from
--   'instagram' (1 row); 'tiktok' refused by the check; update of other
--   members' rows matched 0. Admin -> members 16, public 7, CVs 0,
--   12 weeks, heard_from/crew_path breakdowns.
-- * curl as anon: profile.heard_from 42501, rpc admin_growth_stats 42501,
--   get_public_profile still 200.
-- * Security advisors 23 -> 23 (no new finding).
-- * test-supabase.mjs: testHeardFromPrivate.
