-- =====================================================================
-- Envío gratis desde un monto (rama envio-gratis)
-- ---------------------------------------------------------------------
-- "Envío gratis en compras desde $ X": lo prenden los dueños en
-- Configuración → Envío.
--
-- 1. store_settings.free_shipping_enabled (apagado) y free_shipping_min
--    (el monto). Lectura pública y edición de los admins, como shipping_cost.
-- 2. shipping_cost_for(entrega, subtotal): UNA sola regla para el costo del
--    envío. Retiro → 0; envío con el interruptor prendido y el subtotal >=
--    al monto → 0; si no, el costo de Configuración.
--    El subtotal es el de los productos a precio de 1 pago (contado, con las
--    ofertas y el descuento general), ANTES del cupón (decisión de Leo,
--    05/12/2026): así lo que dice el carrito coincide con el checkout, y
--    pagar en cuotas no cambia si el envío es gratis.
--    La misma regla está en src/lib/shipping.ts (para mostrar).
-- 3. coupon_quote(): copia exacta de 20261211000001_pagos_y_descuento_general.sql;
--    lo único que cambia es el envío (usa shipping_cost_for). Un cupón de
--    envío gratis con el envío ya gratis queda "sin_efecto".
-- 4. create_order(): copia exacta de 20261212000002_pagos_naranja_x.sql; cambia
--    solo el envío (shipping_cost_for sobre el subtotal de contado, que se
--    calcula aparte porque en cuotas el subtotal del pedido es a precio de lista).
--
-- SIN CORTE con la versión publicada: el interruptor nace apagado y con él
-- apagado el envío se calcula exactamente igual que antes.
-- =====================================================================

-- ---------------------------------------------------------------------
-- 1. Configuración
-- ---------------------------------------------------------------------
alter table public.store_settings
  add column free_shipping_enabled boolean not null default false,
  add column free_shipping_min numeric(12, 2) not null default 100000
    check (free_shipping_min between 1 and 100000000);

grant select (free_shipping_enabled, free_shipping_min)
  on public.store_settings to anon, authenticated;
-- Los dueños lo editan (Configuración → Envío); la policy exige is_admin().
grant update (free_shipping_enabled, free_shipping_min)
  on public.store_settings to authenticated;

-- ---------------------------------------------------------------------
-- 2. La regla del costo del envío
-- ---------------------------------------------------------------------
create or replace function public.shipping_cost_for(p_delivery text, p_items_subtotal numeric)
returns numeric
language plpgsql
stable
security invoker
set search_path = ''
as $$
declare
  v_cost numeric(12, 2);
  v_on   boolean;
  v_min  numeric(12, 2);
begin
  if p_delivery is distinct from 'shipping' then
    return 0;
  end if;
  select s.shipping_cost, s.free_shipping_enabled, s.free_shipping_min
    into v_cost, v_on, v_min
    from public.store_settings s
   limit 1;
  if coalesce(v_on, false) and coalesce(p_items_subtotal, 0) >= v_min then
    return 0;
  end if;
  return coalesce(v_cost, 0);
end;
$$;

revoke all on function public.shipping_cost_for(text, numeric) from public, anon, authenticated;
grant execute on function public.shipping_cost_for(text, numeric) to service_role;

-- ---------------------------------------------------------------------
-- 3. coupon_quote(): el envío con la regla nueva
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

  -- Envío: la misma regla que create_order (v_subtotal es el de contado, antes del cupón).
  v_shipping := public.shipping_cost_for(v_delivery, v_subtotal);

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
    v_discount := v_shipping;  -- 0 si el envío ya es gratis → "sin_efecto"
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

