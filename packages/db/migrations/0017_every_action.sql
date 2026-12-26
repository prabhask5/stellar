-- 0017: every action answers, whichever device it was done on. What was still nobody's (settings,
-- quotes, block lists, a row that is deleted for good) says which device did it, too. Idempotent
-- like every migration.

do $do$
declare
  t text;
begin
  foreach t in array array[
    'sp_settings', 'sp_focus_settings', 'sp_quotes', 'sp_block_lists', 'sp_block_list_sites',
    'sp_tombstones']
  loop
    execute format('alter table public.%I add column if not exists changed_by uuid', t);
    execute format('drop trigger if exists sp_changed_by on public.%I', t);
    execute format('create trigger sp_changed_by before insert or update on public.%I for each row execute function public.sp_changed_by()', t);
  end loop;

  -- A deleted row only says what it was. Its tombstone says who.
  if not exists (
    select 1 from pg_publication_tables
     where pubname = 'supabase_realtime' and schemaname = 'public' and tablename = 'sp_tombstones') then
    alter publication supabase_realtime add table public.sp_tombstones;
  end if;
end;
$do$;
