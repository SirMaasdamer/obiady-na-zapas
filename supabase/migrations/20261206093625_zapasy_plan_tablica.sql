-- Zapasy domowe: rzeczy, które zawsze mają być w domu; „kończy się” dopisuje je do listy zakupów
create table public.hh_stock (
  id uuid primary key,
  household_id uuid not null default private.current_household() references public.households(id) on delete cascade,
  product_id text,
  name text not null check (char_length(btrim(name)) between 1 and 120 and name !~ '[<>{}]'),
  cat text check (cat is null or (char_length(cat) <= 40 and cat !~ '[<>{}]')),
  low boolean not null default false,
  position int not null default 0 check (position between 0 and 100000),
  updated_by text check (updated_by is null or char_length(updated_by) <= 40),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index hh_stock_hh on public.hh_stock (household_id);
-- Plan obiadów: danie na dzień (przepis, pudełko z zamrażarki albo dowolny tekst)
create table public.hh_meals (
  id uuid primary key,
  household_id uuid not null default private.current_household() references public.households(id) on delete cascade,
  day date not null,
  recipe_id text,
  freezer_id uuid,
  title text not null check (char_length(btrim(title)) between 1 and 200 and title !~ '[<>{}]'),
  servings int check (servings is null or servings between 1 and 50),
  done boolean not null default false,
  created_by text check (created_by is null or char_length(created_by) <= 40),
  created_at timestamptz not null default now()
);
create index hh_meals_hh on public.hh_meals (household_id, day);
-- Tablica domu: wspólne karteczki (wifi, telefony, kody) i liczniki z odczytami
create table public.hh_board (
  id uuid primary key,
  household_id uuid not null default private.current_household() references public.households(id) on delete cascade,
  kind text not null default 'note' check (kind in ('note', 'meter')),
  title text not null check (char_length(btrim(title)) between 1 and 80 and title !~ '[<>{}]'),
  body text not null default '' check (char_length(body) <= 4000),
  unit text check (unit is null or (char_length(unit) <= 10 and unit !~ '[<>{}]')),
  color text check (color is null or color ~ '^[a-z]{1,12}$'),
  pinned boolean not null default false,
  position int not null default 0 check (position between 0 and 100000),
  updated_by text check (updated_by is null or char_length(updated_by) <= 40),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index hh_board_hh on public.hh_board (household_id);

do $$
declare t text;
begin
  foreach t in array array['hh_stock', 'hh_meals', 'hh_board'] loop
    execute format('alter table public.%I enable row level security', t);
    execute format('create policy dom on public.%I for all to anon, authenticated using (household_id = (select private.current_household())) with check (household_id = (select private.current_household()))', t);
    execute format('revoke all on public.%I from anon, authenticated', t);
    execute format('grant select, delete on public.%I to anon, authenticated', t);
    execute format('create trigger hh_version after insert or update or delete on public.%I for each row execute function private.touch_hh_version_more()', t);
  end loop;
end $$;
grant insert (id, product_id, name, cat, low, position, updated_by, updated_at),
      update (product_id, name, cat, low, position, updated_by, updated_at) on public.hh_stock to anon, authenticated;
grant insert (id, day, recipe_id, freezer_id, title, servings, done, created_by),
      update (day, recipe_id, freezer_id, title, servings, done) on public.hh_meals to anon, authenticated;
grant insert (id, kind, title, body, unit, color, pinned, position, updated_by, updated_at),
      update (title, body, unit, color, pinned, position, updated_by, updated_at) on public.hh_board to anon, authenticated;
create trigger caps after insert on public.hh_stock referencing new table as new_rows for each statement execute function private.enforce_caps('1000', '5000');
create trigger caps after insert on public.hh_meals referencing new table as new_rows for each statement execute function private.enforce_caps('5000', '2000');
create trigger caps after insert on public.hh_board referencing new table as new_rows for each statement execute function private.enforce_caps('300', '2000');
