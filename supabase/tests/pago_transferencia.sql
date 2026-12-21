-- =====================================================================
-- Test: pago por transferencia (rama pago-transferencia)
-- ---------------------------------------------------------------------
-- begin…rollback: no queda nada guardado. En producción consumiría números de
-- pedido y códigos de barras (no vuelven atrás): conviene correrlo en la base
-- LOCAL (npx supabase start) con psql.
--
-- Datos: A 38.000 · B 10.000 con oferta 20 % (8.000) · envío 5.000 · 10 % por transferencia
-- =====================================================================
begin;
do $$
declare
  v_a uuid; v_b uuid; v_va uuid; v_vb uuid; v_dev uuid := gen_random_uuid();
  v_base jsonb; v_id uuid; v_id2 uuid; v_o record; r public.orders%rowtype; t public.order_transfers%rowtype;
  v_n integer; v_err text; v_ok boolean; v_c record;

begin
  insert into auth.users (id, email, email_confirmed_at) values (v_dev, 'prueba-dev@example.com', now());
  insert into public.admin_emails (email, is_developer) values ('prueba-dev@example.com', true);
  insert into public.profiles (id, email, role) values (v_dev, 'prueba-dev@example.com', 'admin')
    on conflict (id) do update set role = 'admin', email = excluded.email;

  update public.store_settings set shipping_cost = 5000, free_shipping_enabled = false,
    global_discount_enabled = false, transfer_enabled = false;
  delete from public.transfer_account;
  insert into public.products (name, slug, base_price, status) values ('prueba-tr A', 'prueba-tr-a', 38000, 'active') returning id into v_a;
  insert into public.products (name, slug, base_price, status, discount_type, discount_value)
    values ('prueba-tr B', 'prueba-tr-b', 10000, 'active', 'percent', 20) returning id into v_b;
  insert into public.product_variants (product_id, stock, is_default) values (v_a, 2, true) returning id into v_va;
  insert into public.product_variants (product_id, stock, is_default) values (v_b, 10, true) returning id into v_vb;
  insert into public.coupons (code, kind, value) values ('PRUEBA-TR', 'percent', 10);
  insert into public.coupons (code, kind, value) values ('PRUEBA-ENVIO', 'free_shipping', null);

  v_base := jsonb_build_object('payment_provider', 'transferencia', 'delivery_method', 'shipping',
    'customer_name', 'prueba', 'customer_email', 'a@example.com', 'customer_phone', '2945000000', 'visitor_key', 'v1',
    'ship_address', 'Mitre 123', 'ship_city', 'Trevelin', 'ship_province', 'Chubut', 'ship_postal_code', '9203',
    'items', jsonb_build_array(jsonb_build_object('variant_id', v_va, 'qty', 1), jsonb_build_object('variant_id', v_vb, 'qty', 1)));

  -- 1. Apagada → no se puede
  begin perform public.create_order(v_base); raise exception 'x'; exception when others then v_err := sqlerrm; end;
  if v_err <> 'transferencia_no_disponible' then raise exception '1. apagada: %', v_err; end if;

  -- 2. Guardar la cuenta: sin sesión de desarrollador, no
  begin perform public.save_transfer_settings('{}'); raise exception 'x'; exception when others then v_err := sqlstate; end;
  if v_err <> '42501' then raise exception '2. sin permiso: %', v_err; end if;
  perform set_config('request.jwt.claims', jsonb_build_object('sub', v_dev, 'role', 'authenticated', 'user_role', 'admin', 'email', 'prueba-dev@example.com')::text, true);
  perform public.save_transfer_settings('{"enabled":true,"discount_percent":10,"reserve_minutes":60,"holder":"Titular","alias":"home.deko.mp"}');

  -- 3. 46.000 − 10 % = 41.400 + 5.000 de envío; stock reservado; vence en 1 h
  perform set_config('request.jwt.claims', '{"role":"service_role"}', true);
  select * into v_o from public.create_order(v_base); v_id := v_o.order_id;
  select * into r from public.orders where id = v_id; select * into t from public.order_transfers where order_id = v_id;
  if r.subtotal <> 46000 or r.discount_total <> 4600 or r.total <> 46400 or r.payment_method <> 'transferencia' then
    raise exception '3. montos: % % %', r.subtotal, r.discount_total, r.total; end if;
  if (select stock from public.product_variants where id = v_va) <> 1 or r.stock_applied_at is null then raise exception '3. no reservó'; end if;
  if r.payment_expires_at <> now() + interval '60 minutes' or t.status <> 'waiting' or t.alias <> 'home.deko.mp' then raise exception '3. datos'; end if;

  -- 4. Se suma al descuento general: 20 % → 30.400 + 8.000 = 38.400; −10 % = 34.560
  update public.store_settings set global_discount_enabled = true, global_discount_percent = 20,
    global_discount_starts_on = null, global_discount_ends_on = null;
  select * into v_o from public.create_order(v_base || '{"customer_email":"b@example.com","visitor_key":"v2"}'); v_id2 := v_o.order_id;
  if v_o.total <> 34560 + 5000 then raise exception '4. con descuento general: %', v_o.total; end if;
  update public.store_settings set global_discount_enabled = false;

  -- 5. Con todo reservado no se vende
  begin perform public.create_order(v_base || '{"payment_provider":"mercadopago","visitor_key":"v9"}'); raise exception 'x'; exception when others then v_err := sqlerrm; end;
  if v_err <> 'sin_stock' then raise exception '5. sin stock: %', v_err; end if;

  -- 6. Vence → vuelve el stock una sola vez, y el pedido queda vencido
  update public.orders set payment_expires_at = now() - interval '1 second' where id = v_id;
  if public.release_expired_transfers() <> 1 or public.release_expired_transfers() <> 0 then raise exception '6. liberó distinto de 1'; end if;
  if (select stock from public.product_variants where id = v_va) <> 1 or (select stock from public.product_variants where id = v_vb) <> 9 then raise exception '6. stock'; end if;
  if (select stock_after from public.stock_movements where order_id = v_id and variant_id = v_va and quantity = 1) <> 1 then raise exception '6. movimiento'; end if;

  -- 7. Comprobante tarde: reserva otra vez; ya no vence; no se puede mandar dos veces
  v_ok := public.submit_transfer_receipt(v_id, v_id || '/x.jpg', 'hash', 'Juana Pérez', now(), '123');
  if not v_ok or (select stock from public.product_variants where id = v_va) <> 0 then raise exception '7. no volvió a reservar'; end if;
  if public.release_expired_transfers() <> 0 then raise exception '7. venció con comprobante'; end if;
  begin perform public.submit_transfer_receipt(v_id, 'x', 'h', 'Juana', now()); raise exception 'x'; exception when others then v_err := sqlerrm; end;
  if v_err <> 'ya_enviado' then raise exception '7. dos veces: %', v_err; end if;

  -- 8. Un cliente no confirma; un admin sí. El stock no se descuenta dos veces.
  perform set_config('request.jwt.claims', jsonb_build_object('sub', gen_random_uuid(), 'role', 'authenticated')::text, true);
  begin perform public.confirm_transfer(v_id); raise exception 'x'; exception when others then v_err := sqlstate; end;
  if v_err <> '42501' then raise exception '8. sin permiso: %', v_err; end if;
  perform set_config('request.jwt.claims', jsonb_build_object('sub', v_dev, 'role', 'authenticated', 'user_role', 'admin', 'email', 'prueba-dev@example.com')::text, true);
  select * into v_c from public.confirm_transfer(v_id);
  select * into r from public.orders where id = v_id;
  if v_c.stock_issue or v_c.stock_changed or r.payment_status <> 'approved' or r.fulfillment_status <> 'paid' or r.paid_at is null then raise exception '8. confirmar'; end if;
  if (select stock from public.product_variants where id = v_va) <> 0 then raise exception '8. descontó dos veces'; end if;
  begin perform public.confirm_transfer(v_id); raise exception 'x'; exception when others then v_err := sqlstate; end;
  if v_err <> 'HD409' then raise exception '8. confirmar dos veces: %', v_err; end if;

  -- 9. Rechazar el comprobante → otra vuelta de reloj; cancelar → vuelve el stock una vez
  perform set_config('request.jwt.claims', '{"role":"service_role"}', true);
  perform public.submit_transfer_receipt(v_id2, v_id2 || '/x.jpg', 'hash', 'Otro', now());
  perform set_config('request.jwt.claims', jsonb_build_object('sub', v_dev, 'role', 'authenticated', 'user_role', 'admin', 'email', 'prueba-dev@example.com')::text, true);
  perform public.reject_transfer(v_id2, 'No aparece', false);
  select * into r from public.orders where id = v_id2;
  if r.payment_expires_at is null or r.stock_applied_at is null then raise exception '9. rechazar'; end if;
  if public.reject_transfer(v_id2, 'No pagó', true) <> 2 then raise exception '9. cancelar'; end if;
  if (select stock from public.product_variants where id = v_va) <> 1 then raise exception '9. stock'; end if;
  begin perform public.confirm_transfer(v_id2); raise exception 'x'; exception when others then v_err := sqlstate; end;
  if v_err <> 'HD409' then raise exception '9. confirmar cancelado: %', v_err; end if;

  -- 10. Cancelar uno ya confirmado (cancel_order de siempre) devuelve el stock
  v_n := public.cancel_order(v_id, 'prueba');
  if v_n <> 2 or (select stock from public.product_variants where id = v_va) <> 2 then raise exception '10. cancelar pagado'; end if;

  -- 11. Límite: 3 reservas abiertas por visitante
  perform set_config('request.jwt.claims', '{"role":"service_role"}', true);
  v_base := v_base || jsonb_build_object('items', jsonb_build_array(jsonb_build_object('variant_id', v_vb, 'qty', 1)));
  for v_n in 1..3 loop perform public.create_order(v_base || jsonb_build_object('customer_email', 'c' || v_n || '@example.com')); end loop;
  begin perform public.create_order(v_base || '{"customer_email":"c4@example.com"}'); raise exception 'x'; exception when others then v_err := sqlerrm; end;
  if v_err <> 'demasiadas_reservas' then raise exception '11. límite: %', v_err; end if;

  -- 13. Se suma al cupón: primero el cupón, después el % sobre lo que queda.
  --     A 38.000 − cupón 10 % (3.800) = 34.200 − 10 % (3.420) + 5.000 = 35.780
  v_base := v_base || jsonb_build_object('visitor_key', 'v13', 'customer_email', 'd@example.com',
    'items', jsonb_build_array(jsonb_build_object('variant_id', v_va, 'qty', 1)));
  select * into v_o from public.create_order(v_base || '{"coupon_code":"PRUEBA-TR"}'); v_id := v_o.order_id;
  select * into r from public.orders where id = v_id; select * into t from public.order_transfers where order_id = v_id;
  if r.discount_total <> 7220 or r.total <> 35780 or t.discount_amount <> 3420 or r.coupon_code <> 'PRUEBA-TR' then
    raise exception '13. cupón + transferencia: % % %', r.discount_total, r.total, t.discount_amount; end if;
  --     Envío gratis: el cupón descuenta el envío y la transferencia, el 10 % de los productos
  --     38.000 − 3.800 + 5.000 − 5.000 = 34.200
  select * into v_o from public.create_order(v_base || '{"coupon_code":"PRUEBA-ENVIO","customer_email":"e@example.com"}');
  select * into r from public.orders where id = v_o.order_id; select * into t from public.order_transfers where order_id = v_o.order_id;
  if r.discount_total <> 8800 or r.total <> 34200 or t.discount_amount <> 3800 then
    raise exception '13. envío gratis + transferencia: % % %', r.discount_total, r.total, t.discount_amount; end if;
  --     Al confirmar se cuenta el uso del cupón, solo con lo que descontó el cupón
  perform set_config('request.jwt.claims', jsonb_build_object('sub', v_dev, 'role', 'authenticated', 'user_role', 'admin', 'email', 'prueba-dev@example.com')::text, true);
  perform public.confirm_transfer(v_id);
  if (select discount_amount from public.coupon_redemptions where order_id = v_id and released_at is null) is distinct from 3800 then
    raise exception '13. uso del cupón'; end if;
  if not exists (select 1 from public.order_events where order_id = v_id and kind = 'payment_approved' and note like '%Cupón PRUEBA-TR: −%') then
    raise exception '13. nota del cupón'; end if;

  -- 12. Permisos: nadie de afuera lee la cuenta ni escribe
  if has_table_privilege('anon', 'public.transfer_account', 'select')
     or has_table_privilege('anon', 'public.order_transfers', 'select')
     or has_table_privilege('authenticated', 'public.order_transfers', 'update')
     or has_column_privilege('authenticated', 'public.store_settings', 'transfer_enabled', 'update')
     or has_function_privilege('authenticated', 'public.submit_transfer_receipt(uuid,text,text,text,timestamptz,text)', 'execute')
     or has_function_privilege('anon', 'public.confirm_transfer(uuid)', 'execute')
     or has_function_privilege('anon', 'public.save_transfer_settings(jsonb)', 'execute')
     or has_function_privilege('authenticated', 'public.release_transfer_stock(uuid,text)', 'execute')
     or has_function_privilege('authenticated', 'public.release_expired_transfers()', 'execute') then
    raise exception '12. permisos de más';
  end if;
  raise notice 'OK: pago por transferencia';
end $$;
rollback;
