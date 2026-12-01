-- =====================================================================
-- Naranja X (Nave) como tercer medio de pago (rama pagos-naranja-x)
-- ---------------------------------------------------------------------
-- El cliente elige con qué pagar cuando un plan tiene más de un medio:
--   1 pago → Mercado Pago o Naranja X
--   cuotas → Getnet (o el respaldo de Mercado Pago) o Naranja X
-- Cuál se ofrece lo decide la app (src/lib/payments/routing.ts); la base
-- solo acepta el proveedor nuevo y guarda los dos interruptores.
--
-- 1. orders.payment_provider: acepta 'nave' (además de 'mercadopago' y
--    'getnet'). El valor 'nave' del enum payment_method se agregó en
--    20261212000001_medio_pago_nave.sql (tiene que estar confirmado antes).
-- 2. store_settings.nave_single_enabled y nave_installments_enabled
--    (apagados): "Naranja X para 1 pago" / "Naranja X para cuotas". Los
--    cambia SOLO el desarrollador, con set_nave_enabled() (sin grant de update).
-- 3. create_order(): copia exacta de 20261209000001_checkout_cuotas.sql;
--    lo único que cambia es la lista de proveedores válidos (+ 'nave').
-- 4. apply_order_payment(): copia exacta de 20261205000002_pagos_getnet.sql;
--    cambia la lista de proveedores válidos (+ 'nave') y el nombre que va en
--    los motivos de revisión ("Naranja X"). Misma firma: create or replace.
-- 5. admin_home_attention(): copia exacta de 20261205000002_pagos_getnet.sql;
--    "Revisar pago" ahora cuenta también los de Naranja X (getnet_pending
--    conserva el nombre para no cambiar la firma).
--
-- SIN CORTE con la versión publicada: los interruptores nacen apagados y
-- sin credenciales NAVE_* la tienda no ofrece Naranja X. Los pedidos y
-- pagos de Mercado Pago y Getnet siguen exactamente igual.
-- =====================================================================

-- ---------------------------------------------------------------------
-- 1. Pedidos: proveedor 'nave'
-- ---------------------------------------------------------------------
alter table public.orders drop constraint orders_payment_provider_ok;
alter table public.orders
  add constraint orders_payment_provider_ok
    check (payment_provider in ('mercadopago', 'getnet', 'nave'));

-- ---------------------------------------------------------------------
-- 2. Configuración: los dos interruptores (solo el desarrollador)
-- ---------------------------------------------------------------------
alter table public.store_settings
  add column nave_single_enabled boolean not null default false,
  add column nave_installments_enabled boolean not null default false;

-- Lectura pública (la tienda decide con esto qué medios ofrece; no son secretos).
grant select (nave_single_enabled, nave_installments_enabled)
  on public.store_settings to anon, authenticated;
-- SIN grant de update: solo por la función de abajo.

-- p_plan: 'single' (Naranja X para 1 pago) o 'installments' (para cuotas).
create or replace function public.set_nave_enabled(p_plan text, p_enabled boolean)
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
  if p_enabled is null or p_plan is null or p_plan not in ('single', 'installments') then
    raise exception 'Valor inválido' using errcode = '22023';
  end if;
  if p_plan = 'single' then
    update public.store_settings set nave_single_enabled = p_enabled where id is not null;
  else
    update public.store_settings set nave_installments_enabled = p_enabled where id is not null;
  end if;
end;
$$;

revoke all on function public.set_nave_enabled(text, boolean) from public, anon, authenticated;
grant execute on function public.set_nave_enabled(text, boolean) to authenticated;

-- ---------------------------------------------------------------------
-- 3. create_order(): + 'nave' en los proveedores válidos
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

  select s.shipping_cost, s.store_address, s.store_hours
    into v_shipping, v_address, v_hours
    from public.store_settings s
   limit 1;

  if v_delivery = 'pickup' then
    v_shipping := 0;
  end if;

  select sum(round(unit_price * qty, 2)) into v_subtotal from pg_temp._lines;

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

-- ---------------------------------------------------------------------
-- 4. apply_order_payment(): + 'nave' (misma firma)
--
--   p_provider  'mercadopago' | 'getnet' | 'nave'. Si no coincide con el del
--               pedido, un "aprobado" queda para revisar (no se aprueba).
--   p_mismatch  true = el aviso no coincide con la referencia del pedido.
--
-- Naranja X manda p_status ya normalizado por la app
-- ('approved' | 'pending' | 'rejected' | 'refunded' | 'charged_back').
-- Igual que con Getnet, "rejected" NO es final: si después llega "approved"
-- para el mismo pedido (el cliente probó otra tarjeta), se aprueba normal.
-- ---------------------------------------------------------------------
create or replace function public.apply_order_payment(
  p_order_id       uuid,
  p_payment_id     text,
  p_status         text,
  p_status_detail  text,
  p_amount         numeric,
  p_currency       text,
  p_provider       text default 'mercadopago',
  p_mismatch       boolean default false
)
returns table (result text, stock_changed boolean)
language plpgsql
security invoker
set search_path = ''
as $$
declare
  v_order   public.orders%rowtype;
  v_new     public.payment_status;
  v_issue   boolean := false;
  v_changed boolean := false;
  v_reason  text;
  v_coupon  text;
  v_is_mp   boolean := p_provider = 'mercadopago';
  v_name    text := case p_provider when 'getnet' then 'Getnet' when 'nave' then 'Naranja X' else 'Mercado Pago' end;
