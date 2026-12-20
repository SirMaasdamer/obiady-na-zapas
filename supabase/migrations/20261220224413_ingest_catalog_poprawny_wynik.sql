-- Poprawka: ingest_catalog zwraca liczniki katalogu (w poprzedniej migracji omyłkowo trafił wynik z ingest_offers).
do $$
declare d text := pg_get_functiondef('public.ingest_catalog'::regproc);
begin
  d := replace(d, $r$return jsonb_build_object('inserted', v_inserted, 'anomalies', v_anomalies);$r$,
                  $r$return jsonb_build_object('products', v_products, 'prices', v_prices, 'recipes', v_recipes, 'retired', v_retired, 'requests', v_requests);$r$);
  if position('v_inserted' in d) > 0 then raise exception 'Nie udało się poprawić funkcji.'; end if;
  execute d;
end $$;
