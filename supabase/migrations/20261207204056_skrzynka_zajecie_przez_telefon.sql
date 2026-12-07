-- Zajęcie pliku w skrzynce zapamiętuje telefon: ten sam telefon (np. po ponownym uruchomieniu aplikacji)
-- może od razu odczytać go jeszcze raz; inny telefon czeka 10 minut.
alter table public.receipt_inbox add column claimed_by text check (claimed_by is null or claimed_by ~ '^[0-9a-f-]{36}$');

create or replace function public.inbox_take(p_id uuid, p_device text) returns json
language sql volatile security definer set search_path = '' as $$
  with c as (
    update public.receipt_inbox set claimed_at = now(), claimed_by = case when p_device ~ '^[0-9a-f-]{36}$' then p_device end
    where id = p_id and household_id = private.current_household()
      and (claimed_at is null or claimed_at < now() - interval '10 minutes' or claimed_by = p_device)
    returning id, kind, mime, data
  ) select row_to_json(c) from c
$$;
revoke all on function public.inbox_take(uuid, text) from public;
grant execute on function public.inbox_take(uuid, text) to anon, authenticated;
