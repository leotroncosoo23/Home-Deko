-- =====================================================================
-- Pagos según el plan + Descuento general (rama pagos-y-descuento-general)
-- ---------------------------------------------------------------------
-- PAGOS
--   orders.payment_provider ('mercadopago' | 'getnet') YA existe desde
--   20261205000002_pagos_getnet.sql, con su check, y apply_order_payment ya
--   manda a revisión un pago aprobado de OTRO proveedor. Acá solo se suma:
--   1. store_settings.installments_mp_fallback (apagado): "Usar Mercado Pago
--      para cuotas si Getnet no está disponible". Lo cambia SOLO el
--      desarrollador, con set_installments_mp_fallback() (sin grant de update).
--
-- DESCUENTO GENERAL (Black Friday, aniversario…)
--   2. store_settings: global_discount_enabled (apagado), _percent (1 a 90),
--      _label (hasta 20, opcional), _starts_on / _ends_on (días de Argentina,
--      opcionales: vale desde las 00:00 del primero hasta las 23:59 del
--      último) y coupons_during_global_discount (apagado).
--   3. global_discount_percent(): el % vigente HOY, o 0. Una sola regla.
--   4. store_products y store_variants: final_price = el MENOR entre el precio
--      con la oferta del producto y el precio con el descuento general (se
--      aplica el mayor de los dos descuentos, nunca se suman). Columnas nuevas
--      al final: discount_source ('product' | 'global') y discount_label.
--      price (el precio cargado) no cambia: el precio de lista (cuotas) se
--      calcula sobre él y queda igual.
--      create_order y coupon_quote ya cobran final_price → lo que se ve y lo
--      que se cobra salen de la misma cuenta. create_order NO cambia.
--   5. coupon_quote(): con el descuento general vigente, los cupones no se
--      pueden usar ('descuento_general'), salvo que esté prendido
--      coupons_during_global_discount: ahí el cupón se aplica sobre el precio
--      con descuento (porcentaje sobre final_price; monto fijo sobre el subtotal).
--
-- SIN CORTE con la versión publicada: todo nace apagado. Con el descuento
-- apagado, las vistas devuelven exactamente las mismas filas que antes en
-- las columnas de siempre (verificado con una huella md5 antes del push).
-- Las vistas se recrean con create or replace: mantienen security_invoker
-- y los permisos.
-- =====================================================================

-- ---------------------------------------------------------------------
-- 1 y 2. Configuración
-- ---------------------------------------------------------------------
alter table public.store_settings
  add column installments_mp_fallback boolean not null default false,
  add column global_discount_enabled boolean not null default false,
  add column global_discount_percent smallint not null default 10
    check (global_discount_percent between 1 and 90),
  add column global_discount_label text not null default ''
    check (char_length(global_discount_label) <= 20),
  add column global_discount_starts_on date,
  add column global_discount_ends_on date,
  add column coupons_during_global_discount boolean not null default false,
  add constraint store_settings_global_discount_dates_check
    check (global_discount_starts_on is null or global_discount_ends_on is null
           or global_discount_ends_on >= global_discount_starts_on);

-- Lectura pública (la tienda las necesita; ninguna es secreta).
grant select (
  installments_mp_fallback,
  global_discount_enabled, global_discount_percent, global_discount_label,
  global_discount_starts_on, global_discount_ends_on, coupons_during_global_discount
) on public.store_settings to anon, authenticated;

-- Los dueños editan el descuento general (Configuración → Precios).
grant update (
  global_discount_enabled, global_discount_percent, global_discount_label,
  global_discount_starts_on, global_discount_ends_on, coupons_during_global_discount
) on public.store_settings to authenticated;
-- installments_mp_fallback: SIN grant de update (solo por la función de abajo).