begin
  if p_provider is null or p_provider not in ('mercadopago', 'getnet', 'nave') then
    raise exception 'proveedor_invalido';
  end if;

  select * into v_order from public.orders where id = p_order_id for update;
  if not found then
    return query select 'not_found'::text, false;
    return;
  end if;

  v_new := case p_status
    when 'approved'     then 'approved'
    when 'pending'      then 'pending'
    when 'in_process'   then 'pending'
    when 'authorized'   then 'pending'
    when 'in_mediation' then 'pending'
    when 'rejected'     then 'rejected'
    when 'cancelled'    then 'cancelled'
    when 'refunded'     then 'cancelled'
    when 'charged_back' then 'cancelled'
  end::public.payment_status;

  if v_new is null then
    return query select 'ignored'::text, false;
    return;
  end if;

  -- ---- El pedido YA estaba aprobado ------------------------------------
  if v_order.payment_status = 'approved' then
    if p_payment_id is distinct from coalesce(v_order.payment_id, v_order.mp_payment_id) then
      return query select 'already_processed'::text, false;
      return;
    end if;

    -- El MISMO pago se devolvió o se desconoció después: se avisa a los
    -- dueños. El stock (y el uso del cupón) no se tocan solos: vuelven al
    -- cancelar el pedido.
    if v_new = 'cancelled' then
      v_reason := v_name || ' informó que este pago se devolvió o se anuló. Si corresponde, cancelá el pedido para que vuelva el stock.';
      update public.orders
         set payment_status = 'cancelled',
             provider_status = p_status,
             payment_status_detail = p_status_detail,
             payment_notified_at = now(),
             mp_status = case when v_is_mp then p_status else mp_status end,
             mp_status_detail = case when v_is_mp then p_status_detail else mp_status_detail end,
             needs_review = true,
             review_reason = v_reason
       where id = p_order_id;
      perform public.log_order_event(p_order_id, 'needs_review', null, null, v_reason);
      return query select 'review'::text, false;
      return;
    end if;

    -- Ej.: un "rechazado" de un intento anterior que llega tarde.
    return query select 'already_processed'::text, false;
    return;
  end if;

  -- ---- El aviso no corresponde a este pedido ----------------------------
  if p_mismatch or p_provider is distinct from v_order.payment_provider then
    if v_new <> 'approved' then
      -- Un rechazo que no coincide no cambia nada.
      return query select 'ignored'::text, false;
      return;
    end if;
    v_reason := case
      when p_mismatch then format(
        '%s avisó un pago aprobado cuya referencia no coincide con este pedido. No se aprobó ni se descontó stock: buscalo en el portal de %s.',
        v_name, v_name)
      else format(
        'Llegó un pago aprobado de %s, pero este pedido se inició con otro medio de pago. No se aprobó ni se descontó stock.',
        v_name)
    end;
    update public.orders
       set needs_review = true,
           review_reason = v_reason,
           payment_notified_at = now()
     where id = p_order_id;
    if not v_order.needs_review then
      perform public.log_order_event(p_order_id, 'needs_review', null, null, v_reason);
    end if;
    return query select 'review'::text, false;
    return;
  end if;

  -- ---- Aprobado ahora ----------------------------------------------------
  if v_new = 'approved' then
    if coalesce(p_currency, '') <> 'ARS' or p_amount is null or p_amount <> v_order.total then
      v_reason := format(
        'El monto aprobado por %s (%s %s) no coincide con el total del pedido (ARS %s). No se descontó stock.',
        v_name, coalesce(p_currency, '?'), coalesce(p_amount::text, '?'), v_order.total);
      update public.orders
         set payment_id = p_payment_id,
             provider_status = p_status,
             payment_status_detail = p_status_detail,
             payment_notified_at = now(),
             mp_payment_id = case when v_is_mp then p_payment_id else mp_payment_id end,
             mp_status = case when v_is_mp then p_status else mp_status end,
             mp_status_detail = case when v_is_mp then p_status_detail else mp_status_detail end,
             needs_review = true,
             review_reason = v_reason
       where id = p_order_id;
      if not v_order.needs_review then
        perform public.log_order_event(p_order_id, 'needs_review', null, null, v_reason);
      end if;
      return query select 'review'::text, false;
      return;
    end if;

    if v_order.stock_applied_at is null then
      v_changed := public.apply_order_stock(p_order_id);
      v_issue := not v_changed;
    end if;

    -- Cupón: el uso se cuenta recién ahora (pago aprobado)
    v_coupon := public.redeem_order_coupon(p_order_id);

    update public.orders
       set payment_status = 'approved',
           fulfillment_status = 'paid',
           paid_at = coalesce(paid_at, now()),
           payment_id = p_payment_id,
           provider_status = p_status,
           payment_status_detail = p_status_detail,
           payment_notified_at = now(),
           mp_payment_id = case when v_is_mp then p_payment_id else mp_payment_id end,
           mp_status = case when v_is_mp then p_status else mp_status end,
           mp_status_detail = case when v_is_mp then p_status_detail else mp_status_detail end,
           stock_applied_at = case when v_changed then now() else stock_applied_at end,
           stock_issue = v_issue
     where id = p_order_id;

    perform public.log_order_event(
      p_order_id, 'payment_approved', v_order.fulfillment_status, 'paid',
      nullif(concat_ws(' — ',
        case when v_issue then 'Pagado sin stock: cuando llegó el pago ya no alcanzaba el stock. No se descontó nada.' end,
        v_coupon), ''));

    return query select 'approved'::text, v_changed;
    return;
  end if;

  -- ---- Pendiente, rechazado o cancelado (todavía sin aprobar) -----------
  -- No toca stock, cupón ni el estado de entrega (sigue "esperando el pago"):
  -- si después llega un "aprobado", se aprueba normal.
  update public.orders
     set payment_status = v_new,
         payment_id = p_payment_id,
         provider_status = p_status,
         payment_status_detail = p_status_detail,
         payment_notified_at = now(),
         mp_payment_id = case when v_is_mp then p_payment_id else mp_payment_id end,
         mp_status = case when v_is_mp then p_status else mp_status end,
         mp_status_detail = case when v_is_mp then p_status_detail else mp_status_detail end
   where id = p_order_id;

  return query select 'updated'::text, false;
