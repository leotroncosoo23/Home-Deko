-- =====================================================================
-- Test: descuento general (pagos-y-descuento-general)
-- ---------------------------------------------------------------------
-- Corre en PRODUCCIÓN dentro de una transacción que SIEMPRE se deshace
-- (rollback al final): no queda nada guardado, tampoco el cambio de
-- store_settings (que solo vive dentro de esta transacción). Efectos que NO
-- vuelven atrás: cada pedido creado consume 1 número de pedido (acá 2) y
-- cada variante nueva 1 código de barras (acá 2). No dispara nada externo.
--
-- MISMOS números que src/lib/payments/amounts.test.ts:
--   A: 38.000 sin oferta, 1 unidad
--   B: 10.000 con oferta del 10 %, 2 unidades
--   Descuento general 20 % "BLACK FRIDAY" · recargo 24 % · cuotas hasta 6 · retiro
--   1 pago: 30.400 + 8.000 × 2 = 46.400 · 6 cuotas: lista sin cambios 71.920
--
-- Si algo no coincide, falla con raise exception (y también se deshace).
-- =====================================================================
begin;

do $$
declare
  v_a      uuid;
  v_b      uuid;
  v_va     uuid;
  v_vb     uuid;
  v_base   jsonb;
  v_order  record;
  v_row    public.orders%rowtype;
  v_q      jsonb;
  v_sv     record;
  v_sp     record;
  v_today  date := (now() at time zone 'America/Argentina/Buenos_Aires')::date;
