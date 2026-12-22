-- „Zła cena”: promocje z gazetek ukryte w tym domu (źle odczytana cena albo inny produkt) – do końca ważności oferty.
create table public.hh_bad_offers (
  household_id uuid not null default private.current_household() references public.households(id) on delete cascade,
  product_id text not null references public.products(id) on delete cascade,
  store text not null check (store in ('b', 'l', 'k', 'i', 'r')),
  price numeric not null check (price > 0 and price < 10000),
  until date not null check (until between date '2026-01-01' and date '2100-01-01'),
  created_at timestamptz not null default now(),
  primary key (household_id, product_id, store)
);
create index hh_bad_offers_product on public.hh_bad_offers (product_id);
alter table public.hh_bad_offers enable row level security;
create policy dom on public.hh_bad_offers for all to anon, authenticated
  using (household_id = (select private.current_household())) with check (household_id = (select private.current_household()));
revoke all on public.hh_bad_offers from anon, authenticated;
grant select, delete on public.hh_bad_offers to anon, authenticated;
grant insert (household_id, product_id, store, price, until), update (household_id, product_id, store, price, until)
  on public.hh_bad_offers to anon, authenticated;
create trigger hh_version after insert or update or delete on public.hh_bad_offers for each row execute function private.touch_hh_version_more();
create trigger caps after insert on public.hh_bad_offers referencing new table as new_rows for each statement execute function private.enforce_caps('1000', '2000');
comment on table public.hh_bad_offers is 'Promocje oznaczone w domu jako „Zła cena” (pomijane do końca ważności).';