create or replace function public.set_installments_mp_fallback(p_enabled boolean)
returns void
language plpgsql
security definer
set search_path = ''
as $$
begin
  if not (select public.is_developer()) then
    raise exception 'No tenés permiso para cambiar los medios de pago'
      using errcode = '42501';
  end if;
  if p_enabled is null then
    raise exception 'Valor inválido' using errcode = '22023';
  end if;
  update public.store_settings set installments_mp_fallback = p_enabled where id is not null;
end;
$$;

revoke all on function public.set_installments_mp_fallback(boolean) from public, anon, authenticated;
grant execute on function public.set_installments_mp_fallback(boolean) to authenticated;

-- ---------------------------------------------------------------------
-- 3. % del descuento general vigente hoy (0 si no hay)
--    Misma regla que activeGlobalDiscount() en src/lib/global-discount.ts.
-- ---------------------------------------------------------------------
create or replace function public.global_discount_percent()
returns numeric
language sql
stable
security invoker
set search_path = ''
as $$
  select coalesce((
    select s.global_discount_percent::numeric
      from public.store_settings s
     where s.global_discount_enabled
       and s.global_discount_percent between 1 and 90
       and (s.global_discount_starts_on is null
            or s.global_discount_starts_on <= (now() at time zone 'America/Argentina/Buenos_Aires')::date)
       and (s.global_discount_ends_on is null
            or s.global_discount_ends_on >= (now() at time zone 'America/Argentina/Buenos_Aires')::date)
     limit 1
  ), 0);
$$;

revoke all on function public.global_discount_percent() from public;
grant execute on function public.global_discount_percent() to anon, authenticated, service_role;

-- ---------------------------------------------------------------------
-- 4a. store_products (copia de 20261210000001_subcategorias.sql + descuento general)
-- ---------------------------------------------------------------------
create or replace view public.store_products
with (security_invoker = true)
as
select
  p.id,
  p.name,
  p.slug,
  p.status,
  p.is_featured,
  p.category_id,
  vs.min_price,
  fp.final_min_price,
  -- Hay algún descuento hoy: oferta del producto o descuento general.
  (d.discount_active or gd.pct > 0) as discount_active,
  vs.min_price <> vs.max_price as has_price_range,
  vs.in_stock,
  img.storage_path as primary_image_path,
  img.alt_text as primary_image_alt,
  p.created_at,
  img2.storage_path as secondary_image_path,
  lower(extensions.unaccent(
    'extensions.unaccent'::regdictionary,
    concat_ws(' ', p.name, c.name, pc.name, vs.barcodes)
  )) as search_text,
  case
    when (d.discount_active or gd.pct > 0) and vs.min_price > 0
      then round(100 * (vs.min_price - fp.final_min_price) / vs.min_price)::integer
  end as discount_percent_max,
  case
    when (d.discount_active or gd.pct > 0) and vs.max_price > 0
      then round(100 * (vs.max_price - fp.final_max_price) / vs.max_price)::integer
  end as discount_percent_min,
  vs.total_stock between 1 and 2 as few_left,
  vs.variant_count,
  vs.single_variant_id,
  -- (nuevas, al final) De dónde sale el descuento del precio más bajo.
  case
    when gd.pct > 0 and fo.global_min_price < fo.offer_min_price then 'global'
    when d.discount_active and fo.offer_min_price < vs.min_price then 'product'
  end as discount_source,
  case
    when gd.pct > 0 and fo.global_min_price < fo.offer_min_price then nullif(gd.label, '')
  end as discount_label
