-- Stellar · 0020 · two block lists. There were many, each with a name; there are two now, and each is only
-- its websites: the focus list is blocked while a focus phase runs or is paused, the nuclear list all the
-- time. What was in any of the old lists is in the focus list, each site once, and the old tables go.

-- ── the websites ───────────────────────────────────────────────────────────
create table if not exists public.sp_blocked_sites (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null default auth.uid() references auth.users(id) on delete cascade,
  list text not null,
  pattern text not null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  changed_by uuid,
  constraint sp_blocked_sites_list_chk check (list in ('focus', 'nuclear')),
  constraint sp_blocked_sites_uniq unique (user_id, list, pattern)
);

create or replace function public.sp_blocked_sites_before()
returns trigger language plpgsql set search_path = public, pg_temp as $fn$
declare
  v_pattern text := public.sp_normalize_site(new.pattern);
begin
  if v_pattern is null then
    raise exception 'Invalid website: %', new.pattern using errcode = '22023';
  end if;
  if tg_op = 'UPDATE' then
    new.user_id := old.user_id;
  end if;
  new.pattern := v_pattern;
  new.updated_at := now();
  return new;
end;
$fn$;
drop trigger if exists sp_blocked_sites_before on public.sp_blocked_sites;
create trigger sp_blocked_sites_before before insert or update on public.sp_blocked_sites
  for each row execute function public.sp_blocked_sites_before();
drop trigger if exists sp_changed_by on public.sp_blocked_sites;
create trigger sp_changed_by before insert or update on public.sp_blocked_sites
  for each row execute function public.sp_changed_by();
drop trigger if exists sp_blocked_sites_tombstone on public.sp_blocked_sites;
create trigger sp_blocked_sites_tombstone after delete on public.sp_blocked_sites
  for each row execute function public.sp_record_tombstone();

alter table public.sp_blocked_sites enable row level security;
drop policy if exists sp_blocked_sites_owner on public.sp_blocked_sites;
create policy sp_blocked_sites_owner on public.sp_blocked_sites
  for all to authenticated using (user_id = (select auth.uid())) with check (user_id = (select auth.uid()));
revoke all on public.sp_blocked_sites from anon;
grant select, insert, update, delete on public.sp_blocked_sites to authenticated;
grant all on public.sp_blocked_sites to service_role;

-- ── their switches ─────────────────────────────────────────────────────────
alter table public.sp_focus_settings add column if not exists focus_list_on boolean not null default true;
alter table public.sp_focus_settings add column if not exists nuclear_list_on boolean not null default true;

-- ── what there was ─────────────────────────────────────────────────────────
do $do$
begin
  if to_regclass('public.sp_block_list_sites') is not null then
    insert into public.sp_blocked_sites (id, user_id, list, pattern, created_at)
    select distinct on (s.user_id, s.pattern) s.id, s.user_id, 'focus', s.pattern, s.created_at
      from public.sp_block_list_sites s
      join public.sp_block_lists l on l.id = s.block_list_id and l.deleted_at is null
     order by s.user_id, s.pattern, s.created_at, s.id
    on conflict do nothing;
  end if;
  if exists (select 1 from information_schema.columns
              where table_schema = 'public' and table_name = 'sp_focus_settings' and column_name = 'active_block_list_ids') then
    -- Whoever had switched every list off finds the one there is now switched off as well.
    update public.sp_focus_settings c set focus_list_on = false
     where cardinality(c.active_block_list_ids) = 0
       and exists (select 1 from public.sp_blocked_sites s where s.user_id = c.user_id and s.list = 'focus');
  end if;
end;
$do$;

drop table if exists public.sp_block_list_sites;
drop table if exists public.sp_block_lists;
drop function if exists public.sp_block_lists_before();
drop function if exists public.sp_block_lists_after_change();
drop function if exists public.sp_block_list_sites_before();
alter table public.sp_focus_settings drop column if exists active_block_list_ids;
delete from public.sp_tombstones where table_name in ('sp_block_lists', 'sp_block_list_sites');

