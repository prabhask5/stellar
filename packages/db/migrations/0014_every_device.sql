-- 0014: every device answers. Each change says which device made it, each device has a star of
-- its own, settings and quotes are live, an iPhone app can register for Apple's push service,
-- and one call brings a device up to date. Idempotent like every migration.

-- ── a star for every device ────────────────────────────────────────────────
-- A small number, not a colour: the clients map it to a colour and a place in the sky, the
-- same on every device. The lowest number no other signed-in device of the last weeks holds.
alter table public.sp_devices add column if not exists star smallint;

create or replace function public.sp_devices_star()
returns trigger language plpgsql as $fn$
begin
  if new.star is null or (tg_op = 'UPDATE' and old.revoked_at is not null and new.revoked_at is null) then
    select min(n) into new.star
      from generate_series(0, 32767) n
     where not exists (
       select 1 from public.sp_devices d
        where d.user_id = new.user_id and d.id <> new.id and d.star = n
          and d.revoked_at is null and d.last_seen_at > now() - interval '60 days');
  end if;
  return new;
end;
$fn$;
drop trigger if exists sp_devices_star on public.sp_devices;
create trigger sp_devices_star before insert or update on public.sp_devices
  for each row execute function public.sp_devices_star();

-- Devices that signed in before this migration, oldest first.
do $do$
declare
  r record;
begin
  for r in select id from public.sp_devices where star is null order by created_at, id loop
    update public.sp_devices set star = null where id = r.id;
  end loop;
end;
$do$;

-- ── who made a change ──────────────────────────────────────────────────────
-- The device behind the calling session, from the token itself: no client has to say it, and
-- none can say it wrongly. Null for the server's own work (the scheduler).
create or replace function public.sp__device()
returns uuid language sql stable security definer set search_path = public, pg_temp as $fn$
  select d.id from public.sp_devices d
   where d.auth_session_id = nullif(coalesce(nullif(current_setting('request.jwt.claims', true), '')::jsonb ->> 'session_id', ''), '')::uuid
     and d.user_id = auth.uid()
     and d.revoked_at is null
   limit 1;
$fn$;
revoke all on function public.sp__device() from public, anon;
grant execute on function public.sp__device() to authenticated, service_role;

create or replace function public.sp_changed_by()
returns trigger language plpgsql as $fn$
begin
  new.changed_by := public.sp__device();
  return new;
end;
$fn$;

do $do$
declare
  t text;
begin
  foreach t in array array[
    'sp_focus_state', 'sp_tasks', 'sp_task_lists', 'sp_goals', 'sp_goal_lists',
    'sp_routines', 'sp_routine_logs', 'sp_events']
  loop
    execute format('alter table public.%I add column if not exists changed_by uuid', t);
    execute format('drop trigger if exists sp_changed_by on public.%I', t);
    execute format('create trigger sp_changed_by before insert or update on public.%I for each row execute function public.sp_changed_by()', t);
  end loop;
end;
$do$;

-- ── the sky's settings ─────────────────────────────────────────────────────
alter table public.sp_settings add column if not exists sky_neighbours boolean not null default true;
alter table public.sp_settings add column if not exists sky_remote boolean not null default true;
alter table public.sp_settings add column if not exists sky_aside boolean not null default true;

-- ── settings and quotes are live ───────────────────────────────────────────
do $do$
declare
  t text;
begin
  foreach t in array array['sp_settings', 'sp_quotes'] loop
    if not exists (
      select 1 from pg_publication_tables
       where pubname = 'supabase_realtime' and schemaname = 'public' and tablename = t) then
      execute format('alter publication supabase_realtime add table public.%I', t);
    end if;
    execute format('alter table public.%I replica identity full', t);
  end loop;
end;
$do$;

-- ── Apple's push service ───────────────────────────────────────────────────
-- An iPhone app registers its device token here (a web app uses sp_push_subscriptions).
-- `activity` is the token of one running Live Activity, `activity_start` the one that lets
-- the server begin a Live Activity while the app is closed.
create table if not exists public.sp_apple_tokens (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null default auth.uid() references auth.users(id) on delete cascade,
  token text not null,
  kind text not null default 'device',
  environment text not null default 'production',
  topic text not null,
  device_id uuid references public.sp_devices(id) on delete cascade,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint sp_apple_tokens_uniq unique (token),
  constraint sp_apple_tokens_token_chk check (token ~ '^[0-9a-f]+$' and char_length(token) between 64 and 400),
  constraint sp_apple_tokens_kind_chk check (kind in ('device', 'activity', 'activity_start')),
  constraint sp_apple_tokens_env_chk check (environment in ('production', 'sandbox')),
  constraint sp_apple_tokens_topic_chk check (topic ~ '^[A-Za-z0-9][A-Za-z0-9.-]+$' and char_length(topic) between 3 and 155)
);
create index if not exists sp_apple_tokens_user_idx on public.sp_apple_tokens (user_id, kind);
drop trigger if exists sp_apple_tokens_updated on public.sp_apple_tokens;
create trigger sp_apple_tokens_updated before update on public.sp_apple_tokens
  for each row execute function public.sp_set_updated_at();