from public.products p
left join public.categories c on c.id = p.category_id
-- Principal de la subcategoría (null si el producto está en una principal)
left join public.categories pc on pc.id = c.parent_id
cross join lateral (
  select
    coalesce(min(coalesce(pv.price, p.base_price)), p.base_price) as min_price,
    coalesce(max(coalesce(pv.price, p.base_price)), p.base_price) as max_price,
    coalesce(bool_or(pv.stock > 0), false) as in_stock,
    coalesce(sum(pv.stock), 0) as total_stock,
    string_agg(pv.barcode, ' ') as barcodes,
    count(pv.id)::integer as variant_count,
    case when count(pv.id) = 1 then (array_agg(pv.id))[1] end as single_variant_id
  from public.product_variants pv
  where pv.product_id = p.id and pv.is_active
) vs
cross join lateral (
  select (
    p.discount_type is not null
    and (p.discount_starts_at is null or p.discount_starts_at <= now())
    and (p.discount_ends_at is null or p.discount_ends_at >= now())
  ) as discount_active
) d
-- Descuento general vigente (0 = apagado) y su etiqueta
cross join lateral (
  select public.global_discount_percent() as pct,
         (select s.global_discount_label from public.store_settings s limit 1) as label
) gd
-- Precio con la oferta del producto y precio con el descuento general
cross join lateral (
  select
    case
      when not d.discount_active then vs.min_price
      when p.discount_type = 'percent' then round(vs.min_price * (1 - p.discount_value / 100), 2)
      else greatest(vs.min_price - p.discount_value, 0)
    end as offer_min_price,
    case
      when not d.discount_active then vs.max_price
      when p.discount_type = 'percent' then round(vs.max_price * (1 - p.discount_value / 100), 2)
      else greatest(vs.max_price - p.discount_value, 0)
    end as offer_max_price,
    round(vs.min_price * (1 - gd.pct / 100), 2) as global_min_price,
    round(vs.max_price * (1 - gd.pct / 100), 2) as global_max_price
) fo
-- Gana el mayor descuento (el precio más bajo). Sin descuento general: la oferta, como siempre.
cross join lateral (
  select
    case when gd.pct > 0 then least(fo.offer_min_price, fo.global_min_price) else fo.offer_min_price end
      as final_min_price,
    case when gd.pct > 0 then least(fo.offer_max_price, fo.global_max_price) else fo.offer_max_price end
      as final_max_price
) fp
left join lateral (
  select pi.storage_path, pi.alt_text
  from public.product_images pi
  where pi.product_id = p.id
  order by pi.is_primary desc, pi.position
  limit 1
) img on true
left join lateral (
  select pi.storage_path
  from public.product_images pi
  where pi.product_id = p.id
  order by pi.is_primary desc, pi.position
  offset 1
  limit 1
) img2 on true
where p.status <> 'archived'
  -- Categoría visible y, si es una subcategoría, su principal también.
  -- (Con security_invoker, una categoría oculta no se ve para la tienda: c/pc quedan null.)
  and (p.category_id is null or (c.is_visible and (c.parent_id is null or pc.is_visible)));

-- ---------------------------------------------------------------------
-- 4b. store_variants (copia de 20261126000001 + descuento general)
--
-- price       = precio propio de la variante o el precio base (= contado sin descuento)
-- final_price = el menor entre: con la oferta del producto si HOY está vigente
--               y con el descuento general si HOY está vigente
-- ---------------------------------------------------------------------
create or replace view public.store_variants
with (security_invoker = true)
as
select
  pv.id as variant_id,
  pv.product_id,
  x.price,
  case when gd.pct > 0 then least(x.offer_price, x.global_price) else x.offer_price end as final_price,
  pv.stock,
  pv.position,
  pv.is_default,
  -- (nuevas, al final)
  case
    when gd.pct > 0 and x.global_price < x.offer_price then 'global'
    when x.offer_price < x.price then 'product'
  end as discount_source,
  case
    when gd.pct > 0 and x.global_price < x.offer_price then nullif(gd.label, '')
  end as discount_label
