-- Składniki tak, jak podaje oryginalny przepis ze strony (z linku): ile porcji daje i lista składników z ilościami.
-- Zastępuje samą liczbę porcji (orig_base, nieużywana): przepisy z internetu bywają dostosowane, więc samo przeliczenie nie oddaje oryginału.
alter table public.recipes add column orig jsonb constraint recipes_orig check (orig is null or (jsonb_typeof(orig) = 'object'
  and jsonb_typeof(orig->'items') = 'array' and jsonb_array_length(orig->'items') between 1 and 60 and octet_length(orig::text) <= 8000));

create or replace function public.ingest_catalog(p_data jsonb, p_version text)
 returns jsonb
 language plpgsql
 set search_path to ''
as $function$
declare v_products int; v_prices int; v_recipes int; v_retired int; v_requests int; v_count int;
begin
  if p_version is null or p_version !~ '^[0-9A-Za-z_.-]{1,64}$' then
    raise exception 'Nieprawidłowa wersja katalogu.';
  end if;
  v_count := jsonb_array_length(coalesce(p_data->'recipes', '[]'::jsonb));
  if v_count < 50 then
    raise exception 'Podejrzanie mały katalog (% przepisów). Przerwano, żeby nie wycofać przepisów.', v_count;
  end if;

  insert into public.products as t (id, name, unit, pack, loose, cat, pantry, conv, kw, updated_at)
  select x.id, x.name, x.unit, coalesce(x.pack, 1), coalesce(x.loose, false), x.cat, coalesce(x.pantry, false), x.conv, x.kw, now()
    from jsonb_to_recordset(coalesce(p_data->'products', '[]'::jsonb)) as x (id text, name text, unit text, pack numeric,
         loose boolean, cat text, pantry boolean, conv jsonb, kw jsonb)
  on conflict (id) do update set name = excluded.name, unit = excluded.unit, pack = excluded.pack, loose = excluded.loose,
    cat = excluded.cat, pantry = excluded.pantry, conv = excluded.conv, kw = excluded.kw, updated_at = now()
  where (t.name, t.unit, t.pack, t.loose, t.cat, t.pantry, t.conv, t.kw)
        is distinct from (excluded.name, excluded.unit, excluded.pack, excluded.loose, excluded.cat, excluded.pantry, excluded.conv, excluded.kw);
  get diagnostics v_products = row_count;

  insert into public.estimated_prices as t (product_id, store, regular, updated_at)
  select x->>'id', kv.key, kv.value::numeric, now()
    from jsonb_array_elements(coalesce(p_data->'products', '[]'::jsonb)) x
   cross join lateral jsonb_each_text(case when jsonb_typeof(x->'regular') = 'object' then x->'regular' else '{}'::jsonb end) kv
   where kv.key in ('b', 'l', 'k') and kv.value ~ '^[0-9]{1,4}(\.[0-9]{1,2})?$' and kv.value::numeric > 0
  on conflict (product_id, store) do update set regular = excluded.regular, updated_at = now()
  where t.regular is distinct from excluded.regular;
  get diagnostics v_prices = row_count;

  insert into public.recipes as t (id, name, category, meal, base, orig, minutes, freeze_months, sides, thaw, ingredients, steps, source,
    default_active, added_on, inspired_by, source_url, freezer, retired_at, updated_at)
  select x.id, x.name, x.category, coalesce(x.meal, 'obiad'), coalesce(x.base, 2), x.orig, x.minutes, coalesce(x.freeze_months, 3), coalesce(x.sides, ''), coalesce(x.thaw, ''),
         coalesce(x.ingredients, '[]'::jsonb), coalesce(x.steps, '[]'::jsonb), coalesce(x.source, 'seed'), coalesce(x.default_active, true),
         x.added_on, x.inspired_by, x.source_url, coalesce(x.freezer, true), null, now()
    from jsonb_to_recordset(coalesce(p_data->'recipes', '[]'::jsonb)) as x (id text, name text, category text, meal text, base int, orig jsonb, minutes int,
         freeze_months int, sides text, thaw text, ingredients jsonb, steps jsonb, source text, default_active boolean, added_on date,
         inspired_by text, source_url text, freezer boolean)
  on conflict (id) do update set name = excluded.name, category = excluded.category, meal = excluded.meal, base = excluded.base, orig = excluded.orig, minutes = excluded.minutes,
    freeze_months = excluded.freeze_months, sides = excluded.sides, thaw = excluded.thaw, ingredients = excluded.ingredients,
    steps = excluded.steps, source = excluded.source, default_active = excluded.default_active, added_on = excluded.added_on,
    inspired_by = excluded.inspired_by, source_url = excluded.source_url, freezer = excluded.freezer, retired_at = null, updated_at = now()
  where (t.name, t.category, t.meal, t.base, t.orig, t.minutes, t.freeze_months, t.sides, t.thaw, t.ingredients, t.steps, t.source, t.default_active,
         t.added_on, t.inspired_by, t.source_url, t.freezer, t.retired_at)
        is distinct from (excluded.name, excluded.category, excluded.meal, excluded.base, excluded.orig, excluded.minutes, excluded.freeze_months, excluded.sides,
         excluded.thaw, excluded.ingredients, excluded.steps, excluded.source, excluded.default_active, excluded.added_on,
         excluded.inspired_by, excluded.source_url, excluded.freezer, null::timestamptz);
  get diagnostics v_recipes = row_count;

  update public.recipes r set retired_at = now(), updated_at = now()
   where r.retired_at is null
     and not exists (select 1 from jsonb_array_elements(coalesce(p_data->'recipes', '[]'::jsonb)) x where x->>'id' = r.id);
  get diagnostics v_retired = row_count;

  v_requests := public.finish_recipe_requests(p_data->'prosby');

  insert into public.dataset_versions (key, version, updated_at) values ('katalog', p_version, now())
  on conflict (key) do update set version = excluded.version, updated_at = excluded.updated_at;

  return jsonb_build_object('products', v_products, 'prices', v_prices, 'recipes', v_recipes, 'retired', v_retired, 'requests', v_requests);
end $function$;