-- ── live ───────────────────────────────────────────────────────────────────
do $do$
begin
  if not exists (
    select 1 from pg_publication_tables
     where pubname = 'supabase_realtime' and schemaname = 'public' and tablename = 'sp_blocked_sites') then
    alter publication supabase_realtime add table public.sp_blocked_sites;
  end if;
end;
$do$;
alter table public.sp_blocked_sites replica identity full;

-- ── what is blocked ────────────────────────────────────────────────────────
-- `active`: a focus phase is running or paused. `patterns` are blocked while it is, `always` at any time;
-- a list that is switched off has none. `counts` is what is in each list, on or off. `lists` is only for
-- a Stellar Focus from before 1.4, which names them.
create or replace function public.sp__blocking(p_user uuid)
returns jsonb language sql stable security definer set search_path = public, pg_temp as $fn$
  select jsonb_build_object(
    'active', coalesce(st.phase = 'focus' and st.status in ('running', 'paused'), false),
    'patterns', case when coalesce(cfg.focus_list_on, true) then s.focus else '[]'::jsonb end,
    'always', case when coalesce(cfg.nuclear_list_on, true) then s.nuclear else '[]'::jsonb end,
    'counts', jsonb_build_object('focus', jsonb_array_length(s.focus), 'nuclear', jsonb_array_length(s.nuclear)),
    'lists', case when coalesce(cfg.focus_list_on, true) and s.focus <> '[]'::jsonb
      then jsonb_build_array(jsonb_build_object('id', p_user, 'name', 'Focus block list', 'emoji', null))
      else '[]'::jsonb end)
  from (select coalesce(jsonb_agg(x.pattern order by x.pattern) filter (where x.list = 'focus'), '[]'::jsonb) as focus,
               coalesce(jsonb_agg(x.pattern order by x.pattern) filter (where x.list = 'nuclear'), '[]'::jsonb) as nuclear
          from public.sp_blocked_sites x where x.user_id = p_user) s
  left join public.sp_focus_state st on st.user_id = p_user
  left join public.sp_focus_settings cfg on cfg.user_id = p_user;
$fn$;

-- ── the functions that go through every table ──────────────────────────────
-- As they were, with the new table for the two old ones.
create or replace function public.sp_rebalance(p_table text, p_scope uuid default null)
returns int language plpgsql volatile set search_path = public, pg_temp as $fn$
declare
  v_count int;
begin
  if p_table in ('sp_task_lists', 'sp_goal_lists', 'sp_routines') then
    execute format($q$
      with ranked as (
        select id, row_number() over (order by sort_order, created_at, id) * 1024.0 as rank
          from public.%1$I where user_id = auth.uid())
      update public.%1$I t set sort_order = r.rank from ranked r
       where t.id = r.id and t.sort_order is distinct from r.rank
    $q$, p_table);
  elsif p_table in ('sp_tasks', 'sp_goals') then
    execute format($q$
      with ranked as (
        select id, row_number() over (order by sort_order, created_at, id) * 1024.0 as rank
          from public.%1$I where user_id = auth.uid() and list_id is not distinct from $1)
      update public.%1$I t set sort_order = r.rank from ranked r
       where t.id = r.id and t.sort_order is distinct from r.rank
    $q$, p_table) using p_scope;
  else
    raise exception 'Table cannot be rebalanced: %', p_table using errcode = '22023';
  end if;
  get diagnostics v_count = row_count;
  return v_count;
end;
$fn$;

create or replace function public.sp_purge_deleted(p_older_than interval default interval '30 days')
returns int language plpgsql volatile security definer set search_path = public, pg_temp as $fn$
declare
  v_cutoff timestamptz := now() - p_older_than;
  v_total int := 0;
  v_n int;
  t text;
begin
  foreach t in array array['sp_tasks', 'sp_task_lists', 'sp_goals', 'sp_goal_lists'] loop
    execute format('delete from public.%I where deleted_at < $1', t) using v_cutoff;
    get diagnostics v_n = row_count;
    v_total := v_total + v_n;
  end loop;
  delete from public.sp_tombstones where deleted_at < now() - interval '180 days';
  delete from public.sp_auth_events where created_at < now() - interval '365 days';
  delete from public.sp_applied_ops where applied_at < now() - interval '180 days';
  return v_total;
end;
$fn$;

