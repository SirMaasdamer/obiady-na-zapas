-- Miary kuchenne z oryginalnych przepisów: szklanka (250 ml) i szczypta, obok łyżki i łyżeczki.
create or replace function private.valid_ingredients(j jsonb) returns boolean
language sql immutable set search_path to '' as $function$
  select jsonb_typeof(j) = 'array' and jsonb_array_length(j) <= 40 and not exists (
    select 1 from jsonb_array_elements(j) e
    where jsonb_typeof(e) <> 'object'
       or coalesce(e->>'unit', '') not in ('g', 'ml', 'kg', 'l', 'szt', 'pęczek', 'łyżka', 'łyżeczka', 'ząbek', 'szklanka', 'szczypta')
       or coalesce(e->>'pid', '') !~ '^[a-z0-9_]{1,60}$'
       or coalesce(case when jsonb_typeof(e->'amt') = 'number' then (e->>'amt')::numeric end, 0) not between 0.0001 and 100000)
$function$;

create or replace function private.valid_conv(j jsonb) returns boolean
language sql immutable set search_path to '' as $function$
  select j is null or (jsonb_typeof(j) = 'object' and not exists (
    select 1 from jsonb_each(j) c
    where c.key not in ('g', 'ml', 'kg', 'l', 'szt', 'pęczek', 'łyżka', 'łyżeczka', 'ząbek', 'szklanka', 'szczypta')
       or coalesce(case when jsonb_typeof(c.value) = 'number' then (c.value #>> '{}')::numeric end, 0) <= 0))
$function$;