from public.product_variants pv
-- store_products ya filtra archivados y categorías ocultas (y el RLS, borradores)
join public.store_products sp on sp.id = pv.product_id
join public.products p on p.id = pv.product_id
cross join lateral (
  select public.global_discount_percent() as pct,
         (select s.global_discount_label from public.store_settings s limit 1) as label
) gd
cross join lateral (
  select
    coalesce(pv.price, p.base_price) as price,
    -- Oferta del producto: misma regla que store_products (antes: sp.discount_active)
    case
      when not (
        p.discount_type is not null
        and (p.discount_starts_at is null or p.discount_starts_at <= now())
        and (p.discount_ends_at is null or p.discount_ends_at >= now())
      ) then coalesce(pv.price, p.base_price)
      when p.discount_type = 'percent' then round(coalesce(pv.price, p.base_price) * (1 - p.discount_value / 100), 2)
      else greatest(coalesce(pv.price, p.base_price) - p.discount_value, 0)
    end as offer_price,
    round(coalesce(pv.price, p.base_price) * (1 - gd.pct / 100), 2) as global_price
) x
where pv.is_active;

-- Los permisos de las vistas se conservan con create or replace; se repiten
-- igual que en su migración original por claridad.
revoke all on public.store_products from public, anon, authenticated;
grant select on public.store_products to anon, authenticated;
grant select on public.store_products to service_role;
revoke all on public.store_variants from public, anon, authenticated;
grant select on public.store_variants to anon, authenticated;
grant select on public.store_variants to service_role;

-- ---------------------------------------------------------------------
-- 5. coupon_quote() (copia de 20261208000001_precios_recargo.sql + descuento general)
-- ---------------------------------------------------------------------
create or replace function public.coupon_quote(p jsonb)
returns jsonb
language plpgsql
stable
security invoker
set search_path = ''
as $$
declare
  v_code       text := upper(regexp_replace(coalesce(p ->> 'coupon_code', ''), '\s', '', 'g'));
  v_email      text := nullif(lower(trim(coalesce(p ->> 'customer_email', ''))), '');
  v_delivery   text := p ->> 'delivery_method';
  v_today      date := (now() at time zone 'America/Argentina/Buenos_Aires')::date;
  c            public.coupons%rowtype;
  v_uses       integer;
  v_subtotal   numeric(12, 2);
  v_list       numeric(12, 2);   -- todo a precio de lista
  v_list_plain numeric(12, 2);   -- lista de los productos SIN descuento propio
  v_pct_disc   numeric(12, 2);   -- lo que aporta un cupón de porcentaje
  v_pct_stack  numeric(12, 2);   -- cupón de porcentaje sobre el precio con descuento general
  v_shipping   numeric(12, 2);
  v_discount   numeric(12, 2) := 0;
  v_total      numeric(12, 2);
  v_global     numeric := public.global_discount_percent();
  v_stack      boolean := false; -- descuento general vigente y cupones permitidos
