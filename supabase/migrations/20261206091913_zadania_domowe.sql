-- Wersje danych domu dla nowych tabel (osobna tabela, żeby nie zmieniać ograniczeń hh_versions)
create table private.hh_versions_more (
  household_id uuid not null references public.households(id) on delete cascade,
  tbl text not null check (tbl ~ '^[a-z_]{2,40}$'),
  changed_at timestamptz not null default now(),
  primary key (household_id, tbl)
);
create or replace function private.touch_hh_version_more() returns trigger
language plpgsql security definer set search_path = '' as $$
declare hh uuid;
begin
  if TG_OP = 'DELETE' then hh := old.household_id; else hh := new.household_id; end if;
  if hh is not null and exists (select 1 from public.households h where h.id = hh) then
    insert into private.hh_versions_more (household_id, tbl, changed_at) values (hh, TG_TABLE_NAME, now())
    on conflict (household_id, tbl) do update set changed_at = excluded.changed_at;
  end if;
  return null;
end $$;
revoke all on function private.touch_hh_version_more() from public, anon, authenticated;

create or replace function public.app_state() returns json
language sql stable security definer set search_path = '' as $$
  select json_build_object(
    'dom', (select json_build_object('id', h.id, 'name', h.name) from public.households h where h.id = private.current_household()),
    'zbiory', coalesce((select json_object_agg(d.key, d.version) from public.dataset_versions d), '{}'::json),
    'tabele', (coalesce((select jsonb_object_agg(v.tbl, v.changed_at) from public.hh_versions v where v.household_id = private.current_household()), '{}'::jsonb)
            || coalesce((select jsonb_object_agg(v.tbl, v.changed_at) from private.hh_versions_more v where v.household_id = private.current_household()), '{}'::jsonb))::json
  )
$$;

-- listy zadań (np. Sprzątanie, Rachunki, Ogród)
create table public.hh_task_lists (
  id uuid primary key,
  household_id uuid not null default private.current_household() references public.households(id) on delete cascade,
  name text not null check (char_length(btrim(name)) between 1 and 60 and name !~ '[<>{}]'),
  icon text check (icon is null or icon ~ '^[a-z]{1,20}$'),
  position int not null default 0 check (position between 0 and 10000),
  created_at timestamptz not null default now()
);
-- zadania: przypisanie do domownika (albo nikogo), termin, powtarzanie, opcjonalnie „na zmianę”
create table public.hh_tasks (
  id uuid primary key,
  household_id uuid not null default private.current_household() references public.households(id) on delete cascade,
  list_id uuid references public.hh_task_lists(id) on delete set null,
  title text not null check (char_length(btrim(title)) between 1 and 200 and title !~ '[<>{}]'),
  notes text check (notes is null or (char_length(notes) <= 1000 and notes !~ '[<>{}]')),
  assignee uuid,
  rotate boolean not null default false,
  due date,
  repeat text check (repeat is null or repeat ~ '^(d:[1-9][0-9]{0,2}|w:[1-7](,[1-7]){0,6}|m:([1-9]|[12][0-9]|3[01]))$'),
  done_at timestamptz,
  done_by text check (done_by is null or char_length(done_by) <= 40),
  position int not null default 0 check (position between 0 and 100000),
  created_by text check (created_by is null or char_length(created_by) <= 40),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index hh_tasks_hh on public.hh_tasks (household_id);
create index hh_tasks_list on public.hh_tasks (list_id);
create index hh_task_lists_hh on public.hh_task_lists (household_id);
-- historia: kto i kiedy zrobił zadanie (także każde wykonanie zadania powtarzalnego)
create table public.hh_task_log (
  id uuid primary key,
  household_id uuid not null default private.current_household() references public.households(id) on delete cascade,
  task_id uuid,
  title text not null check (char_length(btrim(title)) between 1 and 200 and title !~ '[<>{}]'),
  member text check (member is null or char_length(member) <= 40),
  member_id uuid,
  created_at timestamptz not null default now()
);
create index hh_task_log_hh on public.hh_task_log (household_id, created_at desc);

do $$
declare t text;
begin
  foreach t in array array['hh_task_lists', 'hh_tasks', 'hh_task_log'] loop
    execute format('alter table public.%I enable row level security', t);
    execute format('create policy dom on public.%I for all to anon, authenticated using (household_id = (select private.current_household())) with check (household_id = (select private.current_household()))', t);
    execute format('revoke all on public.%I from anon, authenticated', t);
    execute format('grant select, delete on public.%I to anon, authenticated', t);
    execute format('create trigger hh_version after insert or update or delete on public.%I for each row execute function private.touch_hh_version_more()', t);
  end loop;
end $$;
grant insert (id, name, icon, position), update (name, icon, position) on public.hh_task_lists to anon, authenticated;
grant insert (id, list_id, title, notes, assignee, rotate, due, repeat, done_at, done_by, position, created_by, updated_at),
      update (list_id, title, notes, assignee, rotate, due, repeat, done_at, done_by, position, updated_at) on public.hh_tasks to anon, authenticated;
grant insert (id, task_id, title, member, member_id) on public.hh_task_log to anon, authenticated;
create trigger caps after insert on public.hh_task_lists referencing new table as new_rows for each statement execute function private.enforce_caps('100', '2000');
create trigger caps after insert on public.hh_tasks referencing new table as new_rows for each statement execute function private.enforce_caps('3000', '20000');
create trigger caps after insert on public.hh_task_log referencing new table as new_rows for each statement execute function private.enforce_caps('50000', '50000');

-- domownicy i wyuczone nazwy też dostają wersje (lista domowników odświeża się u wszystkich)
create trigger hh_version_more after insert or update or delete on public.hh_members for each row execute function private.touch_hh_version_more();
create trigger hh_version_more after insert or update or delete on public.hh_aliases for each row execute function private.touch_hh_version_more();