begin
  update public.store_settings
     set list_surcharge_percent = 24, installments_enabled = true, installments_max = 6,
         global_discount_enabled = true, global_discount_percent = 20, global_discount_label = 'BLACK FRIDAY',
         global_discount_starts_on = v_today, global_discount_ends_on = v_today,
         coupons_during_global_discount = false;

  insert into public.products (name, slug, base_price, status)
  values ('prueba-dg A', 'prueba-dg-a', 38000, 'active')
  returning id into v_a;
  insert into public.products (name, slug, base_price, status, discount_type, discount_value)
  values ('prueba-dg B', 'prueba-dg-b', 10000, 'active', 'percent', 10)
  returning id into v_b;
  insert into public.product_variants (product_id, stock, is_default) values (v_a, 10, true) returning id into v_va;
  insert into public.product_variants (product_id, stock, is_default) values (v_b, 10, true) returning id into v_vb;
  insert into public.coupons (code, kind, value) values ('PRUEBA-DG', 'percent', 10);
  insert into public.coupons (code, kind, value) values ('PRUEBA-DG-FIJO', 'fixed', 1000);

  -- 1. Vigente hoy: 20 %
  if public.global_discount_percent() <> 20 then
    raise exception 'global_discount_percent: %', public.global_discount_percent();
  end if;

  -- 2. Vistas: gana el mayor descuento; price (base de la lista) no cambia
  select * into v_sv from public.store_variants where variant_id = v_va;
  if v_sv.price <> 38000 or v_sv.final_price <> 30400 or v_sv.discount_source <> 'global'
     or v_sv.discount_label <> 'BLACK FRIDAY' then
    raise exception 'variante A: % % % %', v_sv.price, v_sv.final_price, v_sv.discount_source, v_sv.discount_label;
  end if;
  select * into v_sv from public.store_variants where variant_id = v_vb;
  if v_sv.price <> 10000 or v_sv.final_price <> 8000 or v_sv.discount_source <> 'global' then
    raise exception 'variante B (general 20 %% > oferta 10 %%): % % %', v_sv.price, v_sv.final_price, v_sv.discount_source;
  end if;
  select * into v_sp from public.store_products where id = v_a;
  if v_sp.final_min_price <> 30400 or not v_sp.discount_active or v_sp.discount_percent_max <> 20
     or v_sp.discount_source <> 'global' or v_sp.discount_label <> 'BLACK FRIDAY' then
    raise exception 'producto A: % % % % %', v_sp.final_min_price, v_sp.discount_active, v_sp.discount_percent_max,
      v_sp.discount_source, v_sp.discount_label;
  end if;

  -- 3. Oferta mayor que el general (30 % > 20 %): queda la oferta, sin etiqueta
  update public.products set discount_value = 30 where id = v_b;
  select * into v_sv from public.store_variants where variant_id = v_vb;
  if v_sv.final_price <> 7000 or v_sv.discount_source <> 'product' or v_sv.discount_label is not null then
    raise exception 'oferta 30 %% > general: % % %', v_sv.final_price, v_sv.discount_source, v_sv.discount_label;
  end if;
  update public.products set discount_value = 10 where id = v_b;

  v_base := jsonb_build_object(
    'delivery_method', 'pickup',
    'customer_name', 'prueba-dg',
    'customer_email', 'prueba-dg@example.com',
    'customer_phone', '2945000000',
    'items', jsonb_build_array(
      jsonb_build_object('variant_id', v_va, 'qty', 1),
      jsonb_build_object('variant_id', v_vb, 'qty', 2)));

  -- 4. create_order en 1 pago: cobra el precio con descuento → 46.400
  select * into v_order from public.create_order(v_base);
  select * into v_row from public.orders where id = v_order.order_id;
  if v_row.total <> 46400 or v_row.subtotal <> 46400 then
    raise exception '1 pago: subtotal % total %', v_row.subtotal, v_row.total;
  end if;
  if (select unit_price_before from public.order_items where order_id = v_order.order_id and variant_id = v_va) <> 38000 then
    raise exception '1 pago: falta el precio sin descuento en la línea A';
  end if;

  -- 5. Cuotas: la lista NO cambia con el descuento general → 71.920
  select * into v_order from public.create_order(v_base || '{"payment_plan": "installments", "installments": 6}');
  select * into v_row from public.orders where id = v_order.order_id;
  if v_row.total <> 71920 then
    raise exception '6 cuotas: total % (esperado 71920)', v_row.total;
  end if;

  -- 6. Cupones apagados durante el descuento general → descuento_general
  v_q := public.coupon_quote(v_base || '{"coupon_code": "PRUEBA-DG"}');
  if v_q ->> 'error' is distinct from 'descuento_general' then
    raise exception 'cupón sin permiso: %', v_q;
  end if;

  -- 7. Cupones permitidos: el cupón se aplica sobre el precio con descuento
  update public.store_settings set coupons_during_global_discount = true;
  v_q := public.coupon_quote(v_base || '{"coupon_code": "PRUEBA-DG"}');
  -- 10 % de 30.400 = 3.040 + 10 % de 16.000 = 1.600 → 4.640
  if not (v_q ->> 'ok')::boolean or (v_q ->> 'discount')::numeric <> 4640 or (v_q ->> 'total')::numeric <> 41760 then
    raise exception 'cupón %% permitido: %', v_q;
  end if;
  v_q := public.coupon_quote(v_base || '{"coupon_code": "PRUEBA-DG-FIJO"}');
  if not (v_q ->> 'ok')::boolean or (v_q ->> 'discount')::numeric <> 1000 then
    raise exception 'cupón fijo permitido: %', v_q;
  end if;

  -- 8. Por fechas: empieza mañana → hoy no vale, todo como siempre (oferta del 10 %)
  update public.store_settings set global_discount_starts_on = v_today + 1, global_discount_ends_on = v_today + 3;
  if public.global_discount_percent() <> 0 then raise exception 'empieza mañana: sigue vigente'; end if;
  select * into v_sv from public.store_variants where variant_id = v_vb;
  if v_sv.final_price <> 9000 or v_sv.discount_source <> 'product' then
    raise exception 'empieza mañana: B % %', v_sv.final_price, v_sv.discount_source;
  end if;
  select * into v_sv from public.store_variants where variant_id = v_va;
  if v_sv.final_price <> 38000 or v_sv.discount_source is not null then
    raise exception 'empieza mañana: A % %', v_sv.final_price, v_sv.discount_source;
  end if;

  -- 9. Terminó ayer → no vale; y con cupones apagados, los cupones vuelven a andar
  update public.store_settings
     set global_discount_starts_on = v_today - 3, global_discount_ends_on = v_today - 1,
         coupons_during_global_discount = false;
  if public.global_discount_percent() <> 0 then raise exception 'terminó ayer: sigue vigente'; end if;
  v_q := public.coupon_quote(v_base || '{"coupon_code": "PRUEBA-DG"}');
  if not coalesce((v_q ->> 'ok')::boolean, false) then
    raise exception 'sin descuento general, el cupón tiene que andar: %', v_q;
  end if;

  -- 10. Apagado (aunque las fechas incluyan hoy) → no vale
  update public.store_settings set global_discount_enabled = false, global_discount_starts_on = null,
                                   global_discount_ends_on = null;
  if public.global_discount_percent() <> 0 then raise exception 'apagado: sigue vigente'; end if;

  raise notice 'OK: general 20 %% (46.400 en 1 pago, lista 71.920 sin cambios), mayor entre oferta y general, cupones con y sin permiso, fechas';
end;
$$;

rollback;
