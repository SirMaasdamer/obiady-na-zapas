-- Funkcje zapisu ofert i katalogu przyjmują nowe sklepy: Intermarché (i) i Rossmann (r).
create or replace function public.ingest_offers(p_data jsonb, p_run_id text)
 returns jsonb
 language plpgsql
 set search_path to ''
as $function$
declare
  v_today date := (now() at time zone 'Europe/Warsaw')::date;
  v_store text; v_new int; v_prev int; v_prev_run text; v_inserted int;
  v_anomalies jsonb := '[]'::jsonb;
begin
  if p_run_id is null or p_run_id !~ '^[0-9A-Za-z_.-]{1,40}$' then
    raise exception 'Nieprawidłowy identyfikator przebiegu.';
  end if;
  if exists (select 1 from public.offer_observations where run_id = p_run_id) then
    return jsonb_build_object('inserted', 0, 'anomalies', '[]'::jsonb, 'duplicate', true);
  end if;

  insert into public.offer_observations (run_id, store, product_id, name, price, price_for_pack, regular, unit_info,
    valid_from, valid_to, note, source, page, leaflet)
  select p_run_id, x.store, x.product_id, x.name, x.price, x.price_for_pack, x.regular, x.unit_info,
         x.valid_from, coalesce(x.valid_to, coalesce(x.valid_from, v_today) + 6), x.note, x.source, x.page, x.leaflet
    from jsonb_to_recordset(coalesce(p_data->'offers', '[]'::jsonb)) as x (store text, product_id text, name text, price numeric,
         price_for_pack numeric, regular numeric, unit_info text, valid_from date, valid_to date, note text, source text, page text, leaflet text)
   where exists (select 1 from public.products pr where pr.id = x.product_id);
  get diagnostics v_inserted = row_count;

  -- przebieg, który ma mniej niż połowę dopasowań poprzedniego, nie zastępuje starszych obserwacji (anomalia)
  for v_store in
    select distinct r->>'store' from jsonb_array_elements(coalesce(p_data->'runs', '[]'::jsonb)) r
     where r->>'store' in ('b', 'l', 'k', 'i', 'r') and r->>'status' = 'ok'
  loop
    select count(*) into v_new from public.offer_observations where run_id = p_run_id and store = v_store;
    v_prev_run := null;
    select o.run_id into v_prev_run from public.offer_observations o
     where o.store = v_store and o.run_id <> p_run_id and o.superseded_at is null and o.valid_to >= v_today
     order by o.observed_at desc limit 1;
    select count(*) into v_prev from public.offer_observations
     where run_id = v_prev_run and store = v_store and superseded_at is null and valid_to >= v_today;
    if v_prev >= 6 and v_new < v_prev * 0.5 then
      v_anomalies := v_anomalies || jsonb_build_array(jsonb_build_object('store', v_store, 'nowe', v_new, 'poprzednio', v_prev));
    else
      update public.offer_observations o set superseded_at = now()
       where o.store = v_store and o.run_id <> p_run_id and o.superseded_at is null
         and exists (select 1 from public.offer_observations n
                      where n.run_id = p_run_id and n.store = v_store
                        and n.valid_from is not distinct from o.valid_from and n.valid_to = o.valid_to);
    end if;
  end loop;

  insert into public.scrape_runs (store, ran_at, status, message, valid_from, valid_to, matched, run_id)
  select r.store, r.ran_at,
         case when r.status = 'ok' and v_anomalies @> jsonb_build_array(jsonb_build_object('store', r.store)) then 'ostrzezenie' else r.status end,
         left(r.message, 500), r.valid_from, r.valid_to, r.matched, p_run_id
    from jsonb_to_recordset(coalesce(p_data->'runs', '[]'::jsonb)) as r (store text, ran_at timestamptz, status text, message text,
         valid_from date, valid_to date, matched int)
   where r.store in ('b', 'l', 'k', 'i', 'r') and r.status in ('ok', 'error') and r.ran_at > now() - interval '7 days'
  on conflict (store, ran_at) do nothing;

  insert into public.dataset_versions (key, version, updated_at) values ('oferty', p_run_id, now())
  on conflict (key) do update set version = excluded.version, updated_at = excluded.updated_at;

  return jsonb_build_object('inserted', v_inserted, 'anomalies', v_anomalies);
end $function$;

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
   where kv.key in ('b', 'l', 'k', 'i', 'r') and kv.value ~ '^[0-9]{1,4}(\.[0-9]{1,2})?$' and kv.value::numeric > 0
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

  return jsonb_build_object('inserted', v_inserted, 'anomalies', v_anomalies);
end $function$;
