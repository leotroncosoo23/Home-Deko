-- =====================================================================
-- Test: Naranja X como tercer medio de pago (pagos-naranja-x)
-- ---------------------------------------------------------------------
-- Necesita las migraciones 20261212000001 y 20261212000002 YA aplicadas
-- (el valor 'nave' del enum tiene que estar confirmado para poder usarlo).
--
-- Corre en PRODUCCIÓN dentro de una transacción que SIEMPRE se deshace
-- (rollback al final): no queda nada guardado. Efectos que NO vuelven atrás:
-- cada pedido creado consume 1 número de pedido (acá 3) y cada variante
-- nueva 1 código de barras (acá 1). No dispara nada externo.
--
--   Producto 46.400, stock 5 · retiro (sin envío) · sin descuento general
--
-- Si algo no coincide, falla con raise exception (y también se deshace).
-- =====================================================================
begin;

do $$
declare
  v_p      uuid;
  v_v      uuid;
  v_base   jsonb;
  v_order  record;
  v_mp     record;
  v_row    public.orders%rowtype;
  v_res    record;
begin
  update public.store_settings set global_discount_enabled = false;

  insert into public.products (name, slug, base_price, status)
  values ('prueba-nave', 'prueba-nave', 46400, 'active')
  returning id into v_p;
  insert into public.product_variants (product_id, stock, is_default) values (v_p, 5, true) returning id into v_v;

  v_base := jsonb_build_object(
    'delivery_method', 'pickup',
    'customer_name', 'prueba-nave',
    'customer_email', 'prueba-nave@example.com',
    'customer_phone', '2945000000',
    'items', jsonb_build_array(jsonb_build_object('variant_id', v_v, 'qty', 1)));

  -- 1. Interruptores: nacen apagados
  if (select nave_single_enabled or nave_installments_enabled from public.store_settings limit 1) then
    raise exception 'los interruptores de Naranja X tienen que nacer apagados';
  end if;

  -- 2. set_nave_enabled: sin sesión de desarrollador → 42501 (nadie más los cambia)
  begin
    perform public.set_nave_enabled('single', true);
    raise exception 'set_nave_enabled funcionó sin ser desarrollador';
  exception when insufficient_privilege then
    null; -- esperado
  end;

  -- 3. create_order con Naranja X: guarda proveedor y medio 'nave', sin pedir DNI
  select * into v_order from public.create_order(v_base || '{"payment_provider": "nave"}');
  select * into v_row from public.orders where id = v_order.order_id;
  if v_row.payment_provider <> 'nave' or v_row.payment_method::text <> 'nave' or v_row.total <> 46400 then
    raise exception 'create_order nave: % % %', v_row.payment_provider, v_row.payment_method, v_row.total;
  end if;

  -- 4. Proveedor desconocido → proveedor_invalido
  begin
    perform public.create_order(v_base || '{"payment_provider": "otro"}');
    raise exception 'create_order aceptó un proveedor desconocido';
  exception when others then
    if sqlerrm <> 'proveedor_invalido' then raise; end if;
  end;

  -- 5. Sin proveedor: Mercado Pago, como siempre
  select * into v_mp from public.create_order(v_base);
  if (select payment_provider from public.orders where id = v_mp.order_id) <> 'mercadopago' then
    raise exception 'sin proveedor ya no es Mercado Pago';
  end if;

  -- 6. Rechazo de Naranja X: no es final, no toca stock
  select * into v_res from public.apply_order_payment(v_order.order_id, 'op-1', 'rejected', 'REJECTED', 46400, 'ARS', 'nave', false);
  if v_res.result <> 'updated' or (select payment_status from public.orders where id = v_order.order_id) <> 'rejected' then
    raise exception 'rechazo: %', v_res.result;
  end if;

  -- 7. Monto distinto → para revisar, sin stock
  select * into v_res from public.apply_order_payment(v_order.order_id, 'op-2', 'approved', 'APPROVED', 100, 'ARS', 'nave', false);
  if v_res.result <> 'review' or (select stock from public.product_variants where id = v_v) <> 5 then
    raise exception 'monto distinto: %', v_res.result;
  end if;
  if (select review_reason from public.orders where id = v_order.order_id) not like '%Naranja X%' then
    raise exception 'el motivo de revisión no nombra a Naranja X';
  end if;
  update public.orders set needs_review = false, review_reason = null where id = v_order.order_id;

  -- 8. Sin monto (Nave no lo informó) → para revisar
  select * into v_res from public.apply_order_payment(v_order.order_id, 'op-2', 'approved', 'APPROVED', null, '', 'nave', false);
  if v_res.result <> 'review' then raise exception 'sin monto: %', v_res.result; end if;
  update public.orders set needs_review = false, review_reason = null where id = v_order.order_id;

  -- 9. Aprobado por el total → approved, descuenta 1 unidad UNA vez
  select * into v_res from public.apply_order_payment(v_order.order_id, 'op-3', 'approved', 'APPROVED', 46400, 'ARS', 'nave', false);
  if v_res.result <> 'approved' or not v_res.stock_changed or (select stock from public.product_variants where id = v_v) <> 4 then
    raise exception 'aprobado: % % stock %', v_res.result, v_res.stock_changed, (select stock from public.product_variants where id = v_v);
  end if;

  -- 10. El mismo aviso otra vez → already_processed, sin tocar stock
  select * into v_res from public.apply_order_payment(v_order.order_id, 'op-3', 'approved', 'APPROVED', 46400, 'ARS', 'nave', false);
  if v_res.result <> 'already_processed' or (select stock from public.product_variants where id = v_v) <> 4 then
    raise exception 'repetido: %', v_res.result;
  end if;

  -- 11. Devolución del mismo pago → cancelado + para revisar (el stock no vuelve solo)
  select * into v_res from public.apply_order_payment(v_order.order_id, 'op-3', 'refunded', 'REFUNDED', 46400, 'ARS', 'nave', false);
  if v_res.result <> 'review' or (select payment_status from public.orders where id = v_order.order_id) <> 'cancelled' then
    raise exception 'devolución: %', v_res.result;
  end if;

  -- 12. Un aprobado de Naranja X para un pedido de Mercado Pago → para revisar, no se aprueba
  select * into v_res from public.apply_order_payment(v_mp.order_id, 'op-9', 'approved', 'APPROVED', 46400, 'ARS', 'nave', false);
  if v_res.result <> 'review' or (select payment_status from public.orders where id = v_mp.order_id) = 'approved' then
    raise exception 'otro proveedor: %', v_res.result;
  end if;

  -- 13. Referencia que no coincide (p_mismatch) → para revisar
  select * into v_order from public.create_order(v_base || '{"payment_provider": "nave"}');
  select * into v_res from public.apply_order_payment(v_order.order_id, 'op-4', 'approved', 'APPROVED', 46400, 'ARS', 'nave', true);
  if v_res.result <> 'review' then raise exception 'mismatch: %', v_res.result; end if;

  raise notice 'OK: Naranja X (pedido, rechazo, monto distinto, sin monto, aprobado una vez, repetido, devolución, otro proveedor, referencia)';
end;
$$;

rollback;
