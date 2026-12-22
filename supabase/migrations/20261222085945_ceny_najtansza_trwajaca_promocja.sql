-- Widok cen: gdy w sklepie trwa kilka promocji na ten sam produkt, liczy się najtańsza (dotąd: ta, która zaczęła się najwcześniej).
-- Promocje, które dopiero się zaczną, nadal ustępują trwającym i są ułożone według daty startu.
create or replace view public.prices with (security_invoker = true) as
 with today as (
         select (now() at time zone 'Europe/Warsaw'::text)::date as d
        ), promo as (
         select distinct on (c.product_id, c.store) c.product_id,
            c.store,
            c.promo,
            c.valid_from,
            c.valid_to,
            "left"(concat_ws(' · '::text, c.name, c.note), 200) as promo_note,
            c.observed_at
           from public.current_promos c
             cross join today t
          order by c.product_id, c.store, (coalesce(c.valid_from, t.d) > t.d),
            (case when coalesce(c.valid_from, t.d) <= t.d then c.promo end), c.valid_from, c.promo
        ), observed as (
         select o.product_id,
            o.store,
            round((percentile_cont(0.5::double precision) within group (order by ((o.regular * o.price_for_pack / o.price)::double precision)))::numeric, 2) as regular
           from public.offer_observations o
          where o.superseded_at is null and o.regular is not null and o.price > 0::numeric and o.observed_at > (now() - '60 days'::interval)
          group by o.product_id, o.store
        ), keys as (
         select estimated_prices.product_id,
            estimated_prices.store
           from public.estimated_prices
        union
         select observed.product_id,
            observed.store
           from observed
        union
         select promo.product_id,
            promo.store
           from promo
        )
 select k.product_id,
    k.store,
        case
            when ob.regular is not null and (e.regular is null or ob.regular >= (e.regular * 0.4) and ob.regular <= (e.regular * 2.5)) then ob.regular
            else e.regular
        end as regular,
        case
            when ob.regular is not null and (e.regular is null or ob.regular >= (e.regular * 0.4) and ob.regular <= (e.regular * 2.5)) then 'gazetka'::text
            when e.regular is not null then 'szacunek'::text
            else null::text
        end as regular_src,
    p.promo,
    p.valid_from as promo_from,
    p.valid_to as promo_to,
    p.promo_note,
    greatest(e.updated_at, p.observed_at) as updated_at
   from keys k
     left join public.estimated_prices e on e.product_id = k.product_id and e.store = k.store
     left join observed ob on ob.product_id = k.product_id and ob.store = k.store
     left join promo p on p.product_id = k.product_id and p.store = k.store;
