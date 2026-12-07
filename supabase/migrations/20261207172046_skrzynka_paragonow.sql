-- Skrzynka paragonów: skrót na iPhonie wysyła e-paragon (PDF albo zrzut) funkcją „paragon”,
-- a aplikacja przy otwarciu sama go odczytuje i zapisuje. Skrót ma własny klucz (tylko do wrzucania paragonów).
create table private.inbox_tokens (
  token_hash text primary key check (token_hash ~ '^[0-9a-f]{64}$'),
  household_id uuid not null references public.households(id) on delete cascade,
  member_id uuid not null references public.hh_members(id) on delete cascade,
  created_at timestamptz not null default now(),
  last_used_at timestamptz,
  revoked_at timestamptz
);
create index inbox_tokens_member on private.inbox_tokens (member_id) where revoked_at is null;
revoke all on private.inbox_tokens from public, anon, authenticated;

create table public.receipt_inbox (
  id uuid primary key default gen_random_uuid(),
  household_id uuid not null references public.households(id) on delete cascade,
  member_id uuid,
  kind text not null check (kind in ('pdf', 'image')),
  mime text not null check (mime ~ '^(application/pdf|image/(jpeg|png|heic|heif|webp))$'),
  data text not null check (char_length(data) <= 6000000),
  size int not null check (size between 1 and 4500000),
  claimed_at timestamptz,
  created_at timestamptz not null default now()
);
create index receipt_inbox_hh on public.receipt_inbox (household_id, created_at);
alter table public.receipt_inbox enable row level security;
create policy dom on public.receipt_inbox for all to anon, authenticated
  using (household_id = (select private.current_household())) with check (household_id = (select private.current_household()));
revoke all on public.receipt_inbox from anon, authenticated;
grant select (id, member_id, kind, mime, size, claimed_at, created_at), delete on public.receipt_inbox to anon, authenticated;
create trigger hh_version after insert or delete on public.receipt_inbox for each row execute function private.touch_hh_version_more();
create trigger caps after insert on public.receipt_inbox referencing new table as new_rows for each statement execute function private.enforce_caps('30', '300');

-- nowy klucz skrótu dla tego telefonu (poprzedni przestaje działać); pokazywany raz, w bazie tylko skrót SHA-256
create or replace function public.create_inbox_token() returns text
language plpgsql volatile security definer set search_path = '' as $$
declare m uuid := private.current_member(); h uuid := private.current_household(); t text;
begin
  if m is null or h is null then raise exception 'Brak uprawnień' using errcode = '42501'; end if;
  update private.inbox_tokens set revoked_at = now() where member_id = m and revoked_at is null;
  t := 'dmk_' || encode(extensions.gen_random_bytes(24), 'hex');
  insert into private.inbox_tokens (token_hash, household_id, member_id) values (encode(sha256(convert_to(t, 'UTF8')), 'hex'), h, m);
  return t;
end $$;
revoke all on function public.create_inbox_token() from public;
grant execute on function public.create_inbox_token() to anon, authenticated;

create or replace function public.revoke_inbox_token() returns void
language sql volatile security definer set search_path = '' as $$
  update private.inbox_tokens set revoked_at = now() where member_id = private.current_member() and revoked_at is null
$$;
revoke all on function public.revoke_inbox_token() from public;
grant execute on function public.revoke_inbox_token() to anon, authenticated;

-- czy ten telefon ma podłączony skrót (data utworzenia i ostatniego użycia)
create or replace function public.inbox_token_info() returns json
language sql stable security definer set search_path = '' as $$
  select json_build_object('created_at', t.created_at, 'last_used_at', t.last_used_at)
  from private.inbox_tokens t where t.member_id = private.current_member() and t.revoked_at is null
  order by t.created_at desc limit 1
$$;
revoke all on function public.inbox_token_info() from public;
grant execute on function public.inbox_token_info() to anon, authenticated;

-- wrzucenie pliku (tylko funkcja „paragon”, service_role): sprawdza klucz skrótu i limity
create or replace function public.inbox_add(p_hash text, p_kind text, p_mime text, p_data text, p_size int) returns json
language plpgsql volatile security definer set search_path = '' as $$
declare t private.inbox_tokens; v_id uuid;
begin
  select * into t from private.inbox_tokens where token_hash = p_hash and revoked_at is null;
  if t.token_hash is null or not exists (select 1 from public.hh_members m where m.id = t.member_id and m.revoked_at is null) then
    return json_build_object('ok', false, 'error', 'klucz');
  end if;
  insert into public.receipt_inbox (household_id, member_id, kind, mime, data, size) values (t.household_id, t.member_id, p_kind, p_mime, p_data, p_size) returning id into v_id;
  update private.inbox_tokens set last_used_at = now() where token_hash = p_hash;
  return json_build_object('ok', true, 'id', v_id);
end $$;
revoke all on function public.inbox_add(text, text, text, text, int) from public, anon, authenticated;
grant execute on function public.inbox_add(text, text, text, text, int) to service_role;

-- pobranie pliku do odczytu na telefonie; zajęcie na 10 minut, żeby dwa telefony nie zapisały tego samego paragonu
create or replace function public.inbox_claim(p_id uuid) returns json
language sql volatile security definer set search_path = '' as $$
  with c as (
    update public.receipt_inbox set claimed_at = now()
    where id = p_id and household_id = private.current_household() and (claimed_at is null or claimed_at < now() - interval '10 minutes')
    returning id, kind, mime, data
  ) select row_to_json(c) from c
$$;
revoke all on function public.inbox_claim(uuid) from public;
grant execute on function public.inbox_claim(uuid) to anon, authenticated;
