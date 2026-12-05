-- =====================================================================
-- Test: envío gratis desde un monto (rama envio-gratis)
-- ---------------------------------------------------------------------
-- Corre en PRODUCCIÓN dentro de una transacción que SIEMPRE se deshace
-- (rollback al final): no queda nada guardado. Efectos que NO vuelven
-- atrás: cada pedido creado consume 1 número de pedido (acá 7) y cada
-- variante nueva 1 código de barras (acá 2). Los pedidos rechazados fallan
-- antes de insertar y no consumen número.
-- No dispara nada externo (sin pg_net ni webhooks; los mails los manda la app).
--
-- Datos (los mismos que checkout_cuotas.sql):
--   A: 38.000 sin oferta · B: 10.000 con oferta 20 % (8.000 en 1 pago)
--   24 % de recargo (lista: A 47.120, B 12.400), cuotas hasta 6
--   Envío $ 30.000, gratis desde $ 54.000 (contado, antes del cupón)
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
  v_ship   jsonb;
  v_ab2    jsonb;  -- A + 2 B = 54.000 en 1 pago
  v_order  record;
  v_row    public.orders%rowtype;
  v_quote  jsonb;
  v_err    text;
begin
  update public.store_settings
     set shipping_cost = 30000,
         free_shipping_enabled = true,
         free_shipping_min = 54000,
         list_surcharge_percent = 24,
         installments_enabled = true,
         installments_max = 6,
         global_discount_enabled = false;

  insert into public.products (name, slug, base_price, status)
  values ('prueba-envio A', 'prueba-envio-a', 38000, 'active')
  returning id into v_a;
  insert into public.products (name, slug, base_price, status, discount_type, discount_value)
  values ('prueba-envio B', 'prueba-envio-b', 10000, 'active', 'percent', 20)
  returning id into v_b;
  insert into public.product_variants (product_id, stock, is_default) values (v_a, 10, true) returning id into v_va;
  insert into public.product_variants (product_id, stock, is_default) values (v_b, 10, true) returning id into v_vb;
  insert into public.coupons (code, kind, value) values ('PRUEBA-ENVIO10', 'percent', 10);
  insert into public.coupons (code, kind, value) values ('PRUEBA-ENVIOGRATIS', 'free_shipping', null);

  v_ship := jsonb_build_object(
    'delivery_method', 'shipping',
    'customer_name', 'prueba-envio',
    'customer_email', 'prueba-envio@example.com',
    'customer_phone', '2945000000',
    'ship_address', 'Mitre 123', 'ship_city', 'Trevelin',
    'ship_province', 'Chubut', 'ship_postal_code', '9203');
  v_ab2 := v_ship || jsonb_build_object('items', jsonb_build_array(
    jsonb_build_object('variant_id', v_va, 'qty', 1),
    jsonb_build_object('variant_id', v_vb, 'qty', 2)));

  -- 1. Solo A (38.000 < 54.000) → se cobra el envío
  select * into v_order from public.create_order(v_ship || jsonb_build_object('items',
    jsonb_build_array(jsonb_build_object('variant_id', v_va, 'qty', 1))));
  select * into v_row from public.orders where id = v_order.order_id;
  if v_row.shipping_cost <> 30000 or v_row.total <> 68000 then
    raise exception '1. debajo del monto: envío % total %', v_row.shipping_cost, v_row.total;
  end if;

  -- 2. A + 2 B = 54.000 justo (>=) → envío gratis
  select * into v_order from public.create_order(v_ab2);
  select * into v_row from public.orders where id = v_order.order_id;
  if v_row.shipping_cost <> 0 or v_row.total <> 54000 then
    raise exception '2. monto justo: envío % total %', v_row.shipping_cost, v_row.total;
  end if;

  -- 3. Cuotas: A + 1 B = 46.000 de contado (< 54.000) aunque la lista sea
  --    59.520 → se cobra el envío (cuenta el contado, no la lista)
  select * into v_order from public.create_order(v_ship || jsonb_build_object(
    'payment_plan', 'installments', 'installments', 6,
    'items', jsonb_build_array(
      jsonb_build_object('variant_id', v_va, 'qty', 1),
      jsonb_build_object('variant_id', v_vb, 'qty', 1))));
  select * into v_row from public.orders where id = v_order.order_id;
  if v_row.shipping_cost <> 30000 or v_row.total <> 59520 + 30000 then
    raise exception '3. cuotas: envío % total %', v_row.shipping_cost, v_row.total;
  end if;

  -- 4. Cuotas con A + 2 B (54.000 de contado) → envío gratis también en cuotas
  select * into v_order from public.create_order(v_ab2 || '{"payment_plan": "installments", "installments": 6}');
  select * into v_row from public.orders where id = v_order.order_id;
  if v_row.shipping_cost <> 0 or v_row.total <> 47120 + 24800 then
    raise exception '4. cuotas gratis: envío % total %', v_row.shipping_cost, v_row.total;
  end if;

  -- 5. Cupón 10 %: descuenta 3.800 (solo A; en B gana la oferta) → 50.200,
  --    debajo del monto, pero el envío sigue gratis (se cuenta antes del cupón)
  v_quote := public.coupon_quote(v_ab2 || '{"coupon_code": "PRUEBA-ENVIO10"}');
  if not (v_quote ->> 'ok')::boolean or (v_quote ->> 'shipping')::numeric <> 0
     or (v_quote ->> 'total')::numeric <> 50200 then
    raise exception '5. vista previa con cupón: %', v_quote;
  end if;
  select * into v_order from public.create_order(v_ab2 || '{"coupon_code": "PRUEBA-ENVIO10"}');
  select * into v_row from public.orders where id = v_order.order_id;
  if v_row.shipping_cost <> 0 or v_row.discount_total <> 3800 or v_row.total <> 50200 then
    raise exception '5. cupón: envío % descuento % total %', v_row.shipping_cost, v_row.discount_total, v_row.total;
  end if;

  -- 6. Cupón de envío gratis con el envío ya gratis → sin_efecto (y el pedido no se crea)
  v_quote := public.coupon_quote(v_ab2 || '{"coupon_code": "PRUEBA-ENVIOGRATIS"}');
  if v_quote ->> 'error' is distinct from 'sin_efecto' then
    raise exception '6. cupón de envío gratis sobrante: %', v_quote;
  end if;
  begin
    perform public.create_order(v_ab2 || '{"coupon_code": "PRUEBA-ENVIOGRATIS"}');
    raise exception '6. dejó pasar un cupón sin efecto';
  exception when raise_exception then
    get stacked diagnostics v_err = message_text;
    if v_err <> 'cupon' then raise exception '6. cupón sin efecto: %', v_err; end if;
  end;

  -- 7. El mismo cupón de envío gratis debajo del monto sí vale (descuenta el envío)
  v_quote := public.coupon_quote(v_ship || jsonb_build_object('coupon_code', 'PRUEBA-ENVIOGRATIS',
    'items', jsonb_build_array(jsonb_build_object('variant_id', v_va, 'qty', 1))));
  if not (v_quote ->> 'ok')::boolean or (v_quote ->> 'discount')::numeric <> 30000
     or (v_quote ->> 'total')::numeric <> 38000 then
    raise exception '7. cupón de envío gratis: %', v_quote;
  end if;

  -- 8. Retiro: siempre gratis
  select * into v_order from public.create_order(v_ab2 || '{"delivery_method": "pickup"}');
  select * into v_row from public.orders where id = v_order.order_id;
  if v_row.shipping_cost <> 0 or v_row.total <> 54000 then
    raise exception '8. retiro: envío % total %', v_row.shipping_cost, v_row.total;
  end if;

  -- 9. Interruptor apagado → el envío se cobra como siempre
  update public.store_settings set free_shipping_enabled = false;
  select * into v_order from public.create_order(v_ab2);
  select * into v_row from public.orders where id = v_order.order_id;
  if v_row.shipping_cost <> 30000 or v_row.total <> 84000 then
    raise exception '9. apagado: envío % total %', v_row.shipping_cost, v_row.total;
  end if;

  raise notice 'OK: envío gratis desde el monto (contado, antes del cupón), en 1 pago y en cuotas; apagado cobra igual que antes';
end;
$$;

rollback;
