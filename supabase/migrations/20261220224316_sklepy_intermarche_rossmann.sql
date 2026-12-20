-- Nowe sklepy: Intermarché (i) i Rossmann (r) – oferty, przebiegi pobierania, ceny domu i ceny szacunkowe.
alter table public.offer_observations drop constraint offer_observations_store_check;
alter table public.offer_observations add constraint offer_observations_store_check check (store in ('b', 'l', 'k', 'i', 'r'));
alter table public.scrape_runs drop constraint scrape_runs_values;
alter table public.scrape_runs add constraint scrape_runs_values check (store in ('b', 'l', 'k', 'i', 'r')
  and status in ('ok', 'error', 'ostrzezenie') and char_length(coalesce(message, '')) <= 500);
alter table public.hh_prices drop constraint hh_prices_store_check;
alter table public.hh_prices add constraint hh_prices_store_check check (store in ('b', 'l', 'k', 'i', 'r'));
alter table public.estimated_prices drop constraint estimated_prices_store_check;
alter table public.estimated_prices add constraint estimated_prices_store_check check (store in ('b', 'l', 'k', 'i', 'r'));