end;
$$;

revoke all on function public.apply_order_payment(uuid, text, text, text, numeric, text, text, boolean)
  from public, anon, authenticated;
grant execute on function public.apply_order_payment(uuid, text, text, text, numeric, text, text, boolean)
  to service_role;

-- ---------------------------------------------------------------------
-- 5. admin_home_attention(): "Revisar pago" también para Naranja X
--    (misma tabla de salida → create or replace).
-- ---------------------------------------------------------------------
create or replace function public.admin_home_attention()
returns table (
  to_prepare            bigint,
  stock_issue           bigint,
  needs_review          bigint,
  low_stock             bigint,
  out_of_stock          bigint,
  pending_withdrawals   bigint,
  getnet_pending        bigint,
  missing_email         boolean,
  missing_whatsapp      boolean,
  missing_business_name boolean,
  missing_cuit          boolean
)
language plpgsql
stable
security definer
set search_path = ''
as $$
begin
  if not (select public.is_admin()) then
    raise exception 'No tenés permiso para ver el inicio del panel' using errcode = '42501';
  end if;

  return query
  select
    o.n_prepare, o.n_stock_issue, o.n_review,
    s.n_low, s.n_out,
    w.n_new,
    g.n_getnet,
    coalesce(cfg.contact_email = '', true),
    coalesce(cfg.whatsapp = '', true),
    coalesce(trim(cfg.business_name) = '', true),
    coalesce(cfg.cuit = '', true)
  from (
    select
      count(*) filter (where ord.payment_status = 'approved' and ord.fulfillment_status = 'paid') as n_prepare,
      count(*) filter (where ord.stock_issue and ord.fulfillment_status <> 'cancelled')          as n_stock_issue,
      count(*) filter (where ord.needs_review)                                                   as n_review
    from public.orders ord
  ) o
  cross join (
    select
      count(*) filter (where pv.stock > 0 and pv.stock <= pv.min_stock) as n_low,
      count(*) filter (where pv.stock = 0)                              as n_out
    from public.product_variants pv
    join public.products p on p.id = pv.product_id
    where pv.is_active and p.status <> 'archived'
  ) s
  cross join (
    select count(*) as n_new from public.withdrawal_requests wr where wr.status = 'new'
  ) w
  cross join (
    -- Getnet o Naranja X: pago iniciado hace más de 2 h y menos de 72 h sin ningún aviso.
    select count(*) as n_getnet
      from public.orders og
     where og.payment_provider in ('getnet', 'nave')
       and og.payment_intent_id is not null
       and og.payment_notified_at is null
       and og.payment_status = 'pending'
       and og.fulfillment_status = 'awaiting_payment'
       and og.created_at < now() - interval '2 hours'
       and og.created_at > now() - interval '72 hours'
  ) g
  left join public.store_settings cfg on true;
end;
$$;

revoke all on function public.admin_home_attention() from public, anon;
grant execute on function public.admin_home_attention() to authenticated;
