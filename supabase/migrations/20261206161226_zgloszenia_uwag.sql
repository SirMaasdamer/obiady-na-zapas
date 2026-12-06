-- Zgłoszenia uwag i błędów od użytkowników. Dom widzi swoje zgłoszenia (ze statusem i odpowiedzią),
-- a autor aplikacji (domownicy z private.admins, wpisani poza migracją) widzi wszystkie i odpowiada.
create table private.admins (member_id uuid primary key references public.hh_members(id) on delete cascade);
revoke all on private.admins from public, anon, authenticated;

create table public.feedback (
  id uuid primary key,
  household_id uuid not null default private.current_household() references public.households(id) on delete cascade,
  member_id uuid default private.current_member(),
  author text check (author is null or (char_length(author) <= 40 and author !~ '[<>{}]')),
  kind text not null check (kind in ('blad', 'pomysl', 'inne')),
  body text not null check (char_length(btrim(body)) between 3 and 2000),
  diag jsonb check (diag is null or (jsonb_typeof(diag) = 'object' and pg_column_size(diag) <= 4000)),
  status text not null default 'nowe' check (status in ('nowe', 'przyjete', 'zrobione', 'odrzucone')),
  reply text check (reply is null or char_length(reply) <= 1000),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index feedback_hh on public.feedback (household_id, created_at desc);
create index feedback_new on public.feedback (created_at desc) where status = 'nowe';
alter table public.feedback enable row level security;
create policy dom on public.feedback for all to anon, authenticated
  using (household_id = (select private.current_household())) with check (household_id = (select private.current_household()));
revoke all on public.feedback from anon, authenticated;
grant select (id, author, kind, body, status, reply, created_at, updated_at) on public.feedback to anon, authenticated;
grant insert (id, author, kind, body, diag) on public.feedback to anon, authenticated;
create trigger hh_version after insert or update on public.feedback for each row execute function private.touch_hh_version_more();
create trigger caps after insert on public.feedback referencing new table as new_rows for each statement execute function private.enforce_caps('300', '20');

create or replace function public.is_admin() returns boolean
language sql stable security definer set search_path = '' as $$
  select exists (select 1 from private.admins a where a.member_id = private.current_member())
$$;
revoke all on function public.is_admin() from public;
grant execute on function public.is_admin() to anon, authenticated;

-- wszystkie zgłoszenia (tylko autor aplikacji)
create or replace function public.feedback_all() returns json
language plpgsql stable security definer set search_path = '' as $$
begin
  if not public.is_admin() then raise exception 'Brak uprawnień' using errcode = '42501'; end if;
  return coalesce((select json_agg(x order by x.created_at desc) from (
    select f.id, f.kind, f.body, f.author, f.diag, f.status, f.reply, f.created_at, f.updated_at, h.name as dom
    from public.feedback f join public.households h on h.id = f.household_id
    order by f.created_at desc limit 300) x), '[]'::json);
end $$;
revoke all on function public.feedback_all() from public;
grant execute on function public.feedback_all() to anon, authenticated;

-- status i odpowiedź (tylko autor aplikacji); odpowiedź trafia do domu zgłaszającego przy najbliższej synchronizacji
create or replace function public.feedback_answer(p_id uuid, p_status text, p_reply text) returns void
language plpgsql volatile security definer set search_path = '' as $$
begin
  if not public.is_admin() then raise exception 'Brak uprawnień' using errcode = '42501'; end if;
  update public.feedback set status = p_status, reply = nullif(btrim(coalesce(p_reply, '')), ''), updated_at = now() where id = p_id;
end $$;
revoke all on function public.feedback_answer(uuid, text, text) from public;
grant execute on function public.feedback_answer(uuid, text, text) to anon, authenticated;

-- poranne powiadomienie autora aplikacji: liczba nowych zgłoszeń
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
      where f.household_id = d.household_id and f.frozen_on + (coalesce(r.freeze_months, 3) * 30 - 7) <= p_day) end,
    'feedback', case when exists (select 1 from private.admins a where a.member_id = d.member_id) then (
      select count(*) from public.feedback f where f.status = 'nowe') end
  )), '[]'::json) from due d
$$;
revoke all on function public.push_due(int, date) from public, anon, authenticated;
grant execute on function public.push_due(int, date) to service_role;