begin
  -- Descuento general vigente: los cupones no se usan, salvo que en
  -- Configuración esté prendido "Permitir cupones durante el descuento general".
  if v_global > 0 then
    if not coalesce((select s.coupons_during_global_discount from public.store_settings s limit 1), false) then
      return jsonb_build_object('ok', false, 'error', 'descuento_general', 'percent', v_global);
    end if;
    v_stack := true;
  end if;

  select * into c from public.coupons where code = v_code;
  if not found then
    return jsonb_build_object('ok', false, 'error', 'no_existe');
  end if;

  if not c.is_active then
    return jsonb_build_object('ok', false, 'error', 'pausado');
  end if;
  if c.starts_on is not null and c.starts_on > v_today then
    return jsonb_build_object('ok', false, 'error', 'no_empezo', 'starts_on', c.starts_on);
  end if;
  if c.ends_on is not null and c.ends_on < v_today then
    return jsonb_build_object('ok', false, 'error', 'vencido', 'ends_on', c.ends_on);
  end if;

  select count(*) into v_uses
    from public.coupon_redemptions cr
   where cr.coupon_id = c.id and cr.released_at is null;
  if c.max_uses is not null and v_uses >= c.max_uses then
    return jsonb_build_object('ok', false, 'error', 'agotado');
  end if;

  if c.one_per_customer and v_email is not null and exists (
    select 1 from public.coupon_redemptions cr
     where cr.coupon_id = c.id and cr.released_at is null and cr.customer_email = v_email
  ) then
    return jsonb_build_object('ok', false, 'error', 'ya_usado', 'email', v_email);
  end if;

  -- Productos (mismos precios que create_order: store_variants + producto activo)
  with w as (
    select (i ->> 'variant_id')::uuid as variant_id,
           sum((i ->> 'qty')::integer)::integer as qty
      from jsonb_array_elements(coalesce(p -> 'items', '[]'::jsonb)) as i
     group by 1
  ), l as (
    -- Precio cargado (= contado) y precio con descuento, calculados por la base
    select w.qty,
           sv.price,
           sv.final_price
      from w
      join public.store_variants sv on sv.variant_id = w.variant_id
      join public.products pr on pr.id = sv.product_id and pr.status = 'active'
  )
  select coalesce(sum(round(l.final_price * l.qty, 2)), 0),
         coalesce(sum(round(l.price * l.qty, 2)), 0),
         coalesce(sum(round(l.price * l.qty, 2)) filter (where l.final_price >= l.price), 0),
         coalesce(sum(greatest(0,
           round(l.final_price * l.qty, 2)
           - round(round(l.price * (1 - coalesce(c.value, 0) / 100), 2) * l.qty, 2))), 0),
         coalesce(sum(greatest(0,
           round(l.final_price * l.qty, 2)
           - round(round(l.final_price * (1 - coalesce(c.value, 0) / 100), 2) * l.qty, 2))), 0)
    into v_subtotal, v_list, v_list_plain, v_pct_disc, v_pct_stack
    from l;

  if c.min_purchase is not null and v_subtotal < c.min_purchase then
    return jsonb_build_object('ok', false, 'error', 'minimo',
      'min_purchase', c.min_purchase, 'missing', c.min_purchase - v_subtotal);
  end if;

  select s.shipping_cost into v_shipping from public.store_settings s limit 1;
  v_shipping := case when v_delivery = 'shipping' then coalesce(v_shipping, 0) else 0 end;

  if c.kind = 'percent' then
    -- Con el descuento general (y cupones permitidos): sobre el precio con descuento.
    v_discount := case when v_stack then v_pct_stack else v_pct_disc end;
  elsif c.kind = 'fixed' then
    if v_stack then
      v_discount := c.value;   -- sobre el subtotal ya con descuento (se topea abajo)
    else
      v_discount := greatest(
        least(c.value, v_list_plain),                     -- A
        v_subtotal - (v_list - least(c.value, v_list)),   -- B
        0);
    end if;
  else  -- free_shipping
    if v_delivery is distinct from 'shipping' then
      return jsonb_build_object('ok', false, 'error', 'solo_envio');
    end if;
    v_discount := v_shipping;
  end if;

  -- El total nunca baja de $ 0 (los productos no se descuentan más que su subtotal)
  if c.kind <> 'free_shipping' then
    v_discount := least(v_discount, v_subtotal);
  end if;

  if v_discount <= 0 then
    return jsonb_build_object('ok', false, 'error', 'sin_efecto');
  end if;

  v_total := v_subtotal - v_discount + v_shipping;
  -- Los medios de pago no cobran $ 0: un cupón que cubre todo se coordina por WhatsApp
  if v_total <= 0 then
    return jsonb_build_object('ok', false, 'error', 'total_cero');
  end if;

  return jsonb_build_object(
    'ok', true,
    'coupon_id', c.id,
    'code', c.code,
    'kind', c.kind,
    'value', c.value,
    'discount', v_discount,
    'subtotal', v_subtotal,
    'shipping', v_shipping,
    'total', v_total);
end;
$$;

revoke all on function public.coupon_quote(jsonb) from public, anon, authenticated;
grant execute on function public.coupon_quote(jsonb) to service_role;
