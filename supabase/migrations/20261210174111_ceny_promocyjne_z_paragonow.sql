-- cena promocyjna zobaczona na paragonie (cena po rabacie) i dzień zakupu; aplikacja pokazuje ją przez kilka dni jako promocję
alter table public.hh_prices add column if not exists promo numeric, add column if not exists promo_on date;
alter table public.hh_prices add constraint hh_prices_promo check (promo is null or (promo > 0 and promo < 10000));