-- ---------------------------------------------------------------------
-- 4. create_order(): el envío con la regla nueva
-- ---------------------------------------------------------------------
create or replace function public.create_order(p jsonb)
returns table (order_id uuid, order_number bigint, total numeric)
language plpgsql
security invoker
set search_path = ''
as $$
#variable_conflict use_column
declare
  v_delivery     public.delivery_method := (p ->> 'delivery_method')::public.delivery_method;
  v_shipping     numeric(12, 2);
  v_address      text;
  v_hours        text;
  v_subtotal     numeric(12, 2);
  v_cash_sub     numeric(12, 2);  -- productos a precio de 1 pago (para el envío gratis)
  v_order_id     uuid := coalesce(nullif(p ->> 'id', '')::uuid, gen_random_uuid());
  v_number       bigint;
  v_total        numeric(12, 2);
  v_bad          text;
  v_quote        jsonb;
  v_discount     numeric(12, 2) := 0;
  v_coupon_id    uuid;
  v_coupon_code  text;
  v_provider     text := coalesce(nullif(p ->> 'payment_provider', ''), 'mercadopago');
  v_dni          text := nullif(trim(coalesce(p ->> 'customer_dni', '')), '');
  v_bill_street  text := nullif(trim(coalesce(p ->> 'billing_street', '')), '');
  v_bill_number  text := nullif(trim(coalesce(p ->> 'billing_number', '')), '');
  v_bill_postal  text := upper(nullif(trim(coalesce(p ->> 'billing_postal_code', '')), ''));
  -- Forma de pago: 'single' (1 pago, precio contado) o 'installments' (cuotas, precio de lista)
  v_plan         text := coalesce(nullif(p ->> 'payment_plan', ''), 'single');
  v_installments integer;
  v_inst_on      boolean;
  v_inst_max     smallint;
  v_surcharge    numeric(5, 2);
