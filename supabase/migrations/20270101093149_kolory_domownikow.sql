-- Kolor domownika (kafelki zadań, kółka z inicjałem). Klucz to imię małymi literami, bo jedna osoba może mieć kilka telefonów.
create table public.hh_colors (
  household_id uuid not null default private.current_household() references public.households(id) on delete cascade,
  person text not null check (char_length(person) between 1 and 40 and person = lower(btrim(person))),
  color text not null check (color in ('niebieski', 'roz', 'zielony', 'pomarancz', 'fiolet', 'mieta', 'zolty', 'szary')),
  created_at timestamptz not null default now(),
  primary key (household_id, person)
);
alter table public.hh_colors enable row level security;
create policy dom on public.hh_colors for all to anon, authenticated
  using (household_id = (select private.current_household())) with check (household_id = (select private.current_household()));
revoke all on public.hh_colors from anon, authenticated;
grant select, delete on public.hh_colors to anon, authenticated;
grant insert (household_id, person, color), update (household_id, person, color) on public.hh_colors to anon, authenticated;
create trigger hh_version after insert or update or delete on public.hh_colors for each row execute function private.touch_hh_version_more();
create trigger caps after insert on public.hh_colors referencing new table as new_rows for each statement execute function private.enforce_caps('60', '1000');