create or replace function public.sp_sync(p_since timestamptz default null)
returns jsonb language plpgsql stable set search_path = public, pg_temp as $fn$
declare
  v_user uuid := auth.uid();
  v_time timestamptz := clock_timestamp();
  v_reset boolean := p_since is null or p_since < now() - interval '29 days';
  -- A change is stamped when its transaction begins and seen when it commits, so the last
  -- few seconds are sent again. Applying a row twice changes nothing.
  v_since timestamptz := p_since - interval '5 seconds';
  v_tables jsonb := '{}'::jsonb;
  v_rows jsonb;
  v_gone jsonb;
  t record;
begin
  if v_user is null then
    raise exception 'Not authenticated' using errcode = '28000';
  end if;
  for t in select * from (values
    ('task_lists', 'sp_task_lists', true), ('tasks', 'sp_tasks', true),
    ('goal_lists', 'sp_goal_lists', true), ('goals', 'sp_goals', true),
    ('routines', 'sp_routines', false), ('routine_logs', 'sp_routine_logs', false),
    ('events', 'sp_events', false), ('blocked_sites', 'sp_blocked_sites', false),
    ('quotes', 'sp_quotes', false),
    ('focus_sessions', 'sp_focus_sessions', false)) as x(name, tbl, soft)
  loop
    execute format(
      'select coalesce(jsonb_agg(to_jsonb(r) - ''user_id''), ''[]''::jsonb) from public.%I r where %s %s',
      t.tbl,
      case when v_reset then 'true' else 'r.updated_at > $1' end,
      case when t.soft then 'and r.deleted_at is null' else '' end)
      into v_rows using v_since;
    v_gone := '[]'::jsonb;
    if not v_reset then
      select coalesce(jsonb_agg(distinct coalesce(s.row_key, s.row_id::text)), '[]'::jsonb) into v_gone
        from public.sp_tombstones s
       where s.user_id = v_user and s.table_name = t.tbl and s.deleted_at > v_since;
      if t.soft then
        execute format(
          'select $1 || coalesce(jsonb_agg(r.id::text), ''[]''::jsonb) from public.%I r where r.updated_at > $2 and r.deleted_at is not null', t.tbl)
          into v_gone using v_gone, v_since;
      end if;
    end if;
    v_tables := v_tables || jsonb_build_object(t.name, jsonb_build_object('data', v_rows, 'deleted_ids', v_gone));
  end loop;
  return jsonb_build_object(
    'server_time', v_time,
    'reset', v_reset,
    'today', public.sp__today(v_user),
    'schema_version', (select max(version) from public.sp_schema_version),
    'device_id', public.sp__device(),
    'settings', (select to_jsonb(s) - 'user_id' from public.sp_settings s where s.user_id = v_user),
    'focus', jsonb_build_object(
      'state', (select to_jsonb(s) - 'user_id' from public.sp_focus_state s where s.user_id = v_user),
      'settings', (select to_jsonb(s) - 'user_id' from public.sp_focus_settings s where s.user_id = v_user)),
    'devices', (select coalesce(jsonb_agg(jsonb_build_object(
        'id', d.id, 'name', d.name, 'kind', d.kind, 'star', d.star, 'last_seen_at', d.last_seen_at) order by d.star), '[]'::jsonb)
      from public.sp_devices d where d.user_id = v_user and d.revoked_at is null),
    'tables', v_tables);
end;
$fn$;

create or replace function public.sp_live(p_user uuid)
returns jsonb language plpgsql stable set search_path = public, pg_temp as $fn$
declare
  v_time timestamptz := clock_timestamp();
  v_marks text := '';
  v_one text;
  t text;
begin
  foreach t in array array[
    'sp_task_lists', 'sp_tasks', 'sp_goal_lists', 'sp_goals', 'sp_routines', 'sp_routine_logs',
    'sp_events', 'sp_blocked_sites', 'sp_quotes', 'sp_focus_sessions',
    'sp_settings', 'sp_focus_state', 'sp_focus_settings']
  loop
    execute format('select coalesce(max(updated_at)::text, ''-'') from public.%I where user_id = $1', t)
      into v_one using p_user;
    v_marks := v_marks || '|' || v_one;
  end loop;
  select v_marks || '|' || coalesce(max(deleted_at)::text, '-') into v_marks
    from public.sp_tombstones where user_id = p_user;
  select v_marks || '|' || coalesce(string_agg(d.id || ':' || d.name || ':' || coalesce(d.star, -1), ',' order by d.id), '-')
    into v_marks
    from public.sp_devices d where d.user_id = p_user and d.revoked_at is null;
  return jsonb_build_object('server_time', v_time, 'mark', md5(v_marks));
