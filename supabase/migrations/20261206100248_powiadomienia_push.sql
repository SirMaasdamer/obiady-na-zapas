-- Powiadomienia push (Web Push): subskrypcje telefonów domowników
create table public.hh_push (
  id uuid primary key,
  household_id uuid not null default private.current_household() references public.households(id) on delete cascade,
  member_id uuid default private.current_member(),
  -- tylko usługi push przeglądarek (funkcja wysyłająca nie łączy się z dowolnymi adresami)
  endpoint text not null check (char_length(endpoint) <= 1000 and endpoint ~ '^https://(web\.push\.apple\.com|fcm\.googleapis\.com|updates\.push\.services\.mozilla\.com|[a-z0-9-]+\.notify\.windows\.com)/[A-Za-z0-9_:/.=+%-]+$'),
  p256dh text not null check (p256dh ~ '^[A-Za-z0-9_-]{80,100}$'),
  auth text not null check (auth ~ '^[A-Za-z0-9_-]{16,32}$'),
  hour int not null default 8 check (hour between 5 and 22),
  tasks boolean not null default true,
  meals boolean not null default true,
  freezer boolean not null default true,
  last_sent date,
  tested_at timestamptz,
  gone_at timestamptz,
  created_at timestamptz not null default now()
);
create index hh_push_hour on public.hh_push (hour) where gone_at is null;
alter table public.hh_push enable row level security;
create policy dom on public.hh_push for all to anon, authenticated
  using (household_id = (select private.current_household())) with check (household_id = (select private.current_household()));
revoke all on public.hh_push from anon, authenticated;
grant select (id, member_id, hour, tasks, meals, freezer, last_sent, gone_at, created_at), delete on public.hh_push to anon, authenticated;
grant insert (id, endpoint, p256dh, auth, hour, tasks, meals, freezer), update (hour, tasks, meals, freezer) on public.hh_push to anon, authenticated;
create trigger caps after insert on public.hh_push referencing new table as new_rows for each statement execute function private.enforce_caps('50', '200');

-- Treść porannych powiadomień na daną godzinę (tylko service_role, czyli funkcja „powiadomienia”).
-- Każda subskrypcja dostaje najwyżej jedno powiadomienie dziennie: last_sent ustawiane od razu.
create or replace function public.push_due(p_hour int, p_day date) returns json
language sql volatile security definer set search_path = '' as $$
  with due as (
    update public.hh_push s set last_sent = p_day
    where s.hour = p_hour and s.gone_at is null and (s.last_sent is null or s.last_sent < p_day)
      and exists (select 1 from public.households h where h.id = s.household_id)
    returning s.*
  )
  select coalesce(json_agg(json_build_object(
    'id', d.id, 'endpoint', d.endpoint, 'p256dh', d.p256dh, 'auth', d.auth,
    'tasks', case when d.tasks then (
      select json_build_object('n', count(*), 'titles', (array_agg(t.title order by t.due, t.title))[1:4])
      from public.hh_tasks t where t.household_id = d.household_id and (t.done_at is null or t.repeat is not null)
        and t.due <= p_day and (t.assignee is null or t.assignee = d.member_id)) end,
    'meals', case when d.meals then (
      select (array_agg(m.title order by m.created_at))[1:3] from public.hh_meals m
      where m.household_id = d.household_id and m.day = p_day and not m.done) end,
    'freezer', case when d.freezer then (
      select count(*) from public.freezer f left join public.recipes r on r.id = f.recipe_id
      where f.household_id = d.household_id and f.frozen_on + (coalesce(r.freeze_months, 3) * 30 - 7) <= p_day) end
  )), '[]'::json) from due d
$$;
revoke all on function public.push_due(int, date) from public, anon, authenticated;
grant execute on function public.push_due(int, date) to service_role;

-- Subskrypcje, które usługa push odrzuciła (telefon wyłączył powiadomienia): pomijane od teraz
create or replace function public.push_gone(p_ids uuid[]) returns void
language sql volatile security definer set search_path = '' as $$
  update public.hh_push set gone_at = now() where id = any(p_ids) and gone_at is null
$$;
revoke all on function public.push_gone(uuid[]) from public, anon, authenticated;
grant execute on function public.push_gone(uuid[]) to service_role;

-- Próbne powiadomienie z aplikacji: najwyżej raz na minutę dla subskrypcji
create or replace function public.push_test(p_id uuid) returns json
language sql volatile security definer set search_path = '' as $$
  with t as (
    update public.hh_push set tested_at = now()
    where id = p_id and gone_at is null and (tested_at is null or tested_at < now() - interval '1 minute')
    returning id, endpoint, p256dh, auth
  ) select row_to_json(t) from t
$$;
revoke all on function public.push_test(uuid) from public, anon, authenticated;
grant execute on function public.push_test(uuid) to service_role;

-- Klucze funkcji „powiadomienia” z Vault (wartości dodane poza migracją)
create or replace function public.push_config() returns json
language sql stable security definer set search_path = '' as $$
  select json_build_object(
    'vapid_public', (select decrypted_secret from vault.decrypted_secrets where name = 'push_vapid_public'),
    'vapid_private', (select decrypted_secret from vault.decrypted_secrets where name = 'push_vapid_private'),
    'cron', (select decrypted_secret from vault.decrypted_secrets where name = 'push_cron'))
$$;
revoke all on function public.push_config() from public, anon, authenticated;
grant execute on function public.push_config() to service_role;

-- Co godzinę: funkcja „powiadomienia” wysyła to, co wypada na bieżącą godzinę w Polsce.
-- Hasło wywołania leży w Vault (poza repozytorium).
select cron.schedule('domownik-push', '2 * * * *', $cron$
  select net.http_post(
    url := 'https://jnomchdxgmoegbpfjtii.supabase.co/functions/v1/powiadomienia',
    headers := jsonb_build_object('Content-Type', 'application/json', 'x-cron', (select decrypted_secret from vault.decrypted_secrets where name = 'push_cron')),
    body := '{}'::jsonb, timeout_milliseconds := 60000)
$cron$);