alter table public.sp_apple_tokens enable row level security;
drop policy if exists sp_apple_tokens_owner on public.sp_apple_tokens;
create policy sp_apple_tokens_owner on public.sp_apple_tokens
  for all to authenticated using (user_id = (select auth.uid())) with check (user_id = (select auth.uid()));
revoke all on public.sp_apple_tokens from anon;
grant select, insert, update, delete on public.sp_apple_tokens to authenticated;
grant all on public.sp_apple_tokens to service_role;

-- ── everything since, in one call ──────────────────────────────────────────
-- For a client with a store of its own. Without `p_since`, or when it is so old that deleted
-- rows may already have been purged (30 days), the answer holds every live row and says
-- `reset`: replace what you have. Otherwise only what changed, and what is gone.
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
    ('events', 'sp_events', false), ('block_lists', 'sp_block_lists', true),
    ('block_list_sites', 'sp_block_list_sites', false), ('quotes', 'sp_quotes', false),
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
revoke all on function public.sp_sync(timestamptz) from public, anon;
grant execute on function public.sp_sync(timestamptz) to authenticated, service_role;

-- ── purge ──────────────────────────────────────────────────────────────────
-- An iPhone can be away for months and still send what it queued: the ids of applied
-- increments are kept as long as tombstones are.
create or replace function public.sp_purge_deleted(p_older_than interval default interval '30 days')
returns int language plpgsql volatile security definer set search_path = public, pg_temp as $fn$
declare
  v_cutoff timestamptz := now() - p_older_than;
  v_total int := 0;
  v_n int;
  t text;
begin
  foreach t in array array['sp_tasks', 'sp_task_lists', 'sp_goals', 'sp_goal_lists', 'sp_block_lists'] loop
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

-- ── import ─────────────────────────────────────────────────────────────────
-- As in 0012, plus the sky's settings.
create or replace function public.sp_import(p_data jsonb)
returns jsonb language plpgsql volatile security definer set search_path = public, pg_temp as $fn$
declare
  v_user uuid := auth.uid();
  v_counts jsonb := '{}'::jsonb;
  v_n int;
