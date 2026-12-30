-- Stellar · 0019 · nothing goes unseen: a deleted list takes nothing in, the timer goes by when
-- it was pressed, and an import counts what is new.

-- ── deleted lists ──────────────────────────────────────────────────────────
-- A task or goal written with no signal, for a list that was deleted elsewhere meanwhile, was stored in
-- it and shown nowhere. It is refused, and the device keeps the words. As in 0002 and 0003 otherwise.
create or replace function public.sp_tasks_before()
returns trigger language plpgsql security definer set search_path = public, pg_temp as $fn$
begin
  new.name := btrim(new.name);
  new.description := nullif(btrim(coalesce(new.description, '')), '');

  if tg_op = 'UPDATE' then
    new.user_id := old.user_id;
  end if;

  if new.list_id is not null then
    if not exists (select 1 from public.sp_task_lists l where l.id = new.list_id and l.user_id = new.user_id) then
      raise exception 'Task list not found' using errcode = '23503';
    end if;
    -- One that was deleted takes nothing in: no page would ever show it.
    if new.deleted_at is null
       and (tg_op = 'INSERT' or new.list_id is distinct from old.list_id)
       and exists (select 1 from public.sp_task_lists l where l.id = new.list_id and l.deleted_at is not null) then
      raise exception 'Task list not found' using errcode = '23503';
    end if;
    -- Moving a task into a list clears its dates.
    new.due_date := null;
    new.due_time := null;
  end if;
  if new.due_date is null then
    new.due_time := null;
  end if;

  if tg_op = 'INSERT' then
    if new.completed then
      new.completed_at := coalesce(new.completed_at, now());
    else
      new.completed_at := null;
    end if;
  elsif new.completed is distinct from old.completed then
    new.completed_at := case when new.completed then now() else null end;
  elsif not new.completed then
    new.completed_at := null;
  else
    new.completed_at := coalesce(new.completed_at, old.completed_at, now());
  end if;

  if new.sort_order is null
     or (tg_op = 'UPDATE' and new.list_id is distinct from old.list_id and new.sort_order = old.sort_order) then
    select coalesce(max(t.sort_order), 0) + 1024 into new.sort_order
      from public.sp_tasks t
     where t.user_id = new.user_id
       and t.list_id is not distinct from new.list_id
       and t.id <> new.id;
  end if;

  new.updated_at := now();
  return new;
end;
$fn$;

create or replace function public.sp_goals_before()
returns trigger language plpgsql security definer set search_path = public, pg_temp as $fn$
declare
  v_was_completed boolean := false;
begin
  new.name := btrim(new.name);
  new.description := nullif(btrim(coalesce(new.description, '')), '');
  new.unit := nullif(btrim(coalesce(new.unit, '')), '');

  if tg_op = 'UPDATE' then
    new.user_id := old.user_id;
    v_was_completed := old.completed;
  end if;

  if not exists (select 1 from public.sp_goal_lists l where l.id = new.list_id and l.user_id = new.user_id) then
    raise exception 'Goal list not found' using errcode = '23503';
  end if;
  if new.deleted_at is null
     and (tg_op = 'INSERT' or new.list_id is distinct from old.list_id)
     and exists (select 1 from public.sp_goal_lists l where l.id = new.list_id and l.deleted_at is not null) then
    raise exception 'Goal list not found' using errcode = '23503';
  end if;

  if new.type = 'progress' then
    new.current_amount := greatest(coalesce(new.current_amount, 0), 0);
    -- For progress goals, completion is derived from the amounts.
    new.completed := new.total_amount is not null and new.current_amount >= new.total_amount;
  else
    new.total_amount := null;
    new.unit := null;
    new.current_amount := case when new.completed then 1 else 0 end;
  end if;

  if new.completed and not v_was_completed then
    -- What is brought in from a file was completed when the file says.
    new.completed_at := case when tg_op = 'INSERT' then coalesce(new.completed_at, now()) else now() end;
  elsif not new.completed then
    new.completed_at := null;
  elsif tg_op = 'UPDATE' then
    new.completed_at := coalesce(old.completed_at, now());
  end if;

  if new.sort_order is null
     or (tg_op = 'UPDATE' and new.list_id is distinct from old.list_id and new.sort_order = old.sort_order) then
    select coalesce(max(g.sort_order), 0) + 1024 into new.sort_order
      from public.sp_goals g where g.list_id = new.list_id and g.id <> new.id;
  end if;

  new.updated_at := now();
  return new;
end;
$fn$;

-- ── the timer ──────────────────────────────────────────────────────────────
-- A press that arrives late says when it was. Without that a focus done with no signal began anew when
-- the signal was back, and was recorded nowhere.
drop function if exists public.sp_timer_action(text, bigint);
create or replace function public.sp_timer_action(p_action text, p_expected_version bigint, p_at timestamptz default null)
returns jsonb language plpgsql volatile security definer set search_path = public, pg_temp as $fn$
declare
  v_user uuid := auth.uid();
  v_now timestamptz := clock_timestamp();
  v_at timestamptz := v_now;
begin
  if v_user is null then
    raise exception 'Not authenticated' using errcode = '28000';
  end if;
  if p_action not in ('start', 'pause', 'resume', 'skip', 'end', 'advance') then
    raise exception 'Unknown action: %', p_action using errcode = '22023';
  end if;
  -- Only what is really late goes by its own time, and never before what the timer has seen already.
  if p_at is not null and p_at < v_now - interval '5 seconds' and p_at > v_now - interval '7 days' then
    select greatest(p_at, st.phase_started_at, st.last_completed_at) into v_at
      from public.sp_focus_state st where st.user_id = v_user;
    v_at := least(coalesce(v_at, p_at), v_now);
  end if;
  return public.sp__timer_apply(v_user, p_action, p_expected_version, v_at)
         || jsonb_build_object('server_time', clock_timestamp());
end;
$fn$;
revoke all on function public.sp_timer_action(text, bigint, timestamptz) from public, anon;
grant execute on function public.sp_timer_action(text, bigint, timestamptz) to authenticated, service_role;

-- ── import ─────────────────────────────────────────────────────────────────
-- As in 0014. What is there already as the file has it is left alone and not counted; what lies in a
-- deleted list stays deleted with it; and a goal keeps the day it was completed.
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

  insert into public.sp_block_lists as t (id, user_id, name, emoji, sort_order, deleted_at, created_at)
  select x.id, v_user, x.name, x.emoji, x.sort_order, x.deleted_at, coalesce(x.created_at, now())
    from jsonb_populate_recordset(null::public.sp_block_lists, coalesce(p_data -> 'block_lists', '[]'::jsonb)) x
  on conflict (id) do update set name = excluded.name, emoji = excluded.emoji,
    sort_order = excluded.sort_order, deleted_at = excluded.deleted_at
  where t.user_id = v_user and (t.name, t.emoji, t.sort_order, t.deleted_at)
    is distinct from (excluded.name, excluded.emoji, excluded.sort_order, excluded.deleted_at);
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

notify pgrst, 'reload schema';
