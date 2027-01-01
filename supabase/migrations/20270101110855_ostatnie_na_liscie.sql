-- „Ostatnio na liście”: co dom dopisywał i kupował, żeby dodać to znowu jednym stuknięciem.
-- Zapisuje baza (wyzwalacz), więc działa dla każdego telefonu. Rzeczy dopisane ręcznie od razu, składniki przepisów po kupieniu.
create table public.hh_recent (
  household_id uuid not null references public.households(id) on delete cascade,
  key text not null,
  product_id text references public.products(id) on delete cascade,
  name text,
  qty numeric,
  last_at timestamptz not null default now(),
  primary key (household_id, key)
);
create index hh_recent_product on public.hh_recent (product_id);
alter table public.hh_recent enable row level security;
create policy dom_select on public.hh_recent for select to anon, authenticated using (household_id = (select private.current_household()));
create policy dom_delete on public.hh_recent for delete to anon, authenticated using (household_id = (select private.current_household()));
revoke all on public.hh_recent from anon, authenticated;
grant select, delete on public.hh_recent to anon, authenticated;
create trigger hh_version after insert or update or delete on public.hh_recent for each row execute function private.touch_hh_version_more();

create or replace function private.remember_list_item() returns trigger language plpgsql security definer set search_path to '' as $$
declare k text;
begin
  if new.pantry then return null; end if;
  if not ((tg_op = 'INSERT' and new.recipe_id is null) or (new.done and (tg_op = 'INSERT' or not old.done))) then return null; end if;
  k := case when new.product_id is not null and not coalesce(new.manual, false) then new.product_id else '~' || lower(btrim(coalesce(new.name, ''))) end;
  if k = '~' then return null; end if;
  insert into public.hh_recent (household_id, key, product_id, name, qty, last_at)
  values (new.household_id, k, case when k like '~%' then null else new.product_id end, case when k like '~%' then btrim(new.name) end, case when k like '~%' then null else new.qty end, now())
  on conflict (household_id, key) do update set last_at = excluded.last_at, name = excluded.name, qty = coalesce(excluded.qty, public.hh_recent.qty);
  delete from public.hh_recent r where r.household_id = new.household_id
    and r.key in (select x.key from public.hh_recent x where x.household_id = new.household_id order by x.last_at desc offset 150);
  return null;
end $$;
revoke all on function private.remember_list_item() from public;
create trigger remember after insert or update of done on public.list_items for each row execute function private.remember_list_item();

-- na start: rzeczy z zapisanych paragonów i z obecnych list
insert into public.hh_recent (household_id, key, product_id, qty, last_at)
select distinct on (i.household_id, i.product_id) i.household_id, i.product_id, i.product_id,
       case when i.weighed then greatest(0.1, round(i.qty, 1)) else greatest(1, round(i.qty)) * coalesce(p.pack, 1) end, r.bought_on::timestamptz
  from public.receipt_items i join public.receipts r on r.id = i.receipt_id join public.products p on p.id = i.product_id
 where i.qty > 0 and not coalesce(p.pantry, false)
 order by i.household_id, i.product_id, r.bought_on desc
on conflict do nothing;
insert into public.hh_recent (household_id, key, product_id, name, qty, last_at)
select distinct on (household_id, k) household_id, k, case when k like '~%' then null else product_id end, case when k like '~%' then btrim(name) end, case when k like '~%' then null else qty end, created_at
  from (select l.*, case when l.product_id is not null and not coalesce(l.manual, false) then l.product_id else '~' || lower(btrim(coalesce(l.name, ''))) end k from public.list_items l where not coalesce(l.pantry, false)) x
 where k <> '~' order by household_id, k, created_at desc
on conflict (household_id, key) do update set last_at = greatest(excluded.last_at, public.hh_recent.last_at), qty = coalesce(excluded.qty, public.hh_recent.qty);