begin
  if v_user is null then
    raise exception 'Not authenticated' using errcode = '28000';
  end if;
  if coalesce(p_data ->> 'format', '') <> 'stellar-planner-export' then
    raise exception 'This file is not a Stellar Planner export' using errcode = '22023';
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
  where t.user_id = v_user;
  get diagnostics v_n = row_count; v_counts := v_counts || jsonb_build_object('task_lists', v_n);

  insert into public.sp_tasks as t (id, user_id, name, description, due_date, due_time, list_id, completed, completed_at, sort_order, deleted_at, created_at)
  select x.id, v_user, x.name, x.description, x.due_date, x.due_time, x.list_id, x.completed, x.completed_at, x.sort_order, x.deleted_at, coalesce(x.created_at, now())
    from jsonb_populate_recordset(null::public.sp_tasks, coalesce(p_data -> 'tasks', '[]'::jsonb)) x
  on conflict (id) do update set name = excluded.name, description = excluded.description,
    due_date = excluded.due_date, due_time = excluded.due_time, list_id = excluded.list_id,
    completed = excluded.completed, completed_at = excluded.completed_at,
    sort_order = excluded.sort_order, deleted_at = excluded.deleted_at
  where t.user_id = v_user;
  get diagnostics v_n = row_count; v_counts := v_counts || jsonb_build_object('tasks', v_n);

  insert into public.sp_goal_lists as t (id, user_id, name, emoji, sort_order, deleted_at, created_at)
  select x.id, v_user, x.name, x.emoji, x.sort_order, x.deleted_at, coalesce(x.created_at, now())
    from jsonb_populate_recordset(null::public.sp_goal_lists, coalesce(p_data -> 'goal_lists', '[]'::jsonb)) x
  on conflict (id) do update set name = excluded.name, emoji = excluded.emoji,
    sort_order = excluded.sort_order, deleted_at = excluded.deleted_at
  where t.user_id = v_user;
  get diagnostics v_n = row_count; v_counts := v_counts || jsonb_build_object('goal_lists', v_n);

  insert into public.sp_goals as t (id, user_id, list_id, name, description, type, current_amount, total_amount, unit, completed, sort_order, deleted_at, created_at)
  select x.id, v_user, x.list_id, x.name, x.description, x.type, coalesce(x.current_amount, 0), x.total_amount, x.unit, coalesce(x.completed, false), x.sort_order, x.deleted_at, coalesce(x.created_at, now())
    from jsonb_populate_recordset(null::public.sp_goals, coalesce(p_data -> 'goals', '[]'::jsonb)) x
  on conflict (id) do update set list_id = excluded.list_id, name = excluded.name,
    description = excluded.description, type = excluded.type, current_amount = excluded.current_amount,
    total_amount = excluded.total_amount, unit = excluded.unit, completed = excluded.completed,
    sort_order = excluded.sort_order, deleted_at = excluded.deleted_at
  where t.user_id = v_user;
  get diagnostics v_n = row_count; v_counts := v_counts || jsonb_build_object('goals', v_n);

  insert into public.sp_routines as t (id, user_id, name, description, emoji, type, total_amount, unit, start_date, end_date, frequency, weekdays, interval_days, sort_order, created_at)
  select x.id, v_user, x.name, x.description, x.emoji, x.type, x.total_amount, x.unit, x.start_date, x.end_date, x.frequency, x.weekdays, x.interval_days, x.sort_order, coalesce(x.created_at, now())
    from jsonb_populate_recordset(null::public.sp_routines, coalesce(p_data -> 'routines', '[]'::jsonb)) x
  on conflict (id) do update set name = excluded.name, description = excluded.description,
    emoji = excluded.emoji, type = excluded.type, total_amount = excluded.total_amount, unit = excluded.unit,
    start_date = excluded.start_date, end_date = excluded.end_date, frequency = excluded.frequency,
    weekdays = excluded.weekdays, interval_days = excluded.interval_days, sort_order = excluded.sort_order
  where t.user_id = v_user;
  get diagnostics v_n = row_count; v_counts := v_counts || jsonb_build_object('routines', v_n);

  insert into public.sp_routine_logs as t (routine_id, date, user_id, completed, amount)
  select x.routine_id, x.date, v_user, coalesce(x.completed, false), coalesce(x.amount, 0)
    from jsonb_populate_recordset(null::public.sp_routine_logs, coalesce(p_data -> 'routine_logs', '[]'::jsonb)) x
    join public.sp_routines r on r.id = x.routine_id and r.user_id = v_user
   where public.sp_routine_scheduled(r, x.date)
  on conflict (routine_id, date) do update set completed = excluded.completed, amount = excluded.amount;
  get diagnostics v_n = row_count; v_counts := v_counts || jsonb_build_object('routine_logs', v_n);

  insert into public.sp_block_lists as t (id, user_id, name, emoji, sort_order, deleted_at, created_at)
  select x.id, v_user, x.name, x.emoji, x.sort_order, x.deleted_at, coalesce(x.created_at, now())
    from jsonb_populate_recordset(null::public.sp_block_lists, coalesce(p_data -> 'block_lists', '[]'::jsonb)) x
  on conflict (id) do update set name = excluded.name, emoji = excluded.emoji,
    sort_order = excluded.sort_order, deleted_at = excluded.deleted_at
  where t.user_id = v_user;
  get diagnostics v_n = row_count; v_counts := v_counts || jsonb_build_object('block_lists', v_n);

  insert into public.sp_block_list_sites as t (id, user_id, block_list_id, pattern, created_at)
  select x.id, v_user, x.block_list_id, x.pattern, coalesce(x.created_at, now())
    from jsonb_populate_recordset(null::public.sp_block_list_sites, coalesce(p_data -> 'block_list_sites', '[]'::jsonb)) x
    join public.sp_block_lists l on l.id = x.block_list_id and l.user_id = v_user
   where public.sp_normalize_site(x.pattern) is not null
  on conflict do nothing;
  get diagnostics v_n = row_count; v_counts := v_counts || jsonb_build_object('block_list_sites', v_n);

  if jsonb_typeof(p_data -> 'focus_settings') = 'object' then
    insert into public.sp_focus_settings as t (user_id, focus_min, short_break_min, long_break_min, rounds_before_long, auto_start_breaks, auto_start_focus, active_block_list_ids)
    select v_user, x.focus_min, x.short_break_min, x.long_break_min, x.rounds_before_long, x.auto_start_breaks, x.auto_start_focus,
           coalesce(array(select l.id from public.sp_block_lists l where l.user_id = v_user and l.deleted_at is null and l.id = any (x.active_block_list_ids)), '{}')
      from jsonb_populate_record(null::public.sp_focus_settings, p_data -> 'focus_settings') x
    on conflict (user_id) do update set
      focus_min = excluded.focus_min, short_break_min = excluded.short_break_min,
      long_break_min = excluded.long_break_min, rounds_before_long = excluded.rounds_before_long,
      auto_start_breaks = excluded.auto_start_breaks, auto_start_focus = excluded.auto_start_focus,
      active_block_list_ids = excluded.active_block_list_ids;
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
  where t.user_id = v_user;
  get diagnostics v_n = row_count; v_counts := v_counts || jsonb_build_object('quotes', v_n);

  insert into public.sp_events as t (id, user_id, name, emoji, date, time, created_at)
  select x.id, v_user, x.name, coalesce(x.emoji, '📅'), x.date, x.time, coalesce(x.created_at, now())
    from jsonb_populate_recordset(null::public.sp_events, coalesce(p_data -> 'events', '[]'::jsonb)) x
   where x.date is not null
  on conflict (id) do update set name = excluded.name, emoji = excluded.emoji,
    date = excluded.date, time = excluded.time
  where t.user_id = v_user;
  get diagnostics v_n = row_count; v_counts := v_counts || jsonb_build_object('events', v_n);

  return jsonb_build_object('ok', true, 'imported', v_counts);
end;
$fn$;