end;
$fn$;

create or replace function public.sp_export()
returns jsonb language plpgsql stable security definer set search_path = public, pg_temp as $fn$
declare
  v_user uuid := auth.uid();
begin
  if v_user is null then
    raise exception 'Not authenticated' using errcode = '28000';
  end if;
  return jsonb_build_object(
    'format', 'stellar-planner-export',
    'format_version', 1,
    'schema_version', (select max(version) from public.sp_schema_version),
    'exported_at', now(),
    'settings', (select to_jsonb(s) - 'user_id' from public.sp_settings s where s.user_id = v_user),
    'focus_settings', (select to_jsonb(s) - 'user_id' from public.sp_focus_settings s where s.user_id = v_user),
    'task_lists', (select coalesce(jsonb_agg(to_jsonb(x) - 'user_id'), '[]'::jsonb) from public.sp_task_lists x where x.user_id = v_user),
    'tasks', (select coalesce(jsonb_agg(to_jsonb(x) - 'user_id'), '[]'::jsonb) from public.sp_tasks x where x.user_id = v_user),
    'goal_lists', (select coalesce(jsonb_agg(to_jsonb(x) - 'user_id'), '[]'::jsonb) from public.sp_goal_lists x where x.user_id = v_user),
    'goals', (select coalesce(jsonb_agg(to_jsonb(x) - 'user_id'), '[]'::jsonb) from public.sp_goals x where x.user_id = v_user),
    'routines', (select coalesce(jsonb_agg(to_jsonb(x) - 'user_id'), '[]'::jsonb) from public.sp_routines x where x.user_id = v_user),
    'routine_logs', (select coalesce(jsonb_agg(to_jsonb(x) - 'user_id'), '[]'::jsonb) from public.sp_routine_logs x where x.user_id = v_user),
    'blocked_sites', (select coalesce(jsonb_agg(to_jsonb(x) - 'user_id'), '[]'::jsonb) from public.sp_blocked_sites x where x.user_id = v_user),
    'focus_sessions', (select coalesce(jsonb_agg(to_jsonb(x) - 'user_id'), '[]'::jsonb) from public.sp_focus_sessions x where x.user_id = v_user),
    'quotes', (select coalesce(jsonb_agg(to_jsonb(x) - 'user_id'), '[]'::jsonb) from public.sp_quotes x where x.user_id = v_user and not x.is_builtin),
    'events', (select coalesce(jsonb_agg(to_jsonb(x) - 'user_id'), '[]'::jsonb) from public.sp_events x where x.user_id = v_user)
  );
end;
$fn$;

-- An older file still has its many lists: they are taken together here, too.
create or replace function public.sp_import(p_data jsonb)
returns jsonb language plpgsql volatile security definer set search_path = public, pg_temp as $fn$
declare
  v_user uuid := auth.uid();
  v_counts jsonb := '{}'::jsonb;
  v_n int;
  v_old int;