begin
  if v_plan not in ('single', 'installments') then
    raise exception 'plan_invalido';
  end if;
  if v_plan = 'installments' then
    -- La configuración manda: cuotas prendidas y N permitido (3/6/9/12, hasta el máximo).
    select s.installments_enabled, s.installments_max, s.list_surcharge_percent
      into v_inst_on, v_inst_max, v_surcharge
      from public.store_settings s
     limit 1;
    if not coalesce(v_inst_on, false) then
      raise exception 'cuotas_no_disponibles';
    end if;
    if coalesce(p ->> 'installments', '') !~ '^[0-9]{1,2}$' then
      raise exception 'cuotas_invalidas';
    end if;
    v_installments := (p ->> 'installments')::integer;
    if v_installments not in (3, 6, 9, 12) or v_installments > v_inst_max then
      raise exception 'cuotas_invalidas';
    end if;
    -- Los cupones son solo para 1 pago.
    if nullif(trim(coalesce(p ->> 'coupon_code', '')), '') is not null then
      raise exception 'cupon_solo_1_pago';
    end if;
  end if;

  if v_provider not in ('mercadopago', 'getnet', 'nave') then
    raise exception 'proveedor_invalido';
  end if;
  if v_provider = 'getnet'
     and (v_dni is null or v_bill_street is null or v_bill_number is null or v_bill_postal is null) then
    raise exception 'datos_pago';
  end if;

  drop table if exists pg_temp._wanted;
  drop table if exists pg_temp._lines;

  create temporary table _wanted on commit drop as
  select (i ->> 'variant_id')::uuid as variant_id,
         sum((i ->> 'qty')::integer)::integer as qty
    from jsonb_array_elements(coalesce(p -> 'items', '[]'::jsonb)) as i
   group by 1;

  if not exists (select 1 from pg_temp._wanted) then
    raise exception 'carrito_vacio';
  end if;
  if (select count(*) from pg_temp._wanted) > 50
     or exists (select 1 from pg_temp._wanted where qty < 1 or qty > 99) then
    raise exception 'carrito_invalido';
  end if;

  create temporary table _lines on commit drop as
  select w.variant_id,
         w.qty,
         sv.product_id,
         pr.name as product_name,
         -- 1 pago: precio cargado con la oferta. Cuotas: precio de lista =
         -- precio cargado SIN oferta × (1 + recargo), a centavos (= listPrice() en src/lib/pricing.ts).
         case when v_plan = 'installments'
              then round(sv.price * (1 + v_surcharge / 100), 2)
              else sv.final_price end as unit_price,
         case when v_plan = 'single' and sv.final_price < sv.price then sv.price end as unit_price_before,
         sv.final_price as cash_price,
         sv.stock,
         sp.primary_image_path as image_path,
         (select string_agg(pov.value, ' / ' order by po.position, pov.position)
            from public.variant_option_values vov
            join public.product_option_values pov on pov.id = vov.option_value_id
            join public.product_options po on po.id = pov.option_id
           where vov.variant_id = w.variant_id) as variant_label
    from pg_temp._wanted w
    left join public.store_variants sv on sv.variant_id = w.variant_id
    left join public.products pr on pr.id = sv.product_id and pr.status = 'active'
    left join public.store_products sp on sp.id = sv.product_id;

  select string_agg(variant_id::text, ',') into v_bad
    from pg_temp._lines where product_name is null or unit_price is null;
  if v_bad is not null then
    raise exception 'no_disponible' using detail = v_bad;
  end if;

  select string_agg(variant_id::text, ',') into v_bad
    from pg_temp._lines where stock < qty;
  if v_bad is not null then
    raise exception 'sin_stock' using detail = v_bad;
  end if;

  select s.store_address, s.store_hours
    into v_address, v_hours
    from public.store_settings s
   limit 1;

  select sum(round(unit_price * qty, 2)), sum(round(cash_price * qty, 2))
    into v_subtotal, v_cash_sub
    from pg_temp._lines;

  -- Envío: costo de Configuración, o 0 si es retiro o llega al monto del envío
  -- gratis (sobre el subtotal de contado, antes del cupón: igual que coupon_quote).
  v_shipping := public.shipping_cost_for(v_delivery::text, v_cash_sub);

  -- Cupón (paso 7): misma cuenta que la vista previa del checkout
  if nullif(trim(coalesce(p ->> 'coupon_code', '')), '') is not null then
    v_quote := public.coupon_quote(p);
    if not coalesce((v_quote ->> 'ok')::boolean, false) then
      raise exception 'cupon' using detail = v_quote::text;
    end if;
    v_discount    := (v_quote ->> 'discount')::numeric;
    v_coupon_id   := (v_quote ->> 'coupon_id')::uuid;
    v_coupon_code := v_quote ->> 'code';
  end if;

  v_total := v_subtotal - v_discount + v_shipping;

  insert into public.orders (
    id, access_token_hash, delivery_method, created_by, customer_id,
    customer_name, customer_email, customer_phone,
    ship_address, ship_apartment, ship_city, ship_province, ship_postal_code, ship_notes,
    pickup_address, pickup_hours,
    subtotal, shipping_cost, discount_total, coupon_id, coupon_code, total,
    payment_provider, payment_method,
    customer_dni, billing_street, billing_number, billing_postal_code,
    payment_plan, installments
  ) values (
    v_order_id,
    p ->> 'access_token_hash',
    v_delivery,
    nullif(p ->> 'created_by', '')::uuid,
    -- Dueño del pedido (Mis pedidos): el servidor lo llena con el id de la
    -- SESIÓN, nunca con algo que mande el formulario. Sin sesión → vacío.
    nullif(p ->> 'customer_id', '')::uuid,
    trim(p ->> 'customer_name'),
    lower(trim(p ->> 'customer_email')),
    p ->> 'customer_phone',
    case when v_delivery = 'shipping' then trim(p ->> 'ship_address') end,
    case when v_delivery = 'shipping' then nullif(trim(p ->> 'ship_apartment'), '') end,
    case when v_delivery = 'shipping' then trim(p ->> 'ship_city') end,
    case when v_delivery = 'shipping' then p ->> 'ship_province' end,
    case when v_delivery = 'shipping' then upper(trim(p ->> 'ship_postal_code')) end,
    case when v_delivery = 'shipping' then nullif(trim(p ->> 'ship_notes'), '') end,
    case when v_delivery = 'pickup' then v_address end,
    case when v_delivery = 'pickup' then v_hours end,
    v_subtotal, v_shipping, v_discount, v_coupon_id, v_coupon_code, v_total,
    v_provider,
    v_provider::public.payment_method,
    v_dni, v_bill_street, v_bill_number, v_bill_postal,
    v_plan, v_installments
  )
  returning orders.order_number into v_number;

  insert into public.order_items (
    order_id, variant_id, product_id, product_name, variant_label, image_path,
    unit_price, unit_price_before, quantity, line_total
  )
  select v_order_id, l.variant_id, l.product_id, l.product_name, l.variant_label, l.image_path,
         l.unit_price, l.unit_price_before, l.qty, round(l.unit_price * l.qty, 2)
    from pg_temp._lines l
   order by l.product_name, l.variant_label;

  perform public.log_order_event(v_order_id, 'created', null, 'awaiting_payment',
    case when v_coupon_code is not null
         then 'Cupón ' || v_coupon_code || ': −' || public.format_ars(v_discount) end);

  return query select v_order_id, v_number, v_total;
end;
$$;

revoke all on function public.create_order(jsonb) from public, anon, authenticated;
grant execute on function public.create_order(jsonb) to service_role;
