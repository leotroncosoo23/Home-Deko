-- =====================================================================
-- Test: cupón del cartel de las fechas especiales (set_seasonal_theme_coupon)
-- ---------------------------------------------------------------------
-- Corre en PRODUCCIÓN dentro de una transacción que SIEMPRE se deshace
-- (rollback al final): no queda nada guardado. No crea pedidos ni
-- productos (no consume números de pedido ni códigos de barras). No
-- dispara nada externo.
--
-- Simula al desarrollador con request.jwt.claims (su id de profiles).
-- Si algo no coincide, falla con raise exception (y también se deshace).
-- =====================================================================
begin;

do $$
declare
  v_dev     uuid;
  v_owner   uuid;
  v_coupon  uuid;
  v_before  uuid;
  v_got     uuid;
  v_err     text;
  v_state   text;
begin
  select p.id into v_dev
  from public.profiles p
  join public.admin_emails a on a.email = lower(trim(p.email))
  where a.is_developer and p.role = 'admin'
  limit 1;
  if v_dev is null then raise exception 'no encontré la cuenta del desarrollador'; end if;

  -- Un admin que NO es desarrollador (si hay)
  select p.id into v_owner
  from public.profiles p
  join public.admin_emails a on a.email = lower(trim(p.email))
  where not a.is_developer and p.role = 'admin'
  limit 1;

  insert into public.coupons (code, kind, value) values ('PRUEBA-CARTEL', 'percent', 10) returning id into v_coupon;
  select t.coupon_id into v_before from public.seasonal_themes t where t.key = 'navidad';

  -- 1. Sin sesión: no se puede
  perform set_config('request.jwt.claims', '', true);
  begin
    perform public.set_seasonal_theme_coupon('navidad', v_coupon);
    raise exception 'dejó elegir el cupón sin sesión';
  exception when insufficient_privilege then null;
  end;

  -- 2. Un dueño (admin, no desarrollador): no se puede (Apariencia es del desarrollador)
  if v_owner is not null then
    perform set_config('request.jwt.claims', json_build_object('sub', v_owner, 'role', 'authenticated')::text, true);
    begin
      perform public.set_seasonal_theme_coupon('navidad', v_coupon);
      raise exception 'dejó elegir el cupón a un admin que no es desarrollador';
    exception when insufficient_privilege then null;
    end;
  end if;

  -- 3. El desarrollador: elige el cupón
  perform set_config('request.jwt.claims', json_build_object('sub', v_dev, 'role', 'authenticated')::text, true);
  perform public.set_seasonal_theme_coupon('navidad', v_coupon);
  select t.coupon_id into v_got from public.seasonal_themes t where t.key = 'navidad';
  if v_got is distinct from v_coupon then raise exception 'no guardó el cupón: %', v_got; end if;

  -- 4. Una fecha sin fila se crea apagada, con el cupón
  delete from public.seasonal_themes t where t.key = 'prueba-cartel';
  perform public.set_seasonal_theme_coupon('prueba-cartel', v_coupon);
  if not exists (
    select 1 from public.seasonal_themes t
    where t.key = 'prueba-cartel' and t.coupon_id = v_coupon and not t.is_enabled
  ) then
    raise exception 'no creó la fila apagada con el cupón';
  end if;

  -- 5. Fecha inválida → HD422 · cupón que no existe → HD404
  begin
    perform public.set_seasonal_theme_coupon('Navidad!', v_coupon);
    raise exception 'aceptó una fecha inválida';
  exception when others then
    get stacked diagnostics v_state = returned_sqlstate, v_err = message_text;
    if v_state <> 'HD422' then raise exception 'fecha inválida: % %', v_state, v_err; end if;
  end;
  begin
    perform public.set_seasonal_theme_coupon('navidad', gen_random_uuid());
    raise exception 'aceptó un cupón que no existe';
  exception when others then
    get stacked diagnostics v_state = returned_sqlstate, v_err = message_text;
    if v_state <> 'HD404' then raise exception 'cupón inexistente: % %', v_state, v_err; end if;
  end;

  -- 6. "Sin cartel"
  perform public.set_seasonal_theme_coupon('navidad', null);
  select t.coupon_id into v_got from public.seasonal_themes t where t.key = 'navidad';
  if v_got is not null then raise exception 'no quitó el cupón'; end if;

  -- 7. Borrar el cupón deja la fecha sin cartel (on delete set null)
  perform public.set_seasonal_theme_coupon('navidad', v_coupon);
  perform set_config('request.jwt.claims', '', true);
  delete from public.coupons c where c.id = v_coupon;
  select t.coupon_id into v_got from public.seasonal_themes t where t.key = 'navidad';
  if v_got is not null then raise exception 'al borrar el cupón, la fecha siguió apuntando a él'; end if;

  -- 8. Nadie escribe la columna directo (solo la función)
  if has_table_privilege('authenticated', 'public.seasonal_themes', 'UPDATE')
     or has_table_privilege('anon', 'public.seasonal_themes', 'UPDATE') then
    raise exception 'authenticated o anon pueden hacer UPDATE en seasonal_themes';
  end if;

  raise notice 'OK: cartel de cupón (antes, navidad tenía %)', coalesce(v_before::text, 'sin cupón');
end;
$$;

rollback;
