-- Własne przepisy domu: wpisane ręcznie w aplikacji, widoczne tylko dla tego domu.
-- Ten sam kształt co wspólne przepisy (recipes), żeby aplikacja liczyła koszt i dodawała składniki do listy tak samo.
create table public.hh_own_recipes (
  id text primary key check (id ~ '^wlasny-[a-z0-9-]{8,60}$'),
  household_id uuid not null default private.current_household() references public.households(id) on delete cascade,
  name text not null check (char_length(btrim(name)) between 2 and 200 and name !~ '[<>{}]'),
  meal text not null default 'obiad' check (meal in ('obiad', 'sniadanie', 'deser', 'przekaska')),
  category text not null default 'wege' check (category in ('drob', 'mielone', 'wieprzowina', 'wolowina', 'zupy', 'wege', 'makaron')),
  base int not null default 2 check (base between 1 and 20),
  minutes int check (minutes is null or minutes between 1 and 1440),
  freezer boolean not null default true,
  freeze_months int not null default 3 check (freeze_months between 0 and 24),
  sides text check (sides is null or (char_length(sides) <= 300 and sides !~ '[<>]')),
  thaw text check (thaw is null or (char_length(thaw) <= 800 and thaw !~ '[<>]')),
  ingredients jsonb not null default '[]'::jsonb check (private.valid_ingredients(ingredients)),
  steps jsonb not null default '[]'::jsonb check (private.valid_steps(steps)),
  orig jsonb check (orig is null or (jsonb_typeof(orig) = 'object' and jsonb_typeof(orig->'items') = 'array'
    and jsonb_array_length(orig->'items') between 1 and 60 and octet_length(orig::text) <= 8000
    and not jsonb_path_exists(orig, '$.items[*] ? (@.type() != "string")'))),
  source_url text check (source_url is null or (source_url ~ '^https://[^\s"''<>]+$' and char_length(source_url) <= 500)),
  created_by text check (created_by is null or char_length(created_by) <= 40),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index hh_own_recipes_hh on public.hh_own_recipes (household_id);
alter table public.hh_own_recipes enable row level security;
create policy dom on public.hh_own_recipes for all to anon, authenticated
  using (household_id = (select private.current_household())) with check (household_id = (select private.current_household()));
revoke all on public.hh_own_recipes from anon, authenticated;
grant select, delete on public.hh_own_recipes to anon, authenticated;
grant insert (id, name, meal, category, base, minutes, freezer, freeze_months, sides, thaw, ingredients, steps, orig, source_url, created_by, updated_at),
      update (name, meal, category, base, minutes, freezer, freeze_months, sides, thaw, ingredients, steps, orig, source_url, updated_at)
  on public.hh_own_recipes to anon, authenticated;
create trigger hh_version after insert or update or delete on public.hh_own_recipes for each row execute function private.touch_hh_version_more();
create trigger caps after insert on public.hh_own_recipes referencing new table as new_rows for each statement execute function private.enforce_caps('500', '2000');
comment on table public.hh_own_recipes is 'Przepisy wpisane ręcznie przez dom (widoczne tylko w tym domu).';