begin
  if v_user is null then
    raise exception 'Not authenticated' using errcode = '28000';
  end if;
  if coalesce(p_data ->> 'format', '') <> 'stellar-planner-export' then
    raise exception 'This file is not a Stellar export' using errcode = '22023';
  end if;
  if coalesce((p_data ->> 'format_version')::int, 0) <> 1 then
    raise exception 'Unsupported export version' using errcode = '22023';
  end if;

  if jsonb_typeof(p_data -> 'settings') = 'object' then
    insert into public.sp_settings as t (user_id, timezone, week_start, birthdate, lifespan_years, quality_tier, show_completed, lock_after_minutes, sky_neighbours, sky_remote, sky_aside)
    select v_user, x.timezone, x.week_start, x.birthdate, x.lifespan_years, x.quality_tier, x.show_completed, x.lock_after_minutes,
           -- A file from before these settings existed has none of them.
           coalesce(x.sky_neighbours, true), coalesce(x.sky_remote, true), coalesce(x.sky_aside, true)
      from jsonb_populate_record(null::public.sp_settings, p_data -> 'settings') x
    on conflict (user_id) do update set
      timezone = excluded.timezone, week_start = excluded.week_start, birthdate = excluded.birthdate,
      lifespan_years = excluded.lifespan_years, quality_tier = excluded.quality_tier,
      show_completed = excluded.show_completed, lock_after_minutes = excluded.lock_after_minutes,
      sky_neighbours = excluded.sky_neighbours, sky_remote = excluded.sky_remote, sky_aside = excluded.sky_aside;
  end if;

  insert into public.sp_task_lists as t (id, user_id, name, emoji, sort_order, deleted_at, created_at)
  select x.id, v_user, x.name, x.emoji, x.sort_order, x.deleted_at, coalesce(x.created_at, now())
    from jsonb_populate_recordset(null::public.sp_task_lists, coalesce(p_data -> 'task_lists', '[]'::jsonb)) x
  on conflict (id) do update set name = excluded.name, emoji = excluded.emoji,
    sort_order = excluded.sort_order, deleted_at = excluded.deleted_at
  where t.user_id = v_user and (t.name, t.emoji, t.sort_order, t.deleted_at)
    is distinct from (excluded.name, excluded.emoji, excluded.sort_order, excluded.deleted_at);
  get diagnostics v_n = row_count; v_counts := v_counts || jsonb_build_object('task_lists', v_n);

  insert into public.sp_tasks as t (id, user_id, name, description, due_date, due_time, list_id, completed, completed_at, sort_order, deleted_at, created_at)
  select x.id, v_user, x.name, x.description, x.due_date, x.due_time, x.list_id, x.completed, x.completed_at, x.sort_order,
         coalesce(x.deleted_at, (select l.deleted_at from public.sp_task_lists l where l.id = x.list_id)), coalesce(x.created_at, now())
    from jsonb_populate_recordset(null::public.sp_tasks, coalesce(p_data -> 'tasks', '[]'::jsonb)) x
  on conflict (id) do update set name = excluded.name, description = excluded.description,
    due_date = excluded.due_date, due_time = excluded.due_time, list_id = excluded.list_id,
    completed = excluded.completed, completed_at = excluded.completed_at,
    sort_order = excluded.sort_order, deleted_at = excluded.deleted_at
  where t.user_id = v_user and (t.name, t.description, t.due_date, t.due_time, t.list_id, t.completed, t.completed_at, t.sort_order, t.deleted_at)
    is distinct from (excluded.name, excluded.description, excluded.due_date, excluded.due_time, excluded.list_id, excluded.completed, excluded.completed_at, excluded.sort_order, excluded.deleted_at);
  get diagnostics v_n = row_count; v_counts := v_counts || jsonb_build_object('tasks', v_n);

  insert into public.sp_goal_lists as t (id, user_id, name, emoji, sort_order, deleted_at, created_at)
  select x.id, v_user, x.name, x.emoji, x.sort_order, x.deleted_at, coalesce(x.created_at, now())
    from jsonb_populate_recordset(null::public.sp_goal_lists, coalesce(p_data -> 'goal_lists', '[]'::jsonb)) x
  on conflict (id) do update set name = excluded.name, emoji = excluded.emoji,
    sort_order = excluded.sort_order, deleted_at = excluded.deleted_at
  where t.user_id = v_user and (t.name, t.emoji, t.sort_order, t.deleted_at)
    is distinct from (excluded.name, excluded.emoji, excluded.sort_order, excluded.deleted_at);
  get diagnostics v_n = row_count; v_counts := v_counts || jsonb_build_object('goal_lists', v_n);

  insert into public.sp_goals as t (id, user_id, list_id, name, description, type, current_amount, total_amount, unit, completed, completed_at, sort_order, deleted_at, created_at)
  select x.id, v_user, x.list_id, x.name, x.description, x.type, coalesce(x.current_amount, 0), x.total_amount, x.unit, coalesce(x.completed, false), x.completed_at, x.sort_order,
         coalesce(x.deleted_at, (select l.deleted_at from public.sp_goal_lists l where l.id = x.list_id)), coalesce(x.created_at, now())
    from jsonb_populate_recordset(null::public.sp_goals, coalesce(p_data -> 'goals', '[]'::jsonb)) x
  on conflict (id) do update set list_id = excluded.list_id, name = excluded.name,
    description = excluded.description, type = excluded.type, current_amount = excluded.current_amount,
    total_amount = excluded.total_amount, unit = excluded.unit, completed = excluded.completed,
    sort_order = excluded.sort_order, deleted_at = excluded.deleted_at
  where t.user_id = v_user and (t.list_id, t.name, t.description, t.type, t.current_amount, t.total_amount, t.unit, t.completed, t.sort_order, t.deleted_at)
    is distinct from (excluded.list_id, excluded.name, excluded.description, excluded.type, excluded.current_amount, excluded.total_amount, excluded.unit, excluded.completed, excluded.sort_order, excluded.deleted_at);
  get diagnostics v_n = row_count; v_counts := v_counts || jsonb_build_object('goals', v_n);

  insert into public.sp_routines as t (id, user_id, name, description, emoji, type, total_amount, unit, start_date, end_date, frequency, weekdays, interval_days, sort_order, created_at)
  select x.id, v_user, x.name, x.description, x.emoji, x.type, x.total_amount, x.unit, x.start_date, x.end_date, x.frequency, x.weekdays, x.interval_days, x.sort_order, coalesce(x.created_at, now())
    from jsonb_populate_recordset(null::public.sp_routines, coalesce(p_data -> 'routines', '[]'::jsonb)) x
  on conflict (id) do update set name = excluded.name, description = excluded.description,
    emoji = excluded.emoji, type = excluded.type, total_amount = excluded.total_amount, unit = excluded.unit,
    start_date = excluded.start_date, end_date = excluded.end_date, frequency = excluded.frequency,
    weekdays = excluded.weekdays, interval_days = excluded.interval_days, sort_order = excluded.sort_order
  where t.user_id = v_user and (t.name, t.description, t.emoji, t.type, t.total_amount, t.unit, t.start_date, t.end_date, t.frequency, t.weekdays, t.interval_days, t.sort_order)
    is distinct from (excluded.name, excluded.description, excluded.emoji, excluded.type, excluded.total_amount, excluded.unit, excluded.start_date, excluded.end_date, excluded.frequency, excluded.weekdays, excluded.interval_days, excluded.sort_order);
  get diagnostics v_n = row_count; v_counts := v_counts || jsonb_build_object('routines', v_n);

  insert into public.sp_routine_logs as t (routine_id, date, user_id, completed, amount)
  select x.routine_id, x.date, v_user, coalesce(x.completed, false), coalesce(x.amount, 0)
    from jsonb_populate_recordset(null::public.sp_routine_logs, coalesce(p_data -> 'routine_logs', '[]'::jsonb)) x
    join public.sp_routines r on r.id = x.routine_id and r.user_id = v_user
   where public.sp_routine_scheduled(r, x.date)
  on conflict (routine_id, date) do update set completed = excluded.completed, amount = excluded.amount
  where (t.completed, t.amount)
    is distinct from (excluded.completed, excluded.amount);
  get diagnostics v_n = row_count; v_counts := v_counts || jsonb_build_object('routine_logs', v_n);

  insert into public.sp_blocked_sites as t (id, user_id, list, pattern, created_at)
  select x.id, v_user, x.list, x.pattern, coalesce(x.created_at, now())
    from jsonb_populate_recordset(null::public.sp_blocked_sites, coalesce(p_data -> 'blocked_sites', '[]'::jsonb)) x
   where public.sp_normalize_site(x.pattern) is not null
  on conflict do nothing;
  get diagnostics v_n = row_count;
  -- A file from when there were many lists: what was in any of them is in the focus list now.
  insert into public.sp_blocked_sites as t (id, user_id, list, pattern)
  select (s ->> 'id')::uuid, v_user, 'focus', s ->> 'pattern'
    from jsonb_array_elements(coalesce(p_data -> 'block_list_sites', '[]'::jsonb)) s
    join jsonb_array_elements(coalesce(p_data -> 'block_lists', '[]'::jsonb)) l
      on l ->> 'id' = s ->> 'block_list_id' and l ->> 'deleted_at' is null
   where public.sp_normalize_site(s ->> 'pattern') is not null
  on conflict do nothing;
  get diagnostics v_old = row_count; v_counts := v_counts || jsonb_build_object('blocked_sites', v_n + v_old);

  if jsonb_typeof(p_data -> 'focus_settings') = 'object' then
    insert into public.sp_focus_settings as t (user_id, focus_min, short_break_min, long_break_min, rounds_before_long, auto_start_breaks, auto_start_focus, focus_list_on, nuclear_list_on)
    select v_user, x.focus_min, x.short_break_min, x.long_break_min, x.rounds_before_long, x.auto_start_breaks, x.auto_start_focus,
           -- A file from before has the lists that were switched on, or none of either.
           coalesce(x.focus_list_on, coalesce(p_data -> 'focus_settings' -> 'active_block_list_ids', '[]'::jsonb) <> '[]'::jsonb
             or coalesce(p_data -> 'block_list_sites', '[]'::jsonb) = '[]'::jsonb),
           coalesce(x.nuclear_list_on, true)
      from jsonb_populate_record(null::public.sp_focus_settings, p_data -> 'focus_settings') x
    on conflict (user_id) do update set
      focus_min = excluded.focus_min, short_break_min = excluded.short_break_min,
      long_break_min = excluded.long_break_min, rounds_before_long = excluded.rounds_before_long,
      auto_start_breaks = excluded.auto_start_breaks, auto_start_focus = excluded.auto_start_focus,
      focus_list_on = excluded.focus_list_on,
      -- An older file knows nothing of the nuclear list: its switch stays as it is.
      nuclear_list_on = case when p_data -> 'focus_settings' ? 'nuclear_list_on' then excluded.nuclear_list_on else t.nuclear_list_on end;
  end if;

  insert into public.sp_focus_sessions as t (id, user_id, session_id, started_at, ended_at, phase, planned_seconds, actual_seconds, completed, round, created_at)
  select x.id, v_user, x.session_id, x.started_at, x.ended_at, x.phase, x.planned_seconds, x.actual_seconds, coalesce(x.completed, false), coalesce(x.round, 1), coalesce(x.created_at, now())
    from jsonb_populate_recordset(null::public.sp_focus_sessions, coalesce(p_data -> 'focus_sessions', '[]'::jsonb)) x
  on conflict (id) do nothing;
  get diagnostics v_n = row_count; v_counts := v_counts || jsonb_build_object('focus_sessions', v_n);

  insert into public.sp_quotes as t (id, user_id, text, author, is_builtin, created_at)
  select x.id, v_user, x.text, coalesce(x.author, ''), false, coalesce(x.created_at, now())
    from jsonb_populate_recordset(null::public.sp_quotes, coalesce(p_data -> 'quotes', '[]'::jsonb)) x
  on conflict (id) do update set text = excluded.text, author = excluded.author
  where t.user_id = v_user and (t.text, t.author)
    is distinct from (excluded.text, excluded.author);
  get diagnostics v_n = row_count; v_counts := v_counts || jsonb_build_object('quotes', v_n);

  insert into public.sp_events as t (id, user_id, name, emoji, date, time, created_at)
  select x.id, v_user, x.name, coalesce(x.emoji, '📅'), x.date, x.time, coalesce(x.created_at, now())
    from jsonb_populate_recordset(null::public.sp_events, coalesce(p_data -> 'events', '[]'::jsonb)) x
   where x.date is not null
  on conflict (id) do update set name = excluded.name, emoji = excluded.emoji,
    date = excluded.date, time = excluded.time
  where t.user_id = v_user and (t.name, t.emoji, t.date, t.time)
    is distinct from (excluded.name, excluded.emoji, excluded.date, excluded.time);
  get diagnostics v_n = row_count; v_counts := v_counts || jsonb_build_object('events', v_n);

  return jsonb_build_object('ok', true, 'imported', v_counts);
end;
$fn$;
