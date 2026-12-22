-- Lista zakupów: odhaczona pozycja znika z listy, a w bazie zostaje jeszcze do nocy (można cofnąć pomyłkę).
-- done_at ustawia baza, więc działa też dla telefonów ze starszą wersją aplikacji.
alter table public.list_items add column done_at timestamptz;
create or replace function private.list_item_done_at() returns trigger language plpgsql set search_path to '' as $$
begin
  if not new.done then new.done_at := null;
  elsif tg_op = 'INSERT' or not old.done then new.done_at := now();
  else new.done_at := old.done_at;
  end if;
  return new;
end $$;
create trigger done_at before insert or update on public.list_items for each row execute function private.list_item_done_at();

-- Nocne sprzątanie: kupione co najmniej 6 godzin wcześniej. Składniki dań zaplanowanych na dziś lub później zostają
-- (ukryte), bo po nich plan obiadów poznaje, że zakupy na to danie są już zrobione.
create or replace function private.clean_bought_items() returns void language sql set search_path to '' as $$
  delete from public.list_items i
   where i.done and i.done_at < now() - interval '6 hours'
     and not exists (select 1 from public.hh_meals m
                      where m.household_id = i.household_id and i.batch = 'plan-' || m.id::text and not m.done
                        and m.day >= (now() at time zone 'Europe/Warsaw')::date);
$$;
revoke all on function private.clean_bought_items() from public;
revoke all on function private.list_item_done_at() from public;
select cron.schedule('domownik-kupione', '17 3 * * *', 'select private.clean_bought_items()');
