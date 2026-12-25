-- 0016: an app that has only this planner's address and an API token. A token can register the
-- device it is on, and the server can ask cheaply whether anything such an app keeps has changed.
-- Idempotent like every migration.

-- ── a token's own device ───────────────────────────────────────────────────
alter table public.sp_api_tokens add column if not exists device_id uuid
  references public.sp_devices(id) on delete set null;
create index if not exists sp_api_tokens_device_idx on public.sp_api_tokens (device_id);

-- ── has anything changed? ──────────────────────────────────────────────────
-- `mark` is another text whenever something that `sp_sync` answers with has changed, and the
-- same otherwise. `server_time` is a cursor for `sp_sync`, taken before anything is looked at, so
-- that what is written meanwhile is still to come. A device being seen again is not a change.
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
    'sp_events', 'sp_block_lists', 'sp_block_list_sites', 'sp_quotes', 'sp_focus_sessions',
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
revoke all on function public.sp_live(uuid) from public, anon, authenticated;
grant execute on function public.sp_live(uuid) to service_role;
